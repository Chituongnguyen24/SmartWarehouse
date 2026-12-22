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

// Kho địa chỉ thật đa dạng tại Gò Vấp & khu vực giáp ranh (Bình Thạnh, Phú Nhuận, Tân Bình)
// Mỗi tuyến đường là một điểm giao riêng biệt để hạn chế tối đa trùng điểm giao khi tạo 8 đơn VRP
const COLD_ADDRESS_POOL = [
  // Trục chính & thương mại Gò Vấp
  { street: 'Quang Trung', address: '18 Quang Trung, Phường 10, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8271, lng: 106.6785 },
  { street: 'Dương Quảng Hàm', address: '112 Dương Quảng Hàm, Phường 5, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8312, lng: 106.6889 },
  { street: 'Phan Văn Trị', address: '366 Phan Văn Trị, Phường 5, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8256, lng: 106.6884 },
  { street: 'Nguyễn Văn Lượng', address: '242 Nguyễn Văn Lượng, Phường 17, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8364, lng: 106.6761 },
  { street: 'Thống Nhất', address: '215 Thống Nhất, Phường 11, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8442, lng: 106.6665 },
  { street: 'Nguyễn Oanh', address: '180 Nguyễn Oanh, Phường 17, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8385, lng: 106.6769 },
  { street: 'Lê Đức Thọ', address: '350 Lê Đức Thọ, Phường 16, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8482, lng: 106.6705 },
  // Đường dân cư & nhánh Gò Vấp
  { street: 'Nguyễn Thái Sơn', address: '145 Nguyễn Thái Sơn, Phường 4, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8214, lng: 106.6852 },
  { street: 'Nguyễn Văn Bảo', address: '52 Nguyễn Văn Bảo, Phường 4, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8225, lng: 106.6873 },
  { street: 'Nguyễn Văn Nghi', address: '128 Nguyễn Văn Nghi, Phường 7, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8264, lng: 106.6816 },
  { street: 'Lê Lợi', address: '64 Lê Lợi, Phường 4, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8238, lng: 106.6845 },
  { street: 'Lê Lai', address: '89 Lê Lai, Phường 3, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8207, lng: 106.6821 },
  { street: 'Phạm Ngũ Lão', address: '104 Phạm Ngũ Lão, Phường 4, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8246, lng: 106.6808 },
  { street: 'Lê Hoàng Phái', address: '42 Lê Hoàng Phái, Phường 17, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8412, lng: 106.6788 },
  { street: 'An Nhơn', address: '75 An Nhơn, Phường 17, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8435, lng: 106.6812 },
  { street: 'Trần Thị Nghĩ', address: '28 Trần Thị Nghĩ, Phường 7, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8278, lng: 106.6839 },
  { street: 'Hạnh Thông', address: '36 Hạnh Thông, Phường 3, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8219, lng: 106.6798 },
  { street: 'Huỳnh Khương An', address: '48 Huỳnh Khương An, Phường 5, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8262, lng: 106.6897 },
  // Đường số Gò Vấp
  { street: 'Đường số 1', address: '24 Đường số 1, Phường 7, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8294, lng: 106.6824 },
  { street: 'Đường số 4', address: '19 Đường số 4, Phường 16, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8461, lng: 106.6678 },
  { street: 'Đường số 7', address: '33 Đường số 7, Phường 7, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8305, lng: 106.6811 },
  { street: 'Đường số 20', address: '58 Đường số 20, Phường 5, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8336, lng: 106.6914 },
  { street: 'Đường số 30', address: '41 Đường số 30, Phường 6, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8469, lng: 106.6825 },
  // Giáp Bình Thạnh & Phú Nhuận / Tân Bình
  { street: 'Phạm Văn Đồng', address: '310 Phạm Văn Đồng, Phường 1, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8189, lng: 106.6918 },
  { street: 'Lê Quang Định', address: '120 Lê Quang Định, Phường 14, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8087, lng: 106.6924 },
  { street: 'Nơ Trang Long', address: '234 Nơ Trang Long, Phường 12, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8165, lng: 106.6978 },
  { street: 'Nguyễn Xí', address: '95 Nguyễn Xí, Phường 26, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8145, lng: 106.7072 },
  { street: 'Bạch Đằng', address: '156 Bạch Đằng, Phường 24, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8032, lng: 106.7035 },
  { street: 'Nguyên Hồng', address: '68 Nguyên Hồng, Phường 1, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8172, lng: 106.6892 },
  { street: 'Thích Bửu Đăng', address: '44 Thích Bửu Đăng, Phường 1, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8161, lng: 106.6869 },
];

const DRY_ADDRESS_POOL = [
  // Đường dân cư & nhánh Gò Vấp
  { street: 'Lê Văn Thọ', address: '67 Lê Văn Thọ, Phường 9, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8465, lng: 106.6521 },
  { street: 'Phạm Văn Chiêu', address: '310 Phạm Văn Chiêu, Phường 9, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8492, lng: 106.6543 },
  { street: 'Cây Trâm', address: '132 Cây Trâm, Phường 9, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8438, lng: 106.6572 },
  { street: 'Nguyễn Văn Khối', address: '88 Nguyễn Văn Khối, Phường 11, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8432, lng: 106.6567 },
  { street: 'Phan Huy Ích', address: '148 Phan Huy Ích, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8315, lng: 106.6345 },
  { street: 'Bùi Quang Là', address: '76 Bùi Quang Là, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8369, lng: 106.6388 },
  { street: 'Nguyễn Tư Giản', address: '25 Nguyễn Tư Giản, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8404, lng: 106.6442 },
  { street: 'Phạm Văn Bạch', address: '115 Phạm Văn Bạch, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8274, lng: 106.6426 },
  { street: 'Tân Sơn', address: '204 Tân Sơn, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8295, lng: 106.6472 },
  { street: 'Nguyễn Duy Cung', address: '54 Nguyễn Duy Cung, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8388, lng: 106.6458 },
  { street: 'Huỳnh Văn Nghệ', address: '62 Huỳnh Văn Nghệ, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8334, lng: 106.6367 },
  { street: 'Tô Ngọc Vân', address: '91 Tô Ngọc Vân, Phường 15, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8548, lng: 106.6728 },
  { street: 'Phạm Huy Thông', address: '38 Phạm Huy Thông, Phường 17, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8452, lng: 106.6774 },
  { street: 'Nguyễn Văn Công', address: '175 Nguyễn Văn Công, Phường 3, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8186, lng: 106.6754 },
  { street: 'Nguyễn Văn Dung', address: '49 Nguyễn Văn Dung, Phường 6, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8489, lng: 106.6801 },
  { street: 'Nguyễn Huy Điển', address: '27 Nguyễn Huy Điển, Phường 7, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8318, lng: 106.6795 },
  { street: 'Thông Tây Hội', address: '84 Thông Tây Hội, Phường 10, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8352, lng: 106.6661 },
  { street: 'An Hội', address: '46 An Hội, Phường 13, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8512, lng: 106.6624 },
  { street: 'Đỗ Thúc Tịnh', address: '59 Đỗ Thúc Tịnh, Phường 12, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8371, lng: 106.6498 },
  { street: 'Lê Thị Hồng', address: '72 Lê Thị Hồng, Phường 17, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8361, lng: 106.6804 },
  { street: 'Trần Bá Giao', address: '88 Trần Bá Giao, Phường 5, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8322, lng: 106.6932 },
  { street: 'Lương Ngọc Quyến', address: '63 Lương Ngọc Quyến, Phường 5, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8241, lng: 106.6928 },
  // Đường số Gò Vấp
  { street: 'Đường số 8', address: '44 Đường số 8, Phường 11, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8396, lng: 106.6628 },
  { street: 'Đường số 9', address: '51 Đường số 9, Phường 9, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8449, lng: 106.6548 },
  { street: 'Đường số 11', address: '65 Đường số 11, Phường 11, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8378, lng: 106.6609 },
  { street: 'Đường số 14', address: '37 Đường số 14, Phường 8, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8415, lng: 106.6502 },
  { street: 'Đường số 19', address: '29 Đường số 19, Phường 8, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8428, lng: 106.6517 },
  { street: 'Đường số 21', address: '74 Đường số 21, Phường 8, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8439, lng: 106.6486 },
  { street: 'Đường số 51', address: '82 Đường số 51, Phường 14, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8487, lng: 106.6475 },
  { street: 'Đường số 59', address: '96 Đường số 59, Phường 14, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8524, lng: 106.6461 },
  // Giáp Tân Bình / Phú Nhuận
  { street: 'Nguyễn Kiệm', address: '320 Nguyễn Kiệm, Phường 4, Phú Nhuận, Thành phố Hồ Chí Minh', lat: 10.8091, lng: 106.6782 },
  { street: 'Hoàng Minh Giám', address: '78 Hoàng Minh Giám, Phường 9, Phú Nhuận, Thành phố Hồ Chí Minh', lat: 10.8118, lng: 106.6746 },
  { street: 'Hoàng Hoa Thám', address: '112 Hoàng Hoa Thám, Phường 7, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8084, lng: 106.6881 },
  { street: 'Phùng Văn Cung', address: '94 Phùng Văn Cung, Phường 2, Phú Nhuận, Thành phố Hồ Chí Minh', lat: 10.8009, lng: 106.6844 },
  { street: 'Thiên Hộ Dương', address: '35 Thiên Hộ Dương, Phường 1, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8153, lng: 106.6857 },
  { street: 'Nguyễn Thượng Hiền', address: '142 Nguyễn Thượng Hiền, Phường 1, Gò Vấp, Thành phố Hồ Chí Minh', lat: 10.8169, lng: 106.6836 },
  { street: 'Trần Bình Trọng', address: '86 Trần Bình Trọng, Phường 5, Bình Thạnh, Thành phố Hồ Chí Minh', lat: 10.8126, lng: 106.6904 },
];

const shuffleArray = <T,>(arr: T[]): T[] => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

const safeParseJson = async (res: Response): Promise<any> => {
  const text = await res.text().catch(() => '');
  if (!text) return null;
  const trimmed = text.trim();
  if (trimmed.startsWith('<')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
};

const fetchWithRetry = async (url: string, init?: RequestInit, retries = 2): Promise<Response> => {
  let lastRes: Response | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, init);
    lastRes = res;
    if (res.status !== 502 && res.status !== 503 && res.status !== 504 && res.status !== 429) {
      return res;
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  return lastRes!;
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
      // Ghi nhận thêm tên đường đang có đơn chưa hoàn tất để hạn chế trùng điểm giao / tuyến đường
      const activeDestStrings = existingObList
        .filter((o: any) => !['CANCELLED', 'DELIVERED', 'COMPLETED', 'FAILED_DELIVERY'].includes(String(o.status || '').toUpperCase()))
        .map((o: any) => String(o.destination || '').trim().toLowerCase())
        .filter(Boolean);
      const usedStreets = new Set<string>();
      [...COLD_ADDRESS_POOL, ...DRY_ADDRESS_POOL].forEach((stop) => {
        const streetLower = stop.street.toLowerCase();
        if (activeDestStrings.some((dest: string) => dest.includes(streetLower))) {
          usedStreets.add(streetLower);
        }
      });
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
        // Ưu tiên tuyệt đối: chưa trùng địa chỉ và chưa trùng tuyến đường đang giao/chờ giao
        const tier1 = shuffleArray(
          pool.filter((s) => !usedAddresses.has(s.address.toLowerCase()) && !usedStreets.has(s.street.toLowerCase())),
        );
        // Cấp 2: chưa trùng tuyến đường trong batch hiện tại (có thể đã từng giao trong ngày)
        const tier2 = shuffleArray(
          pool.filter((s) => usedAddresses.has(s.address.toLowerCase()) && !usedStreets.has(s.street.toLowerCase())),
        );
        // Cấp 3: fallback nếu toàn bộ tuyến đường trong pool đều đang active
        const tier3 = shuffleArray(
          pool.filter((s) => usedStreets.has(s.street.toLowerCase())),
        );
        const picked = [...tier1, ...tier2, ...tier3].slice(0, n);
        picked.forEach((s) => {
          usedAddresses.add(s.address.toLowerCase());
          usedStreets.add(s.street.toLowerCase());
        });
        return picked.map((s) => ({ fleet, ...s }));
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
        if (i > 0) {
          await new Promise((r) => setTimeout(r, 250));
        }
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

        const createRes = await fetchWithRetry(`${getApiHost(3004)}/orders`, {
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
        const created = await safeParseJson(createRes);
        if (!createRes.ok || !created?.id) throw new Error(created?.message || `Tạo đơn E-Commerce thất bại (HTTP ${createRes.status})`);

        const ecomCode = `ECOMM-${created.id.slice(0, 8).toUpperCase()}`;

        // Chờ ngắn để order-service đồng bộ lệnh xuất kho sang outbound-service (:3007)
        let obOrder: any = null;
        for (let attempt = 0; attempt < 6; attempt++) {
          const checkRes = await fetch(`${getApiHost(3007)}/outbound-orders/${encodeURIComponent(ecomCode)}`);
          if (checkRes.ok) {
            obOrder = await safeParseJson(checkRes);
            if (obOrder?.id) break;
          }
          await new Promise((r) => setTimeout(r, 300));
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
        const confirmPickRes = await fetchWithRetry(`${getApiHost(3007)}/outbound-orders/${obOrder.id}/confirm-picking`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        });
        const confirmedOrder = await safeParseJson(confirmPickRes);
        if (!confirmPickRes.ok) {
          throw new Error(confirmedOrder?.message || `Không xác nhận soạn xong được (HTTP ${confirmPickRes.status})`);
        }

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
            Tạo 8 đơn <b>PACKED</b> phân bổ trên các tuyến đường Gò Vấp &amp; giáp ranh (Bình Thạnh, Phú Nhuận, Tân Bình) — hạn chế trùng điểm giao — để biểu diễn <b>Clarke-Wright Savings</b> và <b>tách đội xe lạnh/thường</b>.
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
