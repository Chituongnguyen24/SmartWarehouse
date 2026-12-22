const { Client } = require('pg');

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = Number(process.env.DB_PORT || 5432);
const DB_USER = process.env.DB_USER || 'postgres';
const DB_PASSWORD = process.env.DB_PASSWORD || 'postgres';

const STANDARD_RE = /^WH-\d+_(CL|FR|DR)-[A-Z]-\d+$/;

function inferZonePrefix(loc, zone) {
  const s = String(loc || '').toLowerCase();
  const z = String(zone || '').toUpperCase();
  if (s.includes('frozen') || s.includes('frz') || z === 'FROZEN') return 'FR';
  if (s.includes('cold') || s.includes('cool') || s.includes('cld') || z === 'COLD' || z === 'COOL') return 'CL';
  return 'DR';
}

function inferRackAndSlot(loc) {
  const s = String(loc || '').trim();
  // e.g. frozen-shelf-2-slot-3
  const m1 = s.match(/shelf[-_ ]*0?(\d+)[-_ ]*slot[-_ ]*0?(\d+)/i);
  if (m1) {
    const rackIdx = Math.max(1, Math.min(26, parseInt(m1[1], 10)));
    const slotNum = Math.max(1, parseInt(m1[2], 10));
    return {
      rackLetter: String.fromCharCode(64 + rackIdx),
      slotStr: String(slotNum).padStart(2, '0'),
    };
  }
  // e.g. cold-shelf-A3 or frozen-shelf-B1
  const m2 = s.match(/shelf[-_ ]*([A-Z])[-_ ]*0?(\d+)/i);
  if (m2) {
    return {
      rackLetter: m2[1].toUpperCase(),
      slotStr: String(Math.max(1, parseInt(m2[2], 10))).padStart(2, '0'),
    };
  }
  return { rackLetter: 'A', slotStr: '01' };
}

async function fetchWarehouseSlots(whCode) {
  try {
    const res = await fetch(`http://localhost:3005/storage-slots?warehouseCode=${encodeURIComponent(whCode)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function main() {
  const invClient = new Client({ host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD, database: 'sfwms_inventory' });
  const obClient = new Client({ host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD, database: 'sfwms_outbound' });

  await invClient.connect();
  await obClient.connect();

  try {
    const { rows: allLots } = await invClient.query(
      `SELECT id, lot_code, warehouse_code, location, zone, remaining_qty, reserved_qty FROM lots ORDER BY warehouse_code, import_date ASC, id ASC`,
    );

    const warehouses = [...new Set(allLots.map((l) => l.warehouse_code).filter(Boolean))];
    const slotsByWh = new Map();
    for (const wh of warehouses) {
      slotsByWh.set(wh, await fetchWarehouseSlots(wh));
    }

    const usedByWh = new Map();
    for (const l of allLots) {
      if (!l.warehouse_code || !l.location) continue;
      if (STANDARD_RE.test(l.location) && (Number(l.remaining_qty) > 0 || Number(l.reserved_qty) > 0)) {
        if (!usedByWh.has(l.warehouse_code)) usedByWh.set(l.warehouse_code, new Set());
        usedByWh.get(l.warehouse_code).add(l.location);
      }
    }

    const lotIdToNewLoc = new Map();
    const oldLocToNewLocByWh = new Map();
    let updatedLots = 0;

    for (const l of allLots) {
      const wh = l.warehouse_code || 'WH-006';
      const curLoc = String(l.location || '').trim();
      if (STANDARD_RE.test(curLoc)) continue;

      const validSlots = slotsByWh.get(wh) || [];
      const used = usedByWh.get(wh) || new Set();
      usedByWh.set(wh, used);

      const prefix = inferZonePrefix(curLoc, l.zone);
      const { rackLetter, slotStr } = inferRackAndSlot(curLoc);
      const preferred = `${wh}_${prefix}-${rackLetter}-${slotStr}`;

      const targetZone = prefix === 'FR' ? 'FROZEN' : prefix === 'CL' ? 'COLD' : 'DRY';

      let chosen = null;
      if (validSlots.some((s) => s.code === preferred) && !used.has(preferred)) {
        chosen = preferred;
      } else {
        // Same rack & zone
        const sameRack = validSlots.find(
          (s) => s.code.startsWith(`${wh}_${prefix}-${rackLetter}-`) && !used.has(s.code),
        );
        if (sameRack) {
          chosen = sameRack.code;
        } else {
          // Any free slot in same zone
          const sameZone = validSlots.find((s) => s.zone === targetZone && !used.has(s.code));
          if (sameZone) {
            chosen = sameZone.code;
          } else {
            // Deterministic fallback format if all slots full
            chosen = preferred;
          }
        }
      }

      if (Number(l.remaining_qty) > 0 || Number(l.reserved_qty) > 0) {
        used.add(chosen);
      }

      await invClient.query(`UPDATE lots SET location = $1 WHERE id = $2`, [chosen, l.id]);
      lotIdToNewLoc.set(l.id, chosen);
      if (!oldLocToNewLocByWh.has(wh)) oldLocToNewLocByWh.set(wh, new Map());
      oldLocToNewLocByWh.get(wh).set(curLoc, chosen);
      updatedLots++;
    }

    // Update stock_reservations allocations JSON so slotId matches new lot locations
    const { rows: reservations } = await invClient.query(
      `SELECT id, allocations FROM stock_reservations WHERE state = 'HELD'`,
    );
    let updatedRes = 0;
    for (const r of reservations) {
      if (!Array.isArray(r.allocations)) continue;
      let changed = false;
      const nextAlloc = r.allocations.map((a) => {
        const newLoc = lotIdToNewLoc.get(a.lotId);
        if (newLoc && a.slotId !== newLoc) {
          changed = true;
          return { ...a, slotId: newLoc };
        }
        return a;
      });
      if (changed) {
        await invClient.query(`UPDATE stock_reservations SET allocations = $1::jsonb WHERE id = $2`, [
          JSON.stringify(nextAlloc),
          r.id,
        ]);
        updatedRes++;
      }
    }

    // Update outbound_order_items slot_id in sfwms_outbound
    const { rows: obItems } = await obClient.query(
      `SELECT i.id, i.lot_id, i.slot_id, o.warehouse_code
       FROM outbound_order_items i
       JOIN outbound_orders o ON o.id = i.outbound_order_id
       WHERE i.slot_id IS NOT NULL AND i.slot_id != '' AND i.slot_id !~ '^WH-\\d+_(CL|FR|DR)-[A-Z]-\\d+$'`,
    );
    let updatedObItems = 0;
    for (const item of obItems) {
      let nextSlot = item.lot_id ? lotIdToNewLoc.get(item.lot_id) : null;
      if (!nextSlot) {
        const whMap = oldLocToNewLocByWh.get(item.warehouse_code || 'WH-006');
        nextSlot = whMap?.get(item.slot_id) || null;
      }
      if (!nextSlot) {
        const prefix = inferZonePrefix(item.slot_id, '');
        const { rackLetter, slotStr } = inferRackAndSlot(item.slot_id);
        nextSlot = `${item.warehouse_code || 'WH-006'}_${prefix}-${rackLetter}-${slotStr}`;
      }
      await obClient.query(`UPDATE outbound_order_items SET slot_id = $1 WHERE id = $2`, [nextSlot, item.id]);
      updatedObItems++;
    }

    console.log(
      JSON.stringify({
        ok: true,
        updatedLots,
        updatedReservations: updatedRes,
        updatedOutboundItems: updatedObItems,
      }),
    );
  } finally {
    await invClient.end();
    await obClient.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
