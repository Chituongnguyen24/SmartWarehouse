/**
 * Rich Demo Data Generator for SmartWarehouse (SFWMS)
 * Populates: lots, stock_movements, inbound_orders, outbound_orders, orders, order_items, cod_settlements, vouchers
 * Safe & idempotent (uses ON CONFLICT DO NOTHING on unique codes/IDs).
 */
const { Client } = require('pg');
const crypto = require('crypto');

const uuid = () => crypto.randomUUID();
const daysFromNow = (d) => new Date(Date.now() + d * 86400000);
const daysAgo = (d) => new Date(Date.now() - d * 86400000);

function dbClient(database) {
  return new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database,
  });
}

async function main() {
  const prodDb = dbClient('sfwms_product');
  const invDb = dbClient('sfwms_inventory');
  const inbDb = dbClient('sfwms_inbound');
  const outDb = dbClient('sfwms_outbound');
  const ordDb = dbClient('sfwms_order');
  const authDb = dbClient('sfwms_auth');
  const whDb = dbClient('sfwms_warehouse');

  await Promise.all([
    prodDb.connect(),
    invDb.connect(),
    inbDb.connect(),
    outDb.connect(),
    ordDb.connect(),
    authDb.connect(),
    whDb.connect(),
  ]);

  try {
    // Load reference data
    const { rows: products } = await prodDb.query('SELECT id, sku, name, category, storage_type, unit, price FROM products ORDER BY created_at ASC');
    const { rows: suppliers } = await invDb.query('SELECT id, name FROM suppliers ORDER BY created_at ASC');
    const { rows: warehouses } = await whDb.query("SELECT id, code, name FROM warehouses WHERE code = 'WH-006' LIMIT 1");
    const { rows: drivers } = await authDb.query("SELECT id, name, phone, license_plate FROM users WHERE role = 'DRIVER' LIMIT 5");
    const { rows: customers } = await authDb.query("SELECT id, name, phone FROM users WHERE role = 'CUSTOMER' LIMIT 5");

    const wh = warehouses[0] || { id: '66666666-6666-6666-6666-666666666666', code: 'WH-006', name: 'Kho Hàng Gò Vấp (HCM Northwest)' };

    if (products.length === 0 || suppliers.length === 0) {
      throw new Error('Products or suppliers missing — run base seed first.');
    }

    // 1. VOUCHERS (sfwms_product)
    console.log('1. Seeding Vouchers...');
    const vouchers = [
      { code: 'CITYMART20', title: 'Giảm 20% đơn thực phẩm tươi sống', type: 'PERCENT', val: 20, min: 150000, max: 50000, limit: 200, used: 45 },
      { code: 'FRESH50K', title: 'Giảm ngay 50.000đ cho đơn từ 350k', type: 'FIXED', val: 50000, min: 350000, max: 50000, limit: 150, used: 32 },
      { code: 'FREESHIP15', title: 'Hỗ trợ phí vận chuyển lạnh 15.000đ', type: 'FIXED', val: 15000, min: 100000, max: 15000, limit: 500, used: 128 },
      { code: 'TET2027', title: 'Ưu đãi đặt hàng mùa Tết giảm 15%', type: 'PERCENT', val: 15, min: 500000, max: 120000, limit: 100, used: 12 },
      { code: 'VIP10', title: 'Khách hàng thân thiết giảm 10%', type: 'PERCENT', val: 10, min: 0, max: 40000, limit: 300, used: 64 },
    ];
    for (const v of vouchers) {
      await prodDb.query(
        `INSERT INTO vouchers (id, code, title, description, discount_type, discount_value, min_order_value, max_discount, usage_limit, used_count, limit_per_user, applicable_scope, applicable_categories, applicable_product_ids, start_date, end_date, is_active, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,2,'ALL','[]','[]',$11,$12,true,NOW())
         ON CONFLICT (code) DO NOTHING`,
        [uuid(), v.code, v.title, v.title, v.type, v.val, v.min, v.max, v.limit, v.used, daysAgo(10), daysFromNow(45)]
      );
    }

    // 2. LOTS & STOCK MOVEMENTS (sfwms_inventory) for WH-006
    console.log('2. Seeding Inventory Lots & Stock Movements for WH-006...');
    const lotSpecs = [
      // Near-expiry FEFO + Critical low stock
      { idx: 0, code: 'LOT-GV-FEFO-001', qty: 40, rem: 8, expDays: 1, risk: 88, zone: 'COLD', loc: 'GV_A1-01' },
      { idx: 1, code: 'LOT-GV-FEFO-002', qty: 60, rem: 12, expDays: 2, risk: 82, zone: 'COLD', loc: 'GV_A1-02' },
      { idx: 2, code: 'LOT-GV-FEFO-003', qty: 50, rem: 6, expDays: 3, risk: 76, zone: 'COLD', loc: 'GV_A2-01' },
      { idx: 3, code: 'LOT-GV-FEFO-004', qty: 80, rem: 18, expDays: 5, risk: 65, zone: 'COLD', loc: 'GV_A2-02' },
      { idx: 4, code: 'LOT-GV-FEFO-005', qty: 70, rem: 22, expDays: 6, risk: 58, zone: 'COLD', loc: 'GV_A3-01' },
      { idx: 5, code: 'LOT-GV-FEFO-006', qty: 90, rem: 15, expDays: 7, risk: 52, zone: 'FROZEN', loc: 'GV_B1-01' },
      // Depleted / Critically low ROP lots
      { idx: 6, code: 'LOT-GV-ROP-001', qty: 100, rem: 0, expDays: 14, risk: 25, zone: 'COLD', loc: 'GV_A3-02' },
      { idx: 7, code: 'LOT-GV-ROP-002', qty: 120, rem: 4, expDays: 20, risk: 20, zone: 'FROZEN', loc: 'GV_B1-02' },
      { idx: 8, code: 'LOT-GV-ROP-003', qty: 90, rem: 5, expDays: 30, risk: 15, zone: 'DRY', loc: 'GV_C1-01' },
      { idx: 9, code: 'LOT-GV-ROP-004', qty: 110, rem: 7, expDays: 25, risk: 18, zone: 'COLD', loc: 'GV_A1-03' },
      // Healthy lots
      { idx: 10, code: 'LOT-GV-STK-001', qty: 200, rem: 160, expDays: 45, risk: 10, zone: 'DRY', loc: 'GV_C1-02' },
      { idx: 11, code: 'LOT-GV-STK-002', qty: 180, rem: 140, expDays: 60, risk: 8, zone: 'DRY', loc: 'GV_C2-01' },
      { idx: 12, code: 'LOT-GV-STK-003', qty: 150, rem: 115, expDays: 35, risk: 12, zone: 'FROZEN', loc: 'GV_B2-01' },
      { idx: 13, code: 'LOT-GV-STK-004', qty: 160, rem: 130, expDays: 28, risk: 14, zone: 'COLD', loc: 'GV_A2-03' },
      { idx: 14, code: 'LOT-GV-STK-005', qty: 220, rem: 195, expDays: 90, risk: 5, zone: 'DRY', loc: 'GV_C2-02' },
      { idx: 15, code: 'LOT-GV-STK-006', qty: 140, rem: 95, expDays: 18, risk: 22, zone: 'COLD', loc: 'GV_A3-03' },
      { idx: 16, code: 'LOT-GV-STK-007', qty: 130, rem: 110, expDays: 40, risk: 10, zone: 'FROZEN', loc: 'GV_B2-02' },
      { idx: 17, code: 'LOT-GV-STK-008', qty: 250, rem: 210, expDays: 120, risk: 4, zone: 'DRY', loc: 'GV_C3-01' },
    ];

    for (const spec of lotSpecs) {
      const prod = products[spec.idx % products.length];
      const sup = suppliers[spec.idx % suppliers.length];
      const existing = await invDb.query('SELECT id FROM lots WHERE lot_code = $1', [spec.code]);
      let lotId;
      if (existing.rows.length === 0) {
        lotId = uuid();
        await invDb.query(
          `INSERT INTO lots (id, lot_code, product_id, supplier_id, import_date, expiry_date, quantity, remaining_qty, zone, location, warehouse_id, warehouse_code, risk_score, status, created_by, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'admin-seed',NOW())`,
          [lotId, spec.code, prod.id, sup.id, daysAgo(12), daysFromNow(spec.expDays), spec.qty, spec.rem, spec.zone, spec.loc, wh.id, wh.code, spec.risk, spec.rem === 0 ? 'EMPTY' : 'NORMAL']
        );
        // Add IN and recent OUT stock movements for demand velocity
        await invDb.query(
          `INSERT INTO stock_movements (id, lot_id, movement_type, quantity, reason, performed_by, created_at)
           VALUES ($1,$2,'IN',$3,'IMPORT','admin-seed',$4)`,
          [uuid(), lotId, spec.qty, daysAgo(12)]
        );
        const outQty = spec.qty - spec.rem;
        if (outQty > 0) {
          for (let d = 1; d <= 5; d++) {
            const slice = Math.max(1, Math.round(outQty / 5));
            await invDb.query(
              `INSERT INTO stock_movements (id, lot_id, movement_type, quantity, reason, performed_by, created_at)
               VALUES ($1,$2,'OUT',$3,'SALE_ORDER','staff-seed',$4)`,
              [uuid(), lotId, slice, daysAgo(d * 2)]
            );
          }
        }
      }
    }

    // 3. INBOUND ORDERS (sfwms_inbound)
    console.log('3. Seeding Inbound Orders for WH-006...');
    const inboundSpecs = [
      { code: 'INB-GV-20261201-001', status: 'PENDING', inv: '1C26TCM-0101', deliv: 'Nguyễn Văn Tài', supIdx: 0, pIdx: [0, 1], qtys: [40, 30] },
      { code: 'INB-GV-20261201-002', status: 'RECEIVING', inv: '1C26TCM-0102', deliv: 'Trần Minh Quang', supIdx: 1, pIdx: [2, 3], qtys: [50, 25] },
      { code: 'INB-GV-20261201-003', status: 'QUALITY_CHECK', inv: '1C26TCM-0103', deliv: 'Lê Hoàng Phúc', supIdx: 2, pIdx: [4, 5], qtys: [60, 40] },
      { code: 'INB-GV-20261201-004', status: 'STORING', inv: '1C26TCM-0104', deliv: 'Phạm Quốc Huy', supIdx: 3, pIdx: [6, 7], qtys: [80, 50] },
      { code: 'INB-GV-20261130-005', status: 'STORED', inv: '1C26TCM-0098', deliv: 'Võ Thành Đạt', supIdx: 4, pIdx: [8, 9], qtys: [100, 60] },
      { code: 'INB-GV-20261129-006', status: 'COMPLETED', inv: '1C26TCM-0091', deliv: 'Đặng Hữu Nghĩa', supIdx: 5, pIdx: [10, 11], qtys: [120, 90] },
    ];
    for (const ib of inboundSpecs) {
      const exists = await inbDb.query('SELECT id FROM inbound_orders WHERE order_code = $1', [ib.code]);
      if (exists.rows.length > 0) continue;
      const sup = suppliers[ib.supIdx % suppliers.length];
      const ibId = uuid();
      const totalQty = ib.qtys.reduce((a, b) => a + b, 0);
      let totalAmt = 0;
      const itemsToInsert = ib.pIdx.map((pi, idx) => {
        const p = products[pi % products.length];
        const qty = ib.qtys[idx];
        const price = Math.round((Number(p.price) || 35000) * 0.72);
        totalAmt += qty * price;
        return { p, qty, price };
      });
      await inbDb.query(
        `INSERT INTO inbound_orders (id, order_code, supplier_id, supplier_name, status, expected_date, received_date, total_items, total_quantity, quality_check_passed, created_at, updated_at, invoice_number, deliverer_name, total_amount, warehouse_id, warehouse_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),NOW(),$11,$12,$13,$14,$15)`,
        [ibId, ib.code, sup.id, sup.name, ib.status, daysFromNow(1), ['STORED', 'COMPLETED'].includes(ib.status) ? daysAgo(1) : null, itemsToInsert.length, totalQty, ['STORING', 'STORED', 'COMPLETED'].includes(ib.status), ib.inv, ib.deliv, totalAmt, wh.id, wh.code]
      );
      for (const it of itemsToInsert) {
        await inbDb.query(
          `INSERT INTO inbound_order_items (id, inbound_order_id, sku, product_name, expected_quantity, received_quantity, expiry_date, status, unit, unit_price, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),NOW())`,
          [uuid(), ibId, it.p.sku, it.p.name, it.qty, ['STORED', 'COMPLETED'].includes(ib.status) ? it.qty : 0, daysFromNow(30), ib.status === 'COMPLETED' ? 'STORED' : 'PENDING', it.p.unit, it.price]
        );
      }
    }

    // 4. OUTBOUND ORDERS (sfwms_outbound)
    console.log('4. Seeding Outbound Orders for WH-006...');
    const outboundSpecs = [
      { code: 'OB-GV-20261201-001', status: 'PENDING', req: 'Siêu thị CityMart Nguyễn Oanh', dest: '214 Nguyễn Oanh, P.17, Gò Vấp, TP.HCM', pIdx: [0, 2] },
      { code: 'OB-GV-20261201-002', status: 'PICKING', req: 'Cửa hàng Thực Phẩm Sạch Thống Nhất', dest: '88 Thống Nhất, P.10, Gò Vấp, TP.HCM', pIdx: [1, 3, 4] },
      { code: 'OB-GV-20261201-003', status: 'PICKED', req: 'Bếp Ăn Công Nghiệp Tân Bình', dest: '42 Cộng Hòa, P.4, Tân Bình, TP.HCM', pIdx: [5, 6] },
      { code: 'OB-GV-20261201-004', status: 'PACKED', req: 'Nhà Hàng Hải Sản Biển Đông', dest: '19 Phan Huy Ích, P.15, Tân Bình, TP.HCM', pIdx: [7, 8] },
      { code: 'OB-GV-20261130-005', status: 'SHIPPED', req: 'CityMart Mini Quận 12', dest: '512 Nguyễn Ảnh Thủ, P.Hiệp Thành, Q.12, TP.HCM', pIdx: [9, 10] },
      { code: 'OB-GV-20261129-006', status: 'DELIVERED', req: 'Khách sạn Tân Sơn Nhất', dest: '202 Hoàng Văn Thụ, P.9, Phú Nhuận, TP.HCM', pIdx: [11, 12] },
    ];
    for (const ob of outboundSpecs) {
      const exists = await outDb.query('SELECT id FROM outbound_orders WHERE order_code = $1', [ob.code]);
      if (exists.rows.length > 0) continue;
      const obId = uuid();
      const drv = drivers[0] || { id: null, name: null, phone: null, license_plate: null };
      const totalQty = ob.pIdx.length * 6;
      await outDb.query(
        `INSERT INTO outbound_orders (id, order_code, status, requester_name, destination, total_items, total_quantity, warehouse_id, warehouse_code, created_at, updated_at, assigned_driver_id, assigned_driver_name, assigned_driver_phone, assigned_driver_plate)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),NOW(),$10,$11,$12,$13)`,
        [obId, ob.code, ob.status, ob.req, ob.dest, ob.pIdx.length, totalQty, wh.id, wh.code, ['SHIPPED', 'DELIVERED'].includes(ob.status) ? drv.id : null, ['SHIPPED', 'DELIVERED'].includes(ob.status) ? drv.name : null, ['SHIPPED', 'DELIVERED'].includes(ob.status) ? drv.phone : null, ['SHIPPED', 'DELIVERED'].includes(ob.status) ? drv.license_plate : null]
      );
      for (const pi of ob.pIdx) {
        const p = products[pi % products.length];
        const picked = ['PICKED', 'PACKED', 'SHIPPED', 'DELIVERED'].includes(ob.status) ? 6 : 0;
        await outDb.query(
          `INSERT INTO outbound_order_items (id, outbound_order_id, sku, product_name, requested_quantity, picked_quantity, status)
           VALUES ($1,$2,$3,$4,6,$5,$6)`,
          [uuid(), obId, p.sku, p.name, picked, picked > 0 ? 'PICKED' : 'PENDING']
        );
      }
    }

    // 5. ONLINE ORDERS & COD SETTLEMENTS (sfwms_order)
    console.log('5. Seeding Online Orders & COD Settlements...');
    const orderStatuses = ['PENDING', 'PICKING', 'PACKED', 'READY_FOR_DELIVERY', 'DELIVERING', 'COMPLETED', 'COMPLETED', 'COMPLETED'];
    const sampleCustomers = [
      { name: 'Nguyễn Minh Anh', phone: '0903112233', addr: '125 Quang Trung, P.10, Gò Vấp, TP.HCM' },
      { name: 'Trần Thị Thu Hà', phone: '0918445566', addr: '42 Phan Văn Trị, P.7, Gò Vấp, TP.HCM' },
      { name: 'Lê Hoàng Long', phone: '0938778899', addr: '310 Lê Văn Thọ, P.11, Gò Vấp, TP.HCM' },
      { name: 'Phạm Ngọc Mai', phone: '0977223344', addr: '18 Nguyễn Thái Sơn, P.3, Gò Vấp, TP.HCM' },
      { name: 'Võ Quốc Khánh', phone: '0909556677', addr: '76 Phạm Ngũ Lão, P.4, Gò Vấp, TP.HCM' },
      { name: 'Đặng Thùy Linh', phone: '0988334455', addr: '205 Cây Trâm, P.8, Gò Vấp, TP.HCM' },
      { name: 'Huỳnh Tấn Phát', phone: '0912667788', addr: '92 Dương Quảng Hàm, P.5, Gò Vấp, TP.HCM' },
      { name: 'Bùi Thanh Tâm', phone: '0945889900', addr: '15 Thống Nhất, P.16, Gò Vấp, TP.HCM' },
    ];
    for (let i = 0; i < orderStatuses.length; i++) {
      const st = orderStatuses[i];
      const cust = sampleCustomers[i % sampleCustomers.length];
      const custUser = customers[i % Math.max(1, customers.length)];
      const drv = drivers[i % Math.max(1, drivers.length)] || { id: null, name: null, phone: null, license_plate: null };
      const payMethod = i % 3 === 0 ? 'VNPAY' : 'COD';
      const p1 = products[i % products.length];
      const p2 = products[(i + 3) % products.length];
      const subTotal = (Number(p1.price) || 45000) * 2 + (Number(p2.price) || 55000) * 1;
      const shipFee = 15000;
      const totalAmt = subTotal + shipFee;
      const ordId = uuid();
      const isCodCollected = st === 'COMPLETED' && payMethod === 'COD';

      await ordDb.query(
        `INSERT INTO orders (id, "customerId", status, "totalAmount", "customerName", "customerPhone", "customerAddress", "deliveryMethod", "paymentMethod", "shippingFee", discount, "assignedWarehouseId", "assignedWarehouseCode", "assignedWarehouseName", "assignedDriverId", "assignedDriverName", "assignedDriverPhone", "assignedDriverPlate", "currentTemperature", "createdAt", "updatedAt", "isPaid", "codCollectedAmount", "codSettledStatus")
         VALUES ($1,$2,$3,$4,$5,$6,$7,'STANDARD',$8,$9,0,$10,$11,$12,$13,$14,$15,$16,3.1,$17,$17,$18,$19,$20)`,
        [
          ordId,
          custUser?.id || uuid(),
          st,
          totalAmt,
          cust.name,
          cust.phone,
          cust.addr,
          payMethod,
          shipFee,
          wh.id,
          wh.code,
          wh.name,
          ['DELIVERING', 'COMPLETED'].includes(st) ? drv.id : null,
          ['DELIVERING', 'COMPLETED'].includes(st) ? drv.name : null,
          ['DELIVERING', 'COMPLETED'].includes(st) ? drv.phone : null,
          ['DELIVERING', 'COMPLETED'].includes(st) ? drv.license_plate : null,
          daysAgo(i < 4 ? 0 : i - 3),
          payMethod === 'VNPAY' || st === 'COMPLETED',
          isCodCollected ? totalAmt : 0,
          isCodCollected ? (i === 5 ? 'PENDING' : 'SETTLED') : null,
        ]
      );

      await ordDb.query(
        `INSERT INTO order_items (id, "productId", sku, "productName", quantity, price, "orderId") VALUES ($1,$2,$3,$4,2,$5,$6), ($7,$8,$9,$10,1,$11,$6)`,
        [uuid(), p1.id, p1.sku, p1.name, Number(p1.price) || 45000, ordId, uuid(), p2.id, p2.sku, p2.name, Number(p2.price) || 55000]
      );
    }

    // Seed COD Settlements
    for (let i = 0; i < Math.min(3, drivers.length); i++) {
      const drv = drivers[i];
      const sCode = `COD-GV-20261201-00${i + 1}`;
      const exists = await ordDb.query('SELECT id FROM cod_settlements WHERE "settlementCode" = $1', [sCode]);
      if (exists.rows.length === 0) {
        const amt = (i + 2) * 320000;
        await ordDb.query(
          `INSERT INTO cod_settlements (id, "settlementCode", "driverId", "driverName", "warehouseCode", "shiftDate", "totalOrders", "totalCodAmount", "settledAmount", "paymentMethod", status, notes, "createdAt")
           VALUES ($1,$2,$3,$4,$5,CURRENT_DATE,$6,$7,$8,$9,$10,$11,NOW())`,
          [uuid(), sCode, drv.id, drv.name, wh.code, i + 3, amt, i === 0 ? 0 : amt, i % 2 === 0 ? 'CASH' : 'BANK_TRANSFER', i === 0 ? 'PENDING' : 'SETTLED', 'Đối soát ca giao hàng Gò Vấp']
        );
      }
    }

    console.log('✅ Seed rich demo data completed successfully!');
  } finally {
    await Promise.all([
      prodDb.end(),
      invDb.end(),
      inbDb.end(),
      outDb.end(),
      ordDb.end(),
      authDb.end(),
      whDb.end(),
    ]);
  }
}

main().catch((err) => {
  console.error('❌ Seed error:', err);
  process.exit(1);
});
