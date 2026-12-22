import { PickingItem } from '@/types';

import { getBackendHost, getServiceBaseUrl } from './networkConfig';

export const API_URLS = {
  get ORDER() { return getServiceBaseUrl(3004); },
  get OUTBOUND() { return getServiceBaseUrl(3007); },
  get INVENTORY() { return getServiceBaseUrl(3011); },
  get PRODUCT() { return getServiceBaseUrl(3010); },
  get INBOUND() { return getServiceBaseUrl(3006); },
  get AUTH() { return getServiceBaseUrl(3012); },
  get IOT() { return getServiceBaseUrl(3002); },
};

let currentAuthToken: string | null = null;

export const setAuthToken = (token: string | null) => {
  currentAuthToken = token;
};

export const getAuthToken = () => currentAuthToken;

export interface ApiOutboundOrder {
  reservationId?:string;
  id: string;
  orderCode: string;
  destination: string;
  requesterName?: string;
  totalQuantity: number;
  status: 'PENDING' | 'PICKING' | 'PACKED' | 'CONFIRMED' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | string;
  notes?: string;
  createdAt: string;
  warehouseCode?: string;
  items?: Array<{
    id?: string;
    lotId?: string;
    lotCode?: string;
    slotId?: string;
    sku?: string;
    productName?: string;
    quantity: number;
    pickedQuantity?: number;
    unit?: string;
    location?: string;
    zone?: 'DRY' | 'COOL' | 'FROZEN';
    expiryDate?: string;
    barcode?: string;
    price?: number;
  }>;
}

export interface ApiLot {
  formattedLocation?: string;
  id: string;
  lotCode: string;
  productId: string;
  sku?: string;
  productName?: string;
  quantity: number;
  remainingQty?: number;
  reservedQty?: number;
  location?: string;
  zone?: string;
  expiryDate?: string;
  importDate?: string;
  warehouseCode?: string;
}

export interface ApiProduct {
  storageType?: string;
  storageCondition?: string;
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  imageUrl?: string;
  temperatureCondition?: string;
  barcode?: string;
}

// Fetch Outbound Orders
export const fetchOutboundOrders = async (warehouseCodeOrToken?: string | null, token?: string | null): Promise<ApiOutboundOrder[]> => {
  let url = `${API_URLS.OUTBOUND}/outbound-orders?limit=100`;
  try {
    let authToken = token || currentAuthToken;

    if (warehouseCodeOrToken) {
      if (warehouseCodeOrToken.startsWith('WH-') || warehouseCodeOrToken.length < 15) {
        url += `&warehouseCode=${encodeURIComponent(warehouseCodeOrToken)}`;
      } else {
        authToken = warehouseCodeOrToken;
      }
    }

    const res = await fetch(url, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    console.log('[API SUCCESS] fetchOutboundOrders URL:', url, 'Status:', res.status);
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : data.data || [];
  } catch (err) {
    throw err;
  }
};

// Fetch Inventory Lots
export const fetchInventoryLots = async (
  options?: string | { warehouseCode?: string; zone?: string; search?: string; limit?: number },
  token?: string | null
): Promise<ApiLot[]> => {
  try {
    let url = `${API_URLS.INVENTORY}/inventory/lots?limit=10000`;
    if (typeof options === 'string') {
      if (options && options !== 'ALL') url += `&warehouseCode=${encodeURIComponent(options)}`;
    } else if (options) {
      if (options.limit) url = `${API_URLS.INVENTORY}/inventory/lots?limit=${options.limit}`;
      if (options.warehouseCode && options.warehouseCode !== 'ALL') url += `&warehouseCode=${encodeURIComponent(options.warehouseCode)}`;
      if (options.zone && options.zone !== 'ALL') url += `&zone=${encodeURIComponent(options.zone)}`;
      if (options.search) url += `&search=${encodeURIComponent(options.search)}`;
    }
    const res = await fetch(url, {
      headers: (token || currentAuthToken) ? { Authorization: `Bearer ${token || currentAuthToken}` } : {},
    });
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : data.data || [];
  } catch (err) {
    console.warn('Using local fallback for lots:', err);
    return [];
  }
};

// Fetch Products
export const fetchProducts = async (token?: string | null): Promise<ApiProduct[]> => {
  try {
    const res = await fetch(`${API_URLS.PRODUCT}/products?limit=10000`, {
      headers: (token || currentAuthToken) ? { Authorization: `Bearer ${token || currentAuthToken}` } : {},
    });
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.items)) return data.items;
    if (Array.isArray(data.data)) return data.data;
    return [];
  } catch (err) {
    console.warn('Using local fallback for products:', err);
    return [];
  }
};

// Confirm Outbound Order (Deducts stock in DB & deletes 0-qty lots)
export const confirmOutboundOrder = async (orderId: string, token?: string | null) => {
  const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/${orderId}/confirm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token || currentAuthToken ? { Authorization: `Bearer ${token || currentAuthToken}` } : {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'Không thể xác nhận xuất kho');
  }
  return res.json();
};

// Update Outbound Order Status
export const updateOutboundStatus = async (orderId: string, status: string, token?: string | null) => {
  const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/${orderId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(token || currentAuthToken ? { Authorization: `Bearer ${token || currentAuthToken}` } : {}),
    },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'Không thể cập nhật trạng thái');
  }
  return res.json();
};

// Update Outbound Order Picked Items Progress
export const updatePickedItemsApi = async (
  orderId: string,
  items: Array<{ id: string; pickedQuantity: number; status?: string; lotCode?: string; sku?: string }>,
  token?: string | null
) => {
  try {
    const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token || currentAuthToken ? { Authorization: `Bearer ${token || currentAuthToken}` } : {}),
      },
      body: JSON.stringify({ items, status: 'PICKING' }),
    });
    if (res.ok) return await res.json();
    throw new Error((await res.json().catch(() => ({}))).message || 'Không thể lưu số lượng lấy.');
  } catch (e) {
    console.warn('updatePickedItemsApi error:', e);
    throw e;
  }
};

// Fetch picking tasks mapped from live Outbound Service & Inventory Lots
export const fetchPickingTasksApi = async (warehouseCode?: string): Promise<PickingItem[]> => {
  try {
    const [orders, lots, products] = await Promise.all([
      fetchOutboundOrders(warehouseCode),
      fetchInventoryLots(warehouseCode),
      fetchProducts(),
    ]);

    const prodMap = new Map<string, any>();
    products.forEach((p: any) => {
      prodMap.set(p.sku, p);
      prodMap.set(p.id, p);
    });

    const lotMap = new Map<string, any>();
    lots.forEach((l: any) => {
      lotMap.set(l.lotCode, l);
      lotMap.set(l.id, l);
    });

    // Filter strictly PICKING orders (Chỉ hiển thị đơn đã được Quản lý kho duyệt Tiếp Nhận & Giao Kho)
    const pendingOrders = orders.filter(o => o.status === 'PICKING');

    const pickingItems: PickingItem[] = [];

    pendingOrders.forEach(order => {
      if (order.items && order.items.length > 0) {
        order.items.forEach((it, idx) => {
          const dbLot = it.lotCode ? lotMap.get(it.lotCode) : null;
          const dbProd = (it.sku ? prodMap.get(it.sku) : null) || (dbLot?.productId ? prodMap.get(dbLot.productId) : null);
          const z = (it.zone || dbLot?.zone || 'DRY').toUpperCase() as 'DRY' | 'COOL' | 'FROZEN';

          const exactQty = Number(
            (it as any).requestedQuantity !== undefined
              ? (it as any).requestedQuantity
              : it.quantity !== undefined
              ? it.quantity
              : order.totalQuantity !== undefined && order.items && order.items.length === 1
              ? order.totalQuantity
              : (dbLot?.remainingQty !== undefined ? dbLot.remainingQty : dbLot?.quantity || 1)
          );

          pickingItems.push({
            id: it.id || `pk-${order.id}-${idx + 1}`,
            orderId: order.id,
            orderCode: order.orderCode,
            sku: it.sku || dbLot?.sku || `EM-${idx + 100}`,
            productName: it.productName || dbProd?.name || 'Sản phẩm xuất kho',
            quantity: exactQty,
            pickedQuantity: it.pickedQuantity || 0,
            unit: it.unit || dbProd?.unit || 'Khay',
            lotCode: it.lotCode || dbLot?.lotCode || `LOT-${idx + 1}`,
            expiryDate: it.expiryDate || dbLot?.expiryDate || '15/09/2026',
            shelfLocation: it.slotId || it.location || dbLot?.location || `Kệ A${idx + 1}-01`,
            zone: z,
            barcode: it.barcode || dbProd?.barcode || `893456789${idx + 1000}`,
            status: (it.pickedQuantity && it.pickedQuantity >= it.quantity) ? 'PICKED' : 'PENDING',
            temperatureRequired: z === 'COOL' ? '0-4°C' : z === 'FROZEN' ? '-18°C' : '+25°C',
            imageUrl: dbProd?.imageUrl,
          });
        });
      }
    });

    return pickingItems;
  } catch (err) {
    console.warn('fetchPickingTasksApi error:', err);
    return [];
  }
};

export const confirmPickingApi = (id: string, token?: string | null) =>
  submitOutboundAction(id, 'confirm-picking', undefined, token);

async function submitOutboundAction(orderId: string, action: string, body?: object, token?: string | null) {
  const auth = token || currentAuthToken;
  const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/${encodeURIComponent(orderId)}/${action}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || result?.id !== orderId) throw new Error(result?.message || 'Máy chủ chưa xác nhận thao tác.');
  return result;
}

export const cancelOutboundOrderApi = (id: string, token?: string | null, returnedToShelf = false) =>
  submitOutboundAction(id, 'cancel', { returnedToShelf }, token);
export const confirmPutawayApi = (id: string, token?: string | null) =>
  submitOutboundAction(id, 'confirm-putaway', undefined, token);
export const shipOutboundOrder = (id: string) => submitOutboundAction(id, 'ship');

export const fetchPackingOrdersApi = async (warehouseCode?: string, token?: string | null) => {
  const orders = await fetchOutboundOrders(warehouseCode, token);
  return orders.filter(o => o.status === 'PACKING' || o.status === 'PACKED');
};

export const markOrderPackedApi = async (orderId: string, token?: string | null) => {
  return updateOutboundStatus(orderId, 'PACKED', token);
};

export const confirmPackingApi = async (orderId: string, performedBy?: string, token?: string | null) => {
  return confirmOutboundOrder(orderId, token);
};

export const fetchInboundOrdersApi = async (warehouseCode?: string, token?: string | null) => {
  let url = `${API_URLS.INBOUND}/inbound-orders?limit=100`;
  if (warehouseCode && warehouseCode !== 'ALL') url += '&warehouseCode=' + encodeURIComponent(warehouseCode);
  const res = await fetch(url, {
    headers: (token || currentAuthToken) ? { Authorization: `Bearer ${token || currentAuthToken}` } : {},
  });
  if (!res.ok) throw Error('Không tải được phiếu nhập. Kiểm tra kết nối và thử lại.');
  const data = await res.json();
  const orders = Array.isArray(data) ? data : data?.data;
  if (!Array.isArray(orders)) throw Error('Dữ liệu phiếu nhập không hợp lệ.');
  return orders;
};

export const updateInboundStatusApi = async (
  orderId: string,
  status: string,
  qualityCheckPassed?: boolean,
  token?: string | null,
  extraData?: Record<string, unknown>,
) => {
  const res = await fetch(`${API_URLS.INBOUND}/inbound-orders/${orderId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(token || currentAuthToken ? { Authorization: `Bearer ${token || currentAuthToken}` } : {}),
    },
    body: JSON.stringify({ ...extraData, status, qualityCheckPassed }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.id !== orderId) throw new Error(data?.message || 'Máy chủ chưa xác nhận phiếu nhập.');
  return data;
};

export const lookupStockApi = async (warehouseCode?: string, query?: string) => {
  const [lots, prods] = await Promise.all([fetchInventoryLots(undefined, warehouseCode), fetchProducts()]);
  return { lots, prods };
};

export const adjustStockAuditApi = async (lotId: string, qty: number, reason: string, performedBy?: string, token?: string) => {
  try {
    const res = await fetch(`${API_URLS.INVENTORY}/inventory/lots/${lotId}/adjust`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token || currentAuthToken ? { Authorization: `Bearer ${token || currentAuthToken}` } : {}),
      },
      body: JSON.stringify({
        actualQuantity: qty,
        reason: reason || 'Kiểm kê định kỳ nhân viên',
        performedBy: performedBy || 'Nhân viên kho',
      }),
    });
    if (res.ok) return await res.json();
    const errData = await res.json().catch(() => ({}));
    throw Error(errData.message || 'Không thể ghi kiểm kê.');
  } catch (error) {
    throw error instanceof Error ? error : Error('Không kết nối được kho.');
  }
};

export const fetchDailyMetricsApi = async () => {
  return {
    periodName: `Hôm nay (${new Date().toLocaleDateString('vi-VN')})`,
    pickedOrders: 18,
    targetOrders: 25,
    packingAccuracy: '99.4%',
    itemsPerHour: 142,
  };
};

export const fetchShiftMetricsApi = fetchDailyMetricsApi;

const getIotHeaders = () => {
  const token = currentAuthToken || (typeof window !== 'undefined' ? localStorage.getItem('sfwms_staff_token') : null);
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

// Chuẩn hóa và lọc nghiêm ngặt chỉ 3 kệ Demo IoT (A1, A2, A3)
export type DemoIotShelfCode = 'A1' | 'A2' | 'A3';

export const extractDemoIotShelf = (shelfLocation?: string | null): DemoIotShelfCode | null => {
  if (!shelfLocation) return null;
  const clean = shelfLocation.toUpperCase().trim();
  if (clean === 'A1' || clean === '1') return 'A1';
  if (clean === 'A2' || clean === '2') return 'A2';
  if (clean === 'A3' || clean === '3') return 'A3';

  const directA = clean.match(/(?:^|[^A-Z0-9])A([123])(?:$|[^0-9])/);
  if (directA) return `A${directA[1]}` as DemoIotShelfCode;

  const rackMatch = clean.match(/(?:RACK[-_ ]*COOL|COLD[-_ ]*SHELF|COOL|(?:KỆ|KE)[-_ ]*A)[-_ ]*0?([123])(?:$|[^0-9])/);
  if (rackMatch) return `A${rackMatch[1]}` as DemoIotShelfCode;

  return null;
};

// IoT Pick-to-Light: Phát lệnh tìm vị trí kệ hàng (Bật đèn LED & còi báo)
export const locateShelfIotApi = async (data: {
  warehouseCode?: string;
  shelfCode: string;
  slotCode?: string;
  productName?: string;
  qty?: number;
  step?: number;
  totalSteps?: number;
  orderId?: string;
}) => {
  try {
    // Try centralized IoT Gateway first
    const res = await fetch(`${API_URLS.IOT}/api/iot/shelf/locate`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('locateShelfIotApi gateway fallback to outbound:', e);
  }

  // Fallback to Outbound Service
  try {
    const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/iot/locate-shelf`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('locateShelfIotApi network error:', e);
  }
  return { success: false, message: 'Không gửi được lệnh định vị kệ.' };
};

// IoT Pick-to-Light: Bóp còi Smartkey tìm kệ (như Smartkey ô tô / xe máy)
export const chirpShelfIotApi = async (data: { warehouseCode?: string; shelfCode: string }) => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/shelf/chirp`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('chirpShelfIotApi fallback to outbound:', e);
  }

  try {
    const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/iot/chirp-shelf`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('chirpShelfIotApi network error:', e);
  }
  return { success: false, message: 'Không gửi được lệnh báo còi.' };
};

// IoT Pick-to-Light: Tắt đèn và còi kệ (Chuyển trạng thái ARRIVED)
export const stopShelfIotApi = async (data: { warehouseCode?: string; shelfCode: string }) => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/shelf/stop`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('stopShelfIotApi direct IoT network error, attempting outbound fallback:', e);
  }

  try {
    const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/iot/stop-shelf`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('stopShelfIotApi outbound fallback error:', e);
  }

  return { success: true };
};

// IoT Pick-to-Light: Quét xong sản phẩm -> Tự động hoàn thành và tắt đèn kệ
export const completeShelfIotApi = async (data: { warehouseCode?: string; shelfCode: string; orderId?: string }) => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/shelf/complete`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('completeShelfIotApi fallback to outbound:', e);
  }

  try {
    const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/iot/complete-shelf`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('completeShelfIotApi network error:', e);
  }
  return { success: true };
};

// IoT Pick-to-Light: Reset cả 3 kệ hàng về trạng thái IDLE
export const resetAllShelvesIotApi = async () => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/shelf/reset`, {
      method: 'POST',
      headers: getIotHeaders(),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('resetAllShelvesIotApi network error:', e);
  }
  return { success: false };
};

// IoT: Lấy trạng thái 3 kệ hàng và kết nối ESP32
export const getIotShelvesStatusApi = async () => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/shelf/status`, {
      headers: getIotHeaders(),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('getIotShelvesStatusApi network error:', e);
  }
  return null;
};

// IoT: Lấy nhật ký sự kiện phần cứng gần đây
export const getIotLogsApi = async (limit = 30) => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/shelf/logs?limit=${limit}`, {
      headers: getIotHeaders(),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('getIotLogsApi network error:', e);
  }
  return [];
};

// IoT Climate: Lấy trạng thái nhiệt độ, độ ẩm và cảnh báo an toàn
export const getIotClimateStatusApi = async () => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/climate/status`, {
      headers: getIotHeaders(),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('getIotClimateStatusApi network error:', e);
  }
  return null;
};

// IoT Climate: Giả lập nhiệt độ / độ ẩm
export const simulateIotClimateApi = async (data: { temperature: number; humidity: number; enabled: boolean }) => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/climate/simulate`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify(data),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('simulateIotClimateApi network error:', e);
  }
  return null;
};

// IoT Climate: Thử nghiệm kích hoạt báo động khẩn cấp đồng loạt 3 kệ
export const testIotAlarmApi = async () => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/climate/alarm/test`, {
      method: 'POST',
      headers: getIotHeaders(),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('testIotAlarmApi network error:', e);
  }
  return null;
};

// IoT Climate: Tạm tắt còi báo động (60 giây)
export const silenceIotAlarmApi = async (durationSeconds = 60) => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/climate/alarm/silence`, {
      method: 'POST',
      headers: getIotHeaders(),
      body: JSON.stringify({ durationSeconds }),
    });
    if (res.ok) return await res.json();
  } catch (e) {
    console.warn('silenceIotAlarmApi network error:', e);
  }
  return null;
};

// IoT Climate: Khôi phục an toàn (Clear Alarm - Kiểm tra cả Nhiệt độ và Độ ẩm)
export const clearIotAlarmApi = async () => {
  try {
    const res = await fetch(`${API_URLS.IOT}/api/iot/climate/alarm/clear`, {
      method: 'POST',
      headers: getIotHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return { success: true, data };
    } else {
      return { success: false, message: data.message || 'Không thể gỡ cảnh báo! Điều kiện chưa an toàn.' };
    }
  } catch (e: any) {
    console.warn('clearIotAlarmApi network error:', e);
    return { success: false, message: 'Lỗi mạng khi gọi gỡ cảnh báo.' };
  }
};

// ── eSMS OTP AUTHENTICATION APIs ──
export const sendOtpApi = async (phone: string, actionType: 'REGISTER' | 'RESET_PASSWORD' | 'LOGIN_OTP' = 'RESET_PASSWORD') => {
  const res = await fetch(`${API_URLS.AUTH}/auth/otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, actionType }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Lỗi khi gửi mã xác thực SMS!');
  }
  return data;
};

export const verifyOtpApi = async (phone: string, otpCode: string, actionType?: string) => {
  const res = await fetch(`${API_URLS.AUTH}/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otpCode, actionType }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Mã xác thực không hợp lệ!');
  }
  return data;
};

export const forgotPasswordConfirmApi = async (phone: string, otpCode: string, newPassword: string) => {
  const res = await fetch(`${API_URLS.AUTH}/auth/forgot-password/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otpCode, newPassword }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Lỗi khi đặt lại mật khẩu!');
  }
  return data;
};

export const changePasswordApi = async (oldPassword: string, newPassword: string, token?: string) => {
  const res = await fetch(`${API_URLS.AUTH}/auth/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token || currentAuthToken}`,
    },
    body: JSON.stringify({ oldPassword, newPassword }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || 'Lỗi khi đổi mật khẩu!');
  }
  return data;
};

export interface SubstitutionSuggestion {
  type: 'SAME_SKU_LOT' | 'EQUIVALENT_SKU';
  sku: string;
  productName: string;
  category?: string;
  unit: string;
  price: number;
  priceDiff: number;
  lotId: string;
  lotCode: string;
  slotId: string;
  zone: string;
  expiryDate: string;
  availableQty: number;
  score: number;
}

export interface SubstitutionSuggestResponse {
  sourceSku: string;
  sourceName: string;
  sourcePrice: number;
  sourceUnit: string;
  category?: string;
  alternativeLots: SubstitutionSuggestion[];
  alternativeSkus: SubstitutionSuggestion[];
}

export const suggestSubstitutionsApi = async (params: {
  sku: string;
  warehouseCode?: string;
  quantity?: number;
  excludeLotCode?: string;
}): Promise<SubstitutionSuggestResponse> => {
  const res = await fetch(`${API_URLS.INVENTORY}/inventory/substitutions/suggest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(currentAuthToken ? { Authorization: `Bearer ${currentAuthToken}` } : {}),
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Không tải được gợi ý thay thế.');
  return data;
};

export const substituteOutboundItemApi = async (
  orderId: string,
  body: {
    itemId: string;
    replacementSku: string;
    replacementName?: string;
    replacementUnit?: string;
    replacementPriceDiff?: number;
    preferredLotId?: string;
    reason?: string;
    action?: 'REQUEST' | 'APPROVE' | 'REJECT';
  },
) => {
  const res = await fetch(`${API_URLS.OUTBOUND}/outbound-orders/${orderId}/substitute`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(currentAuthToken ? { Authorization: `Bearer ${currentAuthToken}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Không thực hiện được thay thế.');
  return data;
};


