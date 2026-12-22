import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import * as Location from 'expo-location';
import { DeliveryTask, DriverProfile, TaskStatus } from '@/types/driver';
import { driverApi, API_CONFIG, TelemetryPayload, DRIVER_SESSION_KEY, setAuthToken } from '@/shared';
import { storageHelper } from '@/shared';
import { io } from 'socket.io-client';
import { resolveProductUnit, calculatePackingBoxes } from '@/shared';

export type TripStatus = 'WAITING_ACCEPT' | 'IN_TRANSIT' | 'RETURNING_TO_HUB';

export interface DriverLiveLocation {
  lat: number;
  lng: number;
  speedKmh: number;
  updatedAt: number;
}

interface DriverTaskContextType {
  driverProfile: DriverProfile;
  isAuthenticated: boolean;
  isSessionChecking: boolean;
  login: (phoneOrCode: string, password?: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  toggleOnline: () => void;
  updateContainerTemp: (temp: number) => void;
  tasks: DeliveryTask[];
  activeTask: DeliveryTask | null;
  setActiveTask: (task: DeliveryTask | null) => void;
  startDelivery: (taskId: string) => Promise<void>;
  completeDelivery: (taskId: string, proofImageUri?: string) => Promise<void>;
  completeBatchDelivery: (taskIds: string[], proofImageUri?: string) => Promise<void>;
  reportDeliveryFailure: (taskId: string, reason: string, photoUrl?: string) => Promise<void>;
  assignedTasks: DeliveryTask[];
  inTransitTasks: DeliveryTask[];
  deliveredTasks: DeliveryTask[];
  failedTasks: DeliveryTask[];
  refreshTasks: () => Promise<void>;

  // ── Live GPS from Driver's Device ──
  currentDriverLocation: DriverLiveLocation;

  // ── Closed-Loop Batch Wave Lifecycle ──
  currentTripNumber: number;
  tripStatus: TripStatus;
  isLoadedOnVehicle: boolean;
  confirmLoadOntoVehicle: () => void;
  startBatchDelivery: () => Promise<void>;
  acceptBatchTrip: () => void;
  arrivedAtHubAndStartNextBatch: () => void;
  nextWaveTasks: DeliveryTask[];
  nextBatchQueueCount: number;
  totalCodCollectedCurrentTrip: number;
  totalCurrentTripWeightKg: number;
}

export const DEFAULT_PROFILE: DriverProfile = {
  id: '',
  name: 'Tài xế giao nhận',
  phone: '',
  licensePlate: '',
  vehicleType: 'Xe Giao Hàng',
  warehouseCode: 'WH-006',
  warehouseName: 'Tổng Kho Gò Vấp (350 Quang Trung)',
  isOnline: false,
  currentTemp: 3.2,
  targetTempMin: 0.0,
  targetTempMax: 4.0,
  rating: 5.0,
  completedTasksToday: 0,
  totalEarningsToday: 0,
};

const DriverTaskContext = createContext<DriverTaskContextType | undefined>(undefined);

export function calculateLiveDistance(
  driverLat: number,
  driverLng: number,
  targetLat: number,
  targetLng: number
): { distanceKm: number; estimatedTimeMinutes: number } {
  if (!driverLat || !driverLng || !targetLat || !targetLng) {
    return { distanceKm: 2.1, estimatedTimeMinutes: 10 };
  }

  const R = 6371; // Bán kính trái đất (km)
  const dLat = ((targetLat - driverLat) * Math.PI) / 180;
  const dLng = ((targetLng - driverLng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((driverLat * Math.PI) / 180) *
      Math.cos((targetLat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const straightKm = R * c;

  // Hệ số đường bộ mạng lưới giao thông đô thị TP.HCM (~1.35x)
  const roadKm = Number((straightKm * 1.35).toFixed(1));
  const finalKm = Math.max(0.2, roadKm);
  // Vận tốc trung bình trong nội thành ~25km/h + 3 phút thời gian đỗ xe/bàn giao
  const estMinutes = Math.max(2, Math.round((finalKm / 25) * 60 + 3));

  return { distanceKm: finalKm, estimatedTimeMinutes: estMinutes };
}

// Giới hạn thời gian sống của phiên đăng nhập tài xế: 7 ngày (1 tuần)
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const syncedInTransitSet = new Set<string>();
const syncedDeliveredSet = new Set<string>();
const acknowledgedTripSet = new Set<string>();

const normalizeDriverVehicle = (raw?: string): string => {
  const clean = String(raw || 'Xe Máy Thường').replace(/\s*\([^)]*\)/g, '').trim();
  if (/xe tải|truck|bán tải|van/i.test(clean)) return clean;
  if (/lạnh|mát|đông/i.test(clean)) return 'Xe Máy Lạnh';
  return 'Xe Máy Thường';
};

const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.35;
};

// Tự động chạy lại thuật toán tìm đường ngắn nhất (Held-Karp DP / 2-opt) cho các đơn chưa giao
const reoptimizeTasksOrder = (
  list: DeliveryTask[],
  origin: { lat: number; lng: number },
  depot: { lat: number; lng: number },
): DeliveryTask[] => {
  const remaining = list.filter(t => t.status === 'ASSIGNED' || t.status === 'IN_TRANSIT');
  const finished = list
    .filter(t => t.status !== 'ASSIGNED' && t.status !== 'IN_TRANSIT')
    .sort((a, b) => (a.sequenceOrder || 0) - (b.sequenceOrder || 0));
  const seqOffset = finished.length;
  if (remaining.length <= 1) {
    return [
      ...remaining.map((t, idx) => ({ ...t, sequenceOrder: seqOffset + idx + 1 })),
      ...finished,
    ];
  }

  // Gom các đơn trùng tọa độ GPS để giữ giao chung cùng 1 điểm dừng
  const groupMap = new Map<string, DeliveryTask[]>();
  for (const t of remaining) {
    const key = `${Number(t.lat).toFixed(5)},${Number(t.lng).toFixed(5)}`;
    const arr = groupMap.get(key) || [];
    arr.push(t);
    groupMap.set(key, arr);
  }
  const groups = Array.from(groupMap.values());
  const k = groups.length;
  if (k <= 1) {
    return [
      ...remaining.map((t, idx) => ({ ...t, sequenceOrder: seqOffset + idx + 1 })),
      ...finished,
    ];
  }

  const RETURN_WEIGHT = 0.45;
  const reps = groups.map(g => g[0]);
  const distFromOrigin = reps.map(r => haversineKm(origin.lat, origin.lng, r.lat, r.lng));
  const distToDepot = reps.map(r => haversineKm(r.lat, r.lng, depot.lat, depot.lng));
  const pairDist: number[][] = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (__, j) =>
      i === j ? 0 : haversineKm(reps[i].lat, reps[i].lng, reps[j].lat, reps[j].lng),
    ),
  );

  let order: number[] = Array.from({ length: k }, (_, i) => i);

  if (k <= 12) {
    const numMasks = 1 << k;
    const dp = new Float64Array(numMasks * k).fill(Infinity);
    const parent = new Int8Array(numMasks * k).fill(-1);
    for (let i = 0; i < k; i++) {
      dp[(1 << i) * k + i] = distFromOrigin[i];
    }
    for (let mask = 1; mask < numMasks; mask++) {
      for (let last = 0; last < k; last++) {
        if ((mask & (1 << last)) === 0) continue;
        const curCost = dp[mask * k + last];
        if (!Number.isFinite(curCost)) continue;
        for (let nxt = 0; nxt < k; nxt++) {
          if ((mask & (1 << nxt)) !== 0) continue;
          const nextMask = mask | (1 << nxt);
          const idx = nextMask * k + nxt;
          const cand = curCost + pairDist[last][nxt];
          if (cand < dp[idx]) {
            dp[idx] = cand;
            parent[idx] = last;
          }
        }
      }
    }
    const fullMask = numMasks - 1;
    let bestEnd = 0;
    let bestTotal = Infinity;
    for (let last = 0; last < k; last++) {
      const cand = dp[fullMask * k + last] + distToDepot[last] * RETURN_WEIGHT;
      if (cand < bestTotal) {
        bestTotal = cand;
        bestEnd = last;
      }
    }
    const seq: number[] = [];
    let curMask = fullMask;
    let curLast = bestEnd;
    while (curLast !== -1) {
      seq.push(curLast);
      const prev = parent[curMask * k + curLast];
      curMask ^= 1 << curLast;
      curLast = prev;
    }
    order = seq.reverse();
  } else {
    // Nearest-neighbor + 2-opt fallback cho k > 12
    const unvisited = new Set(order);
    order = [];
    let curIdx = -1;
    while (unvisited.size > 0) {
      let best = -1;
      let bestD = Infinity;
      unvisited.forEach(idx => {
        const d = curIdx === -1 ? distFromOrigin[idx] : pairDist[curIdx][idx];
        if (d < bestD) {
          bestD = d;
          best = idx;
        }
      });
      order.push(best);
      unvisited.delete(best);
      curIdx = best;
    }
    const calc = (seq: number[]) => {
      let s = distFromOrigin[seq[0]];
      for (let t = 1; t < seq.length; t++) s += pairDist[seq[t - 1]][seq[t]];
      return s + distToDepot[seq[seq.length - 1]] * RETURN_WEIGHT;
    };
    let bestCost = calc(order);
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < order.length - 1; i++) {
        for (let j = i + 1; j < order.length; j++) {
          const cand = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
          const c = calc(cand);
          if (c + 1e-6 < bestCost) {
            bestCost = c;
            order = cand;
            improved = true;
          }
        }
      }
    }
  }

  const reorderedRemaining = order.flatMap(gIdx => groups[gIdx]).map((t, idx) => ({
    ...t,
    sequenceOrder: seqOffset + idx + 1,
  }));
  return [...reorderedRemaining, ...finished];
};

export const DriverTaskProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isSessionChecking, setIsSessionChecking] = useState<boolean>(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [driverProfile, setDriverProfile] = useState<DriverProfile>(DEFAULT_PROFILE);
  const [tasks, setTasks] = useState<DeliveryTask[]>([]);
  const [nextWaveTasks, setNextWaveTasks] = useState<DeliveryTask[]>([]);
  const [activeTask, setActiveTask] = useState<DeliveryTask | null>(null);
  const [completedTaskIds, setCompletedTaskIds] = useState<Set<string>>(new Set());
  const [inTransitTaskIds, setInTransitTaskIds] = useState<Set<string>>(new Set());
  const [failedTaskIds, setFailedTaskIds] = useState<Set<string>>(new Set());
  const [isBatchDeparted, setIsBatchDeparted] = useState<boolean>(false);
  const [currentTripLockedIds, setCurrentTripLockedIds] = useState<Set<string>>(new Set());

  // Live GPS from driver device (Default: Kho Gò Vấp 10.8354, 106.6668)
  const [currentDriverLocation, setCurrentDriverLocation] = useState<DriverLiveLocation>({
    lat: 10.8354,
    lng: 106.6668,
    speedKmh: 0,
    updatedAt: Date.now(),
  });

  const driverLocationRef = useRef<DriverLiveLocation>({
    lat: 10.8354,
    lng: 106.6668,
    speedKmh: 0,
    updatedAt: Date.now(),
  });

  useEffect(() => {
    driverLocationRef.current = currentDriverLocation;
  }, [currentDriverLocation]);

  // Batch Wave Lifecycle state
  const [currentTripNumber, setCurrentTripNumber] = useState<number>(1);
  const [tripStatus, setTripStatus] = useState<TripStatus>('IN_TRANSIT');
  const [isLoadedOnVehicle, setIsLoadedOnVehicle] = useState<boolean>(false);
  const [nextBatchQueueCount, setNextBatchQueueCount] = useState<number>(0);

  const confirmLoadOntoVehicle = () => {
    setIsLoadedOnVehicle(true);
  };

  // Throttle ref for GPS telemetry
  const lastTelemetryTime = useRef<number>(0);

  // 1. Session Persistence: Check saved session on initial startup
  useEffect(() => {
    let isMounted = true;
    const restoreSession = async () => {
      try {
        const saved = await storageHelper.getItem(DRIVER_SESSION_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          const now = Date.now();
          const isExpired = parsed?.expiresAt
            ? now > parsed.expiresAt
            : parsed?.loginAt
            ? (now - parsed.loginAt > SESSION_TTL_MS)
            : false;

          if (isExpired) {
            console.log('[DriverApp] Session expired after 7 days, logging out...');
            await storageHelper.removeItem(DRIVER_SESSION_KEY);
            await storageHelper.saveItem('sfwms_driver_session_expired_toast', 'Phiên làm việc đã hết hạn sau 7 ngày. Vui lòng đăng nhập lại.');
            setIsAuthenticated(false);
          } else if (parsed && parsed.profile) {
            // Enforce strict DRIVER role even on saved sessions
            if (parsed.profile.role && String(parsed.profile.role).toUpperCase() !== 'DRIVER') {
              await storageHelper.removeItem(DRIVER_SESSION_KEY);
              setAuthToken(null);
              setIsAuthenticated(false);
              return;
            }
            const normalizedProfile: DriverProfile = {
              ...parsed.profile,
              vehicleType: normalizeDriverVehicle(parsed.profile?.vehicleType),
            };
            setDriverProfile(normalizedProfile);
            if (parsed.token) setAuthToken(parsed.token);
            setIsAuthenticated(true);

            // Refresh live driver vehicle/plate from user-service (:3012) so StaffManagement updates reflect immediately
            fetch(`${API_CONFIG.AUTH_SERVICE}/users/drivers?status=ACTIVE`, {
              headers: parsed.token ? { Authorization: `Bearer ${parsed.token}` } : {},
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((list) => {
                if (!Array.isArray(list) || !isMounted) return;
                const match = list.find(
                  (d: any) =>
                    (normalizedProfile.id && (d.code === normalizedProfile.id || String(d.id) === normalizedProfile.id)) ||
                    (normalizedProfile.phone && d.phone === normalizedProfile.phone)
                );
                if (match) {
                  const updatedProfile: DriverProfile = {
                    ...normalizedProfile,
                    name: (match.fullName || match.name || normalizedProfile.name).replace(/\s*\(Tài xế[^)]*\)/i, '').trim(),
                    licensePlate: match.licensePlate || normalizedProfile.licensePlate,
                    vehicleType: normalizeDriverVehicle(match.vehicleType || match.assignedZone || normalizedProfile.vehicleType),
                    warehouseCode: match.warehouseCode || normalizedProfile.warehouseCode,
                  };
                  setDriverProfile(updatedProfile);
                  storageHelper.saveItem(
                    DRIVER_SESSION_KEY,
                    JSON.stringify({ ...parsed, profile: updatedProfile })
                  );
                }
              })
              .catch(() => {});

            // Scope storage by driver id so session state never leaks across drivers
            const dId = parsed.profile.id || '';
            const savedDeparted = await storageHelper.getItem(`sfwms_driver_batch_departed_${dId}`);
            if (savedDeparted) setIsBatchDeparted(JSON.parse(savedDeparted));
            const savedLocked = await storageHelper.getItem(`sfwms_driver_locked_trip_ids_${dId}`);
            if (savedLocked) setCurrentTripLockedIds(new Set(JSON.parse(savedLocked)));
            const savedTrip = await storageHelper.getItem(`sfwms_driver_trip_number_${dId}`);
            if (savedTrip) setCurrentTripNumber(Number(savedTrip));
            const savedInTransit = await storageHelper.getItem(`sfwms_driver_intransit_ids_${dId}`);
            if (savedInTransit) setInTransitTaskIds(new Set(JSON.parse(savedInTransit)));
            const savedCompleted = await storageHelper.getItem(`sfwms_driver_completed_ids_${dId}`);
            if (savedCompleted) setCompletedTaskIds(new Set(JSON.parse(savedCompleted)));
            const savedFailed = await storageHelper.getItem(`sfwms_driver_failed_ids_${dId}`);
            if (savedFailed) setFailedTaskIds(new Set(JSON.parse(savedFailed)));
            const savedAck = await storageHelper.getItem(`sfwms_driver_ack_trip_ids_${dId}`);
            if (savedAck) {
              const arr = JSON.parse(savedAck);
              if (Array.isArray(arr)) arr.forEach((id: string) => acknowledgedTripSet.add(id));
            }
          } else {
            setIsAuthenticated(false);
          }
        } else {
          setIsAuthenticated(false);
        }
      } catch (e) {
        setIsAuthenticated(false);
      } finally {
        if (isMounted) {
          setIsSessionChecking(false);
        }
      }
    };

    restoreSession();
    return () => {
      isMounted = false;
    };
  }, []);

  const fetchLiveAssignedOrders = useCallback(async () => {
    // Chỉ tải lộ trình khi đã xác thực tài xế thành công để tránh nhấp nháy / tải nhầm đơn người khác
    if (!isAuthenticated || !driverProfile?.id) {
      setTasks([]);
      setNextWaveTasks([]);
      setActiveTask(null);
      setNextBatchQueueCount(0);
      return;
    }

    try {
      const warehouseCode = driverProfile.warehouseCode || 'WH-006';
      
      // 1. Fetch E-commerce orders (:3004) and Outbound / Disposal orders (:3007) in parallel
      // Fetch across warehouses so fleet/truck drivers receive all assigned orders
      const [dbOrdersRaw, obOrdersRaw] = await Promise.all([
        driverApi.getOrdersSafe('ALL'),
        driverApi.getOutboundOrdersSafe('ALL'),
      ]);

      // Nếu một trong các service đang mất kết nối / restart / sập,
      // giữ nguyên danh sách đơn hiện tại để không xóa nhầm trạng thái xếp hàng local và không báo hủy nhầm
      if (dbOrdersRaw === null || obOrdersRaw === null) {
        console.warn('[DriverTaskContext] Service đang tạm mất kết nối, giữ nguyên danh sách đơn hiện tại.');
        return;
      }

      const dbOrders = dbOrdersRaw;
      const obOrders = obOrdersRaw;

      // 2. Read local storage assignments from Web Dashboard (cross-tab sync)
      let savedDriverMap: Record<string, any> = {};
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const raw1 = window.localStorage.getItem('sfwms_driver_assignments');
          const raw2 = window.localStorage.getItem('sfwms_assigned_drivers_map');
          if (raw1) Object.assign(savedDriverMap, JSON.parse(raw1));
          if (raw2) Object.assign(savedDriverMap, JSON.parse(raw2));
        } catch (e) {}
      }

      // 3. Normalize & Deduplicate all orders into a unified map
      const orderMap = new Map<string, any>();

      const addOrder = (o: any, isOb: boolean) => {
        if (!o) return;
        const code = (o.orderCode || (isOb ? `OB-${(o.id || '').slice(0, 8).toUpperCase()}` : `ECOMM-${(o.id || '').slice(0, 8).toUpperCase()}`)).trim();
        const rawId = String(o.id || code).trim();
        
        // Canonical Key để chống trùng lặp x2 giữa order-service (:3004) và outbound-service (:3007)
        let primaryKey = '';
        if (o.notes || o.note) {
          const matchId = String(o.notes || o.note).match(/\[(?:ORDER_)?ID:([^\]]+)\]/i);
          if (matchId && matchId[1]) {
            primaryKey = `ORD-${matchId[1].replace(/[-_]/g, '').slice(0, 8).toUpperCase()}`;
          }
        }
        if (!primaryKey) {
          const cleanCode = code.toUpperCase().replace(/^ECOMM-/, '').replace(/^OB-/, '').replace(/^ORD-/, '').replace(/[-_]/g, '');
          if (cleanCode.length >= 8) {
            primaryKey = `ORD-${cleanCode}`;
          } else {
            primaryKey = `ORD-${(code || rawId).toUpperCase().trim()}`;
          }
        }

        const saved = savedDriverMap[rawId] || savedDriverMap[code] || savedDriverMap[rawId.slice(0, 8)];
        const rawCode = (code || '').toUpperCase();
        const rawNote = (o.notes || o.note || '').toLowerCase();
        const rawDest = (o.destination || o.deliveryAddress || o.customerAddress || '').toLowerCase();
        const rawType = (o.orderType || o.type || '').toUpperCase();
        const isDisposal = 
          rawCode.includes('DISPOSAL') || 
          rawCode.includes('HUY') || 
          rawType === 'DISPOSAL' || 
          rawNote.includes('tiêu hủy') || 
          rawNote.includes('hết hạn') || 
          rawDest.includes('tiêu hủy') || 
          rawDest.includes('đa phước');

        const driverId = o.assignedDriverId || saved?.id || saved?.driverId;
        const driverName = o.assignedDriverName || saved?.name || saved?.driverName;
        const driverPhone = o.assignedDriverPhone || saved?.phone || saved?.driverPhone;
        const driverPlate = o.assignedDriverPlate || saved?.plate || saved?.driverPlate;

        const isOutboundOrder = isOb || Boolean(
          o.isOutbound ||
          rawCode.startsWith('OB-') ||
          rawCode.startsWith('XK-') ||
          rawCode.startsWith('OUT-') ||
          rawId.startsWith('XK-') ||
          rawId.startsWith('OB-')
        );

        const orderObj = {
          ...o,
          id: rawId,
          orderCode: code,
          isOutbound: isOutboundOrder,
          customerName: isDisposal 
            ? 'Trạm Xử Lý Môi Trường Đa Phước (QC Tiêu Hủy)' 
            : (o.requesterName || o.customerName || 'Khách Hàng C.T Mart'),
          customerPhone: isDisposal ? '1900 6868' : (o.customerPhone || '0901234567'),
          customerAddress: isDisposal 
            ? 'Khu Liên Hợp Xử Lý Chất Thải Đa Phước, Xã Đa Phước, Bình Chánh, TP.HCM'
            : (o.destination || o.deliveryAddress || o.customerAddress || 'Gò Vấp, TP.HCM'),
          assignedDriverId: driverId,
          assignedDriverName: driverName,
          assignedDriverPhone: driverPhone,
          assignedDriverPlate: driverPlate,
          totalAmount: isDisposal ? 0 : Number(o.totalAmount || 0),
          paymentMethod: isDisposal ? 'Xuất Tiêu Hủy (COD 0đ)' : (o.paymentMethod || 'cod'),
          isDisposal,
          shippingLat: isDisposal ? 10.6850 : Number(o.shippingLat || o.latitude || 0),
          shippingLng: isDisposal ? 106.6200 : Number(o.shippingLng || o.longitude || 0),
        };

        const existing = orderMap.get(primaryKey);
        if (existing) {
          const mergedDriverId = orderObj.assignedDriverId || existing.assignedDriverId;
          const mergedDriverName = orderObj.assignedDriverName || existing.assignedDriverName;
          const mergedDriverPhone = orderObj.assignedDriverPhone || existing.assignedDriverPhone;
          const mergedDriverPlate = orderObj.assignedDriverPlate || existing.assignedDriverPlate;

          // Xác định trạng thái chuẩn khi gộp giữa Order Service (:3004) và Outbound Service (:3007)
          const allStatuses = [existing.status, orderObj.status].map((s: any) => (s || '').toUpperCase());
          let mergedStatus = existing.status || orderObj.status;
          if (allStatuses.includes('FAILED_DELIVERY') || allStatuses.includes('RETURN_TO_WAREHOUSE')) {
            mergedStatus = 'RETURN_TO_WAREHOUSE';
          } else if (allStatuses.includes('DELIVERED') || allStatuses.includes('COMPLETED')) {
            mergedStatus = 'DELIVERED';
          } else if (allStatuses.includes('IN_TRANSIT') || allStatuses.includes('DELIVERING') || allStatuses.includes('SHIPPED')) {
            mergedStatus = 'IN_TRANSIT';
          } else if (allStatuses.includes('READY_FOR_DELIVERY') || allStatuses.includes('CONFIRMED')) {
            mergedStatus = 'READY_FOR_DELIVERY';
          } else if (allStatuses.includes('PACKED')) {
            mergedStatus = mergedDriverId ? 'READY_FOR_DELIVERY' : 'PACKED';
          }

          // Merge thông tin: ưu tiên danh sách sản phẩm và xuất kho của outbound, nhưng giữ thông tin tài xế và trạng thái chuẩn
          orderMap.set(primaryKey, {
            ...existing,
            ...orderObj,
            id: isOb ? rawId : existing.id,
            orderCode: existing.orderCode || code,
            items: (existing.items && existing.items.length > 0) ? existing.items : (orderObj.items || []),
            assignedDriverId: mergedDriverId,
            assignedDriverName: mergedDriverName,
            assignedDriverPhone: mergedDriverPhone,
            assignedDriverPlate: mergedDriverPlate,
            deliverySequence: orderObj.deliverySequence ?? existing.deliverySequence ?? null,
            routeId: orderObj.routeId || existing.routeId || null,
            status: mergedStatus,
            failureReason: orderObj.failureReason || existing.failureReason,
            failurePhotoUrl: orderObj.failurePhotoUrl || existing.failurePhotoUrl,
          });
          return;
        }

        orderMap.set(primaryKey, orderObj);
      };

      if (Array.isArray(obOrders)) {
        obOrders.forEach(o => addOrder(o, true));
      }
      if (Array.isArray(dbOrders)) {
        dbOrders.forEach(o => addOrder(o, false));
      }

      const combinedOrders = Array.from(orderMap.values());

      if (combinedOrders.length > 0) {
        const cleanProfilePhone = (driverProfile.phone || '').replace(/\D/g, '');
        const cleanProfileId = (driverProfile.id || '').toUpperCase();
        const profileName = (driverProfile.name || '').toLowerCase();
        const isPhucTruckDriver = cleanProfileId === 'NV-TK01' || profileName.includes('phúc') || cleanProfilePhone.includes('0944778899');
        const isNamVanDriver = cleanProfileId === 'NV-VAN01' || profileName.includes('nam') || cleanProfilePhone.includes('0918776655');
        const isTriBikeDriver = cleanProfileId === 'NV-GV05' || profileName.includes('trí') || cleanProfilePhone.includes('0977112233');

        // Match orders strictly assigned to this driver AND already packed/dispatched by warehouse
        let matchedOrders = combinedOrders.filter((o: any) => {
          const s = (o.status || '').toUpperCase();
          // QUY TẮC TMS: Chỉ hiển thị đơn ĐÃ ĐÓNG GÓI XONG, ĐÃ BÀN GIAO hoặc ĐANG GIAO / ĐÃ GIAO
          // Tuyệt đối KHÔNG hiển thị đơn chưa soạn, đang nhặt, đang đóng gói hoặc đã hủy
          const ALLOWED_DRIVER_STATUSES = [
            'READY_FOR_DELIVERY',
            'CONFIRMED',
            'PACKED',
            'SHIPPED',
            'DELIVERING',
            'IN_TRANSIT',
            'COMPLETED',
            'DELIVERED',
            'FAILED_DELIVERY',
            'RETURN_TO_WAREHOUSE',
          ];
          if (!ALLOWED_DRIVER_STATUSES.includes(s)) {
            return false;
          }

          const oPhone = (o.assignedDriverPhone || '').replace(/\D/g, '');
          const oId = (o.assignedDriverId || '').toUpperCase().trim();
          const oName = (o.assignedDriverName || '').toLowerCase().trim();

          // 1. Phải có tài xế được phân công chính thức
          const hasAssignedDriver = Boolean(oId || oPhone || oName);
          if (!hasAssignedDriver) {
            return false;
          }

          // Strict ID match
          const isIdMatch = Boolean(cleanProfileId && oId && (oId === cleanProfileId));

          // Strict Phone match
          const isPhoneMatch = Boolean(cleanProfilePhone && oPhone && (
            oPhone === cleanProfilePhone ||
            (cleanProfilePhone.length >= 9 && oPhone.includes(cleanProfilePhone)) ||
            (oPhone.length >= 9 && cleanProfilePhone.includes(oPhone))
          ));

          // Strict Driver Name match (1-to-1 without blanket startsWith)
          let isNameMatch = false;
          if (profileName && oName) {
            if (profileName.includes('phúc') && oName.includes('phúc')) isNameMatch = true;
            else if (profileName.includes('trí') && oName.includes('trí')) isNameMatch = true;
            else if (profileName.includes('hùng') && oName.includes('hùng')) isNameMatch = true;
            else if (profileName.includes('bảo') && oName.includes('bảo')) isNameMatch = true;
            else if (profileName.includes('tùng') && oName.includes('tùng')) isNameMatch = true;
            else if (profileName.includes('long') && oName.includes('long')) isNameMatch = true;
            else if (profileName.includes('huy') && oName.includes('huy')) isNameMatch = true;
            else if (profileName.includes('nam') && oName.includes('nam') && !oName.includes('hoàng nam')) isNameMatch = true;
          }

          return isIdMatch || isPhoneMatch || isNameMatch;
        });

        if (matchedOrders.length === 0) {
          // If no orders specifically assigned to this driver, show empty tasks cleanly
          // (NEVER capture other drivers' orders or dump the whole warehouse)
          setTasks([]);
          setNextWaveTasks([]);
          setActiveTask(null);
          setNextBatchQueueCount(0);
          return;
        }

        // Loại bỏ các đơn đã hoàn tất & tài xế đã bấm "Đã về tới kho" chốt chuyến trước đó
        const activeMatchedOrders = matchedOrders.filter((o: any) => {
          const isServerDelivered = o.status === 'COMPLETED' || o.status === 'DELIVERED';
          const isServerFailed = o.status === 'FAILED_DELIVERY' || o.status === 'RETURN_TO_WAREHOUSE';
          const isAlreadyFailed = isServerFailed || failedTaskIds.has(o.id) || failedTaskIds.has(o.orderCode);
          const isAlreadyDelivered = !isAlreadyFailed && (isServerDelivered || completedTaskIds.has(o.id) || completedTaskIds.has(o.orderCode));
          const isAcknowledgedPastTrip =
            (isAlreadyDelivered || isAlreadyFailed) &&
            (acknowledgedTripSet.has(o.id) || acknowledgedTripSet.has(o.orderCode));
          return !isAcknowledgedPastTrip;
        });

        // Xác định route chính (Chuyến hiện tại) nếu tài xế được phân bổ nhiều route (VD: ROUTE-01 & ROUTE-02)
        const distinctRouteIds = Array.from(
          new Set(
            activeMatchedOrders
              .map((o: any) => String(o.routeId || '').trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

        let primaryRouteId: string | null = distinctRouteIds[0] || null;
        const activeRouteOrder = activeMatchedOrders.find((o: any) => {
          const rId = String(o.routeId || '').trim();
          if (!rId) return false;
          const isServerInTransit = o.status === 'DELIVERING' || o.status === 'SHIPPED' || o.status === 'IN_TRANSIT';
          const isServerDelivered = o.status === 'COMPLETED' || o.status === 'DELIVERED';
          const isServerFailed = o.status === 'FAILED_DELIVERY' || o.status === 'RETURN_TO_WAREHOUSE';
          const isCurrentTripLocked = currentTripLockedIds.has(o.id) || currentTripLockedIds.has(o.orderCode);
          const isInTransit = isServerInTransit || inTransitTaskIds.has(o.id) || inTransitTaskIds.has(o.orderCode);
          const isDelivered = isServerDelivered || completedTaskIds.has(o.id) || completedTaskIds.has(o.orderCode);
          const isFailed = isServerFailed || failedTaskIds.has(o.id) || failedTaskIds.has(o.orderCode);
          return isInTransit || isDelivered || isFailed || isCurrentTripLocked;
        });
        if (activeRouteOrder?.routeId) {
          primaryRouteId = String(activeRouteOrder.routeId).trim();
        }

        const currentBatchOrders: any[] = [];
        const nextWaveOrders: any[] = [];

        // Check if there are any active deliveries actually running right now
        const hasActiveDeliveriesRunning = activeMatchedOrders.some((o: any) => {
          const isServerInTransit = o.status === 'DELIVERING' || o.status === 'SHIPPED' || o.status === 'IN_TRANSIT';
          const isClientInTransit = inTransitTaskIds.has(o.id) || inTransitTaskIds.has(o.orderCode);
          return isServerInTransit || isClientInTransit;
        });

        // If driver has in-transit deliveries OR has confirmed departure, current batch is strictly locked in flight
        let effectiveBatchDeparted = (isBatchDeparted || hasActiveDeliveriesRunning);
        if (!hasActiveDeliveriesRunning && isBatchDeparted && activeMatchedOrders.every(o => o.status === 'COMPLETED' || o.status === 'DELIVERED')) {
          // All orders in current trip have completed -> prompt return to hub
          effectiveBatchDeparted = true;
        }

        activeMatchedOrders.forEach((o: any) => {
          const isServerDelivered = o.status === 'COMPLETED' || o.status === 'DELIVERED';
          const isServerInTransit = o.status === 'DELIVERING' || o.status === 'SHIPPED' || o.status === 'IN_TRANSIT';
          const isServerAssigned = o.status === 'READY_FOR_DELIVERY' || o.status === 'CONFIRMED' || o.status === 'PACKED' || o.status === 'ASSIGNED';
          const isServerFailed = o.status === 'FAILED_DELIVERY' || o.status === 'RETURN_TO_WAREHOUSE';

          const isCurrentTripLocked = currentTripLockedIds.has(o.id) || currentTripLockedIds.has(o.orderCode);
          const isAlreadyFailed = isServerFailed || failedTaskIds.has(o.id) || failedTaskIds.has(o.orderCode);
          // Backend DB status is the authoritative source of truth for real-time synchronization
          const isAlreadyDelivered = !isAlreadyFailed && (isServerDelivered || completedTaskIds.has(o.id) || completedTaskIds.has(o.orderCode));
          const isAlreadyInTransit = !isAlreadyFailed && !isAlreadyDelivered && (isServerInTransit || inTransitTaskIds.has(o.id) || inTransitTaskIds.has(o.orderCode));

          // Self-heal: if driver already started delivery or completed delivery locally while server still has older status, sync once to backend & broadcast WebSocket
          if ((isServerAssigned || isServerInTransit) && isAlreadyDelivered) {
            const syncKey = o.orderCode || o.id;
            if (syncKey && !syncedDeliveredSet.has(syncKey)) {
              syncedDeliveredSet.add(syncKey);
              driverApi.syncOutboundStatus(syncKey, 'DELIVERED').catch(() => {});
            }
          } else if (isServerAssigned && isAlreadyInTransit) {
            const syncKey = o.orderCode || o.id;
            if (syncKey && !syncedInTransitSet.has(syncKey)) {
              syncedInTransitSet.add(syncKey);
              driverApi.syncOutboundStatus(syncKey, 'IN_TRANSIT').catch(() => {});
            }
          }

          // QUY TẮC PHÂN CHUYẾN CHUẨN TMS:
          // 1. Nếu tài xế được phân bổ nhiều route (VD: ROUTE-01 & ROUTE-02), mỗi route tách riêng thành 1 chuyến:
          //    route chính -> Chuyến đang giao/Chờ nhận; các route còn lại -> Chuyến chờ giao (nextWaveOrders).
          // 2. Nếu chuyến hiện tại đã xuất bến/đang lăn bánh giao hàng (effectiveBatchDeparted):
          //    đơn phát sinh mới không cùng khách hàng/địa chỉ -> Chuyến chờ giao (nextWaveOrders).
          // Đơn hàng sự cố/hàng hoàn (isAlreadyFailed) luôn giữ ở chuyến hiện tại!
          const orderRouteId = String(o.routeId || '').trim();
          const isDifferentRouteFromPrimary = Boolean(
            distinctRouteIds.length > 1 && primaryRouteId && orderRouteId && orderRouteId !== primaryRouteId
          );

          const isSameCustomerWithCurrentTrip = currentBatchOrders.some(curr => {
            const currPhone = (curr.customerPhone || '').replace(/\D/g, '');
            const thisPhone = (o.customerPhone || '').replace(/\D/g, '');
            const currName = (curr.customerName || curr.requesterName || '').trim().toLowerCase();
            const thisName = (o.customerName || o.requesterName || '').trim().toLowerCase();
            const currAddr = (curr.customerAddress || curr.deliveryAddress || '').toLowerCase().trim();
            const thisAddr = (o.customerAddress || o.deliveryAddress || '').toLowerCase().trim();
            const isSamePhone = Boolean(currPhone && thisPhone && currPhone === thisPhone);
            const isSameName = Boolean(currName && thisName && currName === thisName);
            const isSameAddr = Boolean(currAddr && thisAddr && (currAddr === thisAddr || currAddr.includes(thisAddr) || thisAddr.includes(currAddr)));
            return isSamePhone && isSameName && isSameAddr;
          });

          if (
            !isAlreadyFailed &&
            !isAlreadyInTransit &&
            !isAlreadyDelivered &&
            (isDifferentRouteFromPrimary ||
              (effectiveBatchDeparted && !isSameCustomerWithCurrentTrip && (!isCurrentTripLocked || nextWaveOrders.length > 0)))
          ) {
            nextWaveOrders.push(o);
          } else {
            currentBatchOrders.push(o);
          }
        });

        // Sort strictly by deliverySequence (from route optimizer / manager adjustment)
        const bySeq = (a: any, b: any) => Number(a.deliverySequence ?? 9999) - Number(b.deliverySequence ?? 9999);
        const byRouteThenSeq = (a: any, b: any) => {
          const rA = String(a.routeId || '');
          const rB = String(b.routeId || '');
          const routeCmp = rA.localeCompare(rB, undefined, { numeric: true, sensitivity: 'base' });
          return routeCmp !== 0 ? routeCmp : bySeq(a, b);
        };
        const finalCurrentOrders = [...currentBatchOrders].sort(bySeq);
        const finalNextOrders = [...nextWaveOrders].sort(byRouteThenSeq);

        // 1. Map Current Batch Tasks (Chuyến hiện tại)
        const mappedCurrentTasks: DeliveryTask[] = finalCurrentOrders.map((o: any, idx: number) => {
          let taskStatus: TaskStatus = 'ASSIGNED';
          if (o.status === 'COMPLETED' || o.status === 'DELIVERED') {
            taskStatus = 'DELIVERED';
          } else if (
            o.status === 'FAILED_DELIVERY' ||
            o.status === 'RETURN_TO_WAREHOUSE' ||
            failedTaskIds.has(o.id) ||
            failedTaskIds.has(o.orderCode)
          ) {
            taskStatus = 'FAILED';
          } else if (o.status === 'DELIVERING' || o.status === 'SHIPPED' || o.status === 'IN_TRANSIT') {
            taskStatus = 'IN_TRANSIT';
          } else if (completedTaskIds.has(o.id) || completedTaskIds.has(o.orderCode)) {
            taskStatus = 'DELIVERED';
          } else if (inTransitTaskIds.has(o.id) || inTransitTaskIds.has(o.orderCode)) {
            taskStatus = 'IN_TRANSIT';
          } else if (o.status === 'READY_FOR_DELIVERY' || o.status === 'CONFIRMED' || o.status === 'PACKED' || o.status === 'ASSIGNED') {
            taskStatus = 'ASSIGNED';
          }

          const addr = (o.customerAddress || '').toLowerCase();
          let lat = Number(o.shippingLat);
          let lng = Number(o.shippingLng);

          if (!lat || !lng || isNaN(lat) || isNaN(lng)) {
            if (o.isDisposal || addr.includes('đa phước')) { lat = 10.6850; lng = 106.6200; }
            else if (addr.includes('quang trung')) { lat = 10.8398; lng = 106.6582; }
            else if (addr.includes('phạm văn chiêu')) { lat = 10.8492; lng = 106.6543; }
            else if (addr.includes('phan huy ích')) { lat = 10.8315; lng = 106.6345; }
            else if (addr.includes('lê văn thọ')) { lat = 10.8465; lng = 106.6521; }
            else if (addr.includes('cây trâm') || addr.includes('nguyễn văn khối')) { lat = 10.8432; lng = 106.6567; }
            else if (addr.includes('nguyễn oanh')) { lat = 10.8420; lng = 106.6780; }
            else if (addr.includes('lê đức thọ')) { lat = 10.8520; lng = 106.6710; }
            else if (addr.includes('thống nhất')) { lat = 10.8465; lng = 106.6690; }
            else if (addr.includes('phan văn trị')) { lat = 10.8285; lng = 106.6852; }
            else if (addr.includes('dương quảng hàm')) { lat = 10.8362; lng = 106.6895; }
            else { lat = 10.8385 + idx * 0.003; lng = 106.6650 + idx * 0.002; }
          }

          let orderItems = (o.items || []).map((item: any) => {
            const pName = item.productName || item.name || 'Thực phẩm tươi sạch';
            const pUnit = resolveProductUnit(pName, item.unit);
            return {
              sku: item.sku || item.productId || 'SKU-01',
              name: pName,
              quantity: Number(item.quantity || item.requestedQuantity || 1),
              unit: pUnit,
              storageType: o.isDisposal ? ('FROZEN' as const) : ('COLD' as const),
              temperatureNote: o.isDisposal ? '-2.0°C (Xe Tải Lạnh 2.5T)' : '0 - 4°C (Thùng Lạnh)',
            };
          });

          if (orderItems.length === 0 && o.isDisposal) {
            orderItems = [{
              sku: o.orderCode || 'DISPOSAL-LOT',
              name: o.notes || 'Lô hàng thực phẩm xuất tiêu hủy môi trường',
              quantity: Number(o.totalQuantity || 1),
              unit: 'Thùng',
              storageType: 'FROZEN' as const,
              temperatureNote: '-2.0°C (Xe Tải Lạnh 2.5T)',
            }];
          }

          const totalQty = orderItems.reduce((s: number, i: any) => s + (i.quantity || 1), 0);
          let boxCnt = o.packageCount || o.boxCount || o.boxes;
          if (!boxCnt && (o.notes || o.note)) {
            const boxMatch = String(o.notes || o.note).match(/(\d+)\s*(?:kiện|thùng|hộp|boxes?|cartons?)/i);
            if (boxMatch && boxMatch[1]) {
              boxCnt = parseInt(boxMatch[1], 10);
            }
          }
          const packingBoxes = calculatePackingBoxes(totalQty, boxCnt);

          const curLoc = driverLocationRef.current || { lat: 10.8354, lng: 106.6668 };
          const liveNav = calculateLiveDistance(curLoc.lat, curLoc.lng, lat, lng);

          return {
            id: o.id,
            orderCode: o.orderCode || `ECOMM-${(o.id || '').slice(0, 8).toUpperCase()}`,
            customerName: o.customerName || 'Khách hàng C.T Mart',
            customerPhone: o.customerPhone || '0901234567',
            deliveryAddress: o.customerAddress || '29, Phạm Văn Chiêu, Gò Vấp',
            latitude: lat,
            longitude: lng,
            distanceKm: liveNav.distanceKm,
            estimatedTimeMinutes: liveNav.estimatedTimeMinutes,
            codAmount: (o.isDisposal || o.paymentStatus === 'PAID') ? 0 : Number(o.totalAmount || o.codAmount || 0),
            isPaid: Boolean(o.isDisposal || o.paymentStatus === 'PAID'),
            paymentMethodText: o.isDisposal
              ? 'Xuất Tiêu Hủy (Không thu tiền)'
              : o.paymentStatus === 'PAID'
              ? 'Khách đã thanh toán (0đ COD)'
              : 'Thu hộ COD (Tiền mặt / CK tài xế)',
            timeSlotText: o.isDisposal ? 'Lệnh Xuất Hủy Môi Trường' : 'Chuyến đang giao',
            status: taskStatus,
            sequenceOrder: Number(o.deliverySequence || (idx + 1)),
            storageType: o.isDisposal ? 'FROZEN' : 'COLD',
            items: orderItems,
            packageCount: packingBoxes,
            packageType: o.isDisposal 
              ? `${packingBoxes} Thùng Tiêu Hủy (Niêm phong QC)` 
              : `${packingBoxes} Thùng đóng gói (${totalQty} món • Khâu QC đóng gói)`,
            notes: ((o.notes || o.note || '').replace(/\[(?:ORDER_)?ID:[^\]]+\]/gi, '').trim()) || (o.isDisposal ? 'Vận chuyển tiêu hủy tại Khu xử lý chất thải Đa Phước' : undefined),
            failureReason: o.failureReason || (o.notes?.startsWith('[HÀNG HOÀN]') ? o.notes.replace('[HÀNG HOÀN]', '').trim() : undefined),
            failurePhotoUrl: o.failurePhotoUrl,
            isOutbound: o.isOutbound,
          };
        });

        // 2. Map Next Wave Tasks (Chuyến tiếp theo)
        const mappedNextTasks: DeliveryTask[] = finalNextOrders.map((o: any, idx: number) => {
          const addr = (o.customerAddress || '').toLowerCase();
          let lat = Number(o.shippingLat);
          let lng = Number(o.shippingLng);

          if (!lat || !lng || isNaN(lat) || isNaN(lng)) {
            if (o.isDisposal || addr.includes('đa phước')) { lat = 10.6850; lng = 106.6200; }
            else { lat = 10.8400 + idx * 0.003; lng = 106.6600 + idx * 0.002; }
          }

          const orderItems = (o.items || []).map((item: any) => {
            const pName = item.productName || item.name || 'Thực phẩm tươi sạch';
            const pUnit = resolveProductUnit(pName, item.unit);
            return {
              sku: item.sku || item.productId || 'SKU-01',
              name: pName,
              quantity: Number(item.quantity || item.requestedQuantity || 1),
              unit: pUnit,
              storageType: o.isDisposal ? ('FROZEN' as const) : ('COLD' as const),
              temperatureNote: o.isDisposal ? '-2.0°C (Xe Tải Lạnh 2.5T)' : '0 - 4°C (Thùng Lạnh)',
            };
          });

          const totalQty = orderItems.reduce((s: number, i: any) => s + (i.quantity || 1), 0);
          let boxCnt = o.packageCount || o.boxCount || o.boxes;
          if (!boxCnt && (o.notes || o.note)) {
            const boxMatch = String(o.notes || o.note).match(/(\d+)\s*(?:kiện|thùng|hộp|boxes?|cartons?)/i);
            if (boxMatch && boxMatch[1]) {
              boxCnt = parseInt(boxMatch[1], 10);
            }
          }
          const packingBoxes = calculatePackingBoxes(totalQty, boxCnt);

          const curLoc = driverLocationRef.current || { lat: 10.8354, lng: 106.6668 };
          const liveNav = calculateLiveDistance(curLoc.lat, curLoc.lng, lat, lng);

          return {
            id: o.id,
            orderCode: o.orderCode || `ECOMM-${(o.id || '').slice(0, 8).toUpperCase()}`,
            customerName: o.customerName || 'Khách hàng C.T Mart',
            customerPhone: o.customerPhone || '0901234567',
            deliveryAddress: o.customerAddress || '29, Phạm Văn Chiêu, Gò Vấp',
            latitude: lat,
            longitude: lng,
            distanceKm: liveNav.distanceKm,
            estimatedTimeMinutes: liveNav.estimatedTimeMinutes,
            codAmount: (o.isDisposal || o.paymentStatus === 'PAID') ? 0 : Number(o.totalAmount || o.codAmount || 0),
            isPaid: Boolean(o.isDisposal || o.paymentStatus === 'PAID'),
            paymentMethodText: o.isDisposal
              ? 'Xuất Tiêu Hủy (Không thu tiền)'
              : o.paymentStatus === 'PAID'
              ? 'Khách đã thanh toán (0đ COD)'
              : 'Thu hộ COD (Tiền mặt / CK tài xế)',
            timeSlotText: 'Chuyến chờ giao',
            status: 'ASSIGNED',
            sequenceOrder: Number(o.deliverySequence || (idx + 1)),
            storageType: o.isDisposal ? 'FROZEN' : 'COLD',
            items: orderItems,
            packageCount: packingBoxes,
            packageType: o.isDisposal 
              ? `${packingBoxes} Thùng Tiêu Hủy (Niêm phong QC)` 
              : `${packingBoxes} Thùng đóng gói (${totalQty} món • Khâu QC đóng gói)`,
            notes: ((o.notes || o.note || '').replace(/\[(?:ORDER_)?ID:[^\]]+\]/gi, '').trim()) || undefined,
            isOutbound: o.isOutbound,
          };
        });

        const depotCoord = { lat: 10.8354, lng: 106.6668 };
        const isInTransitNow = mappedCurrentTasks.some(t => t.status === 'IN_TRANSIT');
        const startOrigin = isInTransitNow && driverLocationRef.current
          ? driverLocationRef.current
          : depotCoord;
        const optimizedCurrentTasks = reoptimizeTasksOrder(mappedCurrentTasks, startOrigin, depotCoord);

        setTasks(optimizedCurrentTasks);
        setNextWaveTasks(mappedNextTasks);
        setNextBatchQueueCount(mappedNextTasks.length);

        // Cập nhật tripStatus nhất quán theo danh sách đơn hiện tại
        if (optimizedCurrentTasks.length === 0) {
          setTripStatus('WAITING_ACCEPT');
        } else if (optimizedCurrentTasks.every(t => t.status === 'DELIVERED' || t.status === 'FAILED')) {
          setTripStatus('RETURNING_TO_HUB');
        } else if (optimizedCurrentTasks.some(t => t.status === 'IN_TRANSIT')) {
          setTripStatus('IN_TRANSIT');
        } else {
          setTripStatus('WAITING_ACCEPT');
        }

        const currentActive = optimizedCurrentTasks.find(t => t.status === 'IN_TRANSIT');
        setActiveTask(currentActive || null);
      } else {
        // Tài xế chưa được phân bổ đơn: hiển thị danh sách trống sạch sẽ, tuyệt đối không chèn đơn giả / đơn người khác
        setTasks([]);
        setNextWaveTasks([]);
        setActiveTask(null);
        setNextBatchQueueCount(0);
        setTripStatus('WAITING_ACCEPT');
      }
    } catch (err) {
      console.warn('[DriverTaskContext] Lỗi tải danh sách đơn hàng, giữ nguyên dữ liệu hiện tại:', err);
    }
  }, [isAuthenticated, driverProfile, completedTaskIds, inTransitTaskIds, failedTaskIds, currentTripNumber, isBatchDeparted, currentTripLockedIds]);

  useEffect(() => {
    // Không chạy sync hay socket khi chưa đăng nhập hoặc đang kiểm tra phiên
    if (!isAuthenticated || isSessionChecking) {
      return;
    }

    // 1. Initial fetch immediately
    fetchLiveAssignedOrders();

    // 2. Real-time WebSocket connection to Order Gateway (:3004 or Nginx HTTPS proxy)
    let socket: any = null;
    try {
      socket = io(API_CONFIG.ORDER_SERVICE, {
        transports: ['websocket', 'polling'],
        reconnectionAttempts: 15,
        reconnectionDelay: 1000,
      });

      socket.on('connect', () => {
        fetchLiveAssignedOrders();
      });

      socket.on('order_status_updated', () => {
        fetchLiveAssignedOrders();
      });

      socket.on('order_cancelled', () => {
        fetchLiveAssignedOrders();
      });

      socket.on('outbound_order_updated', () => {
        fetchLiveAssignedOrders();
      });

      socket.on('new_order', () => {
        fetchLiveAssignedOrders();
      });

      socket.on('all_alerts', () => {
        fetchLiveAssignedOrders();
      });
    } catch (e) {
      // Socket fallback
    }

    // 3. Fallback polling
    const interval = setInterval(fetchLiveAssignedOrders, 4000);

    return () => {
      clearInterval(interval);
      if (socket) {
        try {
          socket.disconnect();
        } catch (err) {}
      }
    };
  }, [isAuthenticated, isSessionChecking, fetchLiveAssignedOrders]);

  // Real-time Phone GPS Hardware Tracking with Telemetry Throttle & Safe Polyfill Cleanup
  useEffect(() => {
    let locationSub: any = null;
    let isMounted = true;

    async function startLocationTracking() {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;

        const currentPos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });

        if (isMounted && currentPos && currentPos.coords) {
          setCurrentDriverLocation({
            lat: currentPos.coords.latitude,
            lng: currentPos.coords.longitude,
            speedKmh: Math.round((currentPos.coords.speed || 0) * 3.6),
            updatedAt: Date.now(),
          });

          const telemetry: TelemetryPayload = {
            driverId: driverProfile.id,
            driverName: driverProfile.name,
            phone: driverProfile.phone,
            licensePlate: driverProfile.licensePlate,
            lat: currentPos.coords.latitude,
            lng: currentPos.coords.longitude,
            speedKmh: Math.round((currentPos.coords.speed || 0) * 3.6),
            tempC: driverProfile.currentTemp,
            isOnline: driverProfile.isOnline,
            currentOrderId: activeTask?.id || null,
            orderCode: activeTask?.orderCode || null,
            currentCustomerName: activeTask?.customerName || null,
            currentCustomerAddress: activeTask?.deliveryAddress || null,
            status: tripStatus === 'RETURNING_TO_HUB' ? 'RETURNING' : activeTask ? 'DELIVERING' : 'IDLE',
            warehouseCode: driverProfile.warehouseCode,
          };
          driverApi.sendTelemetry(telemetry);
        }

        locationSub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 4000,
            distanceInterval: 10,
          },
          (loc) => {
            if (!isMounted || !loc.coords) return;
            
            setCurrentDriverLocation({
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
              speedKmh: Math.round((loc.coords.speed || 0) * 3.6),
              updatedAt: Date.now(),
            });

            const now = Date.now();
            if (now - lastTelemetryTime.current < 2500) return; // Throttle to max once per 2.5s
            lastTelemetryTime.current = now;

            const telemetry: TelemetryPayload = {
              driverId: driverProfile.id,
              driverName: driverProfile.name,
              phone: driverProfile.phone,
              licensePlate: driverProfile.licensePlate,
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
              speedKmh: Math.round((loc.coords.speed || 0) * 3.6),
              tempC: driverProfile.currentTemp,
              isOnline: driverProfile.isOnline,
              currentOrderId: activeTask?.id || null,
              orderCode: activeTask?.orderCode || null,
              currentCustomerName: activeTask?.customerName || null,
              currentCustomerAddress: activeTask?.deliveryAddress || null,
              status: tripStatus === 'RETURNING_TO_HUB' ? 'RETURNING' : activeTask ? 'DELIVERING' : 'IDLE',
              warehouseCode: driverProfile.warehouseCode,
            };
            driverApi.sendTelemetry(telemetry);
          }
        );
      } catch (err) {
        // Location permission or simulation fallback
      }
    }

    if (isAuthenticated && driverProfile.isOnline) {
      startLocationTracking();
    }

    return () => {
      isMounted = false;
      if (locationSub) {
        try {
          if (typeof locationSub.remove === 'function') {
            locationSub.remove();
          }
        } catch (e) {
          // Safe catch for Expo Web LocationEventEmitter polyfill differences
        }
      }
    };
  }, [isAuthenticated, driverProfile.isOnline, activeTask, tripStatus, driverProfile.currentTemp, driverProfile.warehouseCode]);

  const login = async (emailOrPhone: string, pass: string = ''): Promise<{ success: boolean; message?: string }> => {
    const cleanInput = emailOrPhone.trim();

    // 1. Authenticate with User Service to obtain JWT and verify DRIVER role
    const authResult = await driverApi.login(cleanInput, pass);
    if (!authResult || !authResult.success || !authResult.token) {
      console.warn(`[DriverAuth] Đăng nhập thất bại cho "${emailOrPhone}": ${authResult?.error || 'Unauthorized'}`);
      return {
        success: false,
        message: authResult?.error || 'Số điện thoại/Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại!',
      };
    }
    const token = authResult.token;
    const remoteUser = authResult.user;

    if (String(remoteUser?.role || '').toUpperCase() !== 'DRIVER') {
      setAuthToken(null);
      return {
        success: false,
        message: 'Tài khoản này không thuộc vai trò Tài xế giao nhận. Vui lòng đăng nhập bằng tài khoản Tài xế!',
      };
    }

    const warehouseCode = remoteUser?.warehouseCode || 'WH-006';
    const warehouseName = warehouseCode === 'WH-001'
      ? 'Kho Quận 12 (WH-001)'
      : warehouseCode === 'WH-002'
      ? 'Kho Thủ Đức (WH-002)'
      : warehouseCode === 'WH-005'
      ? 'Kho Bình Thạnh (WH-005)'
      : 'Tổng Kho Gò Vấp (350 Quang Trung)';

    // Parse vehicle info from assignedZone if licensePlate / vehicleType are null in DB, stripping emojis
    const cleanZone = String(remoteUser?.assignedZone || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .trim();
    const plateMatch = cleanZone.match(/\(([^)]+)\)/);
    const parsedPlate = plateMatch ? plateMatch[1].trim() : '';
    const parsedVehicle = cleanZone.replace(/\([^)]*\)/g, '').trim();

    const finalProfile: DriverProfile = {
      id: remoteUser?.code || String(remoteUser?.id || 'DRV-001'),
      name: (remoteUser?.fullName || remoteUser?.name || 'Tài xế C.T Mart').replace(/\s*\(Tài xế[^)]*\)/i, '').trim(),
      phone: remoteUser?.phone || emailOrPhone,
      email: remoteUser?.email,
      role: 'DRIVER',
      licensePlate: remoteUser?.licensePlate || parsedPlate || '59-V1 888.99',
      vehicleType: normalizeDriverVehicle(remoteUser?.vehicleType || parsedVehicle || 'Xe Máy Lạnh'),
      warehouseCode,
      warehouseName,
      isOnline: true,
      currentTemp: remoteUser?.currentTemp !== undefined && remoteUser?.currentTemp !== null ? Number(remoteUser.currentTemp) : 3.2,
      targetTempMin: remoteUser?.targetTempMin !== undefined && remoteUser?.targetTempMin !== null ? Number(remoteUser.targetTempMin) : 0.0,
      targetTempMax: remoteUser?.targetTempMax !== undefined && remoteUser?.targetTempMax !== null ? Number(remoteUser.targetTempMax) : 4.0,
      rating: remoteUser?.rating ? Number(remoteUser.rating) : 4.95,
      completedTasksToday: remoteUser?.tasksCompleted ? Number(remoteUser.tasksCompleted) : 0,
      totalEarningsToday: remoteUser?.totalEarningsToday ? Number(remoteUser.totalEarningsToday) : 0,
      token,
    };

    // Dọn dẹp dữ liệu chuyến cũ
    setTasks([]);
    setNextWaveTasks([]);
    setActiveTask(null);
    setCompletedTaskIds(new Set());
    setInTransitTaskIds(new Set());
    setIsBatchDeparted(false);
    setCurrentTripLockedIds(new Set());

    // Thiết lập phiên đăng nhập
    setDriverProfile(finalProfile);
    setIsAuthenticated(true);
    setAuthToken(token);

    try {
      const dId = finalProfile.id || '';
      const now = Date.now();
      await storageHelper.saveItem(DRIVER_SESSION_KEY, JSON.stringify({
        token,
        profile: finalProfile,
        loginAt: now,
        expiresAt: now + SESSION_TTL_MS,
      }));
      await storageHelper.removeItem(`sfwms_driver_batch_departed_${dId}`);
      await storageHelper.removeItem(`sfwms_driver_locked_trip_ids_${dId}`);
      await storageHelper.removeItem(`sfwms_driver_trip_number_${dId}`);
      await storageHelper.removeItem(`sfwms_driver_intransit_ids_${dId}`);
    } catch (e) {
      console.warn('Lỗi lưu phiên đăng nhập:', e);
    }

    return { success: true };
  };

  const logout = () => {
    setIsAuthenticated(false);
    setAuthToken(null);
    setDriverProfile(DEFAULT_PROFILE);
    setTasks([]);
    setNextWaveTasks([]);
    setActiveTask(null);
    setCompletedTaskIds(new Set());
    setInTransitTaskIds(new Set());
    setIsBatchDeparted(false);
    setCurrentTripLockedIds(new Set());
    try {
      const dId = driverProfile.id || '';
      storageHelper.removeItem(DRIVER_SESSION_KEY);
      storageHelper.removeItem(`sfwms_driver_batch_departed_${dId}`);
      storageHelper.removeItem(`sfwms_driver_locked_trip_ids_${dId}`);
      storageHelper.removeItem(`sfwms_driver_trip_number_${dId}`);
      storageHelper.removeItem(`sfwms_driver_intransit_ids_${dId}`);
    } catch (e) {}
  };

  const toggleOnline = () => {
    setDriverProfile(prev => ({ ...prev, isOnline: !prev.isOnline }));
  };

  const updateContainerTemp = (temp: number) => {
    setDriverProfile(prev => ({ ...prev, currentTemp: temp }));
  };

  // 1. Nhận trọn bộ danh sách đơn hàng của đợt phân bổ
  const acceptBatchTrip = () => {
    setTripStatus('IN_TRANSIT');
  };

  // 2. Về tới kho -> Nộp COD & Nhận Chuyến tiếp theo
  const arrivedAtHubAndStartNextBatch = () => {
    const nextTrip = currentTripNumber + 1;
    setCurrentTripNumber(nextTrip);
    setTripStatus('IN_TRANSIT');
    setIsLoadedOnVehicle(true);
    setIsBatchDeparted(false);
    setActiveTask(null);

    const finishedIds = tasks
      .filter(t => t.status === 'DELIVERED' || t.status === 'FAILED')
      .flatMap(t => [t.id, t.orderCode])
      .filter(Boolean);

    const dId = driverProfile?.id || 'default';
    finishedIds.forEach(id => acknowledgedTripSet.add(id));
    storageHelper.saveItem(`sfwms_driver_ack_trip_ids_${dId}`, JSON.stringify(Array.from(acknowledgedTripSet)));

    // Promote next wave tasks into active current trip tasks
    const newLocked = new Set(nextWaveTasks.flatMap(t => [t.id, t.orderCode]).filter(Boolean));
    setCurrentTripLockedIds(newLocked);
    setTasks(nextWaveTasks);
    setNextWaveTasks([]);
    setNextBatchQueueCount(0);
    setInTransitTaskIds(new Set());
    setCompletedTaskIds(new Set());
    setFailedTaskIds(new Set());

    storageHelper.saveItem(`sfwms_driver_trip_number_${dId}`, String(nextTrip));
    storageHelper.saveItem(`sfwms_driver_batch_departed_${dId}`, JSON.stringify(false));
    storageHelper.saveItem(`sfwms_driver_locked_trip_ids_${dId}`, JSON.stringify(Array.from(newLocked)));
    storageHelper.removeItem(`sfwms_driver_intransit_ids_${dId}`);
    storageHelper.removeItem(`sfwms_driver_completed_ids_${dId}`);
    storageHelper.removeItem(`sfwms_driver_failed_ids_${dId}`);

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem('sfwms_driver_trip_number', String(nextTrip));
        window.localStorage.setItem('sfwms_driver_batch_departed', JSON.stringify(false));
        window.localStorage.setItem('sfwms_driver_locked_trip_ids', JSON.stringify(Array.from(newLocked)));
        window.localStorage.removeItem('sfwms_driver_intransit_ids');
        window.localStorage.removeItem('sfwms_driver_completed_ids');
        window.localStorage.removeItem('sfwms_driver_failed_ids');
      } catch (e) {}
    }
  };

  const startBatchDelivery = async () => {
    setIsLoadedOnVehicle(true);
    setIsBatchDeparted(true);

    const toStart = tasks.filter(t => t.status === 'ASSIGNED');
    const newIds = toStart.flatMap(t => [t.id, t.orderCode]).filter(Boolean);

    // Lock all current tasks into this trip so subsequent orders roll over to next wave
    const allCurrentIds = new Set(tasks.flatMap(t => [t.id, t.orderCode]).filter(Boolean));
    setCurrentTripLockedIds(allCurrentIds);

    const dId = driverProfile?.id || 'default';
    storageHelper.saveItem(`sfwms_driver_batch_departed_${dId}`, JSON.stringify(true));
    storageHelper.saveItem(`sfwms_driver_locked_trip_ids_${dId}`, JSON.stringify(Array.from(allCurrentIds)));

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem('sfwms_driver_batch_departed', JSON.stringify(true));
        window.localStorage.setItem('sfwms_driver_locked_trip_ids', JSON.stringify(Array.from(allCurrentIds)));
      } catch (e) {}
    }

    setInTransitTaskIds(prev => {
      const updated = new Set([...prev, ...newIds]);
      storageHelper.saveItem(`sfwms_driver_intransit_ids_${dId}`, JSON.stringify(Array.from(updated)));
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem('sfwms_driver_intransit_ids', JSON.stringify(Array.from(updated)));
        } catch (e) {}
      }
      return updated;
    });

    setTasks(prev => prev.map(t => (t.status === 'ASSIGNED' ? { ...t, status: 'IN_TRANSIT' } : t)));
    
    // Sync with backend for all assigned orders
    if (toStart.length > 0) {
      setActiveTask({ ...toStart[0], status: 'IN_TRANSIT' });
      await Promise.all(
        toStart.map(async (t) => {
          await driverApi.syncOrderStatus(t.id, 'DELIVERING', {
            destination: t.deliveryAddress,
            customerName: t.customerName,
          }).catch(() => {});
          const ok = await driverApi.syncOutboundStatus(t.id, 'IN_TRANSIT').catch(() => false);
          if (!ok && t.orderCode) {
            await driverApi.syncOutboundStatus(t.orderCode, 'IN_TRANSIT').catch(() => false);
          }
        })
      );
    }
  };

  const startDelivery = async (taskId: string) => {
    setIsBatchDeparted(true);

    const cleanTargetId = (taskId || '').toLowerCase();
    const target = tasks.find(t => 
      t.id === taskId || 
      t.id?.toLowerCase() === cleanTargetId || 
      (t.orderCode && t.orderCode.toLowerCase().includes(cleanTargetId))
    );
    const newIds = [taskId, cleanTargetId, target?.id || '', target?.orderCode || ''].filter(Boolean);

    // Lock all current tasks into this trip
    const allCurrentIds = new Set(tasks.flatMap(t => [t.id, t.orderCode]).filter(Boolean));
    setCurrentTripLockedIds(allCurrentIds);

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem('sfwms_driver_batch_departed', JSON.stringify(true));
        window.localStorage.setItem('sfwms_driver_locked_trip_ids', JSON.stringify(Array.from(allCurrentIds)));
      } catch (e) {}
    }

    setInTransitTaskIds(prev => {
      const updated = new Set([...prev, ...newIds]);
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem('sfwms_driver_intransit_ids', JSON.stringify(Array.from(updated)));
        } catch (e) {}
      }
      return updated;
    });

    // If the task has matching destination orders, start them all together or start this task
    setTasks(prev =>
      prev.map(t => (
        t.id === taskId || 
        t.id?.toLowerCase() === cleanTargetId || 
        (target?.orderCode && t.orderCode === target.orderCode)
          ? { ...t, status: 'IN_TRANSIT' } 
          : t
      ))
    );
    if (target) {
      setActiveTask({ ...target, status: 'IN_TRANSIT' });

      // Sync DELIVERING status to order-service via driverApi
      await driverApi.syncOrderStatus(target.id, 'DELIVERING', {
        destination: target.deliveryAddress,
        customerName: target.customerName,
      }).catch(() => {});
      await driverApi.syncOutboundStatus(target.id, 'IN_TRANSIT').catch(() => {});

      // Immediate telemetry broadcast
      await driverApi.sendTelemetry({
        driverId: driverProfile.id,
        driverName: driverProfile.name,
        phone: driverProfile.phone,
        licensePlate: driverProfile.licensePlate,
        lat: target.latitude || 10.8492,
        lng: target.longitude || 106.6543,
        speedKmh: 28,
        tempC: driverProfile.currentTemp,
        isOnline: true,
        currentOrderId: target.id,
        orderCode: target.orderCode,
        currentCustomerName: target.customerName,
        currentCustomerAddress: target.deliveryAddress,
        status: 'DELIVERING',
        warehouseCode: driverProfile.warehouseCode,
      }).catch(() => {});
    }
  };

  const completeDelivery = async (taskId: string, proofImageUri?: string) => {
    const timeNow = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' Hôm nay';
    const targetTask = tasks.find(t => t.id === taskId || t.orderCode === taskId);
    const rawKeys = [taskId, targetTask?.id || '', targetTask?.orderCode || ''].filter(Boolean);
    const completedIds: string[] = [];
    rawKeys.forEach(k => {
      completedIds.push(k);
      const cleanK = k.replace(/^ECOMM-/, '').replace(/^OB-/, '');
      if (cleanK) completedIds.push(cleanK);
    });

    const dId = driverProfile?.id || 'default';

    // Track completed ID locally
    setCompletedTaskIds(prev => {
      const updated = new Set([...prev, ...completedIds]);
      storageHelper.saveItem(`sfwms_driver_completed_ids_${dId}`, JSON.stringify(Array.from(updated)));
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem('sfwms_driver_completed_ids', JSON.stringify(Array.from(updated)));
        } catch (e) {}
      }
      return updated;
    });

    // Remove from inTransitTaskIds
    setInTransitTaskIds(prev => {
      const updated = new Set(prev);
      completedIds.forEach(id => updated.delete(id));
      storageHelper.saveItem(`sfwms_driver_intransit_ids_${dId}`, JSON.stringify(Array.from(updated)));
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem('sfwms_driver_intransit_ids', JSON.stringify(Array.from(updated)));
        } catch (e) {}
      }
      return updated;
    });

    // Clear active task if matching
    if (activeTask?.id === taskId) {
      setActiveTask(null);
    }

    const updatedTasks = tasks.map(t =>
      t.id === taskId
        ? { ...t, status: 'DELIVERED' as TaskStatus, deliveredAt: timeNow, proofImageUri }
        : t
    );
    setTasks(updatedTasks);

    setDriverProfile(prev => ({
      ...prev,
      completedTasksToday: prev.completedTasksToday + 1,
      totalEarningsToday: prev.totalEarningsToday + 35000,
    }));

    // Check if that was the last delivery in current batch -> Trigger Return-to-Hub
    const remainingAfterThis = updatedTasks.filter(t => t.status !== 'DELIVERED' && t.status !== 'FAILED');
    if (remainingAfterThis.length === 0) {
      setTripStatus('RETURNING_TO_HUB');
    }

    // Telemetry update
    driverApi.sendTelemetry({
      driverId: driverProfile.id,
      driverName: driverProfile.name,
      phone: driverProfile.phone,
      licensePlate: driverProfile.licensePlate,
      lat: targetTask?.latitude || 10.8492,
      lng: targetTask?.longitude || 106.6543,
      speedKmh: 0,
      tempC: driverProfile.currentTemp,
      isOnline: true,
      currentOrderId: null,
      orderCode: null,
      currentCustomerName: null,
      currentCustomerAddress: null,
      status: remainingAfterThis.length === 0 ? 'RETURNING' : 'DELIVERING',
      warehouseCode: driverProfile.warehouseCode,
    });

    if (targetTask) {
      const isOutbound = Boolean(
        targetTask.isOutbound ||
        targetTask.orderCode?.startsWith('OB-') ||
        targetTask.orderCode?.startsWith('XK-') ||
        targetTask.orderCode?.startsWith('OUT-') ||
        targetTask.id?.startsWith('XK-') ||
        targetTask.id?.startsWith('OB-') ||
        (targetTask as any).isOutbound
      );
      const driverPayload = {
        podPhotoUrl: proofImageUri,
        isPaid: true,
        codCollectedAmount: targetTask.codAmount || 0,
        driverId: driverProfile.id,
        driverName: driverProfile.name,
        driverPhone: driverProfile.phone,
        driverPlate: driverProfile.licensePlate,
      };

      // Save POD photo to localStorage for instant local/cross-tab display
      if (typeof window !== 'undefined' && window.localStorage && proofImageUri) {
        try {
          const raw = window.localStorage.getItem('sfwms_pod_photos') || '{}';
          const podMap = JSON.parse(raw);
          completedIds.forEach(k => {
            podMap[k] = proofImageUri;
          });
          window.localStorage.setItem('sfwms_pod_photos', JSON.stringify(podMap));
        } catch (e) {}
      }

      // Comprehensive dual-service sync with all identifier variants
      const syncPayload = { ...driverPayload, orderCode: targetTask.orderCode };
      await Promise.all([
        driverApi.syncOutboundStatus(targetTask.id, 'DELIVERED', syncPayload),
        targetTask.orderCode && targetTask.orderCode !== targetTask.id
          ? driverApi.syncOutboundStatus(targetTask.orderCode, 'DELIVERED', syncPayload)
          : Promise.resolve(true),
        driverApi.syncOrderStatus(targetTask.id, 'COMPLETED', syncPayload),
        targetTask.orderCode && targetTask.orderCode !== targetTask.id
          ? driverApi.syncOrderStatus(targetTask.orderCode, 'COMPLETED', syncPayload)
          : Promise.resolve(true),
      ]).catch(() => {});
    }
  };

  const completeBatchDelivery = async (taskIds: string[], proofImageUri?: string) => {
    if (!taskIds || taskIds.length === 0) return;
    const timeNow = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' Hôm nay';
    
    // Find all target tasks
    const targetTasks = tasks.filter(t => taskIds.includes(t.id) || (t.orderCode && taskIds.includes(t.orderCode)));
    const allCompletedKeys: string[] = [];
    targetTasks.forEach(t => {
      allCompletedKeys.push(t.id);
      if (t.orderCode) allCompletedKeys.push(t.orderCode);
      const cleanTId = t.id.replace(/^ECOMM-/, '').replace(/^OB-/, '');
      if (cleanTId) allCompletedKeys.push(cleanTId);
      if (t.orderCode) {
        const cleanTCode = t.orderCode.replace(/^ECOMM-/, '').replace(/^OB-/, '');
        if (cleanTCode) allCompletedKeys.push(cleanTCode);
      }
    });
    taskIds.forEach(id => {
      allCompletedKeys.push(id);
      const cleanId = id.replace(/^ECOMM-/, '').replace(/^OB-/, '');
      if (cleanId) allCompletedKeys.push(cleanId);
    });

    // Track completed IDs locally
    setCompletedTaskIds(prev => {
      const updated = new Set([...prev, ...allCompletedKeys]);
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem('sfwms_driver_completed_ids', JSON.stringify(Array.from(updated)));
        } catch (e) {}
      }
      return updated;
    });

    // Remove from inTransitTaskIds
    setInTransitTaskIds(prev => {
      const updated = new Set(prev);
      allCompletedKeys.forEach(id => updated.delete(id));
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem('sfwms_driver_intransit_ids', JSON.stringify(Array.from(updated)));
        } catch (e) {}
      }
      return updated;
    });

    if (activeTask && allCompletedKeys.includes(activeTask.id)) {
      setActiveTask(null);
    }

    const updatedTasks = tasks.map(t => {
      if (allCompletedKeys.includes(t.id) || (t.orderCode && allCompletedKeys.includes(t.orderCode))) {
        return { ...t, status: 'DELIVERED' as TaskStatus, deliveredAt: timeNow, proofImageUri };
      }
      return t;
    });
    setTasks(updatedTasks);

    setDriverProfile(prev => ({
      ...prev,
      completedTasksToday: prev.completedTasksToday + targetTasks.length,
      totalEarningsToday: prev.totalEarningsToday + (35000 * targetTasks.length),
    }));

    const remainingAfterThis = updatedTasks.filter(t => t.status !== 'DELIVERED' && t.status !== 'FAILED');
    if (remainingAfterThis.length === 0) {
      setTripStatus('RETURNING_TO_HUB');
    }

    // Update localStorage pod photos for all completed tasks
    if (typeof window !== 'undefined' && window.localStorage && proofImageUri) {
      try {
        const raw = window.localStorage.getItem('sfwms_pod_photos') || '{}';
        const podMap = JSON.parse(raw);
        allCompletedKeys.forEach(k => {
          podMap[k] = proofImageUri;
        });
        window.localStorage.setItem('sfwms_pod_photos', JSON.stringify(podMap));
      } catch (e) {}
    }

    // Sync with backend services for each task in parallel
    await Promise.all(
      targetTasks.map(async (task) => {
        const isOutbound = Boolean(
          task.isOutbound ||
          task.orderCode?.startsWith('OB-') ||
          task.orderCode?.startsWith('XK-') ||
          task.orderCode?.startsWith('OUT-') ||
          task.id?.startsWith('XK-') ||
          task.id?.startsWith('OB-') ||
          (task as any).isOutbound
        );
        const driverPayload = {
          podPhotoUrl: proofImageUri,
          isPaid: true,
          codCollectedAmount: task.codAmount || 0,
          driverId: driverProfile.id,
          driverName: driverProfile.name,
          driverPhone: driverProfile.phone,
          driverPlate: driverProfile.licensePlate,
        };

        const syncPayload = { ...driverPayload, orderCode: task.orderCode };
        await Promise.all([
          driverApi.syncOutboundStatus(task.id, 'DELIVERED', syncPayload),
          task.orderCode && task.orderCode !== task.id
            ? driverApi.syncOutboundStatus(task.orderCode, 'DELIVERED', syncPayload)
            : Promise.resolve(true),
          driverApi.syncOrderStatus(task.id, 'COMPLETED', syncPayload),
          task.orderCode && task.orderCode !== task.id
            ? driverApi.syncOrderStatus(task.orderCode, 'COMPLETED', syncPayload)
            : Promise.resolve(true),
        ]).catch(() => {});
      })
    );

    // Telemetry update
    const firstTask = targetTasks[0];
    driverApi.sendTelemetry({
      driverId: driverProfile.id,
      driverName: driverProfile.name,
      phone: driverProfile.phone,
      licensePlate: driverProfile.licensePlate,
      lat: firstTask?.latitude || 10.8492,
      lng: firstTask?.longitude || 106.6543,
      speedKmh: 0,
      tempC: driverProfile.currentTemp,
      isOnline: true,
      currentOrderId: null,
      orderCode: null,
      currentCustomerName: null,
      currentCustomerAddress: null,
      status: remainingAfterThis.length === 0 ? 'RETURNING' : 'DELIVERING',
      warehouseCode: driverProfile.warehouseCode,
    });
  };

  const reportDeliveryFailure = async (taskId: string, reason: string, photoUrl?: string) => {
    const targetTask = tasks.find(t => t.id === taskId || t.orderCode === taskId);
    const orderCode = targetTask?.orderCode || taskId;
    const dId = driverProfile?.id || '';

    // 1. Xóa khỏi danh sách đang giao (inTransitTaskIds)
    setInTransitTaskIds(prev => {
      const updated = new Set(prev);
      updated.delete(taskId);
      if (targetTask?.id) updated.delete(targetTask.id);
      if (targetTask?.orderCode) updated.delete(targetTask.orderCode);
      if (dId) {
        storageHelper.saveItem(`sfwms_driver_intransit_ids_${dId}`, JSON.stringify(Array.from(updated)));
      }
      return updated;
    });

    // 2. Thêm vào danh sách sự cố / hàng hoàn (failedTaskIds)
    setFailedTaskIds(prev => {
      const updated = new Set(prev);
      updated.add(taskId);
      if (targetTask?.id) updated.add(targetTask.id);
      if (targetTask?.orderCode) updated.add(targetTask.orderCode);
      if (dId) {
        storageHelper.saveItem(`sfwms_driver_failed_ids_${dId}`, JSON.stringify(Array.from(updated)));
      }
      return updated;
    });

    // 3. Cập nhật state tasks
    const updatedTasks = tasks.map(t =>
      t.id === taskId || t.orderCode === orderCode
        ? {
            ...t,
            status: 'FAILED' as TaskStatus,
            notes: `[HÀNG HOÀN] ${reason}`,
            failureReason: reason,
            failurePhotoUrl: photoUrl,
          }
        : t
    );
    setTasks(updatedTasks);

    // Kiểm tra nếu tất cả đơn trong chuyến hiện tại đã giao xong hoặc đã báo hoàn -> Chuyển sang hoàn tất chuyến
    const remainingAfterThis = updatedTasks.filter(t => t.status !== 'DELIVERED' && t.status !== 'FAILED');
    if (remainingAfterThis.length === 0) {
      setTripStatus('RETURNING_TO_HUB');
    }

    if (activeTask?.id === taskId || activeTask?.orderCode === orderCode) {
      setActiveTask(null);
    }

    const failurePayload = {
      failureReason: reason,
      failurePhotoUrl: photoUrl,
      reason,
      photoUrl,
      returnToWarehouse: true,
      driverId: driverProfile.id,
      driverName: driverProfile.name,
      driverPhone: driverProfile.phone,
      driverPlate: driverProfile.licensePlate,
    };

    // 4. Đồng bộ trạng thái RETURN_TO_WAREHOUSE lên máy chủ
    try {
      await Promise.all([
        driverApi.syncOutboundStatus(taskId, 'RETURN_TO_WAREHOUSE', failurePayload),
        orderCode && orderCode !== taskId
          ? driverApi.syncOutboundStatus(orderCode, 'RETURN_TO_WAREHOUSE', failurePayload)
          : Promise.resolve(true),
        driverApi.reportFailure(orderCode, reason, photoUrl),
        taskId && taskId !== orderCode
          ? driverApi.reportFailure(taskId, reason, photoUrl)
          : Promise.resolve(true),
      ]);
    } catch (err) {
      console.warn('Lỗi đồng bộ hàng hoàn lên máy chủ:', err);
    }
  };

  const assignedTasks = tasks.filter(t => t.status === 'ASSIGNED');
  const inTransitTasks = tasks.filter(t => t.status === 'IN_TRANSIT');
  const deliveredTasks = tasks.filter(t => t.status === 'DELIVERED');
  const failedTasks = tasks.filter(t => t.status === 'FAILED');

  const totalCodCollectedCurrentTrip = deliveredTasks.reduce((sum, t) => sum + (t.codAmount || 0), 0);

  const totalCurrentTripWeightKg = tasks.reduce((sum, t) => {
    const itemsCount = (t.items || []).reduce((qSum, i) => qSum + (i.quantity || 1), 0);
    return sum + Math.max(1.5, itemsCount * 1.2);
  }, 0);

  return (
    <DriverTaskContext.Provider
      value={{
        driverProfile,
        isAuthenticated,
        isSessionChecking,
        login,
        logout,
        toggleOnline,
        updateContainerTemp,
        tasks,
        activeTask,
        setActiveTask,
        startDelivery,
        completeDelivery,
        completeBatchDelivery,
        reportDeliveryFailure,
        assignedTasks,
        inTransitTasks,
        deliveredTasks,
        failedTasks,
        refreshTasks: fetchLiveAssignedOrders,

        // Live GPS
        currentDriverLocation,

        // Closed-loop batch lifecycle & Loading state
        currentTripNumber,
        tripStatus,
        isLoadedOnVehicle,
        confirmLoadOntoVehicle,
        startBatchDelivery,
        acceptBatchTrip,
        arrivedAtHubAndStartNextBatch,
        nextWaveTasks,
        nextBatchQueueCount,
        totalCodCollectedCurrentTrip,
        totalCurrentTripWeightKg: Number(totalCurrentTripWeightKg.toFixed(1)),
      }}
    >
      {children}
    </DriverTaskContext.Provider>
  );
};

export const useDriverTask = () => {
  const context = useContext(DriverTaskContext);
  if (!context) throw new Error('useDriverTask must be used within DriverTaskProvider');
  return context;
};
