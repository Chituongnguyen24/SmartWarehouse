import { zoneFor } from '../../../../../../shared/pick-path';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Boxes,
  ScanBarcode,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  Snowflake,
  Clock,
  ArrowRight,
  Radio,
  Compass,
  Layers,
  ChevronRight,
  TrendingDown,
  ExternalLink,
  RefreshCw,
  PackageCheck,
  Truck,
  Lock,
  Wifi,
  WifiOff,
  Inbox,
  Volume2,
  VolumeX,
  FileSpreadsheet,
  Key,
  X,
  MoreVertical,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Play,
  Square,
  SkipForward,
} from 'lucide-react';
import { PickingItem } from '@/types';
import { CameraScannerModal } from '@/shared';
import { Mobile3DWarehouseView } from '@/features/picking';
import { formatStandardShelfLocation, resolveStorageZone } from '@/features/picking';
import { ShiftHandoverModal } from '@/features/dashboard';
import { IncidentReportModal } from '@/features/dashboard';
import { optimizePickingRoute } from '@/features/picking';
import { useHardwareScanner } from '@/features/picking';
import { voiceAssistant } from '@/features/picking';
import {
  fetchOutboundOrders,
  fetchInventoryLots,
  fetchProducts,
  confirmOutboundOrder,
  confirmPickingApi,
  updateOutboundStatus,
  updatePickedItemsApi,
  suggestSubstitutionsApi,
  substituteOutboundItemApi,
  cancelOutboundOrderApi,
  confirmPutawayApi,
  SubstitutionSuggestion,
  ApiOutboundOrder,
  locateShelfIotApi,
  chirpShelfIotApi,
  completeShelfIotApi,
  stopShelfIotApi,
  getIotShelvesStatusApi,
  extractDemoIotShelf,
  DemoIotShelfCode,
  API_URLS,
} from '@/shared';
import { useStaffWebSocket } from '@/features/dashboard';
import { useAuth } from '@/features/auth';

export const PickingWave: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetOrderId = searchParams.get('orderId');
  const targetItemId = searchParams.get('itemId');

  const { user, activeWarehouse } = useAuth();
  const effectiveWhCode = user?.warehouseCode || activeWarehouse || 'WH-006';
  const { isConnected, activeLocks, lockOrder, unlockOrder, lastEvent } = useStaffWebSocket();

  const [activeTab, setActiveTab] = useState<'3D_MAP' | 'ITEMS_LIST'>('ITEMS_LIST');
  const [itemFilterTab, setItemFilterTab] = useState<'ALL' | 'PENDING' | 'PICKED'>('PENDING');
  const [items, setItems] = useState<PickingItem[]>([]);
  const [allWaveItems, setAllWaveItems] = useState<PickingItem[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string>('ALL');
  const [availableOrders, setAvailableOrders] = useState<ApiOutboundOrder[]>([]);
  const [putawayOrders, setPutawayOrders] = useState<ApiOutboundOrder[]>([]);
  const [cancelledNoticeCodes, setCancelledNoticeCodes] = useState<string[]>([]);
  const prevPickingMapRef = React.useRef<Map<string, string>>(new Map());
  const [liveLots, setLiveLots] = useState<any[]>([]);
  const [liveProducts, setLiveProducts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [activeScanItem, setActiveScanItem] = useState<PickingItem | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<{ type: 'SUCCESS' | 'ERROR'; text: string } | null>(null);
  const [isConfirmingOutbound, setIsConfirmingOutbound] = useState<boolean>(false);

  // Enterprise Modals & Voice Guidance States
  const [isVoiceEnabled, setIsVoiceEnabled] = useState<boolean>(true);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState<boolean>(false);
  const [isIncidentModalOpen, setIsIncidentModalOpen] = useState<boolean>(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState<boolean>(false);
  const [expandedPickedIds, setExpandedPickedIds] = useState<Record<string, boolean>>({});
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);

  const formatCleanShelf = (raw?: string): string => {
    if (!raw) return 'Kệ A1';
    return raw
      .replace(/^(?:Kệ\s+)?(?:dry|cold|cool|frozen)-shelf-/i, 'Kệ ')
      .replace(/\s*•\s*Tầng\s*(\d+)\s*Cột\s*(\d+)/i, ' • T$1-C$2');
  };
  const [activeLocatingShelf, setActiveLocatingShelf] = useState<string | null>(null);
  const [arrivedShelf, setArrivedShelf] = useState<string | null>(null);
  const [smartkeyPingingShelf, setSmartkeyPingingShelf] = useState<string | null>(null);

  // Sequential Pick-to-Light Guided Mode (Chỉ kích hoạt LED & còi trên 3 kệ demo IoT: A1, A2, A3)
  interface GuidedIotSession {
    orderId: string;
    orderCode: string;
    itemId: string;
    shelfCode: DemoIotShelfCode;
    shelfLocation: string;
    productName: string;
    quantity: number;
    unit: string;
    step: number;
    totalSteps: number;
    baselineStopSeq: number;
    startedAt: number;
  }

  const [isAutoIotEnabled, setIsAutoIotEnabled] = useState<boolean>(true);
  const [guidedIotSession, setGuidedIotSession] = useState<GuidedIotSession | null>(null);
  const [iotCompletedOrderCode, setIotCompletedOrderCode] = useState<string | null>(null);

  const guidedSessionRef = React.useRef<GuidedIotSession | null>(null);
  const isTransitioningIotRef = React.useRef<boolean>(false);
  const iotTransitionTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemsRef = React.useRef<PickingItem[]>([]);
  const orderedItemsRef = React.useRef<PickingItem[]>([]);
  const lastSelectedOrderRef = React.useRef<string>('ALL');

  const toggleExpandPicked = (id: string) => {
    setExpandedPickedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Zone Filter State
  const [zoneFilter, setZoneFilter] = useState<'ALL' | 'DRY' | 'COOL' | 'FROZEN'>('ALL');

  // Shortage Exception Handling State
  const [shortageItem, setShortageItem] = useState<PickingItem | null>(null);
  const [shortageActualQty, setShortageActualQty] = useState<number>(0);
  const [shortageReason, setShortageReason] = useState<'OUT_OF_STOCK' | 'DAMAGED' | 'EXPIRED'>('OUT_OF_STOCK');
  const [suggestedAlternativeLots, setSuggestedAlternativeLots] = useState<SubstitutionSuggestion[]>([]);
  const [suggestedEquivalentSkus, setSuggestedEquivalentSkus] = useState<SubstitutionSuggestion[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [submittingSub, setSubmittingSub] = useState(false);

  const handleOpenShortage = (item: PickingItem) => {
    setShortageItem(item);
    setShortageActualQty(item.pickedQuantity || 0);
    setShortageReason('OUT_OF_STOCK');
    setSuggestedAlternativeLots([]);
    setSuggestedEquivalentSkus([]);
    setLoadingSubs(true);

    suggestSubstitutionsApi({
      sku: item.sku,
      warehouseCode: item.warehouseCode || 'WH-006',
      quantity: Math.max(1, Number(item.quantity || 1) - Number(item.pickedQuantity || 0)),
      excludeLotCode: item.lotCode,
    })
      .then((res) => {
        setSuggestedAlternativeLots(res.alternativeLots || []);
        setSuggestedEquivalentSkus(res.alternativeSkus || []);
      })
      .catch(() => {
        setSuggestedAlternativeLots([]);
        setSuggestedEquivalentSkus([]);
      })
      .finally(() => setLoadingSubs(false));
  };

  const handleSwitchToAlternativeLot = async (altLot: SubstitutionSuggestion) => {
    if (!shortageItem || submittingSub) return;
    const hasReservation = availableOrders.some((o) => o.id === shortageItem.orderId && o.reservationId);
    if (hasReservation && shortageItem.orderId) {
      setSubmittingSub(true);
      try {
        await substituteOutboundItemApi(shortageItem.orderId, {
          itemId: shortageItem.id,
          replacementSku: shortageItem.sku,
          preferredLotId: altLot.lotId,
          reason: shortageReason,
        });
        lotsCacheRef.current = [];
        await loadLiveData(true);
        setToastMessage({
          type: 'SUCCESS',
          text: `Đã đổi toàn bộ sang lô ${altLot.lotCode} (${formatStandardShelfLocation(altLot.slotId, altLot.zone)})`,
        });
        setShortageItem(null);
      } catch (e: any) {
        setToastMessage({ type: 'ERROR', text: e?.message || 'Không đổi được sang lô mới.' });
      } finally {
        setSubmittingSub(false);
      }
      return;
    }

    const resolved = resolveStorageZone({
      zone: altLot.zone,
      shelfLocation: altLot.slotId,
      productName: shortageItem.productName,
      sku: shortageItem.sku,
    });
    const newLoc = formatStandardShelfLocation(altLot.slotId, resolved.zone);
    const newLotCode = altLot.lotCode;
    const newZone = resolved.zone;

    setItems((prev) =>
      prev.map((it) => {
        if (it.id === shortageItem.id) {
          return {
            ...it,
            lotCode: newLotCode,
            shelfLocation: newLoc,
            zone: newZone,
          };
        }
        return it;
      }),
    );

    setToastMessage({
      type: 'SUCCESS',
      text: `Đã đổi sang lô cùng sản phẩm: ${newLotCode} tại ${newLoc}`,
    });
    setShortageItem(null);
  };

  const handleRequestSkuSubstitution = async (altSku: SubstitutionSuggestion) => {
    if (!shortageItem?.orderId || submittingSub) return;
    setSubmittingSub(true);
    try {
      await substituteOutboundItemApi(shortageItem.orderId, {
        itemId: shortageItem.id,
        replacementSku: altSku.sku,
        replacementName: altSku.productName,
        replacementUnit: altSku.unit,
        replacementPriceDiff: altSku.priceDiff,
        preferredLotId: altSku.lotId,
        reason: shortageReason,
        action: 'REQUEST',
      });
      setToastMessage({
        type: 'SUCCESS',
        text: `Đã gửi đề xuất đổi sang ${altSku.sku} lên Quản lý (chờ liên hệ khách). Tiếp tục soạn các món khác.`,
      });
      setShortageItem(null);
    } catch (e: any) {
      setToastMessage({ type: 'ERROR', text: e?.message || 'Không gửi được yêu cầu đổi món.' });
    } finally {
      setSubmittingSub(false);
    }
  };

  const handleConfirmShortage = () => {
    if (!shortageItem) return;

    const actual = Math.max(0, Number(shortageActualQty));

    if (availableOrders.some(o => o.id === shortageItem.orderId && o.reservationId)) {
      setToastMessage({type:'ERROR',text:'Lô đang giữ cho đơn. Báo quản lý kiểm kê, không tự đổi lô hoặc xác nhận thiếu.'});
      setShortageItem(null);
      return;
    }
    // Update item picked quantity
    setItems(prev =>
      prev.map(it => {
        if (it.id === shortageItem.id) {
          return {
            ...it,
            pickedQuantity: actual,
            status: 'PICKED',
          };
        }
        return it;
      })
    );

    try {
      localStorage.setItem(`citymart_picked_qty_${shortageItem.id}`, String(actual));
      if (shortageItem.orderCode) {
        localStorage.setItem(`citymart_picked_qty_${shortageItem.orderCode}_${shortageItem.sku}`, String(actual));
      }
    } catch (e) {}

    setToastMessage({
      type: 'SUCCESS',
      text: `Đã ghi nhận ngoại lệ: Lô ${shortageItem.lotCode} (${actual}/${shortageItem.quantity})`,
    });
    setShortageItem(null);
  };

  const handleLocateShelf = async (item: PickingItem) => {
    const demoShelf = extractDemoIotShelf(item.shelfLocation);
    if (!demoShelf) {
      setActiveLocatingShelf(null);
      setToastMessage({
        type: 'ERROR',
        text: `Kệ ${item.shelfLocation} không thuộc 3 kệ demo IoT (hệ thống chỉ bật đèn và còi cho Kệ A1, A2, A3).`,
      });
      voiceAssistant.playTone('ERROR');
      return;
    }

    if (activeLocatingShelf === item.shelfLocation) {
      setActiveLocatingShelf(null);
      if (guidedSessionRef.current?.itemId === item.id) {
        guidedSessionRef.current = null;
        setGuidedIotSession(null);
      }
      await stopShelfIotApi({
        warehouseCode: effectiveWhCode || 'WH-006',
        shelfCode: demoShelf,
      });
      return;
    }

    setArrivedShelf(null);

    const res = await locateShelfIotApi({
      warehouseCode: effectiveWhCode || 'WH-006',
      shelfCode: demoShelf,
      slotCode: item.shelfLocation,
      productName: item.productName,
      qty: item.quantity,
      orderId: item.orderCode || item.orderId || 'WAVE-PICK',
    });

    if (res && res.success === false) {
      setActiveLocatingShelf(null);
      setToastMessage({
        type: 'ERROR',
        text: res.message || `Kệ ${item.shelfLocation} không thuộc phạm vi IoT (chỉ hỗ trợ Kệ A1, A2, A3).`,
      });
      voiceAssistant.playTone('ERROR');
      return;
    }

    setActiveLocatingShelf(item.shelfLocation);
    voiceAssistant.playTone('LOCATE');
  };

  // Smartkey Horn Chirp (Bóp còi tìm kệ như Smartkey ô tô / xe máy)
  const handleSmartkeyChirp = async (item: PickingItem) => {
    setSmartkeyPingingShelf(item.shelfLocation);
    // Play realistic car/motorbike key-fob double chirp sound ("Pip-Pip!")
    voiceAssistant.playTone('SMARTKEY');

    // Trigger IoT Smartkey horn chirp on hardware node
    await chirpShelfIotApi({
      warehouseCode: effectiveWhCode || 'GV',
      shelfCode: item.shelfLocation,
    });

    setTimeout(() => {
      setSmartkeyPingingShelf(null);
    }, 1200);
  };

  // Helper to format shelf location from DB lot location
  const formatShelfLocation = (rawLoc?: string, zone?: string, fallbackIdx: number = 1): string => {
    return formatStandardShelfLocation(rawLoc, zone, fallbackIdx);
  };

  // Helper to map an order's items
  const mapOrderItems = useCallback(
    (ord: ApiOutboundOrder, lotMap: Map<string, any>, prodMap: Map<string, any>, skuLotsMap: Map<string, any[]>, allProducts: any[] = [], allLots: any[] = []): PickingItem[] => {
      if (!ord.items || ord.items.length === 0) return [];
      return ord.items.map((it, idx) => {
        const cleanSku = (it.sku || '').trim().toLowerCase();
        const cleanName = (it.productName || '').trim().toLowerCase();

        // 1. Resolve Product Master Data
        let dbProd = (it.sku ? (prodMap.get(it.sku) || prodMap.get(cleanSku)) : null)
          || (cleanName ? prodMap.get(cleanName) : null);

        if (!dbProd && cleanName && allProducts.length > 0) {
          dbProd = allProducts.find((p: any) => {
            const pn = (p.name || '').toLowerCase();
            return pn && (pn.includes(cleanName) || cleanName.includes(pn));
          });
        }

        // 2. Resolve Inventory Lot
        const matchingLots = it.sku ? (skuLotsMap.get(it.sku) || skuLotsMap.get(cleanSku) || []) : [];
        let dbLot = (it.lotCode ? lotMap.get(it.lotCode) : null)
          || matchingLots[0]
          || ((it as any).productId ? (lotMap.get((it as any).productId) || (skuLotsMap.get((it as any).productId) || [])[0]) : null);

        if (!dbLot && dbProd?.id) {
          dbLot = lotMap.get(dbProd.id) || (skuLotsMap.get(dbProd.id) || [])[0];
        }

        if (!dbLot && allLots.length > 0) {
          dbLot = allLots.find((l: any) => {
            if (it.lotCode && l.lotCode === it.lotCode) return true;
            if (it.sku && l.sku && l.sku.toLowerCase() === cleanSku) return true;
            if (dbProd?.id && l.productId === dbProd.id) return true;
            if (cleanName && l.productName && l.productName.toLowerCase().includes(cleanName)) return true;
            return false;
          });
        }

        const rawLoc = it.slotId || dbLot?.location || it.location || (it as any).shelfLocation;

        // 3. Resolve Zone using intelligent metadata matching
        const zoneMeta = resolveStorageZone({
          zone: dbLot?.zone || it.zone,
          storageType: dbProd?.storageType || (dbProd as any)?.storage_type,
          storageCondition: (dbProd as any)?.storageCondition || (it as any)?.storageCondition,
          temperatureRequired: (it as any)?.temperatureRequired,
          shelfLocation: rawLoc,
          sku: it.sku || dbLot?.sku || dbProd?.sku,
          productName: it.productName || dbProd?.name,
          category: dbProd?.category || (it as any)?.category,
        });

        const z = zoneFor(rawLoc || '',it.zone) || zoneMeta.zone;
        const loc = formatShelfLocation(it.slotId || rawLoc, z, idx + 1);

        const exactQty = Number(
          (it as any).requestedQuantity !== undefined
            ? (it as any).requestedQuantity
            : it.quantity !== undefined
            ? it.quantity
            : ord.totalQuantity !== undefined && ord.items && ord.items.length === 1
            ? ord.totalQuantity
            : (dbLot?.remainingQty !== undefined ? dbLot.remainingQty : dbLot?.quantity || 1)
        );

        // Retrieve persisted picked progress from localStorage or backend
        const currentPicked = Number(it.pickedQuantity ?? 0);
        const isItemPicked = (currentPicked >= exactQty && exactQty > 0) || (it as any).status === 'PICKED';

        return {
          id: it.id || `pk-${ord.id || ord.orderCode}-${idx + 1}`,
          warehouseCode: ord.warehouseCode,
          orderId: ord.id,
          orderCode: ord.orderCode,
          sku: it.sku || dbLot?.sku || dbProd?.sku || `EM-${idx + 100}`,
          productName: it.productName || dbProd?.name || 'Sản phẩm xuất kho',
          quantity: exactQty,
          pickedQuantity: currentPicked,
          unit: it.unit || dbProd?.unit || 'Khay',
          lotCode: it.lotCode || dbLot?.lotCode || `LOT-EM-${idx + 100}`,
          expiryDate: it.expiryDate || dbLot?.expiryDate ? new Date(it.expiryDate || dbLot?.expiryDate).toLocaleDateString('vi-VN') : '15/09/2026',
          shelfLocation: loc,
          location: loc,
          zone: z,
          barcode: it.barcode || dbProd?.barcode || `893456789${idx + 1000}`,
          status: isItemPicked ? 'PICKED' : 'PENDING',
          temperatureRequired: zoneMeta.tempRange,
          imageUrl: dbProd?.imageUrl,
        };
      });
    },
    []
  );

  const lotsCacheRef = React.useRef<any[]>([]);
  const productsCacheRef = React.useRef<any[]>([]);

  // Sync Live Data from Backend Microservices
  const loadLiveData = useCallback(async (isSilent: boolean = false) => {
    if (!isSilent) {
      setIsLoading(true);
    }
    try {
      const needStaticData = lotsCacheRef.current.length === 0 || productsCacheRef.current.length === 0;

      const [orders, lots, products] = await Promise.all([
        fetchOutboundOrders(effectiveWhCode),
        needStaticData ? fetchInventoryLots({ warehouseCode: effectiveWhCode, limit: 10000 }) : Promise.resolve(lotsCacheRef.current),
        needStaticData ? fetchProducts() : Promise.resolve(productsCacheRef.current),
      ]);

      if (Array.isArray(lots) && lots.length > 0) {
        lotsCacheRef.current = lots;
        setLiveLots(lots);
      }
      if (Array.isArray(products) && products.length > 0) {
        productsCacheRef.current = products;
        setLiveProducts(products);
      }

      const activeLots = lotsCacheRef.current;
      const activeProducts = productsCacheRef.current;

      const prodMap = new Map<string, any>();
      activeProducts.forEach((p: any) => {
        if (p.sku) {
          prodMap.set(p.sku, p);
          prodMap.set(p.sku.toLowerCase().trim(), p);
        }
        if (p.id) {
          prodMap.set(p.id, p);
          prodMap.set(p.id.toLowerCase().trim(), p);
        }
        if (p.name) {
          prodMap.set(p.name.toLowerCase().trim(), p);
        }
        if (p.barcode) {
          prodMap.set(p.barcode, p);
        }
      });

      const lotMap = new Map<string, any>();
      const skuLotsMap = new Map<string, any[]>();
      activeLots.forEach((l: any) => {
        if (l.lotCode) {
          lotMap.set(l.lotCode, l);
          lotMap.set(l.lotCode.toLowerCase().trim(), l);
        }
        if (l.id) {
          lotMap.set(l.id, l);
          lotMap.set(l.id.toLowerCase().trim(), l);
        }
        if (l.sku) {
          const sKey = l.sku.toLowerCase().trim();
          if (!skuLotsMap.has(l.sku)) skuLotsMap.set(l.sku, []);
          if (!skuLotsMap.has(sKey)) skuLotsMap.set(sKey, []);
          skuLotsMap.get(l.sku)!.push(l);
          skuLotsMap.get(sKey)!.push(l);
        }
        if (l.productId) {
          const pKey = l.productId.toLowerCase().trim();
          if (!skuLotsMap.has(l.productId)) skuLotsMap.set(l.productId, []);
          if (!skuLotsMap.has(pKey)) skuLotsMap.set(pKey, []);
          skuLotsMap.get(l.productId)!.push(l);
          skuLotsMap.get(pKey)!.push(l);

          const prod = prodMap.get(l.productId);
          if (prod?.sku) {
            const psKey = prod.sku.toLowerCase().trim();
            if (!skuLotsMap.has(prod.sku)) skuLotsMap.set(prod.sku, []);
            if (!skuLotsMap.has(psKey)) skuLotsMap.set(psKey, []);
            skuLotsMap.get(prod.sku)!.push(l);
            skuLotsMap.get(psKey)!.push(l);
          }
        }
      });

      // Quy tắc vận hành chuẩn WMS: Chỉ hiển thị các đơn đã được Quản lý xuất kho duyệt "Tiếp Nhận & Giao Kho" (PICKING hoặc PROCESSING)
      // Đơn mới tạo ở trạng thái PENDING phải chờ Quản lý kho duyệt tiếp nhận rồi mới được lấy hàng
      const pendingOrders = orders
        .filter(o => o.status === 'PICKING')
        .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
      setAvailableOrders(pendingOrders);

      const cancelledPutaway = orders
        .filter(
          o =>
            o.status === 'CANCELLED' &&
            String(o.notes || '').includes('[PUTAWAY]') &&
            !String(o.notes || '').includes('[PUTAWAY_DONE]') &&
            !o.failureReason &&
            (o.items || []).some(it => Number(it.pickedQuantity || 0) > 0)
        )
        .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setPutawayOrders(cancelledPutaway);

      // Phát hiện đơn vừa chuyển từ PICKING -> CANCELLED để thông báo cho nhân viên soạn hàng
      if (prevPickingMapRef.current.size > 0) {
        const pendingIdSet = new Set(pendingOrders.map(o => o.id));
        const putawayIdSet = new Set(cancelledPutaway.map(o => o.id));
        const newlyCancelledNoPick: string[] = [];
        const newlyCancelledWithPick: string[] = [];

        prevPickingMapRef.current.forEach((orderCode, id) => {
          if (!pendingIdSet.has(id)) {
            const matched = orders.find(o => o.id === id);
            if (matched && matched.status === 'CANCELLED') {
              if (putawayIdSet.has(id)) {
                newlyCancelledWithPick.push(orderCode);
              } else {
                newlyCancelledNoPick.push(orderCode);
              }
            }
          }
        });

        if (newlyCancelledNoPick.length > 0) {
          setCancelledNoticeCodes(prev => Array.from(new Set([...prev, ...newlyCancelledNoPick])));
        }
        if (newlyCancelledWithPick.length > 0) {
          setToastMessage({
            type: 'ERROR',
            text: `Đơn ${newlyCancelledWithPick.join(', ')} đã bị hủy! Vui lòng trả lại hàng đã quét về kệ và xác nhận.`,
          });
        } else if (newlyCancelledNoPick.length > 0) {
          setToastMessage({
            type: 'ERROR',
            text: `Đơn ${newlyCancelledNoPick.join(', ')} đã bị hủy (chưa quét hàng nên không cần trả kệ).`,
          });
        }
      }

      const nextPickingMap = new Map<string, string>();
      pendingOrders.forEach(o => nextPickingMap.set(o.id, o.orderCode));
      prevPickingMapRef.current = nextPickingMap;

      // Aggregate ALL items across all pending orders
      const aggregatedItems: PickingItem[] = [];
      pendingOrders.forEach(ord => {
        const mapped = mapOrderItems(ord, lotMap, prodMap, skuLotsMap, activeProducts, activeLots);
        aggregatedItems.push(...mapped);
      });

      setAllWaveItems(aggregatedItems);

      // Preserve current filter or apply targetOrderId
      setSelectedOrderId(prevFilter => {
        const activeFilterId = (targetOrderId && pendingOrders.some(o => o.id === targetOrderId || o.orderCode === targetOrderId))
          ? targetOrderId
          : (prevFilter !== 'ALL' && pendingOrders.some(o => o.id === prevFilter || o.orderCode === prevFilter))
          ? prevFilter
          : 'ALL';

        if (activeFilterId === 'ALL') {
          setItems(aggregatedItems);
        } else {
          const filtered = aggregatedItems.filter(i => i.orderId === activeFilterId || i.orderCode === activeFilterId);
          setItems(filtered);
        }
        return activeFilterId;
      });
    } catch (e) {
      console.warn('Live picking load error:', e);
      if (!isSilent) {
        setAllWaveItems([]);
        setItems([]);
      }
    } finally {
      if (!isSilent) {
        setIsLoading(false);
      }
    }
  }, [targetOrderId, effectiveWhCode, mapOrderItems]);

  // When selected filter changes
  const handleSelectOrderFilter = (ordId: string) => {
    setSelectedOrderId(ordId);
    if (ordId === 'ALL') {
      setSearchParams({});
      setItems(allWaveItems);
    } else {
      setSearchParams({ orderId: ordId });
      setItems(allWaveItems.filter(i => i.orderId === ordId || i.orderCode === ordId));
    }
  };

  // Initial load and gentle background polling every 8 seconds (save CPU / network for low-end devices)
  useEffect(() => {
    loadLiveData(false);
    const interval = setInterval(() => {
      loadLiveData(true);
    }, 8000);
    return () => clearInterval(interval);
  }, [loadLiveData]);

  // Realtime WebSocket trigger immediate silent reload when new orders arrive
  useEffect(() => {
    if (lastEvent) {
      if (['outbound_order_created', 'new_order', 'order_created', 'outbound_order_updated', 'order_status_updated', 'order_cancelled', 'all_alerts'].includes(lastEvent.type)) {
        const evtOrder = lastEvent.data || (lastEvent as any);
        if (evtOrder?.orderCode) {
          const hasRejected = Array.isArray(evtOrder.substitutionRequests) && evtOrder.substitutionRequests.some((r: any) => r.status === 'REJECTED');
          if (hasRejected) {
            setToastMessage({
              type: 'ERROR',
              text: evtOrder.status === 'CANCELLED'
                ? `Đơn ${evtOrder.orderCode} đã bị hủy sau khi từ chối đổi món.`
                : `Đơn ${evtOrder.orderCode}: Quản lý đã từ chối đổi món. Vui lòng để lại hàng lên kệ và bấm xác nhận.`,
            });
          } else if (lastEvent.type === 'order_cancelled' || evtOrder.status === 'CANCELLED') {
            setToastMessage({
              type: 'ERROR',
              text: `Đơn ${evtOrder.orderCode} vừa bị hủy bởi quản lý. Vui lòng kiểm tra yêu cầu trả hàng (nếu đã quét).`,
            });
          }
        }
        loadLiveData(true);
      }
    }
  }, [lastEvent, loadLiveData]);

  const currentSelectedOrder = useMemo(() => {
    if (selectedOrderId === 'ALL') return null;
    return availableOrders.find(o => o.id === selectedOrderId || o.orderCode === selectedOrderId) || null;
  }, [selectedOrderId, availableOrders]);

  // Lock Checking: Is the currently active order or scan item locked by someone else?
  const currentLock = useMemo(() => {
    if (activeScanItem?.orderId && activeLocks[activeScanItem.orderId]) {
      return activeLocks[activeScanItem.orderId];
    }
    if (selectedOrderId !== 'ALL' && activeLocks[selectedOrderId]) {
      return activeLocks[selectedOrderId];
    }
    return null;
  }, [activeScanItem, selectedOrderId, activeLocks]);

  const isLockedByOther = Boolean(currentLock && currentLock.userId !== (user?.id || 'usr-staff'));

  // Group by warehouse and temperature before choosing the next rack.
  const routeResult = useMemo(() => {
    return optimizePickingRoute(items);
  }, [items]);

  const orderedItems = routeResult.orderedItems;
  const waypoints = routeResult.waypoints;

  // Find index of the first pending item's waypoint
  const currentPendingItem = orderedItems.find(it => it.status === 'PENDING');
  const currentWaypointIndex = useMemo(() => {
    if (!currentPendingItem) return Math.max(0, waypoints.length - 1);
    const idx = waypoints.findIndex(wp => wp.items.some(i => i.id === currentPendingItem.id));
    return idx >= 0 ? idx : 0;
  }, [waypoints, currentPendingItem]);

  const pickedCount = items.filter(it => it.status === 'PICKED').length;
  const isAllPicked = items.length > 0 && pickedCount === items.length;
  const totalUnits = items.reduce((s, i) => s + i.quantity, 0);
  const pickedUnits = items.reduce((s, i) => s + (i.status === 'PICKED' ? i.quantity : i.pickedQuantity), 0);
  const progressPercent = Math.round((pickedUnits / Math.max(1, totalUnits)) * 100);

  // Keep refs synchronized for async Sequential Pick-to-Light callbacks
  itemsRef.current = items;
  orderedItemsRef.current = orderedItems;

  // Danh sách các sản phẩm thuộc đúng 3 kệ Demo IoT (A1, A2, A3) trong đơn đang mở
  const orderDemoIotItems = useMemo(() => {
    if (selectedOrderId === 'ALL') return [];
    return orderedItems.filter(
      it =>
        (it.orderId === selectedOrderId || it.orderCode === selectedOrderId) &&
        extractDemoIotShelf(it.shelfLocation) !== null
    );
  }, [selectedOrderId, orderedItems]);

  const pendingDemoIotItems = useMemo(
    () => orderDemoIotItems.filter(it => it.status !== 'PICKED'),
    [orderDemoIotItems]
  );

  // Tắt đèn & còi kệ hiện tại khi tạm dừng / đổi đơn / rời trang
  const stopGuidedIotSession = useCallback(
    async (sendStopToHardware: boolean = true) => {
      if (iotTransitionTimerRef.current) {
        clearTimeout(iotTransitionTimerRef.current);
        iotTransitionTimerRef.current = null;
      }
      const active = guidedSessionRef.current;
      guidedSessionRef.current = null;
      isTransitioningIotRef.current = false;
      setGuidedIotSession(null);
      setActiveLocatingShelf(null);

      if (sendStopToHardware && active) {
        await stopShelfIotApi({
          warehouseCode: effectiveWhCode || 'WH-006',
          shelfCode: active.shelfCode,
        }).catch(() => {});
      }
    },
    [effectiveWhCode]
  );

  // Đánh dấu 1 sản phẩm đã lấy khi bấm STOP vật lý (hoặc xác nhận thủ công) & đồng bộ backend
  const markItemPickedByIot = useCallback(async (targetItem: PickingItem) => {
    const fullQty = targetItem.quantity || 1;
    try {
      await updatePickedItemsApi(targetItem.orderId,[{id:targetItem.id,lotCode:targetItem.lotCode,pickedQuantity:fullQty}]);
    } catch (error) {
      setToastMessage({type:'ERROR',text:error instanceof Error ? error.message : 'Không thể lưu kết quả.'});
      return;
    }

    const currentItemsSnapshot = itemsRef.current;
    const currentOrderedSnapshot = orderedItemsRef.current;

    const updatedItems = currentItemsSnapshot.map(it =>
      it.id === targetItem.id
        ? { ...it, pickedQuantity: fullQty, status: 'PICKED' as const }
        : it
    );
    itemsRef.current = updatedItems;
    setItems(updatedItems);

    const updatedOrdered = currentOrderedSnapshot.map(it =>
      it.id === targetItem.id
        ? { ...it, pickedQuantity: fullQty, status: 'PICKED' as const }
        : it
    );
    orderedItemsRef.current = updatedOrdered;

    setAllWaveItems(prev =>
      prev.map(it =>
        it.id === targetItem.id
          ? { ...it, pickedQuantity: fullQty, status: 'PICKED' as const }
          : it
      )
    );

    const sameOrderItems = updatedOrdered.filter(
      it => it.orderId === targetItem.orderId || it.orderCode === targetItem.orderCode
    );
    const isOrderFullyPicked =
      sameOrderItems.length > 0 && sameOrderItems.every(it => it.status === 'PICKED');

    const sameOrderIotItems = sameOrderItems.filter(it => extractDemoIotShelf(it.shelfLocation) !== null);
    const remainingIotItems = sameOrderIotItems.filter(it => it.status !== 'PICKED');

    if (isOrderFullyPicked) setIotCompletedOrderCode(targetItem.orderCode || targetItem.orderId);

    return {
      isOrderFullyPicked,
      remainingIotItems,
      totalIotCount: sameOrderIotItems.length,
    };
  }, []);

  // Bật đèn LED + còi cho 1 sản phẩm trên đúng 1 trong 3 kệ A1, A2, A3
  const activateGuidedIotForItem = useCallback(
    async (targetItem: PickingItem, step: number, totalSteps: number) => {
      const shelfCode = extractDemoIotShelf(targetItem.shelfLocation);
      if (!shelfCode) return false;

      isTransitioningIotRef.current = true;
      try {
        // Đọc baseline stopSeq trước hoặc từ response locate để bắt chính xác lần bấm STOP mới
        let preStopSeq = 0;
        const res = await locateShelfIotApi({
          warehouseCode: effectiveWhCode || 'WH-006',
          shelfCode,
          slotCode: targetItem.shelfLocation,
          productName: targetItem.productName,
          qty: targetItem.quantity,
          step,
          totalSteps,
          orderId: targetItem.orderCode || targetItem.orderId,
        });

        if (res && res.success === false) {
          setToastMessage({
            type: 'ERROR',
            text: res.message || `Không thể kích hoạt Kệ ${shelfCode}.`,
          });
          isTransitioningIotRef.current = false;
          return false;
        }

        if (typeof res?.stopSeq === 'number') {
          preStopSeq = res.stopSeq;
        } else if (typeof res?.shelf?.stopSeq === 'number') {
          preStopSeq = res.shelf.stopSeq;
        } else {
          const statusRes = await getIotShelvesStatusApi();
          const sh = statusRes?.shelves?.[shelfCode];
          if (typeof sh?.stopSeq === 'number') preStopSeq = sh.stopSeq;
        }

        const session: GuidedIotSession = {
          orderId: targetItem.orderId,
          orderCode: targetItem.orderCode || targetItem.orderId,
          itemId: targetItem.id,
          shelfCode,
          shelfLocation: targetItem.shelfLocation,
          productName: targetItem.productName,
          quantity: targetItem.quantity,
          unit: targetItem.unit,
          step,
          totalSteps,
          baselineStopSeq: preStopSeq,
          startedAt: Date.now(),
        };

        guidedSessionRef.current = session;
        setGuidedIotSession(session);
        setActiveLocatingShelf(targetItem.shelfLocation);
        setArrivedShelf(null);
        setIotCompletedOrderCode(null);

        if (targetItem.orderId) {
        }

        voiceAssistant.playTone('LOCATE');
        return true;
      } catch (err) {
        console.warn('activateGuidedIotForItem error:', err);
        return false;
      } finally {
        isTransitioningIotRef.current = false;
      }
    },
    [effectiveWhCode]
  );

  // Khi nhân viên bấm STOP (vật lý trên kệ hoặc nút xác nhận trên app): tắt đèn/còi -> đánh dấu đã lấy -> tự nhảy món tiếp theo
  const completeCurrentGuidedStepAndAdvance = useCallback(
    async (triggeredBy: 'HARDWARE_STOP' | 'MANUAL_STOP') => {
      const session = guidedSessionRef.current;
      if (!session || isTransitioningIotRef.current) return;

      isTransitioningIotRef.current = true;
      guidedSessionRef.current = null;
      setGuidedIotSession(null);
      setActiveLocatingShelf(null);

      try {
        if (triggeredBy === 'MANUAL_STOP') {
          await stopShelfIotApi({
            warehouseCode: effectiveWhCode || 'WH-006',
            shelfCode: session.shelfCode,
          }).catch(() => {});
        }

        const currentItem = orderedItemsRef.current.find(it => it.id === session.itemId);
        voiceAssistant.playTone('SUCCESS');

        if (!currentItem) {
          isTransitioningIotRef.current = false;
          return;
        }

        // Ấn định vị kệ / bấm STOP chỉ tắt đèn dẫn đường & báo đã đến kệ, KHÔNG tự tính là đã lấy hàng
        setArrivedShelf(currentItem.shelfLocation || session.shelfCode);
        setActiveLocatingShelf(null);
        guidedSessionRef.current = null;
        setGuidedIotSession(null);
        setIsAutoIotEnabled(false);
        voiceAssistant.playTone('SUCCESS');

        setToastMessage({
          type: 'SUCCESS',
          text: `Đã đến Kệ ${session.shelfCode} (${session.productName}). Vui lòng quét Barcode/QR để xác nhận lấy hàng!`,
        });
        setTimeout(() => setToastMessage(null), 4000);
        isTransitioningIotRef.current = false;
      } catch (err) {
        console.warn('completeCurrentGuidedStepAndAdvance error:', err);
        isTransitioningIotRef.current = false;
      }
    },
    [effectiveWhCode, markItemPickedByIot, activateGuidedIotForItem]
  );

  // Reset trạng thái dẫn đường khi chuyển sang đơn hàng khác hoặc về chế độ ALL
  useEffect(() => {
    if (lastSelectedOrderRef.current !== selectedOrderId) {
      const prevOrder = lastSelectedOrderRef.current;
      lastSelectedOrderRef.current = selectedOrderId;
      if (prevOrder !== 'ALL') {
        stopGuidedIotSession(true);
      }
      setIotCompletedOrderCode(null);
      if (selectedOrderId !== 'ALL') {
        setIsAutoIotEnabled(false);
      }
    }
  }, [selectedOrderId, stopGuidedIotSession]);

  // Tự động kiểm tra kệ (A1, A2, A3) và bật LED + Còi cho sản phẩm đầu tiên khi nhân viên bấm vào đơn hàng
  useEffect(() => {
    if (selectedOrderId === 'ALL') return;
    if (!isAutoIotEnabled) return;
    if (isLoading) return;
    if (isTransitioningIotRef.current) return;
    if (guidedSessionRef.current) return;
    if (pendingDemoIotItems.length === 0) return;

    let nextItem = pendingDemoIotItems[0];
    if (targetItemId) {
      const clickedTarget = pendingDemoIotItems.find(
        it => it.id === targetItemId || it.sku === targetItemId
      );
      if (clickedTarget) {
        nextItem = clickedTarget;
      }
    }
    const stepIdx = orderDemoIotItems.findIndex(it => it.id === nextItem.id);
    const currentStep = stepIdx >= 0 ? stepIdx + 1 : orderDemoIotItems.length - pendingDemoIotItems.length + 1;
    activateGuidedIotForItem(nextItem, currentStep, orderDemoIotItems.length);
  }, [
    selectedOrderId,
    targetItemId,
    isAutoIotEnabled,
    isLoading,
    orderDemoIotItems,
    pendingDemoIotItems,
    activateGuidedIotForItem,
  ]);

  // Lắng nghe nút STOP vật lý từ ESP32 qua iot-service (polling nhanh 800ms) để tự tắt & nhảy sang sản phẩm kế tiếp
  useEffect(() => {
    if (!guidedIotSession && !activeLocatingShelf) return;

    const pollIotStop = async () => {
      try {
        const res = await getIotShelvesStatusApi();
        if (!res?.shelves) return;

        const session = guidedSessionRef.current;
        if (session && !isTransitioningIotRef.current) {
          const sh = res.shelves[session.shelfCode];
          if (!sh) return;

          const hasNewStopSeq =
            typeof sh.stopSeq === 'number' && sh.stopSeq > session.baselineStopSeq;
          const hasArrivedAfterStart =
            sh.status === 'ARRIVED' &&
            Boolean(sh.arrivedAt) &&
            new Date(sh.arrivedAt).getTime() >= session.startedAt - 1500;

          if (hasNewStopSeq || hasArrivedAfterStart) {
            await completeCurrentGuidedStepAndAdvance('HARDWARE_STOP');
          }
          return;
        }

        // Chế độ định vị lẻ thủ công khi xem ALL
        if (activeLocatingShelf) {
          const demoShelf = extractDemoIotShelf(activeLocatingShelf);
          if (demoShelf && res.shelves[demoShelf]?.status === 'ARRIVED') {
            setArrivedShelf(activeLocatingShelf);
            setActiveLocatingShelf(null);
            voiceAssistant.playTone('SUCCESS');
          }
        }
      } catch (e) {
        // silent pass
      }
    };

    const interval = setInterval(pollIotStop, 800);
    return () => clearInterval(interval);
  }, [guidedIotSession, activeLocatingShelf, completeCurrentGuidedStepAndAdvance]);

  // Dọn dẹp đèn/còi & timer khi nhân viên rời khỏi màn hình Soạn hàng
  useEffect(() => {
    return () => {
      if (iotTransitionTimerRef.current) {
        clearTimeout(iotTransitionTimerRef.current);
      }
      const active = guidedSessionRef.current;
      if (active) {
        stopShelfIotApi({
          warehouseCode: effectiveWhCode || 'WH-006',
          shelfCode: active.shelfCode,
        }).catch(() => {});
      }
    };
  }, [effectiveWhCode]);

  // Trigger Barcode/QR Scanning with Mutex Lock Acquisition
  const handleStartScan = async (item: PickingItem) => {
    const itemLock = item.orderId ? activeLocks[item.orderId] : null;
    if (itemLock && itemLock.userId !== (user?.id || 'usr-staff')) {
      alert(`Đơn hàng ${item.orderCode} đang được thao tác bởi ${itemLock.userName}. Bạn không thể thao tác cùng lúc.`);
      return;
    }

    if (item.orderId) {
      // Immediately notify backend that picking is in progress -> status turns to PICKING (Đang gom hàng) on Web instantly

      const lockSuccess = await lockOrder(item.orderId, {
        userId: user?.id || 'usr-staff',
        userName: user?.name || 'Nhân viên kho',
        role: user?.role || 'WAREHOUSE_STAFF',
      });
      if (!lockSuccess) return;
    }

    setActiveScanItem(item);
    setIsScannerOpen(true);
  };

  // Handle Scan Success / Match (LOT vs ITEM mode)
  const handleScanResult = async (scannedCode: string, isSuccess: boolean, mode: 'LOT' | 'ITEM' = 'ITEM', pickedQty?: number, scanLine = activeScanItem) => {
    if (!scanLine || !isSuccess) return;

    const calcCount = (it: PickingItem) => {
      if (pickedQty !== undefined) return Math.min(it.quantity, Math.max(0, pickedQty));
      if (mode === 'LOT') return it.quantity;
      return Math.min(it.quantity, (it.pickedQuantity || 0) + 1);
    };

    const newPickedCount = calcCount(scanLine);
    try {
      await updatePickedItemsApi(scanLine.orderId,[{
        id:scanLine.id,lotCode:scanLine.lotCode,pickedQuantity:newPickedCount,
      }]);
    } catch (error) {
      setToastMessage({type:'ERROR',text:error instanceof Error ? error.message : 'Không thể lưu kết quả.'});
      return;
    }

    setItems(prev =>
      prev.map(it => {
        if (it.id === scanLine.id) {
          const count = calcCount(it);
          return {
            ...it,
            pickedQuantity: count,
            status: count >= it.quantity ? 'PICKED' : 'PENDING',
          };
        }
        return it;
      })
    );

    setAllWaveItems(prev =>
      prev.map(it => {
        if (it.id === scanLine.id) {
          const count = calcCount(it);
          return {
            ...it,
            pickedQuantity: count,
            status: count >= it.quantity ? 'PICKED' : 'PENDING',
          };
        }
        return it;
      })
    );



    if (mode === 'LOT' || (pickedQty && pickedQty >= scanLine.quantity) || newPickedCount >= scanLine.quantity) {
      setToastMessage({
        type: 'SUCCESS',
        text: `Đã gom đủ: ${scanLine.productName} (${scanLine.quantity} ${scanLine.unit})`,
      });

      // IoT: Quét xong sản phẩm -> Tự động gửi lệnh hoàn tất và tắt đèn kệ
      const scannedDemoShelf = extractDemoIotShelf(scanLine.shelfLocation);
      if (scannedDemoShelf) {
        completeShelfIotApi({
          warehouseCode: effectiveWhCode || 'WH-006',
          shelfCode: scannedDemoShelf,
          orderId: scanLine.orderCode || scanLine.orderId,
        });
      }
      if (guidedSessionRef.current?.itemId === scanLine.id) {
        guidedSessionRef.current = null;
        setGuidedIotSession(null);
      }
      if (activeLocatingShelf === scanLine.shelfLocation) {
        setActiveLocatingShelf(null);
      }
      if (arrivedShelf === scanLine.shelfLocation) {
        setArrivedShelf(null);
      }
    } else {
      setToastMessage({
        type: 'SUCCESS',
        text: `Đã quét: ${scanLine.productName} (${newPickedCount}/${scanLine.quantity} ${scanLine.unit})`,
      });
    }

    setTimeout(() => setToastMessage(null), 3000);
  };

  // Hardware PDA Barcode Gun listener (Zebra / Honeywell DataWedge)
  const handleHardwareBarcodeScan = useCallback((scannedCode: string) => {
    const clean = scannedCode.trim().toLowerCase();
    const rawUpper = scannedCode.trim().toUpperCase();

    // Check if this scanned code is a LOT code
    const isLotCode = rawUpper.startsWith('LOT-') || rawUpper.startsWith('LO-') || rawUpper.startsWith('BATCH-') || rawUpper.startsWith('BOX-') || rawUpper.startsWith('THUNG-');

    // Find first pending item matching barcode, sku or lotCode
    const matchItem = orderedItems.find(it => it.status === 'PENDING' && (zoneFilter === 'ALL' || zoneFilter === it.zone) &&
      (it.lotCode?.toLowerCase() === clean || (!isLotCode && (it.barcode?.toLowerCase() === clean || it.sku.toLowerCase() === clean))));

    if (matchItem) {
      const isLotMatch = isLotCode || matchItem.lotCode?.toLowerCase() === clean;
      const count = isLotMatch ? matchItem.quantity : Math.min(matchItem.quantity, (matchItem.pickedQuantity || 0) + 1);
      setActiveScanItem(matchItem);
      void handleScanResult(scannedCode, true, isLotMatch ? 'LOT' : 'ITEM', count, matchItem);
    } else {
      voiceAssistant.playTone('ERROR');
      setToastMessage({
        type: 'ERROR',
        text: `Mã quét "${scannedCode}" không khớp với bất kỳ mặt hàng nào trong danh sách.`,
      });
      setTimeout(() => setToastMessage(null), 3000);
    }
  }, [orderedItems,zoneFilter,isVoiceEnabled,handleScanResult]);

  useHardwareScanner({
    onScan: handleHardwareBarcodeScan,
    enabled: selectedOrderId !== 'ALL',
  });

  // Transfer Order(s) to Packing Station (Khâu Đóng Gói)
  const handleTransferToPacking = async () => {
    const orderIdsToUnlock = Array.from(new Set(items.map(it => it.orderId)));
    for (const ordId of orderIdsToUnlock) {
      try {
        await updateOutboundStatus(ordId, 'PACKING');
        await unlockOrder(ordId, user?.id || 'usr-staff');
      } catch (e) {
        setToastMessage({ type: 'ERROR', text: e instanceof Error ? e.message : 'Chưa chuyển được đơn sang đóng gói.' });
        return;
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('staff_badge_refresh'));
    }

    const firstOrd = availableOrders.find(o => orderIdsToUnlock.includes(o.id)) || availableOrders[0];

    navigate(selectedOrderId !== 'ALL' ? `/packing?orderId=${selectedOrderId}` : '/packing', {
      state: {
        order: firstOrd || null,
        items: items,
      },
    });
  };

  // Confirm Complete Outbound Shipping (Direct)
  const handleConfirmOutbound = async () => {
    const orderIdsToConfirm = Array.from(new Set(items.map(it => it.orderId)));
    if (orderIdsToConfirm.length === 0) return;

    setIsConfirmingOutbound(true);
    try {
      for (const ordId of orderIdsToConfirm) {
        await confirmOutboundOrder(ordId);
        localStorage.setItem(`citymart_order_packed_${ordId}`, 'true');
        const foundOrder = availableOrders.find(o => o.id === ordId);
        if (foundOrder?.orderCode) {
          localStorage.setItem(`citymart_order_packed_${foundOrder.orderCode}`, 'true');
        }
        await unlockOrder(ordId, user?.id || 'usr-staff');
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('staff_badge_refresh'));
      }
      setToastMessage({
        type: 'SUCCESS',
        text: `Xuất kho thành công ${orderIdsToConfirm.length} đơn hàng. Đã tự động trừ tồn kho hệ thống.`,
      });
      setTimeout(() => {
        loadLiveData();
      }, 1500);
    } catch (err: any) {
      alert(`Lỗi xác nhận xuất kho: ${err.message || 'Không thể kết nối'}`);
    } finally {
      setIsConfirmingOutbound(false);
    }
  };

  if (selectedOrderId === 'ALL') return (
    <main style={{padding:12,paddingBottom:90,color:'#173044'}}>
      {toastMessage && (
        <div
          style={{
            backgroundColor: toastMessage.type === 'SUCCESS' ? '#f0fdf4' : '#fef2f2',
            border: `1px solid ${toastMessage.type === 'SUCCESS' ? '#bbf7d0' : '#fecaca'}`,
            borderRadius: '8px',
            padding: '10px 12px',
            color: toastMessage.type === 'SUCCESS' ? '#166534' : '#991b1b',
            fontSize: '12.5px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '12px',
          }}
        >
          {toastMessage.type === 'SUCCESS' ? <CheckCircle2 size={16} color="#166534" /> : <AlertTriangle size={16} color="#991b1b" />}
          <span>{toastMessage.text}</span>
        </div>
      )}
      {cancelledNoticeCodes.length > 0 && (
        <div
          style={{
            backgroundColor: '#fffbeb',
            border: '1px solid #fcd34d',
            borderRadius: 10,
            padding: '10px 12px',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#92400e', fontSize: 12.5, lineHeight: 1.4 }}>
            <AlertTriangle size={16} color="#d97706" style={{ flexShrink: 0 }} />
            <span>
              Đơn <b>{cancelledNoticeCodes.join(', ')}</b> đã bị hủy (chưa quét hàng nên không cần trả kệ).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCancelledNoticeCodes([])}
            style={{
              backgroundColor: '#fde68a',
              color: '#92400e',
              border: 'none',
              borderRadius: 6,
              padding: '4px 10px',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            Đã hiểu
          </button>
        </div>
      )}
      {putawayOrders.length > 0 && (
        <section style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, color: '#991b1b' }}>
            <AlertTriangle size={18} color="#dc2626" />
            <strong style={{ fontSize: 15 }}>Yêu cầu trả lại hàng về kệ ({putawayOrders.length})</strong>
          </div>
          {putawayOrders.map((ord) => {
            const pickedLines = (ord.items || []).filter((it) => Number(it.pickedQuantity || 0) > 0);
            return (
              <div
                key={`putaway-${ord.id}`}
                style={{
                  backgroundColor: '#fef2f2',
                  border: '1.5px solid #ef4444',
                  borderRadius: 12,
                  padding: 14,
                  marginBottom: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ color: '#991b1b', fontSize: 14 }}>{ord.orderCode}</strong>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, backgroundColor: '#fee2e2', color: '#b91c1c' }}>
                    Đơn đã hủy khi đang soạn
                  </span>
                </div>
                <div style={{ fontSize: 12.5, color: '#7f1d1d', lineHeight: 1.45 }}>
                  Vui lòng đưa lại các mặt hàng đã lấy dưới đây về đúng kệ trước khi xác nhận:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {pickedLines.map((it, idx) => (
                    <div
                      key={it.id || `${ord.id}-pt-${idx}`}
                      style={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #fecaca',
                        borderRadius: 8,
                        padding: '8px 10px',
                        fontSize: 12.5,
                        color: '#1e293b',
                      }}
                    >
                      <div style={{ fontWeight: 700 }}>
                        {it.productName || it.sku} — <span style={{ color: '#dc2626' }}>Trả {it.pickedQuantity} {it.unit || 'SP'}</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                        Kệ: <b>{it.slotId || 'Đúng vị trí cũ'}</b>
                        {it.lotCode ? ` · Lô: ${it.lotCode}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={isConfirmingOutbound}
                  onClick={async () => {
                    setIsConfirmingOutbound(true);
                    try {
                      await confirmPutawayApi(ord.id);
                      setToastMessage({
                        type: 'SUCCESS',
                        text: `Đã trả hàng về kệ và hoàn tạm giữ cho đơn ${ord.orderCode}.`,
                      });
                      await loadLiveData(true);
                    } catch (err: any) {
                      setToastMessage({
                        type: 'ERROR',
                        text: err?.message || 'Chưa xác nhận trả hàng về kệ được.',
                      });
                    } finally {
                      setIsConfirmingOutbound(false);
                    }
                  }}
                  style={{
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: 8,
                    padding: '10px 14px',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: isConfirmingOutbound ? 'not-allowed' : 'pointer',
                    opacity: isConfirmingOutbound ? 0.7 : 1,
                  }}
                >
                  {isConfirmingOutbound ? 'Đang xử lý & hoàn tạm giữ...' : 'Xác nhận đã trả hàng về kệ'}
                </button>
              </div>
            );
          })}
        </section>
      )}
      <h2 style={{margin:'8px 0 3px'}}>Đơn cần soạn</h2>
      <p style={{margin:'0 0 14px',color:'#526575'}}>{effectiveWhCode} · {availableOrders.length} đơn</p>
      {availableOrders.length === 0 && <p>{isLoading ? 'Đang tải đơn…' : 'Chưa có đơn được giao soạn.'}</p>}
      {availableOrders.map(order => {
        const rows = allWaveItems.filter(item => item.orderId === order.id);
        const products = new Set(rows.map(item => item.sku)).size;
        const picked = rows.filter(item => item.status === 'PICKED').length;
        return <button type="button" key={order.id} onClick={() => {
          setActiveTab('ITEMS_LIST'); setZoneFilter('ALL'); setItemFilterTab('ALL');
          handleSelectOrderFilter(order.id);
        }} style={{display:'flex',alignItems:'center',gap:12,width:'100%',padding:14,marginBottom:8,
          border:'1px solid #d3e2e2',borderRadius:10,background:'#fff',textAlign:'left',color:'inherit',cursor:'pointer'}}>
          <Boxes size={21} color="#0f766e"/>
          <span style={{flex:1}}><strong>{order.orderCode}</strong><br/>
            <span>{order.requesterName} · {products} mặt hàng</span></span>
          <small>Đã lấy {picked}/{rows.length} dòng</small><ChevronRight size={16}/>
        </button>;
      })}
    </main>
  );

  return (
    <div style={{ padding: '12px', paddingBottom: '90px', display: 'flex', flexDirection: 'column', gap: '10px' }}>

      {/* COMPACT UNIFIED HEADER */}
      <div
        style={{
          backgroundColor: '#ffffff',
          padding: '12px 14px',
          borderRadius: '8px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        {/* Row 1: Order selector + Progress Counter + Menu button */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, minWidth: 0 }}>
            <Boxes size={16} color="#0f766e" style={{ flexShrink: 0 }} />
            <button type="button" onClick={() => handleSelectOrderFilter('ALL')} style={{border:0,background:'transparent',color:'#0f766e',cursor:'pointer'}}>← Danh sách đơn</button>
            <strong>{availableOrders.find(o => o.id === selectedOrderId)?.orderCode}</strong>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {items.length > 0 && (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: isAllPicked ? '#166534' : '#0f766e',
                  backgroundColor: isAllPicked ? '#f0fdf4' : '#f0fdfa',
                  border: `1px solid ${isAllPicked ? '#bbf7d0' : '#ccfbf1'}`,
                  padding: '2px 8px',
                  borderRadius: '6px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {pickedUnits}/{totalUnits} sp ({progressPercent}%)
              </span>
            )}

            <button
              type="button"
              onClick={() => setIsToolsMenuOpen(true)}
              style={{
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '6px',
                padding: '5px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#475569',
              }}
              title="Menu tiện ích"
            >
              <MoreVertical size={16} />
            </button>
          </div>
        </div>

        {/* Thin Progress Bar */}
        {items.length > 0 && (
          <div style={{ height: '4px', backgroundColor: '#f1f5f9', borderRadius: '9999px', overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${progressPercent}%`,
                backgroundColor: isAllPicked ? '#166534' : '#0f766e',
                transition: 'width 0.3s ease',
                borderRadius: '9999px',
              }}
            />
          </div>
        )}

        {/* View Switcher & Filter Chips */}
        {items.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '2px' }}>
            {/* View Switcher: Danh Sách vs Sơ Đồ 3D */}
            <div style={{ display: 'flex', backgroundColor: '#f1f5f9', borderRadius: '6px', padding: '2px', border: '1px solid #e2e8f0' }}>
              <button
                type="button"
                onClick={() => setActiveTab('ITEMS_LIST')}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: '4px',
                  border: 'none',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  backgroundColor: activeTab === 'ITEMS_LIST' ? '#ffffff' : 'transparent',
                  color: activeTab === 'ITEMS_LIST' ? '#0f766e' : '#64748b',
                  boxShadow: activeTab === 'ITEMS_LIST' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                }}
              >
                <Layers size={13} />
                <span>Danh Sách ({pickedCount}/{items.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('3D_MAP')}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: '4px',
                  border: 'none',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  backgroundColor: activeTab === '3D_MAP' ? '#ffffff' : 'transparent',
                  color: activeTab === '3D_MAP' ? '#0f766e' : '#64748b',
                  boxShadow: activeTab === '3D_MAP' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                }}
              >
                <Compass size={13} />
                <span>Sơ Đồ Kệ 3D</span>
              </button>
            </div>

            {items.length > 0 && <div style={{fontSize:12,color:'#115e59',padding:'7px 10px',background:'#f0fdfa',borderRadius:8}}>
              Soạn riêng → gom theo khu · {routeResult.visitsBefore} → {routeResult.waypoints.length} lượt ghé kệ
              {routeResult.mapped && <> · Ước tính {routeResult.metersBefore} → {routeResult.totalDistanceMeters} m</>}
            </div>}
            {/* Filter Chips: Clean 2-group flex wrap without clipping */}
            {activeTab === 'ITEMS_LIST' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {[
                    { id: 'PENDING', label: `Chưa lấy (${orderedItems.filter(i => i.status !== 'PICKED').length})` },
                    { id: 'PICKED', label: `Đã xong (${orderedItems.filter(i => i.status === 'PICKED').length})` },
                    { id: 'ALL', label: `Tất cả` },
                  ].map(chip => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setItemFilterTab(chip.id as any)}
                      style={{
                        backgroundColor: itemFilterTab === chip.id ? '#0f766e' : '#ffffff',
                        color: itemFilterTab === chip.id ? '#ffffff' : '#475569',
                        border: `1px solid ${itemFilterTab === chip.id ? '#0f766e' : '#cbd5e1'}`,
                        borderRadius: '6px',
                        padding: '4px 8px',
                        fontSize: '11px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '4px' }}>
                  {[
                    { id: 'ALL', label: 'Tất cả' },
                    { id: 'COOL', label: 'Lạnh' },
                    { id: 'FROZEN', label: 'Đông' },
                    { id: 'DRY', label: 'Khô' },
                  ].map(z => (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => setZoneFilter(z.id as any)}
                      style={{
                        backgroundColor: zoneFilter === z.id ? '#0f172a' : '#f8fafc',
                        color: zoneFilter === z.id ? '#ffffff' : '#64748b',
                        border: `1px solid ${zoneFilter === z.id ? '#0f172a' : '#e2e8f0'}`,
                        borderRadius: '6px',
                        padding: '4px 7px',
                        fontSize: '11px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Active Pick-to-Light Focus Card (only shown standalone on 3D Map tab; integrated into Focused Card on List tab) */}
      {guidedIotSession && activeTab !== 'ITEMS_LIST' && (
        <div
          style={{
            backgroundColor: '#fffbeb',
            border: '1px solid #fde68a',
            borderLeft: '3px solid #d97706',
            borderRadius: '8px',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Radio size={15} color="#92400e" />
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#92400e', fontVariantNumeric: 'tabular-nums' }}>
                Pick-to-Light • {guidedIotSession.step}/{guidedIotSession.totalSteps}
              </span>
            </div>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 600,
                backgroundColor: '#0f766e',
                color: '#ffffff',
                padding: '2px 8px',
                borderRadius: '6px',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              Kệ {guidedIotSession.shelfCode} • {guidedIotSession.shelfLocation}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ fontSize: '13.5px', color: '#0f172a', fontWeight: 600, lineHeight: 1.3 }}>
              {guidedIotSession.productName}
            </span>
            <span style={{ fontSize: '13px', color: '#0f766e', fontWeight: 700, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
              x{guidedIotSession.quantity} {guidedIotSession.unit}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={() => completeCurrentGuidedStepAndAdvance('MANUAL_STOP')}
              style={{
                flex: 1,
                backgroundColor: '#0f766e',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '8px 10px',
                fontSize: '12px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
              }}
            >
              <SkipForward size={14} />
              <span>Xác nhận STOP &amp; Tiếp theo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAutoIotEnabled(false);
                stopGuidedIotSession(true);
              }}
              style={{
                backgroundColor: '#ffffff',
                color: '#334155',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                padding: '8px 10px',
                fontSize: '12px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Square size={12} />
              <span>Tạm dừng</span>
            </button>
          </div>
        </div>
      )}

      {/* Resume Sequential Pick-to-Light Strip */}
      {selectedOrderId !== 'ALL' && !guidedIotSession && !isAutoIotEnabled && pendingDemoIotItems.length > 0 && (
        <div
          style={{
            backgroundColor: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: '8px',
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span style={{ fontSize: '12px', color: '#475569', fontWeight: 500 }}>
            Pick-to-Light tạm dừng ({pendingDemoIotItems.length} món)
          </span>
          <button
            type="button"
            onClick={() => setIsAutoIotEnabled(true)}
            style={{
              backgroundColor: '#0f766e',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              padding: '5px 10px',
              fontSize: '11.5px',
              fontWeight: 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              whiteSpace: 'nowrap',
            }}
          >
            <Play size={12} />
            <span>Tiếp tục</span>
          </button>
        </div>
      )}

      {/* IoT Sequential Completion Banner */}
      {iotCompletedOrderCode && (
        <div
          style={{
            backgroundColor: '#f0fdf4',
            border: '1px solid #bbf7d0',
            borderRadius: '8px',
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#166534', fontWeight: 600 }}>
            <CheckCircle2 size={15} color="#166534" />
            <span>Hoàn tất Pick-to-Light đơn {iotCompletedOrderCode}</span>
          </div>
          <button
            type="button"
            onClick={() => setIotCompletedOrderCode(null)}
            style={{ background: 'none', border: 'none', color: '#166534', cursor: 'pointer', padding: '2px' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Active IoT Shelf Finding Banner (Manual single-shelf LOCATING) */}
      {activeLocatingShelf && !guidedIotSession && (
        <div
          style={{
            backgroundColor: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: '8px',
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#92400e', fontWeight: 600 }}>
            <Radio size={14} color="#d97706" />
            <span>Đang định vị: <b>{activeLocatingShelf}</b></span>
          </div>
          <button
            onClick={() => {
              if (activeLocatingShelf) {
                stopShelfIotApi({ warehouseCode: effectiveWhCode || 'WH-006', shelfCode: activeLocatingShelf });
              }
              setActiveLocatingShelf(null);
            }}
            style={{ background: 'none', border: 'none', color: '#92400e', cursor: 'pointer', padding: '2px 4px' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* IoT Shelf Arrived Banner */}
      {arrivedShelf && (
        <div
          style={{
            backgroundColor: '#f0f9ff',
            border: '1px solid #bae6fd',
            borderRadius: '8px',
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#075985', fontWeight: 600 }}>
            <CheckCircle2 size={14} color="#0284c7" />
            <span>Đã đến kệ <b>{arrivedShelf}</b></span>
          </div>
          <button
            onClick={() => setArrivedShelf(null)}
            style={{ background: 'none', border: 'none', color: '#075985', cursor: 'pointer', padding: '2px 4px' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            backgroundColor: toastMessage.type === 'SUCCESS' ? '#f0fdf4' : '#fef2f2',
            border: `1px solid ${toastMessage.type === 'SUCCESS' ? '#bbf7d0' : '#fecaca'}`,
            borderRadius: '8px',
            padding: '10px 14px',
            color: toastMessage.type === 'SUCCESS' ? '#166534' : '#991b1b',
            fontSize: '11.5px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {toastMessage.type === 'SUCCESS' ? <CheckCircle2 size={16} color="#166534" /> : <AlertTriangle size={16} color="#991b1b" />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Rejected Substitution Banner: Require Staff to confirm returning picked items to shelf before cancelling */}
      {(() => {
        const rejectedOrders = availableOrders.filter((ord: any) => {
          if (selectedOrderId !== 'ALL' && ord.id !== selectedOrderId && ord.orderCode !== selectedOrderId) {
            return false;
          }
          const reqs = Array.isArray(ord.substitutionRequests) ? ord.substitutionRequests : [];
          return reqs.some((r: any) => r.status === 'REJECTED');
        });
        if (rejectedOrders.length === 0) return null;

        return rejectedOrders.map((ord: any) => {
          const rejectedReqs = (ord.substitutionRequests || []).filter((r: any) => r.status === 'REJECTED');
          const pickedLines = (ord.items || []).filter((it: any) => Number(it.pickedQuantity || 0) > 0);
          return (
            <div
              key={`rejected-${ord.id}`}
              style={{
                backgroundColor: '#fef2f2',
                border: '1.5px solid #ef4444',
                borderRadius: '10px',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#991b1b', fontWeight: 700, fontSize: '13px' }}>
                <AlertTriangle size={18} color="#dc2626" />
                <span>Quản lý đã từ chối đổi món — Đơn {ord.orderCode}</span>
              </div>
              <div style={{ fontSize: '12px', color: '#7f1d1d', lineHeight: 1.45 }}>
                Khách không đồng ý đổi sang món thay thế ({rejectedReqs.map((r: any) => r.sourceName || r.sourceSku).join(', ')}).
                {pickedLines.length > 0
                  ? ` Vui lòng đặt lại hàng đã quét (${pickedLines.map((it: any) => `${it.productName || it.sku}: ${it.pickedQuantity} ${it.unit || 'SP'} tại ${it.slotId || 'kệ'}`).join('; ')}) về đúng vị trí, rồi bấm xác nhận bên dưới.`
                  : ' Bấm xác nhận bên dưới để hủy đơn và hoàn tất.'}
              </div>
              <button
                type="button"
                disabled={isConfirmingOutbound}
                onClick={async () => {
                  setIsConfirmingOutbound(true);
                  try {
                    await cancelOutboundOrderApi(ord.id, undefined, true);
                    setToastMessage({
                      type: 'SUCCESS',
                      text: `Đã xác nhận để lại hàng lên kệ và hủy đơn ${ord.orderCode}.`,
                    });
                    await loadLiveData(true);
                  } catch (err: any) {
                    setToastMessage({
                      type: 'ERROR',
                      text: err?.message || 'Không thể xác nhận trả hàng về kệ.',
                    });
                  } finally {
                    setIsConfirmingOutbound(false);
                  }
                }}
                style={{
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: isConfirmingOutbound ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <CheckCircle2 size={16} />
                <span>{isConfirmingOutbound ? 'Đang xử lý...' : 'Xác nhận đã để lại hàng lên kệ'}</span>
              </button>
            </div>
          );
        });
      })()}

      {/* EMPTY STATE */}
      {items.length === 0 && !isLoading && (
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '10px',
            padding: '36px 20px',
            textAlign: 'center',
            border: '1px dashed #cbd5e1',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '12px',
              backgroundColor: '#f0fdfa',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Inbox size={28} color="#0f766e" />
          </div>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>
            Chưa có đợt lấy hàng nào đang chờ
          </h3>
          <button
            onClick={() => loadLiveData()}
            style={{
              backgroundColor: '#0f766e',
              color: '#ffffff',
              border: 'none',
              padding: '9px 16px',
              borderRadius: '6px',
              fontWeight: 600,
              fontSize: '12px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={14} /> Kiểm Tra Đơn Mới
          </button>
        </div>
      )}

      {/* 3D MAP TAB */}
      {items.length > 0 && activeTab === '3D_MAP' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ borderRadius: '10px', overflow: 'hidden', border: '1px solid #e2e8f0', minHeight: '260px', backgroundColor: '#0f172a' }}>
            {!isScannerOpen ? (
              <Mobile3DWarehouseView
                waypoints={waypoints}
                currentWaypointIndex={currentWaypointIndex}
                items={orderedItems}
                activeItem={currentPendingItem}
                warehouseCode={effectiveWhCode}
                lots={liveLots}
                products={liveProducts}
              />
            ) : (
              <div style={{ padding: '40px 20px', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px' }}>
                Đang tạm dừng đồ họa 3D để tối ưu hóa hiệu năng quét Camera...
              </div>
            )}
          </div>

          {currentPendingItem ? (
            <div
              style={{
                backgroundColor: '#ffffff',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid #0f766e',
                boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: '10px', color: '#0f766e', fontWeight: 600 }}>KỆ TIẾP THEO:</div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                  {currentPendingItem.shelfLocation}
                </div>
                <div style={{ fontSize: '11px', color: '#64748b' }}>
                  {currentPendingItem.productName} (Cần: <b>{currentPendingItem.quantity} {currentPendingItem.unit}</b>)
                </div>
              </div>

              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <button
                  onClick={() => handleLocateShelf(currentPendingItem)}
                  style={{
                    backgroundColor: arrivedShelf === currentPendingItem.shelfLocation
                      ? '#0284c7'
                      : activeLocatingShelf === currentPendingItem.shelfLocation
                      ? '#d97706'
                      : '#fffbeb',
                    color: arrivedShelf === currentPendingItem.shelfLocation || activeLocatingShelf === currentPendingItem.shelfLocation
                      ? '#ffffff'
                      : '#b45309',
                    border: arrivedShelf === currentPendingItem.shelfLocation
                      ? '1px solid #0284c7'
                      : '1px solid #fde68a',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '11.5px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  {arrivedShelf === currentPendingItem.shelfLocation ? (
                    <>
                      <CheckCircle2 size={14} />
                      <span>Đã đến kệ</span>
                    </>
                  ) : (
                    <>
                      <Radio size={14} />
                      <span>{activeLocatingShelf === currentPendingItem.shelfLocation ? 'Đang nháy' : 'Định Vị'}</span>
                    </>
                  )}
                </button>

                <button
                  disabled={isLockedByOther}
                  onClick={() => handleStartScan(currentPendingItem)}
                  style={{
                    backgroundColor: isLockedByOther ? '#94a3b8' : '#0f766e',
                    color: '#ffffff',
                    border: 'none',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '11.5px',
                    cursor: isLockedByOther ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <ScanBarcode size={14} /> {isLockedByOther ? 'Khóa' : 'Quét'}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '14px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#166534', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                <CheckCircle2 size={16} color="#166534" />
                ĐÃ HOÀN TẤT LẤY TOÀN BỘ SẢN PHẨM TRÊN KỆ
              </div>
              <button
                disabled={isLockedByOther}
                onClick={handleTransferToPacking}
                style={{
                  width: '100%',
                  backgroundColor: isLockedByOther ? '#cbd5e1' : '#0f766e',
                  color: '#ffffff',
                  border: 'none',
                  padding: '10px 14px',
                  borderRadius: '6px',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: isLockedByOther ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <PackageCheck size={16} />
                <span>Chuyển Sang Khâu Đóng Gói →</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* ITEMS LIST TAB */}
      {items.length > 0 && activeTab === 'ITEMS_LIST' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {(() => {
            const visibleItems = orderedItems.filter(item => {
              if (itemFilterTab === 'PENDING' && item.status === 'PICKED') return false;
              if (itemFilterTab === 'PICKED' && item.status !== 'PICKED') return false;
              if (zoneFilter !== 'ALL' && item.zone !== zoneFilter) return false;
              return true;
            });
            const activeTargetId =
              guidedIotSession?.itemId ||
              (focusedItemId && visibleItems.some(i => i.id === focusedItemId && i.status !== 'PICKED') ? focusedItemId : null) ||
              visibleItems.find(i => i.status !== 'PICKED')?.id;

            const focusedItem = visibleItems.find(i => !i.status || i.status !== 'PICKED' ? i.id === activeTargetId : false) || null;
            const otherItems = visibleItems.filter(i => i.id !== focusedItem?.id);
            const pendingQueueCount = otherItems.filter(i => i.status !== 'PICKED').length;

            const renderItemCard = (item: PickingItem, isQueueLabelShown: boolean = false) => {
              const isPicked = item.status === 'PICKED';
              const isExpanded = Boolean(expandedPickedIds[item.id]);
              const isFocused = !isPicked && item.id === focusedItem?.id;
              const isGuidedNow = !isPicked && guidedIotSession?.itemId === item.id;
              const cleanShelf = formatCleanShelf(item.shelfLocation);
              const zm = resolveStorageZone({
                zone: item.zone,
                shelfLocation: item.shelfLocation,
                productName: item.productName,
                sku: item.sku,
                temperatureRequired: item.temperatureRequired,
              });

              // COLLAPSED PICKED ITEM ROW
              if (isPicked && !isExpanded) {
                return (
                  <div
                    key={item.id}
                    onClick={() => toggleExpandPicked(item.id)}
                    style={{
                      backgroundColor: '#f0fdf4',
                      border: '1px solid #bbf7d0',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <CheckCircle2 size={15} color="#166534" style={{ flexShrink: 0 }} />
                      <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#166534', flexShrink: 0 }}>
                        {cleanShelf}
                      </span>
                      <span style={{ fontSize: '12.5px', color: '#166534', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.productName}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#166534', fontVariantNumeric: 'tabular-nums' }}>
                        {item.quantity} {item.unit}
                      </span>
                      <ChevronDown size={14} color="#166534" />
                    </div>
                  </div>
                );
              }

              // COMPACT QUEUE ROW (calm, single-tap to promote to Focused Card — no repetitive CTA buttons)
              if (!isPicked && !isFocused) {
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      setFocusedItemId(item.id);
                      const demoShelf = extractDemoIotShelf(item.shelfLocation);
                      if (demoShelf) {
                        setIsAutoIotEnabled(true);
                        const sameOrderIot = orderedItems.filter(
                          it =>
                            (it.orderId === item.orderId || it.orderCode === item.orderCode) &&
                            extractDemoIotShelf(it.shelfLocation) !== null
                        );
                        const stepIdx = sameOrderIot.findIndex(it => it.id === item.id);
                        activateGuidedIotForItem(
                          item,
                          stepIdx >= 0 ? stepIdx + 1 : 1,
                          Math.max(1, sameOrderIot.length)
                        );
                      }
                    }}
                    style={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      padding: '10px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 600,
                            color: '#0f172a',
                            backgroundColor: '#f1f5f9',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            flexShrink: 0,
                          }}
                        >
                          {cleanShelf}
                        </span>
                        <span
                          style={{
                            fontSize: '13px',
                            fontWeight: 600,
                            color: '#0f172a',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.productName}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>{zm.label}</span>
                        <span>•</span>
                        <span>HSD {item.expiryDate}</span>
                        {selectedOrderId === 'ALL' && item.orderCode && (
                          <>
                            <span>•</span>
                            <span style={{ fontVariantNumeric: 'tabular-nums' }}>#{item.orderCode.slice(-6)}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <span
                        style={{
                          fontSize: '12.5px',
                          fontWeight: 600,
                          color: '#0f172a',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        x{item.quantity} {item.unit}
                      </span>
                      <ChevronRight size={15} color="#94a3b8" />
                    </div>
                  </div>
                );
              }

              // HERO FOCUSED TASK CARD (1 dominant task + 1 clear primary CTA)
              return (
                <div
                  key={item.id}
                  style={{
                    backgroundColor: isPicked ? '#f0fdf4' : '#ffffff',
                    borderRadius: '10px',
                    border: `1px solid ${isPicked ? '#bbf7d0' : isGuidedNow ? '#f59e0b' : '#0f766e'}`,
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    boxShadow: isPicked ? 'none' : '0 2px 8px rgba(15, 118, 110, 0.08)',
                  }}
                >
                  {/* Focus Status Strip */}
                  {!isPicked && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {isGuidedNow ? (
                          <span
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 600,
                              color: '#92400e',
                              backgroundColor: '#fffbeb',
                              border: '1px solid #fde68a',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Radio size={11} color="#d97706" />
                            Pick-to-Light • {guidedIotSession?.step}/{guidedIotSession?.totalSteps}
                          </span>
                        ) : (
                          <span
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 600,
                              color: '#0f766e',
                              backgroundColor: '#f0fdfa',
                              border: '1px solid #ccfbf1',
                              padding: '2px 7px',
                              borderRadius: '4px',
                            }}
                          >
                            ĐANG LẤY
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 500,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor: zm.badgeStyle.backgroundColor,
                            color: zm.badgeStyle.color,
                            border: zm.badgeStyle.border,
                          }}
                        >
                          {zm.label}
                        </span>
                      </div>
                      {item.orderCode && (
                        <span style={{ fontSize: '11px', fontWeight: 500, color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
                          #{item.orderCode.slice(-6)}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Hero 2-Column Split: WHERE (Shelf) + HOW MANY (Quantity) */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <MapPin size={17} color="#0f766e" style={{ flexShrink: 0 }} />
                      <span style={{ fontSize: '17px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.2px' }}>
                        {cleanShelf}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', flexShrink: 0 }}>
                      <span style={{ fontSize: '22px', fontWeight: 700, color: isPicked ? '#166534' : '#0f766e', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
                        {isPicked
                          ? item.quantity
                          : (item.pickedQuantity || 0) > 0
                          ? `${item.pickedQuantity}/${item.quantity}`
                          : item.quantity}
                      </span>
                      <span style={{ fontSize: '12px', fontWeight: 500, color: '#475569' }}>
                        {item.unit}
                      </span>
                    </div>
                  </div>

                  {/* Product Name & Calm Metadata */}
                  <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                    <div style={{ fontSize: '15px', fontWeight: 600, color: '#0f172a', lineHeight: 1.35 }}>
                      {item.productName}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '3px', display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      <span>SKU: {item.sku}</span>
                      <span>•</span>
                      <span>Lô: {item.lotCode}</span>
                      <span>•</span>
                      <span>HSD: {item.expiryDate}</span>
                    </div>
                  </div>

                  {/* Partial Progress if started */}
                  {!isPicked && (item.pickedQuantity || 0) > 0 && (
                    <div style={{ height: '4px', backgroundColor: '#e2e8f0', borderRadius: '9999px', overflow: 'hidden' }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.min(100, Math.round(((item.pickedQuantity || 0) / item.quantity) * 100))}%`,
                          backgroundColor: '#0f766e',
                        }}
                      />
                    </div>
                  )}

                  {/* Thumb-Friendly Primary CTA + Quiet Secondary Actions */}
                  {!isPicked ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '2px' }}>
                      <button
                        disabled={isLockedByOther}
                        onClick={() => handleStartScan(item)}
                        style={{
                          width: '100%',
                          height: '44px',
                          backgroundColor: isLockedByOther ? '#cbd5e1' : '#0f766e',
                          color: isLockedByOther ? '#64748b' : '#ffffff',
                          border: 'none',
                          borderRadius: '8px',
                          fontWeight: 600,
                          fontSize: '14px',
                          cursor: isLockedByOther ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                        }}
                      >
                        {isLockedByOther ? <Lock size={16} /> : <ScanBarcode size={17} />}
                        <span>
                          {isLockedByOther
                            ? `Đang khóa bởi ${currentLock?.userName}`
                            : (item.pickedQuantity || 0) > 0
                            ? `Quét tiếp (${item.pickedQuantity}/${item.quantity})`
                            : 'Quét lấy hàng'}
                        </span>
                      </button>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        {isGuidedNow ? (
                          <button
                            type="button"
                            onClick={() => completeCurrentGuidedStepAndAdvance('MANUAL_STOP')}
                            style={{
                              flex: 1,
                              height: '36px',
                              borderRadius: '6px',
                              border: '1px solid #fde68a',
                              backgroundColor: '#fffbeb',
                              color: '#92400e',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '5px',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: 500,
                            }}
                          >
                            <SkipForward size={14} />
                            <span>Xác nhận STOP</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleLocateShelf(item)}
                            style={{
                              flex: 1,
                              height: '36px',
                              borderRadius: '6px',
                              border: `1px solid ${
                                arrivedShelf === item.shelfLocation
                                  ? '#bbf7d0'
                                  : activeLocatingShelf === item.shelfLocation
                                  ? '#0284c7'
                                  : '#cbd5e1'
                              }`,
                              backgroundColor:
                                arrivedShelf === item.shelfLocation
                                  ? '#f0fdf4'
                                  : activeLocatingShelf === item.shelfLocation
                                  ? '#f0f9ff'
                                  : '#ffffff',
                              color:
                                arrivedShelf === item.shelfLocation
                                  ? '#166534'
                                  : activeLocatingShelf === item.shelfLocation
                                  ? '#0284c7'
                                  : '#334155',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '5px',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: 500,
                            }}
                          >
                            {arrivedShelf === item.shelfLocation ? (
                              <>
                                <CheckCircle2 size={14} />
                                <span>Đã đến kệ</span>
                              </>
                            ) : (
                              <>
                                <Radio size={14} />
                                <span>{activeLocatingShelf === item.shelfLocation ? 'Đang định vị' : 'Định vị kệ'}</span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleOpenShortage(item)}
                          style={{
                            height: '36px',
                            padding: '0 12px',
                            borderRadius: '6px',
                            border: '1px solid #e2e8f0',
                            backgroundColor: '#ffffff',
                            color: '#64748b',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '5px',
                            cursor: 'pointer',
                            fontSize: '12px',
                            fontWeight: 500,
                          }}
                        >
                          <AlertTriangle size={14} />
                          <span>Báo thiếu</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '4px', borderTop: '1px dashed #bbf7d0' }}>
                      <span style={{ fontSize: '11px', color: '#166534', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={13} color="#166534" /> Đã gom đủ sản phẩm
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleExpandPicked(item.id)}
                        style={{ background: 'none', border: 'none', color: '#166534', fontSize: '11px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '2px' }}
                      >
                        Thu gọn <ChevronUp size={13} />
                      </button>
                    </div>
                  )}
                </div>
              );
            };

            return (
              <>
                {focusedItem && renderItemCard(focusedItem)}
                {pendingQueueCount > 0 && focusedItem && (
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.4px', marginTop: '4px', paddingLeft: '2px' }}>
                    Tiếp theo ({pendingQueueCount})
                  </div>
                )}
                {otherItems.map(it => renderItemCard(it))}
              </>
            );
          })()}

          {/* Full Wave Completion Card */}
          {isAllPicked && (
            <div
              style={{
                marginTop: '10px',
                backgroundColor: '#ffffff',
                border: '1px solid #bbf7d0',
                borderRadius: '8px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CheckCircle2 size={18} color="#166534" />
                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>
                  Đã gom đủ 100% sản phẩm
                </h4>
              </div>

              <button
                disabled={isLockedByOther}
                onClick={handleTransferToPacking}
                style={{
                  width: '100%',
                  backgroundColor: isLockedByOther ? '#cbd5e1' : '#0f766e',
                  color: '#ffffff',
                  border: 'none',
                  padding: '11px',
                  borderRadius: '6px',
                  fontWeight: 600,
                  fontSize: '13.5px',
                  cursor: isLockedByOther ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <PackageCheck size={16} />
                <span>Chuyển Sang Khâu Đóng Gói →</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tools Menu Bottom Sheet / Modal */}
      {isToolsMenuOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            zIndex: 9990,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
          onClick={() => setIsToolsMenuOpen(false)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderTopLeftRadius: '14px',
              borderTopRightRadius: '14px',
              width: '100%',
              maxWidth: '460px',
              padding: '16px',
              boxShadow: '0 -4px 16px rgba(0,0,0,0.15)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                Tiện Ích & Báo Cáo
              </span>
              <button
                onClick={() => setIsToolsMenuOpen(false)}
                style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {/* Voice toggle */}
              <button
                onClick={() => {
                  const next = !isVoiceEnabled;
                  setIsVoiceEnabled(next);
                  voiceAssistant.setEnabled(next);
                  if (next) voiceAssistant.playTone('ALERT');
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  color: '#0f172a',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {isVoiceEnabled ? <Volume2 size={16} color="#059669" /> : <VolumeX size={16} color="#94a3b8" />}
                  <span>Âm thanh phản hồi</span>
                </div>
                <span style={{ fontSize: '11px', fontWeight: 600, color: isVoiceEnabled ? '#059669' : '#94a3b8' }}>
                  {isVoiceEnabled ? 'ĐANG BẬT' : 'ĐANG TẮT'}
                </span>
              </button>

              {/* Handover shift */}
              <button
                onClick={() => {
                  setIsToolsMenuOpen(false);
                  setIsShiftModalOpen(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  color: '#0f172a',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <FileSpreadsheet size={16} color="#0284c7" />
                <span>Tổng Kết & Bàn Giao Ca</span>
              </button>

              {/* Incident report */}
              <button
                onClick={() => {
                  setIsToolsMenuOpen(false);
                  setIsIncidentModalOpen(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  backgroundColor: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#991b1b',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <AlertTriangle size={16} color="#dc2626" />
                <span>Báo Cáo Sự Cố Kho / Hỏng Kệ</span>
              </button>

              {/* Refresh data */}
              <button
                onClick={() => {
                  setIsToolsMenuOpen(false);
                  loadLiveData(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  color: '#0f172a',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <RefreshCw size={16} color="#0f766e" />
                <span>Làm Mới Danh Sách Soạn Hàng</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Action Bar when 100% picked across the entire wave */}
      {isAllPicked && (
        <div
          style={{
            position: 'fixed',
            bottom: '72px',
            left: '12px',
            right: '12px',
            zIndex: 40,
            backgroundColor: '#ffffff',
            border: '1px solid #bbf7d0',
            borderRadius: '10px',
            padding: '10px 14px',
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <CheckCircle2 size={18} color="#166534" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Đã gom đủ 100% sản phẩm
              </div>
              <div style={{ fontSize: '11px', color: '#64748b' }}>
                {pickedCount}/{items.length} món đã hoàn tất
              </div>
            </div>
          </div>
          <button
            disabled={isLockedByOther}
            onClick={handleTransferToPacking}
            style={{
              backgroundColor: isLockedByOther ? '#cbd5e1' : '#0f766e',
              color: '#ffffff',
              border: 'none',
              padding: '9px 14px',
              borderRadius: '8px',
              fontWeight: 600,
              fontSize: '12.5px',
              cursor: isLockedByOther ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <PackageCheck size={16} />
            <span>Đóng Gói →</span>
          </button>
        </div>
      )}

      {/* Barcode & QR Camera Scanner Modal */}
      <CameraScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        scannerType="PICKING"
        title="Quét Xác Thực Hàng Soạn Đơn"
        expectedSku={activeScanItem?.sku}
        expectedName={activeScanItem?.productName}
        expectedLotCode={activeScanItem?.lotCode}
        expectedBarcode={activeScanItem?.barcode}
        expectedShelfLocation={activeScanItem?.shelfLocation}
        expectedQty={activeScanItem?.quantity}
        currentPickedQty={activeScanItem?.pickedQuantity}
        unit={activeScanItem?.unit}
        onScanResult={handleScanResult}
      />

      {/* Enterprise Shift Handover Modal */}
      <ShiftHandoverModal
        isOpen={isShiftModalOpen}
        onClose={() => setIsShiftModalOpen(false)}
      />

      {/* Enterprise Incident Escalation Modal */}
      <IncidentReportModal
        isOpen={isIncidentModalOpen}
        onClose={() => setIsIncidentModalOpen(false)}
        defaultLocation={activeScanItem?.shelfLocation || currentPendingItem?.shelfLocation || 'Kệ Khô D-02'}
        defaultSku={activeScanItem?.sku || currentPendingItem?.sku || ''}
      />

      {/* Shortage & Exception Modal */}
      {shortageItem && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={() => setShortageItem(null)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              maxWidth: '460px',
              width: '100%',
              padding: '18px',
              border: '1px solid #e2e8f0',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ width: '32px', height: '32px', borderRadius: '6px', backgroundColor: '#fffbeb', border: '1px solid #fde68a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <AlertTriangle size={16} color="#92400e" />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
                    Xử Lý Thiếu Hàng / Đổi Lô
                  </h3>
                  <p style={{ margin: 0, fontSize: '11px', color: '#64748b' }}>
                    Ghi nhận sai lệch tồn kho hoặc tìm lô hàng dự phòng
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShortageItem(null)}
                style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Current Item Overview */}
            <div style={{ backgroundColor: '#f8fafc', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}>
              <div style={{ fontWeight: 700, color: '#0f172a' }}>{shortageItem.productName}</div>
              <div style={{ color: '#475569', marginTop: '3px' }}>
                Mã SP: <b>{shortageItem.sku}</b> • Lô hiện tại: <b style={{ color: '#0284c7' }}>{shortageItem.lotCode}</b>
              </div>
              <div style={{ color: '#475569', marginTop: '2px' }}>
                Vị trí kệ: <b>{shortageItem.shelfLocation}</b> • Cần lấy: <b>{shortageItem.quantity} {shortageItem.unit}</b>
              </div>
            </div>

            {/* Exception Reason Selector */}
            <div>
              <label style={{ fontSize: '11.5px', fontWeight: 600, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Lý Do Phát Sinh Ngoại Lệ:
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                {[
                  { id: 'OUT_OF_STOCK', label: 'Hết hàng trên kệ' },
                  { id: 'DAMAGED', label: 'Bao bì hỏng / vỡ' },
                  { id: 'EXPIRED', label: 'Hết hạn sử dụng' },
                ].map(r => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setShortageReason(r.id as any)}
                    style={{
                      padding: '8px 4px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 600,
                      border: `1px solid ${shortageReason === r.id ? '#92400e' : '#cbd5e1'}`,
                      backgroundColor: shortageReason === r.id ? '#fffbeb' : '#ffffff',
                      color: shortageReason === r.id ? '#92400e' : '#475569',
                      cursor: 'pointer',
                      textAlign: 'center',
                    }}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Actual Quantity Found */}
            <div>
              <label style={{ fontSize: '11.5px', fontWeight: 600, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Số Lượng Thực Tế Tìm Thấy Trên Kệ ({shortageItem.unit}):
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="number"
                  min="0"
                  max={shortageItem.quantity}
                  value={shortageActualQty}
                  onChange={e => setShortageActualQty(Math.min(shortageItem.quantity, Math.max(0, Number(e.target.value))))}
                  style={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    padding: '8px 12px',
                    fontSize: '14px',
                    fontWeight: 700,
                    width: '90px',
                    textAlign: 'center',
                    color: '#0f172a',
                  }}
                />
                <span style={{ fontSize: '11.5px', color: '#64748b' }}>
                  Thiếu: <strong style={{ color: '#dc2626' }}>{Math.max(0, shortageItem.quantity - Number(shortageActualQty))} {shortageItem.unit}</strong>
                </span>
              </div>
            </div>

            {/* Alternative Lots & Smart SKU Substitution */}
            <div>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#0f172a', marginBottom: '6px' }}>
                1. LÔ DỰ PHÒNG CÙNG SẢN PHẨM ({suggestedAlternativeLots.length}):
              </div>

              {loadingSubs ? (
                <div style={{ padding: '10px 12px', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '11.5px', color: '#64748b' }}>
                  Đang tìm lô dự phòng và sản phẩm thay thế...
                </div>
              ) : suggestedAlternativeLots.length === 0 ? (
                <div style={{ padding: '8px 12px', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '11.5px', color: '#64748b' }}>
                  Không còn lô đạt chuẩn nào khác cùng mã SKU trong kho.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                  {suggestedAlternativeLots.map((alt) => (
                    <div
                      key={alt.lotId || alt.lotCode}
                      style={{
                        padding: '8px 10px',
                        backgroundColor: '#f0fdf4',
                        border: '1px solid #bbf7d0',
                        borderRadius: '6px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#166534' }}>
                          Lô: {alt.lotCode}
                        </div>
                        <div style={{ fontSize: '10.5px', color: '#475569' }}>
                          Kệ: <b>{formatStandardShelfLocation(alt.slotId, alt.zone)}</b> • Tồn: <b>{alt.availableQty} {shortageItem.unit}</b> • HSD: {new Date(alt.expiryDate).toLocaleDateString('vi-VN')}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={submittingSub}
                        onClick={() => handleSwitchToAlternativeLot(alt)}
                        style={{
                          backgroundColor: '#166534',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '4px',
                          padding: '5px 10px',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {submittingSub ? 'Đang đổi...' : 'Đổi sang lô này'}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {!loadingSubs && suggestedAlternativeLots.length === 0 && (
                <div style={{ marginTop: '10px' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#0f172a', marginBottom: '4px' }}>
                    2. GỢI Ý SẢN PHẨM THAY THẾ CÙNG DANH MỤC ({suggestedEquivalentSkus.length}):
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#b45309', marginBottom: '6px' }}>
                    Nhân viên không tự đổi sang sản phẩm khác. Chọn món phù hợp để gửi Quản lý liên hệ khách hàng duyệt.
                  </div>
                  {suggestedEquivalentSkus.length === 0 ? (
                    <div style={{ padding: '8px 12px', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '11.5px', color: '#64748b' }}>
                      Không có sản phẩm cùng danh mục đủ tồn đạt chuẩn.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
                      {suggestedEquivalentSkus.map((alt) => (
                        <div
                          key={alt.sku}
                          style={{
                            padding: '8px 10px',
                            backgroundColor: '#fffbeb',
                            border: '1px solid #fde68a',
                            borderRadius: '6px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#92400e' }}>
                              {alt.productName} ({alt.sku}) · {alt.score}đ
                            </div>
                            <div style={{ fontSize: '10.5px', color: '#475569' }}>
                              Chênh giá: <b>{alt.priceDiff === 0 ? '0 đ' : `${alt.priceDiff > 0 ? '+' : ''}${alt.priceDiff.toLocaleString('vi-VN')} đ`}</b> • Tồn: <b>{alt.availableQty} {alt.unit}</b> • HSD: {new Date(alt.expiryDate).toLocaleDateString('vi-VN')}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={submittingSub}
                            onClick={() => handleRequestSkuSubstitution(alt)}
                            style={{
                              backgroundColor: '#b45309',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: '4px',
                              padding: '5px 9px',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {submittingSub ? 'Đang gửi...' : 'Gửi Quản lý'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setShortageItem(null)}
                style={{
                  flex: 1,
                  backgroundColor: '#ffffff',
                  color: '#475569',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  padding: '9px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmShortage}
                style={{
                  flex: 2,
                  backgroundColor: '#92400e',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '9px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Xác Nhận Thiếu & Tiếp Tục
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
