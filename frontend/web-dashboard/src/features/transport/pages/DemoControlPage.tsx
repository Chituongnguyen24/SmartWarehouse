import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, PackageCheck, Truck, Boxes, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { useWarehouse } from '@/shared';
import { getApiHost } from '@/shared/utils/apiConfig';

const RANDOM_SURNAMES = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Võ', 'Đặng', 'Bùi', 'Đỗ'];
const RANDOM_MIDDLES = ['Văn', 'Thị', 'Minh', 'Hoàng', 'Quốc', 'Ngọc', 'Thanh', 'Gia', 'Bảo', 'Anh'];
const RANDOM_GIVENS = ['An', 'Bình', 'Châu', 'Dũng', 'Hương', 'Khang', 'Linh', 'Long', 'My', 'Nam', 'Phúc', 'Quân', 'Thảo', 'Trang', 'Vy'];

const randomCustomerName = () => {
  const s = RANDOM_SURNAMES[Math.floor(Math.random() * RANDOM_SURNAMES.length)];
  const m = RANDOM_MIDDLES[Math.floor(Math.random() * RANDOM_MIDDLES.length)];
  const g = RANDOM_GIVENS[Math.floor(Math.random() * RANDOM_GIVENS.length)];
  return `${s} ${m} ${g}`;
};

const randomPhone = () => {
  const prefixes = ['090', '091', '093', '097', '098', '035', '038', '070', '079'];
  const p = prefixes[Math.floor(Math.random() * prefixes.length)];
  const tail = String(Math.floor(1000000 + Math.random() * 9000000));
  return `${p}${tail}`;
};

// Kho địa chỉ thật đa dạng tại Gò Vấp & các quận giáp ranh (Bình Thạnh, Q.12, Phú Nhuận, Tân Bình)
const COLD_ADDRESS_POOL = [
  { address: '18 Quang Trung, Phường 10, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8271, lng: 106.6785 },
  { address: '242 Nguyễn Văn Lượng, Phường 17, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8364, lng: 106.6761 },
  { address: '112 Dương Quảng Hàm, Phường 5, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8312, lng: 106.6889 },
  { address: '67 Lê Văn Thọ, Phường 9, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8465, lng: 106.6521 },
  { address: '25 Nguyễn Tư Giản, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8404, lng: 106.6442 },
  { address: '215 Thống Nhất, Phường 11, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8442, lng: 106.6665 },
  { address: '180 Nguyễn Oanh, Phường 17, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8385, lng: 106.6769 },
  { address: '45 Phan Văn Trị, Phường 14, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8148, lng: 106.6952 },
  { address: '120 Lê Quang Định, Phường 14, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8087, lng: 106.6924 },
  { address: '234 Nơ Trang Long, Phường 12, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8165, lng: 106.6978 },
  { address: '95 Nguyễn Xí, Phường 26, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8145, lng: 106.7072 },
  { address: '156 Bạch Đằng, Phường 24, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8032, lng: 106.7035 },
];

const DRY_ADDRESS_POOL = [
  { address: '350 Lê Đức Thọ, Phường 16, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8482, lng: 106.6705 },
  { address: '310 Phạm Văn Chiêu, Phường 9, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8492, lng: 106.6543 },
  { address: '148 Phan Huy Ích, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8315, lng: 106.6345 },
  { address: '88 Nguyễn Văn Khối, Phường 11, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8432, lng: 106.6567 },
  { address: '12 Tô Ký, Tân Chánh Hiệp, Quận 12, Thành phố Hồ Chí Minh', lat: 10.8612, lng: 106.6258 },
  { address: '145 Nguyễn Ảnh Thủ, Hiệp Thành, Quận 12, Thành phố Hồ Chí Minh', lat: 10.8695, lng: 106.6312 },
  { address: '72 Hà Huy Giáp, Thạnh Lộc, Quận 12, Thành phố Hồ Chí Minh', lat: 10.8638, lng: 106.6795 },
  { address: '54 Lê Văn Khương, Hiệp Thành, Quận 12, Thành phố Hồ Chí Minh', lat: 10.8731, lng: 106.6485 },
  { address: '89 Hoàng Văn Thụ, Phường 15, Phú Nhuận, Thành phố Hồ Chí Minh', lat: 10.7998, lng: 106.6762 },
  { address: '165 Phan Đăng Lưu, Phường 1, Phú Nhuận, Thành phố Hồ Chí Minh', lat: 10.8024, lng: 106.6838 },
  { address: '320 Nguyễn Kiệm, Phường 4, Phú Nhuận, Thành phố Hồ Chí Minh', lat: 10.8091, lng: 106.6782 },
  { address: '45 Trường Chinh, Phường 12, Tân Bình, Thành phố Hồ Chí Minh', lat: 10.7925, lng: 106.6534 },
  { address: '210 Cộng Hòa, Phường 12, Tân Bình, Thành phố Hồ Chí Minh', lat: 10.8012, lng: 106.6515 },
];

const shuffleArray = <T,>(arr: T[]): T[] => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

export const DemoControlPage: React.FC = () => {
  const { token, user } = useAuth();
  const { selectedWarehouseCode } = useWarehouse();
  const [warehouseCode, setWarehouseCode] = useState<string>(
    user?.warehouseCode || selectedWarehouseCode || 'WH-006',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [logs, setLogs] = useState<Array<{ time: string; ok: boolean; text: string }>>([]);

  const appendLog = (ok: boolean, text: string) => {
    setLogs((prev) => [
      { time: new Date().toLocaleTimeString('vi-VN'), ok, text },
      ...prev.slice(0, 19),
    ]);
  };

  const handleCreatePendingSample = async () => {
    if (busy) return;
    setBusy('PENDING');
    try {
      const reqId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      const res = await fetch(`${getApiHost(3004)}/orders/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ warehouseCode, requestId: reqId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.id) throw new Error(data?.message || 'Không tạo được đơn mẫu.');
      const code = `ECOMM-${data.id.slice(0, 8).toUpperCase()}`;
      appendLog(true, `Đã tạo đơn chờ soạn ${code} tại ${data.assignedWarehouseCode || warehouseCode} (${Number(data.totalAmount || 0).toLocaleString('vi-VN')} ₫)`);
    } catch (err: any) {
      appendLog(false, err?.message || 'Lỗi tạo đơn mẫu PENDING');
    } finally {
      setBusy(null);
    }
  };

  const handleCreatePackedBatch = async (count: number) => {
    if (busy) return;
    setBusy(`PACKED_${count}`);
    try {
      const [lotsRes, prodRes, existingObRes] = await Promise.all([
        fetch(`${getApiHost(3011)}/inventory/lots?warehouseCode=${encodeURIComponent(warehouseCode)}`),
        fetch(`${getApiHost(3010)}/products?limit=500`),
        fetch(`${getApiHost(3007)}/outbound-orders?warehouseCode=${encodeURIComponent(warehouseCode)}`).catch(() => null),
      ]);
      const lotsRaw = lotsRes.ok ? await lotsRes.json() : [];
      const prodRaw = prodRes.ok ? await prodRes.json() : [];
      const existingObRaw = existingObRes && existingObRes.ok ? await existingObRes.json().catch(() => []) : [];
      const existingObList = Array.isArray(existingObRaw) ? existingObRaw : (existingObRaw?.items || existingObRaw?.data || []);
      const usedAddresses = new Set<string>(
        existingObList
          .filter((o: any) => o.status !== 'CANCELLED')
          .map((o: any) => String(o.destination || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const lots = Array.isArray(lotsRaw) ? lotsRaw : (lotsRaw?.items || lotsRaw?.data || []);
      const prods = Array.isArray(prodRaw) ? prodRaw : (prodRaw?.items || prodRaw?.products || prodRaw?.data || []);

      const prodMap = new Map<string, any>();
      const allSkus: string[] = [];
      prods.forEach((p: any) => {
        if (p.id) prodMap.set(p.id, p);
        if (p.sku) {
          prodMap.set(p.sku, p);
          allSkus.push(p.sku);
        }
      });

      // Query true allocatable FEFO stock (excludes near-expiry, at-risk, expired, temp-alert lots)
      const fefoStockMap: Record<string, number> = {};
      for (let i = 0; i < allSkus.length; i += 120) {
        const chunk = allSkus.slice(i, i + 120);
        if (chunk.length === 0) continue;
        const sRes = await fetch(
          `${getApiHost(3011)}/inventory/warehouse-stock?skus=${encodeURIComponent(chunk.join(','))}`,
        );
        if (sRes.ok) {
          const sData = await sRes.json();
          Object.assign(fefoStockMap, sData?.[warehouseCode] || {});
        }
      }

      const coldInStock: Array<{ productId: string; sku: string; name: string; unit: string; price: number; avail: number; zone: string }> = [];
      const dryInStock: Array<{ productId: string; sku: string; name: string; unit: string; price: number; avail: number; zone: string }> = [];
      const seenSku = new Set<string>();
      const nowMs = Date.now();

      lots.forEach((l: any) => {
        const rem = Number(l.remainingQty || 0);
        const statusUpper = String(l.status || 'NORMAL').toUpperCase();
        const expMs = l.expiryDate ? new Date(l.expiryDate).getTime() : Infinity;
        if (rem < 1 || statusUpper !== 'NORMAL' || l.tempAlert || expMs <= nowMs + 3 * 86400000) return;

        const p = prodMap.get(l.productId) || prodMap.get(l.sku);
        const sku = p?.sku || l.sku;
        if (!sku || seenSku.has(sku)) return;
        const trueAvail = Number(fefoStockMap[sku] || 0);
        if (trueAvail < 1) return;

        seenSku.add(sku);
        const zone = String(l.zone || '').toUpperCase();
        const item = {
          productId: p?.id || l.productId || sku,
          sku,
          name: p?.name || l.productName || sku,
          unit: p?.unit || 'SP',
          price: Number(p?.price || 35000),
          avail: trueAvail,
          zone,
        };
        if (['COLD', 'COOL', 'FROZEN'].includes(zone)) coldInStock.push(item);
        else dryInStock.push(item);
      });

      const shuffledColdItems = shuffleArray(coldInStock);
      const shuffledDryItems = shuffleArray(dryInStock);
      const allInStock = shuffleArray([...shuffledColdItems, ...shuffledDryItems]);
      if (allInStock.length === 0) {
        throw new Error(`Kho ${warehouseCode} không có sản phẩm nào đạt chuẩn FEFO (còn >= 2 SP, không cận hạn/rủi ro/cảnh báo nhiệt).`);
      }

      const pickDistinctStops = (pool: typeof COLD_ADDRESS_POOL, fleet: 'COLD' | 'DRY', n: number) => {
        const unused = shuffleArray(pool.filter(s => !usedAddresses.has(s.address.toLowerCase())));
        const fallback = shuffleArray(pool.filter(s => usedAddresses.has(s.address.toLowerCase())));
        return [...unused, ...fallback].slice(0, n).map(s => ({ fleet, ...s }));
      };

      const stopsToCreate =
        count === 1
          ? pickDistinctStops([...COLD_ADDRESS_POOL, ...DRY_ADDRESS_POOL], 'COLD', 1)
          : [
              ...pickDistinctStops(COLD_ADDRESS_POOL, 'COLD', 4),
              ...pickDistinctStops(DRY_ADDRESS_POOL, 'DRY', 4),
            ];

      let coldIdx = 0;
      let dryIdx = 0;

      for (let i = 0; i < stopsToCreate.length; i++) {
        const stop = stopsToCreate[i];
        const custName = randomCustomerName();
        const custPhone = randomPhone();
        const prod =
          stop.fleet === 'COLD' && shuffledColdItems.length > 0
            ? shuffledColdItems[coldIdx++ % shuffledColdItems.length]
            : stop.fleet === 'DRY' && shuffledDryItems.length > 0
            ? shuffledDryItems[dryIdx++ % shuffledDryItems.length]
            : allInStock[i % allInStock.length];
        const qty = prod.avail >= 2 && Math.random() > 0.65 ? 2 : 1;
        const totalAmount = qty * prod.price;
        const isCod = Math.random() > 0.35;

        const createRes = await fetch(`${getApiHost(3004)}/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            customerName: custName,
            customerPhone: custPhone,
            customerAddress: stop.address,
            deliveryMethod: 'delivery',
            shippingLat: stop.lat,
            shippingLng: stop.lng,
            assignedWarehouseCode: warehouseCode,
            totalAmount,
            paymentStatus: isCod ? 'UNPAID' : 'PAID',
            paymentMethod: isCod ? 'cod' : 'vnpay',
            notes: '',
            idempotencyKey: `demo-vrp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
            items: [
              {
                productId: prod.productId,
                sku: prod.sku,
                productName: prod.name,
                unit: prod.unit,
                quantity: qty,
                price: prod.price,
              },
            ],
          }),
        });
        const created = await createRes.json();
        if (!createRes.ok || !created?.id) throw new Error(created?.message || 'Tạo đơn E-Commerce thất bại');

        const ecomCode = `ECOMM-${created.id.slice(0, 8).toUpperCase()}`;

        // Chờ ngắn để order-service đồng bộ lệnh xuất kho sang outbound-service (:3007)
        let obOrder: any = null;
        for (let attempt = 0; attempt < 5; attempt++) {
          const checkRes = await fetch(`${getApiHost(3007)}/outbound-orders/${encodeURIComponent(ecomCode)}`);
          if (checkRes.ok) {
            obOrder = await checkRes.json().catch(() => null);
            if (obOrder?.id) break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        if (!obOrder?.id) {
          throw new Error(`Không tìm thấy phiếu xuất kho ${ecomCode} sau khi tạo đơn E-Commerce`);
        }

        // 1. PENDING -> PICKING
        if (obOrder.status === 'PENDING') {
          const pickRes = await fetch(`${getApiHost(3007)}/outbound-orders/${obOrder.id}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ status: 'PICKING' }),
          });
          if (!pickRes.ok) throw new Error('Không chuyển được sang PICKING');
        }

        // 2. Mark all items picked & transition PICKING -> PACKING / PACKED
        let confirmPickRes = await fetch(`${getApiHost(3007)}/outbound-orders/${obOrder.id}/confirm-picking`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        });
        if (confirmPickRes.status === 503 || confirmPickRes.status === 429) {
          await new Promise((r) => setTimeout(r, 600));
          confirmPickRes = await fetch(`${getApiHost(3007)}/outbound-orders/${obOrder.id}/confirm-picking`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
        }
        if (!confirmPickRes.ok) {
          const err = await confirmPickRes.json().catch(() => ({}));
          throw new Error(err?.message || `Không xác nhận soạn xong được (HTTP ${confirmPickRes.status})`);
        }
        const confirmedOrder = await confirmPickRes.json().catch(() => null);

        // 3. Ensure PACKED if confirm-picking stopped at PACKING
        if (confirmedOrder?.status !== 'PACKED') {
          const packedRes = await fetch(`${getApiHost(3007)}/outbound-orders/${obOrder.id}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ status: 'PACKED' }),
          });
          if (!packedRes.ok) {
            const err = await packedRes.json().catch(() => ({}));
            throw new Error(err?.message || 'Không chuyển được sang PACKED');
          }
        }

        appendLog(true, `Đã tạo đơn ECOM PACKED ${ecomCode} · ${custName} (${custPhone}) · ${stop.address} [${prod.sku} × ${qty} · ${isCod ? `COD ${totalAmount.toLocaleString('vi-VN')} ₫` : 'Đã TT Online'}]`);
      }
    } catch (err: any) {
      appendLog(false, err?.message || 'Lỗi tạo đơn PACKED');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '960px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: '#0f172a' }}>
            Demo Control Center
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: '#64748b' }}>
            Trang điều khiển ẩn (`/demo-control`) tự động lọc đúng tồn khả dụng đạt chuẩn FEFO (loại bỏ cận hạn, rủi ro, cảnh báo nhiệt).
          </p>
        </div>

        <select
          value={warehouseCode}
          onChange={(e) => setWarehouseCode(e.target.value)}
          style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontWeight: 700 }}
        >
          <option value="WH-006">Kho Gò Vấp (WH-006)</option>
          <option value="WH-001">Kho Quận 12 (WH-001)</option>
          <option value="WH-002">Kho Thủ Đức (WH-002)</option>
          <option value="WH-005">Kho Bình Thạnh (WH-005)</option>
        </select>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '14px' }}>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Boxes size={18} color="#2563eb" /> Demo Soạn hàng (Staff App)
          </div>
          <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b', lineHeight: 1.45 }}>
            Tạo 1 đơn ở trạng thái <b>PENDING</b> để test duyệt tiếp nhận, Pick-to-Light và quét lấy hàng trên Staff App.
          </p>
          <button
            type="button"
            disabled={!!busy}
            onClick={handleCreatePendingSample}
            style={{ marginTop: 'auto', padding: '10px 14px', borderRadius: '8px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
          >
            <Plus size={16} /> {busy === 'PENDING' ? 'Đang tạo...' : 'Tạo 1 đơn Chờ tiếp nhận'}
          </button>
        </div>

        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <PackageCheck size={18} color="#0f766e" /> Demo Điều phối 1 đơn (PACKED)
          </div>
          <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b', lineHeight: 1.45 }}>
            Tạo thẳng 1 đơn <b>Đã đóng gói</b> (kèm GPS &amp; COD) để test ngay nút <b>Bàn giao &amp; Phân tuyến VRP</b>.
          </p>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => handleCreatePackedBatch(1)}
            style={{ marginTop: 'auto', padding: '10px 14px', borderRadius: '8px', border: 'none', background: '#0f766e', color: '#fff', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
          >
            <Plus size={16} /> {busy === 'PACKED_1' ? 'Đang tạo...' : 'Tạo 1 đơn Đã đóng gói'}
          </button>
        </div>

        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Truck size={18} color="#059669" /> Demo Đợt VRP (8 đơn: 4 Lạnh + 4 Khô)
          </div>
          <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b', lineHeight: 1.45 }}>
            Tạo 8 đơn <b>PACKED</b> quanh Gò Vấp &amp; các quận giáp ranh (Bình Thạnh, Q.12, Phú Nhuận, Tân Bình) để biểu diễn <b>Clarke-Wright Savings</b> và <b>tách đội xe lạnh/thường</b>.
          </p>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => handleCreatePackedBatch(8)}
            style={{ marginTop: 'auto', padding: '10px 14px', borderRadius: '8px', border: 'none', background: '#059669', color: '#fff', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
          >
            <Plus size={16} /> {busy === 'PACKED_8' ? 'Đang tạo 8 đơn...' : 'Tạo 8 đơn VRP (4 Lạnh + 4 Khô)'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <Link to="/outbound" className="btn btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}>
          Mở Xuất kho <ExternalLink size={14} />
        </Link>
        <Link to="/dispatch" className="btn btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}>
          Mở Điều phối giao hàng <ExternalLink size={14} />
        </Link>
        <Link to="/cod-reconciliation" className="btn btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}>
          Mở Đối soát COD <ExternalLink size={14} />
        </Link>
      </div>

      {logs.length > 0 && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px' }}>
          <div style={{ fontWeight: 700, fontSize: '0.85rem', color: '#334155', marginBottom: '8px' }}>Nhật ký thao tác:</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {logs.map((l, idx) => (
              <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: l.ok ? '#166534' : '#b91c1c' }}>
                {l.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                <span style={{ color: '#64748b', fontFamily: 'monospace' }}>[{l.time}]</span>
                <span>{l.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
