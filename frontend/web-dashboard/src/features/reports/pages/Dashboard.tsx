import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Package,
  Boxes,
  ShieldAlert,
  ArrowDownToLine,
  ArrowUpFromLine,
  Thermometer,
  Volume2,
  VolumeX,
  AlertTriangle,
  CheckCircle2,
  Snowflake,
  Wind,
  Activity,
  RefreshCw,
  Send,
  Truck,
  Clock,
  Compass,
  Layers,
  Zap,
  Building2,
  Lock,
  BellRing,
  ExternalLink,
  ChevronRight,
  ShieldCheck,
  Radio,
  Sliders,
  Check,
  MapPin,
  TrendingUp,
  ShoppingCart,
  CalendarCheck,
  AlertCircle,
  ArrowRight,
  Wifi,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { io, Socket } from 'socket.io-client';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { useWarehouse } from '@/shared';
import { getApiHost } from '@/shared/utils/apiConfig';
import { WarehouseClimateThresholdModal } from '@/features/warehouse';
import { getWarehouseThresholds, type WarehouseThresholds } from '@/shared/utils/thresholdStorage';

export const Dashboard: React.FC = () => {
  const { token, user } = useAuth();
  const { selectedWarehouse, selectedWarehouseCode, setSelectedWarehouseCode, warehouses } = useWarehouse();
  const navigate = useNavigate();

  const isAdmin = user?.role === 'ADMIN';
  const myWarehouseCode = user?.warehouseCode || (
    user?.email?.includes('001') || user?.email?.includes('q12') ? 'WH-001' :
    user?.email?.includes('002') ? 'WH-002' :
    user?.email?.includes('005') ? 'WH-005' :
    'WH-006'
  );
  // Admin is allowed to choose any warehouse. Warehouse accounts are strictly locked to their warehouse.
  const effectiveWhCode = isAdmin ? (selectedWarehouseCode || 'WH-006') : (user?.warehouseCode || myWarehouseCode || 'WH-006');

  // Dynamic Warehouse Safe Envelope Thresholds
  const [activeThresholds, setActiveThresholds] = useState<WarehouseThresholds>(() =>
    getWarehouseThresholds(effectiveWhCode)
  );
  const [isThresholdModalOpen, setIsThresholdModalOpen] = useState<boolean>(false);

  useEffect(() => {
    setActiveThresholds(getWarehouseThresholds(effectiveWhCode));
  }, [effectiveWhCode]);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.thresholds && (!e.detail.warehouseCode || e.detail.warehouseCode === effectiveWhCode)) {
        setActiveThresholds(e.detail.thresholds);
      }
    };
    window.addEventListener('sfwms_thresholds_updated', handler);
    return () => window.removeEventListener('sfwms_thresholds_updated', handler);
  }, [effectiveWhCode]);

  // Role Routing: Staff & Drivers are redirected, Managers & Admins view the Dashboard
  useEffect(() => {
    if (user) {
      if (user.role === 'WAREHOUSE_STAFF') {
        navigate('/orders', { replace: true });
      } else if (user.role === 'SALES_STAFF') {
        navigate('/sales', { replace: true });
      } else if (user.role === 'DRIVER') {
        navigate('/transport', { replace: true });
      }
    }
  }, [user, navigate]);

  // Real Stats from Backend Microservices
  const [totalProducts, setTotalProducts] = useState<number>(0);
  const [totalLots, setTotalLots] = useState<number>(0);
  const [alertCount, setAlertCount] = useState<number>(0);
  const [urgentFefo, setUrgentFefo] = useState<any[]>([]);
  const [outboundOrders, setOutboundOrders] = useState<any[]>([]);
  const [inboundCount, setInboundCount] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isWsConnected, setIsWsConnected] = useState<boolean>(false);

  // IoT Sensor Telemetry & Simulation States
  const [coolTemp, setCoolTemp] = useState<number>(2.6);
  const [coolHum, setCoolHum] = useState<number>(76.5);
  const [isSimulatedOverheat, setIsSimulatedOverheat] = useState<boolean>(false);
  const [isSirenMuted, setIsSirenMuted] = useState<boolean>(true);
  const [activeLocatingShelf, setActiveLocatingShelf] = useState<string | null>(null);
  const [chirpingShelf, setChirpingShelf] = useState<string | null>(null);

  // Active Cold Room Tab in Command Center
  const [activeColdRoom, setActiveColdRoom] = useState<'COOL' | 'FROZEN' | 'DRY'>('COOL');

  // Audio Context Ref for Continuous Warning Siren
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sirenOscRef = useRef<OscillatorNode | null>(null);
  const sirenGainRef = useRef<GainNode | null>(null);
  const sirenTimerRef = useRef<any>(null);

  // 24-Hour Temperature Telemetry Datasets
  const [telemetryHistory, setTelemetryHistory] = useState([
    { time: '00:00', temp: 2.2, safeMax: 4.0, safeMin: 0.0 },
    { time: '02:00', temp: 2.3, safeMax: 4.0, safeMin: 0.0 },
    { time: '04:00', temp: 2.1, safeMax: 4.0, safeMin: 0.0 },
    { time: '06:00', temp: 2.4, safeMax: 4.0, safeMin: 0.0 },
    { time: '08:00', temp: 2.8, safeMax: 4.0, safeMin: 0.0 },
    { time: '10:00', temp: 3.2, safeMax: 4.0, safeMin: 0.0 },
    { time: '12:00', temp: 3.4, safeMax: 4.0, safeMin: 0.0 },
    { time: '14:00', temp: 3.1, safeMax: 4.0, safeMin: 0.0 },
    { time: '16:00', temp: 2.6, safeMax: 4.0, safeMin: 0.0 },
  ]);

  const frozenTelemetryHistory = useMemo(() => [
    { time: '00:00', temp: -19.2, safeMax: -18.0, safeMin: -22.0 },
    { time: '04:00', temp: -19.5, safeMax: -18.0, safeMin: -22.0 },
    { time: '08:00', temp: -19.1, safeMax: -18.0, safeMin: -22.0 },
    { time: '12:00', temp: -19.4, safeMax: -18.0, safeMin: -22.0 },
    { time: '16:00', temp: -19.6, safeMax: -18.0, safeMin: -22.0 },
    { time: 'Hiện tại', temp: -19.4, safeMax: -18.0, safeMin: -22.0 },
  ], []);

  const dryTelemetryHistory = useMemo(() => [
    { time: '00:00', temp: 23.8, safeMax: 25.0, safeMin: 20.0 },
    { time: '04:00', temp: 23.5, safeMax: 25.0, safeMin: 20.0 },
    { time: '08:00', temp: 24.1, safeMax: 25.0, safeMin: 20.0 },
    { time: '12:00', temp: 24.6, safeMax: 25.0, safeMin: 20.0 },
    { time: '16:00', temp: 24.4, safeMax: 25.0, safeMin: 20.0 },
    { time: 'Hiện tại', temp: 24.2, safeMax: 25.0, safeMin: 20.0 },
  ], []);

  // Audio Siren Player (Hú còi cảnh báo quá nhiệt)
  const startSiren = useCallback(() => {
    if (isSirenMuted) return;
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume();
      }

      if (sirenOscRef.current) return; // Already running

      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(650, ctx.currentTime);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();

      sirenOscRef.current = osc;
      sirenGainRef.current = gain;

      // European two-tone siren modulation (Hi-Lo alarm)
      let highTone = true;
      sirenTimerRef.current = setInterval(() => {
        if (!sirenOscRef.current || !audioCtxRef.current) return;
        const now = audioCtxRef.current.currentTime;
        sirenOscRef.current.frequency.setValueAtTime(highTone ? 920 : 650, now);
        highTone = !highTone;
      }, 450);
    } catch (e) {
      console.warn('Audio siren failed:', e);
    }
  }, [isSirenMuted]);

  const stopSiren = useCallback(() => {
    if (sirenTimerRef.current) {
      clearInterval(sirenTimerRef.current);
      sirenTimerRef.current = null;
    }
    if (sirenOscRef.current) {
      try {
        sirenOscRef.current.stop();
        sirenOscRef.current.disconnect();
      } catch (e) {}
      sirenOscRef.current = null;
    }
    if (sirenGainRef.current) {
      try {
        sirenGainRef.current.disconnect();
      } catch (e) {}
      sirenGainRef.current = null;
    }
  }, []);

  // Monitor Temperature Breach against Warehouse Safe Envelope
  const coolSafeMax = activeThresholds?.coolZone?.maxTemp ?? 4.0;
  const coolSafeMin = activeThresholds?.coolZone?.minTemp ?? 0.0;
  const isOverheatBreached =
    activeColdRoom === 'COOL'
      ? (coolTemp > coolSafeMax || coolTemp < coolSafeMin)
      : activeColdRoom === 'FROZEN'
      ? (-19.4 > (activeThresholds?.frozenZone?.maxTemp ?? -18.0) || -19.4 < (activeThresholds?.frozenZone?.minTemp ?? -22.0))
      : (24.2 > (activeThresholds?.dryZone?.maxTemp ?? 25.0) || 24.2 < (activeThresholds?.dryZone?.minTemp ?? 20.0));

  useEffect(() => {
    if (isOverheatBreached && !isSirenMuted) {
      startSiren();
    } else {
      stopSiren();
    }
    return () => stopSiren();
  }, [isOverheatBreached, isSirenMuted, startSiren, stopSiren]);

  // Live real-time SHT30 Telemetry Polling from ESP32 IoT Gateway
  useEffect(() => {
    let isMounted = true;
    const fetchIotTelemetry = async () => {
      try {
        const res = await fetch(`${getApiHost(3002)}/climate/status`);
        if (res.ok && isMounted) {
          const data = await res.json();
          if (data && typeof data.temperature === 'number') {
            if (!isSimulatedOverheat) {
              setCoolTemp(data.temperature);
              setCoolHum(data.humidity);

              const now = new Date();
              const timeStr = now.toLocaleTimeString('vi-VN', { hour12: false });
              setTelemetryHistory((prev) => {
                const next = [
                  ...prev,
                  {
                    time: timeStr,
                    temp: Number(data.temperature.toFixed(1)),
                    safeMax: activeThresholds.coolZone.maxTemp,
                    safeMin: activeThresholds.coolZone.minTemp,
                  },
                ];
                return next.slice(-15);
              });
            }
          }
        }
      } catch (e) {
        // Silent catch for background IoT polling
      }
    };

    fetchIotTelemetry();
    const interval = setInterval(fetchIotTelemetry, 3000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [isSimulatedOverheat, activeThresholds]);

  // Fetch Live Operational Data
  const fetchDashboardData = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const whCode = effectiveWhCode;

      // 1. Fetch Products
      const pRes = await fetch(`${getApiHost(3010)}/products`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (pRes.ok) {
        const pData = await pRes.json();
        const count = pData.total !== undefined ? Number(pData.total) : (Array.isArray(pData) ? pData.length : (Array.isArray(pData.items) ? pData.items.length : 0));
        setTotalProducts(count);
      }

      // 2. Fetch Inventory Lots
      const lRes = await fetch(`${getApiHost(3011)}/inventory/lots?warehouseCode=${whCode}&limit=1000`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      let lots = [];
      if (lRes.ok) {
        lots = await lRes.json();
        setTotalLots(Array.isArray(lots) ? lots.length : 0);
      }

      // 3. Compute FEFO & Early Warning
      const today = new Date().getTime();
      let alerts = 0;
      const fefoList = [];

      for (const lot of lots) {
        if (lot.remainingQty <= 0) continue;
        if (lot.riskScore > 70) alerts++;

        const expTime = new Date(lot.expiryDate).getTime();
        const daysLeft = Math.max(0, (expTime - today) / (1000 * 3600 * 24));
        if (daysLeft <= 7) alerts++;

        let expiryScore = 0;
        if (daysLeft <= 0) expiryScore = 100;
        else if (daysLeft <= 3) expiryScore = 90;
        else if (daysLeft <= 7) expiryScore = 70;
        else expiryScore = 30;

        const fefoScore = Math.round((lot.riskScore * 0.6) + (expiryScore * 0.4));
        if (fefoScore >= 50) {
          fefoList.push({ ...lot, fefoScore, daysLeft: Math.round(daysLeft) });
        }
      }

      setAlertCount(alerts);
      setUrgentFefo(fefoList.sort((a, b) => b.fefoScore - a.fefoScore).slice(0, 5));

      // 4. Fetch Outbound Orders (Live Wave Picking & Fleet Stats)
      const obRes = await fetch(`${getApiHost(3007)}/outbound-orders?warehouseCode=${whCode}&limit=500`);
      if (obRes.ok) {
        const obData = await obRes.json();
        setOutboundOrders(Array.isArray(obData) ? obData : []);
      }

      // 5. Fetch Inbound Orders
      const inRes = await fetch(`${getApiHost(3006)}/inbound-orders?warehouseCode=${whCode}&limit=30`, {headers:{Authorization:'Bearer '+token}});
      if (inRes.ok) {
        const inData = await inRes.json();
        const pendingInbound = Array.isArray(inData)
          ? inData.filter((i: any) => i.status !== 'STORED' && i.status !== 'COMPLETED' && i.status !== 'CANCELLED')
          : [];
        setInboundCount(pendingInbound.length);
      }
    } catch (e) {
      console.warn('Dashboard fetch error:', e);
    } finally {
      setIsRefreshing(false);
    }
  }, [effectiveWhCode, token]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  // Real-time WebSocket connection to Gateway on Port 3004
  useEffect(() => {
    const socket: Socket = io(getApiHost(3004), {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
    });

    socket.on('connect', () => {
      setIsWsConnected(true);
    });

    socket.on('disconnect', () => {
      setIsWsConnected(false);
    });

    socket.on('outbound_order_created', () => fetchDashboardData());
    socket.on('new_order', () => fetchDashboardData());
    socket.on('outbound_order_updated', () => fetchDashboardData());
    socket.on('order_status_updated', () => fetchDashboardData());
    socket.on('order_cancelled', () => fetchDashboardData());
    socket.on('inbound_order_created', () => fetchDashboardData());

    return () => {
      socket.disconnect();
    };
  }, [fetchDashboardData]);

  // Shelf Hardware Interaction APIs
  const handleLocateShelf = async (shelfCode: string, productName: string) => {
    const clean = shelfCode.toUpperCase().trim();
    const isSupported = clean.includes('A1') || clean.includes('A2') || clean.includes('A3') ||
                        clean === '1' || clean === '2' || clean === '3';
    if (!isSupported) {
      alert(`Kệ "${shelfCode}" không thuộc hệ thống Pick-to-Light IoT.\n\nPhần cứng đèn LED và còi Buzzer hiện chỉ được lắp đặt tại 3 giàn kệ Kho Mát A1, A2, A3.`);
      return;
    }

    try {
      if (activeLocatingShelf === shelfCode) {
        setActiveLocatingShelf(null);
        await fetch(`${getApiHost(3002)}/shelf/stop`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            warehouseCode: effectiveWhCode || 'WH-006',
            shelfCode,
          }),
        });
      } else {
        setActiveLocatingShelf(shelfCode);
        await fetch(`${getApiHost(3002)}/shelf/locate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            warehouseCode: effectiveWhCode || 'WH-006',
            shelfCode,
            productName,
            qty: 1,
          }),
        });
      }
    } catch (e) {
      console.warn('Locate shelf error:', e);
    }
  };

  const handleChirpShelf = async (shelfCode: string) => {
    try {
      setChirpingShelf(shelfCode);
      await fetch(`${getApiHost(3007)}/outbound-orders/iot/chirp-shelf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          warehouseCode: effectiveWhCode || 'WH-006',
          shelfCode,
        }),
      });
      setTimeout(() => setChirpingShelf(null), 1200);
    } catch (e) {
      console.warn('Chirp shelf error:', e);
      setChirpingShelf(null);
    }
  };

  // Temperature Simulation Actions
  const handleSimulateOverheat = () => {
    setIsSimulatedOverheat(true);
    setCoolTemp(5.8);
    setCoolHum(88.0);
    setIsSirenMuted(false);
    setTelemetryHistory(prev => [
      ...prev,
      { time: 'Hiện tại', temp: 5.8, safeMax: 4.0, safeMin: 0.0 },
    ]);
  };

  const handleRestoreSafeTemp = () => {
    setIsSimulatedOverheat(false);
    setCoolTemp(2.6);
    setCoolHum(76.5);
    stopSiren();
    setTelemetryHistory(prev => [
      ...prev,
      { time: 'Đã hạ nhiệt', temp: 2.6, safeMax: 4.0, safeMin: 0.0 },
    ]);
  };

  // Operational Metrics Computations
  const pendingOrders = useMemo(() => {
    return outboundOrders.filter(o => o.status === 'PENDING');
  }, [outboundOrders]);

  const pickingOrders = useMemo(() => {
    return outboundOrders.filter(o => o.status === 'PICKING');
  }, [outboundOrders]);

  const packingOrders = useMemo(() => {
    return outboundOrders.filter(o => ['PICKED', 'PACKING', 'PACKED', 'CONFIRMED'].includes(o.status));
  }, [outboundOrders]);

  const shippedOrders = useMemo(() => {
    return outboundOrders.filter(o => ['SHIPPED', 'IN_TRANSIT', 'DELIVERING'].includes(o.status));
  }, [outboundOrders]);

  const completedOrders = useMemo(() => {
    return outboundOrders.filter(o => ['DELIVERED', 'COMPLETED'].includes(o.status));
  }, [outboundOrders]);

  const totalPickingUnits = pickingOrders.reduce((sum, o) => sum + (o.totalQuantity || o.items?.length || 1), 0);
  const pickedUnits = pickingOrders.reduce((sum, o) => {
    if (!Array.isArray(o.items)) return sum;
    return sum + o.items.reduce((s: number, i: any) => s + (Number(i.pickedQuantity) || 0), 0);
  }, 0);
  const pickingPercent = totalPickingUnits > 0 ? Math.round((pickedUnits / totalPickingUnits) * 100) : 100;

  // Active room settings for IoT Telemetry
  const activeRoomData = useMemo(() => {
    const fTh = activeThresholds?.frozenZone || { minTemp: -22, maxTemp: -18, minHumidity: 50, maxHumidity: 75 };
    const dTh = activeThresholds?.dryZone || { minTemp: 20, maxTemp: 25, minHumidity: 45, maxHumidity: 65 };
    const cTh = activeThresholds?.coolZone || { minTemp: 0, maxTemp: 4, minHumidity: 60, maxHumidity: 85 };

    if (activeColdRoom === 'FROZEN') {
      return {
        name: 'Phòng Kho Đông',
        subtitle: 'Thịt bò Úc, hải sản Na Uy, kem',
        temp: -19.4,
        hum: 62.0,
        tempStandard: `${fTh.minTemp.toFixed(1)}°C ~ ${fTh.maxTemp.toFixed(1)}°C`,
        humStandard: `${fTh.minHumidity}% ~ ${fTh.maxHumidity}%`,
        statusText: `${fTh.minTemp}°C ~ ${fTh.maxTemp}°C Đạt Chuẩn`,
        statusColor: '#0284c7',
        statusBg: '#f0f9ff',
        statusBorder: '#7dd3fc',
        safeMax: fTh.maxTemp,
        safeMin: fTh.minTemp,
        yDomain: [-25, -15],
        telemetry: frozenTelemetryHistory,
        strokeColor: '#0284c7',
        fillGradId: 'frozenGrad',
        shelves: [
          { code: 'Ke B1', name: 'Kệ B1: Bò Úc nhập khẩu', tempSafe: `${fTh.minTemp}°C ~ ${fTh.maxTemp}°C`, iotSupported: false },
          { code: 'Ke B2', name: 'Kệ B2: Hải sản Na Uy', tempSafe: `${fTh.minTemp}°C ~ ${fTh.maxTemp}°C`, iotSupported: false },
          { code: 'Ke B3', name: 'Kệ B3: Viên thả lẩu & kem', tempSafe: `${fTh.minTemp}°C ~ ${fTh.maxTemp}°C`, iotSupported: false },
        ]
      };
    }
    if (activeColdRoom === 'DRY') {
      return {
        name: 'Phòng Kho Khô',
        subtitle: 'Gạo ST25, mì gói, dầu ăn, gia vị',
        temp: 24.2,
        hum: 56.0,
        tempStandard: `${dTh.minTemp.toFixed(1)}°C ~ ${dTh.maxTemp.toFixed(1)}°C`,
        humStandard: `${dTh.minHumidity}% ~ ${dTh.maxHumidity}%`,
        statusText: `${dTh.minTemp}°C ~ ${dTh.maxTemp}°C Khô Thoáng`,
        statusColor: '#d97706',
        statusBg: '#fffbeb',
        statusBorder: '#fde68a',
        safeMax: dTh.maxTemp,
        safeMin: dTh.minTemp,
        yDomain: [15, 30],
        telemetry: dryTelemetryHistory,
        strokeColor: '#d97706',
        fillGradId: 'dryGrad',
        shelves: [
          { code: 'Ke C1', name: 'Kệ C1: Gạo ST25 Sóc Trăng', tempSafe: `${dTh.minTemp}°C ~ ${dTh.maxTemp}°C`, iotSupported: false },
          { code: 'Ke C2', name: 'Kệ C2: Mì Hảo Hảo & đồ hộp', tempSafe: `${dTh.minTemp}°C ~ ${dTh.maxTemp}°C`, iotSupported: false },
          { code: 'Ke C3', name: 'Kệ C3: Dầu Simply & Knorr', tempSafe: `${dTh.minTemp}°C ~ ${dTh.maxTemp}°C`, iotSupported: false },
        ]
      };
    }
    return {
      name: 'Phòng Kho Mát',
      subtitle: 'Thịt tươi CP, sữa thanh trùng, rau củ VietGAP',
      temp: coolTemp,
      hum: coolHum,
      tempStandard: `${cTh.minTemp.toFixed(1)}°C ~ ${cTh.maxTemp.toFixed(1)}°C`,
      humStandard: `${cTh.minHumidity}% ~ ${cTh.maxHumidity}%`,
      statusText: isOverheatBreached ? 'Cảnh Báo Vượt Ngưỡng' : `${cTh.minTemp}°C ~ ${cTh.maxTemp}°C Chuẩn`,
      statusColor: isOverheatBreached ? '#dc2626' : '#059669',
      statusBg: isOverheatBreached ? '#fef2f2' : '#ecfdf5',
      statusBorder: isOverheatBreached ? '#fca5a5' : '#86efac',
      safeMax: cTh.maxTemp,
      safeMin: cTh.minTemp,
      yDomain: [-1, 38],
      telemetry: telemetryHistory,
      strokeColor: isOverheatBreached ? '#dc2626' : '#059669',
      fillGradId: 'coolGrad',
      shelves: [
        { code: 'Ke A1', name: 'Kệ A1: Thịt tươi CP', tempSafe: `${cTh.minTemp}°C ~ ${cTh.maxTemp}°C`, iotSupported: true },
        { code: 'Ke A2', name: 'Kệ A2: Sữa Đà Lạt Milk', tempSafe: `${cTh.minTemp}°C ~ ${cTh.maxTemp}°C`, iotSupported: true },
        { code: 'Ke A3', name: 'Kệ A3: Rau củ VietGAP', tempSafe: `${cTh.minTemp}°C ~ ${cTh.maxTemp}°C`, iotSupported: true },
      ]
    };
  }, [activeColdRoom, coolTemp, coolHum, isOverheatBreached, telemetryHistory, frozenTelemetryHistory, dryTelemetryHistory, activeThresholds]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', paddingBottom: '32px' }}>

      {/* 1. CLEAN FLAT KPI STRIP */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>

        {/* KPI 1: Đang Soạn Hàng */}
        <div
          onClick={() => navigate('/orders')}
          style={{ ...kpiCardStyle(), cursor: 'pointer' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', fontWeight: 500, color: '#475569' }}>
              Đơn đang lấy hàng
            </span>
            <div style={kpiIconStyle('#f0f9ff', '#0284c7')}>
              <Compass size={16} />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginTop: '6px' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
              {pickingOrders.length}
            </span>
            <span style={{ fontSize: '12px', color: '#64748b' }}>đơn</span>
          </div>
          <div style={{ marginTop: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: '#64748b', marginBottom: '4px', fontVariantNumeric: 'tabular-nums' }}>
              <span>Tiến độ: {pickedUnits}/{totalPickingUnits} SP</span>
              <span style={{ fontWeight: 600, color: '#0284c7' }}>{pickingPercent}%</span>
            </div>
            <div style={{ width: '100%', height: '4px', backgroundColor: '#f1f5f9', borderRadius: '9999px', overflow: 'hidden' }}>
              <div style={{ width: `${pickingPercent}%`, height: '100%', backgroundColor: '#0284c7', borderRadius: '9999px', transition: 'width 0.3s ease' }} />
            </div>
          </div>
        </div>

        {/* KPI 2: Chờ Bàn Giao & Xuất */}
        <div
          onClick={() => navigate('/outbound')}
          style={{ ...kpiCardStyle(), cursor: 'pointer' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', fontWeight: 500, color: '#475569' }}>
              Chờ bàn giao & xuất
            </span>
            <div style={kpiIconStyle('#f0fdfa', '#0f766e')}>
              <Boxes size={16} />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginTop: '6px' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
              {packingOrders.length}
            </span>
            <span style={{ fontSize: '12px', color: '#64748b' }}>đã đóng gói</span>
          </div>
          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '12px', display: 'flex', alignItems: 'center', gap: '6px', fontVariantNumeric: 'tabular-nums' }}>
            <Truck size={14} color="#0f766e" />
            <span>Đang giao: <strong style={{ color: '#0f172a', fontWeight: 600 }}>{shippedOrders.length} đơn</strong></span>
          </div>
        </div>

        {/* KPI 3: Nhiệt Độ Kho Mát */}
        <div
          onClick={() => navigate('/iot-controller')}
          style={{ ...kpiCardStyle(isOverheatBreached ? '#fca5a5' : undefined), cursor: 'pointer' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', fontWeight: 500, color: '#475569' }}>
              Nhiệt độ Kho Mát (IoT)
            </span>
            <div style={kpiIconStyle(isOverheatBreached ? '#fef2f2' : '#f0fdf4', isOverheatBreached ? '#dc2626' : '#16a34a')}>
              <Thermometer size={16} />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '6px' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: isOverheatBreached ? '#dc2626' : '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
              {coolTemp.toFixed(1)}°C
            </span>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 500,
                padding: '2px 7px',
                borderRadius: '6px',
                backgroundColor: isOverheatBreached ? '#fef2f2' : '#f0fdf4',
                color: isOverheatBreached ? '#991b1b' : '#166534',
                border: `1px solid ${isOverheatBreached ? '#fecaca' : '#bbf7d0'}`,
              }}
            >
              {isOverheatBreached ? 'Quá ngưỡng' : '0°C ~ 4°C'}
            </span>
          </div>
          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '12px', display: 'flex', justifyContent: 'space-between', fontVariantNumeric: 'tabular-nums' }}>
            <span>Độ ẩm: <strong style={{ color: '#0f172a', fontWeight: 600 }}>{coolHum.toFixed(1)}%</strong></span>
            <span style={{ color: isOverheatBreached ? '#dc2626' : '#166534', fontWeight: 500 }}>
              {isOverheatBreached ? (isSirenMuted ? 'Đã tắt còi' : 'Còi đang hú') : 'An toàn'}
            </span>
          </div>
        </div>

        {/* KPI 4: Cảnh Báo Hạn Dùng (FEFO) */}
        <div
          onClick={() => navigate('/inventory')}
          style={{ ...kpiCardStyle(), cursor: 'pointer' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', fontWeight: 500, color: '#475569' }}>
              Cảnh báo hạn dùng (FEFO)
            </span>
            <div style={kpiIconStyle(alertCount > 0 ? '#fffbeb' : '#f8fafc', alertCount > 0 ? '#d97706' : '#475569')}>
              <CalendarCheck size={16} />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginTop: '6px' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: alertCount > 0 ? '#b45309' : '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
              {alertCount}
            </span>
            <span style={{ fontSize: '12px', color: '#64748b' }}>lô cần xuất trước</span>
          </div>
          <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '12px', display: 'flex', justifyContent: 'space-between', fontVariantNumeric: 'tabular-nums' }}>
            <span>Tổng tồn: <strong style={{ color: '#0f172a', fontWeight: 600 }}>{totalLots} lô</strong></span>
            <span>Danh mục: <strong style={{ color: '#0f172a', fontWeight: 600 }}>{totalProducts} SKU</strong></span>
          </div>
        </div>

      </div>

      {/* 4. MAIN BENTO GRID (2 COLUMNS: LEFT 60%, RIGHT 40%) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '16px', alignItems: 'start' }}>
        
        {/* ── LEFT COLUMN: FULFILLMENT PIPELINE & IOT COMMAND ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          
          {/* Card A: Fulfillment Pipeline (Dòng Chảy Xuất Kho) */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '2px solid #cbd5e1', padding: '16px 18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Activity size={17} color="#0f766e" />
                <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>
                  Tiến độ dòng chảy xuất kho
                </h2>
              </div>
              <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
                {outboundOrders.length} đơn
              </span>
            </div>

            {/* 4-Step Clean Flat Pipeline */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
              {[
                { label: 'Chờ lấy hàng', count: pendingOrders.length, sub: `${outboundOrders.length ? Math.round((pendingOrders.length / outboundOrders.length) * 100) : 0}%`, accent: '#d97706' },
                { label: 'Đang soạn', count: pickingOrders.length, sub: `${outboundOrders.length ? Math.round((pickingOrders.length / outboundOrders.length) * 100) : 0}%`, accent: '#0284c7' },
                { label: 'Đã đóng gói', count: packingOrders.length, sub: 'Chờ bàn giao', accent: '#7c3aed' },
                { label: 'Đang giao', count: shippedOrders.length, sub: 'Trên đường đi', accent: '#16a34a' },
              ].map((step, idx) => (
                <div
                  key={step.label}
                  onClick={() => navigate('/orders')}
                  style={{
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderTop: `2px solid ${step.accent}`,
                    borderRadius: '6px',
                    padding: '10px 8px',
                    textAlign: 'center',
                    cursor: 'pointer',
                    transition: 'border-color 150ms ease, background-color 150ms ease',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 500, color: '#475569' }}>
                    {idx + 1}. {step.label}
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>
                    {step.count}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                    {step.sub}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card B: Integrated IoT Cold Chain Command */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '2px solid #cbd5e1', padding: '16px 18px' }}>
            
            {/* Header with Room Tabs and Alert Test */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Thermometer size={17} color="#0f766e" />
                <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>
                  Giám sát chuỗi lạnh &amp; IoT
                </h2>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setIsThresholdModalOpen(true)}
                  style={{
                    backgroundColor: '#ffffff',
                    color: '#334155',
                    border: '1px solid #cbd5e1',
                    padding: '5px 10px',
                    borderRadius: '6px',
                    fontSize: '11.5px',
                    fontWeight: 500,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                  }}
                >
                  <Sliders size={13} color="#475569" />
                  <span>Ngưỡng kho</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/iot-controller')}
                  style={{
                    backgroundColor: '#0284c7',
                    color: '#ffffff',
                    border: 'none',
                    padding: '5px 10px',
                    borderRadius: '6px',
                    fontSize: '11.5px',
                    fontWeight: 500,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                  }}
                >
                  <Wifi size={13} />
                  <span>Điều khiển IoT</span>
                </button>

                {!isSimulatedOverheat ? (
                  <button
                    type="button"
                    onClick={handleSimulateOverheat}
                    style={{
                      backgroundColor: '#ffffff',
                      color: '#64748b',
                      border: '1px solid #cbd5e1',
                      padding: '5px 10px',
                      borderRadius: '6px',
                      fontSize: '11.5px',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: 'pointer',
                    }}
                  >
                    <BellRing size={13} color="#64748b" />
                    <span>Thử còi</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRestoreSafeTemp}
                    style={{
                      backgroundColor: '#f0fdf4',
                      color: '#166534',
                      border: '1px solid #bbf7d0',
                      padding: '5px 10px',
                      borderRadius: '6px',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: 'pointer',
                    }}
                  >
                    <CheckCircle2 size={13} />
                    <span>Khôi phục (2.6°C)</span>
                  </button>
                )}
              </div>
            </div>

            {/* Clean Segmented Room Tabs */}
            <div style={{ display: 'inline-flex', backgroundColor: '#f1f5f9', padding: '3px', borderRadius: '6px', border: '1px solid #e2e8f0', marginBottom: '14px', gap: '4px', flexWrap: 'wrap' }}>
              {[
                { key: 'COOL', label: 'Kho Mát', value: `${coolTemp.toFixed(1)}°C`, icon: Snowflake, dotColor: '#0f766e' },
                { key: 'FROZEN', label: 'Kho Đông', value: '-19.4°C', icon: Snowflake, dotColor: '#0284c7' },
                { key: 'DRY', label: 'Kho Khô', value: '24.2°C', icon: Wind, dotColor: '#d97706' },
              ].map(tab => {
                const isSelected = activeColdRoom === tab.key;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveColdRoom(tab.key as any)}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '5px',
                      border: 'none',
                      backgroundColor: isSelected ? '#ffffff' : 'transparent',
                      color: isSelected ? '#0f172a' : '#64748b',
                      fontSize: '12px',
                      fontWeight: isSelected ? 600 : 500,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      boxShadow: isSelected ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                      transition: 'all 150ms ease',
                    }}
                  >
                    <Icon size={13} color={isSelected ? tab.dotColor : '#64748b'} />
                    <span>{tab.label}</span>
                    <span style={{
                      fontSize: '11px',
                      padding: '1px 6px',
                      borderRadius: '4px',
                      backgroundColor: isSelected ? '#f8fafc' : '#e2e8f0',
                      color: '#334155',
                      fontVariantNumeric: 'tabular-nums',
                      fontWeight: 600,
                    }}>
                      {tab.value}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Sub-grid: Sensor Telemetry Left + 24h AreaChart Right */}
            <div style={{ display: 'grid', gridTemplateColumns: '175px 1fr', gap: '14px', alignItems: 'stretch' }}>
              
              {/* Left Sub-panel: Live Readings & Shelf Triggers */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ backgroundColor: activeRoomData.statusBg, border: `1.5px solid ${activeRoomData.statusBorder}`, borderRadius: '8px', padding: '12px 10px', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                  <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>Nhiệt độ hiện tại:</div>
                  <div style={{ fontSize: '22px', fontWeight: 700, color: activeRoomData.statusColor, marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                    {activeRoomData.temp > 0 ? `+${activeRoomData.temp.toFixed(1)}°C` : `${activeRoomData.temp.toFixed(1)}°C`}
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '3px', fontWeight: 500 }}>
                    Chuẩn: <b>{activeRoomData.tempStandard}</b>
                  </div>
                </div>

                <div style={{ backgroundColor: '#f0f9ff', border: '1.5px solid #bae6fd', borderRadius: '8px', padding: '12px 10px', boxShadow: '0 1px 3px rgba(2, 132, 199, 0.05)' }}>
                  <div style={{ fontSize: '11px', color: '#0369a1', fontWeight: 600 }}>Độ ẩm không khí:</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#0284c7', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                    {activeRoomData.hum.toFixed(1)}%
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#0369a1', marginTop: '3px', fontWeight: 500 }}>
                    Chuẩn: <b>{activeRoomData.humStandard}</b>
                  </div>
                </div>
              </div>

              {/* Right Sub-panel: 24h Telemetry Wave Chart with SVG Linear Gradient */}
              <div style={{ backgroundColor: '#ffffff', border: '1.5px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px', display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#0f172a' }}>
                    Biểu Đồ Nhiệt Độ 24H ({activeRoomData.name})
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '10.5px', color: '#475569', fontWeight: 600 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ width: '8px', height: '3px', backgroundColor: '#ef4444', borderRadius: '1px' }} /> Trần: {activeRoomData.safeMax}°C
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ width: '8px', height: '3px', backgroundColor: '#0284c7', borderRadius: '1px' }} /> Sàn: {activeRoomData.safeMin}°C
                    </span>
                  </div>
                </div>

                <div style={{ width: '100%', height: '185px', flex: 1 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activeRoomData.telemetry} margin={{ top: 8, right: 10, left: -25, bottom: 0 }}>
                      <defs>
                        <linearGradient id="coolGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0f766e" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#0f766e" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="frozenGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0284c7" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="dryGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#d97706" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#d97706" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis dataKey="time" stroke="#94a3b8" fontSize={10} tickLine={false} />
                      <YAxis domain={activeRoomData.yDomain as any} stroke="#94a3b8" fontSize={10} tickLine={false} unit="°" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          border: '1.5px solid #cbd5e1',
                          borderRadius: '8px',
                          boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                          fontSize: '11.5px',
                          fontWeight: 600,
                        }}
                        formatter={(val: any) => [`${Number(val).toFixed(1)}°C`, 'Nhiệt độ']}
                      />
                      <ReferenceLine y={activeRoomData.safeMax} stroke="#ef4444" strokeDasharray="3 3" />
                      <ReferenceLine y={activeRoomData.safeMin} stroke="#0284c7" strokeDasharray="3 3" />
                      <Area
                        type="monotone"
                        dataKey="temp"
                        stroke={activeRoomData.strokeColor}
                        strokeWidth={2.5}
                        fill={`url(#${activeRoomData.fillGradId})`}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

            </div>
          </div>

        </div>

        {/* ── RIGHT COLUMN: FEFO RISK RADAR & FLEET STATUS ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* Card C: Radar Hàng Cận Hạn FEFO */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '2px solid #cbd5e1', padding: '16px 18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ width: '28px', height: '28px', borderRadius: '6px', backgroundColor: '#fffbeb', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <CalendarCheck size={16} />
                </div>
                <span>Hàng Cận Hạn Cần Bán Trước (FEFO)</span>
              </h2>
              <Link
                to="/inventory"
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#0284c7',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                  textDecoration: 'none',
                }}
              >
                <span>Kho hàng</span>
                <ChevronRight size={13} />
              </Link>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {urgentFefo.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#166534', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '6px', fontSize: '12px', padding: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: 500 }}>
                  <CheckCircle2 size={16} color="#16a34a" />
                  <span>Toàn bộ hàng tồn kho đều đạt chuẩn an toàn hạn sử dụng.</span>
                </div>
              ) : (
                urgentFefo.slice(0, 4).map((item, i) => {
                  const isCritical = item.fefoScore >= 75 || item.daysLeft <= 3;

                  return (
                    <div
                      key={item.id || i}
                      onClick={() => navigate('/inventory')}
                      style={{
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0',
                        borderLeft: `3px solid ${isCritical ? '#dc2626' : '#d97706'}`,
                        backgroundColor: '#ffffff',
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                      onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#ffffff')}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <span
                          style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '5px',
                            backgroundColor: isCritical ? '#fef2f2' : '#f1f5f9',
                            color: isCritical ? '#b91c1c' : '#475569',
                            border: `1px solid ${isCritical ? '#fecaca' : '#e2e8f0'}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 600,
                            fontSize: '11px',
                            fontVariantNumeric: 'tabular-nums',
                            flexShrink: 0,
                          }}
                        >
                          #{i + 1}
                        </span>

                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a' }}>
                              {item.lotCode}
                            </span>
                            <span
                              style={{
                                fontSize: '10px',
                                fontWeight: 600,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                backgroundColor: item.zone === 'COLD' ? '#f0fdf4' : item.zone === 'FROZEN' ? '#f0f9ff' : '#fffbeb',
                                color: item.zone === 'COLD' ? '#166534' : item.zone === 'FROZEN' ? '#0369a1' : '#92400e',
                                border: `1px solid ${item.zone === 'COLD' ? '#bbf7d0' : item.zone === 'FROZEN' ? '#bae6fd' : '#fde68a'}`,
                              }}
                            >
                              {item.zone === 'COLD' ? 'Kho Mát' : item.zone === 'FROZEN' ? 'Kho Đông' : 'Kho Khô'}
                            </span>
                          </div>
                          <div style={{ fontSize: '11px', color: '#475569', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                            Kệ: <span style={{ fontWeight: 600, color: '#0f172a' }}>{item.location}</span> • Tồn: <span style={{ fontWeight: 600, color: '#0f172a' }}>{item.remainingQty} {item.unit || 'Kg'}</span>
                          </div>
                        </div>
                      </div>

                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div
                          style={{
                            fontSize: '11px',
                            fontWeight: 600,
                            color: isCritical ? '#b91c1c' : '#b45309',
                            backgroundColor: isCritical ? '#fef2f2' : '#fffbeb',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            border: `1px solid ${isCritical ? '#fecaca' : '#fde68a'}`,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          Còn {item.daysLeft} ngày
                        </div>
                        <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '3px', fontVariantNumeric: 'tabular-nums', fontWeight: 500 }}>
                          Ưu tiên: <span style={{ fontWeight: 600, color: '#0f172a' }}>{item.fefoScore}đ</span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Card D: Trạm Giám Sát Đội Xe & Giao Vận */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '2px solid #cbd5e1', padding: '16px 18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ width: '28px', height: '28px', borderRadius: '6px', backgroundColor: '#f0f9ff', color: '#0284c7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Truck size={16} />
                </div>
                <span>Đội Xe Giao Hàng Thời Gian Thực</span>
              </h2>
              <Link
                to="/transport"
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#0284c7',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                  textDecoration: 'none',
                }}
              >
                <span>Bản đồ</span>
                <ChevronRight size={13} />
              </Link>
            </div>

            {/* Fleet Mini Metrics */}
            {(() => {
              const deliveringOrders = outboundOrders.filter((o: any) =>
                ['SHIPPED', 'DELIVERING', 'IN_TRANSIT'].includes(String(o?.status || '').toUpperCase()),
              );
              const activeVehicles = new Set(
                deliveringOrders
                  .map((o: any) => o.assignedDriverId || o.assignedDriverName)
                  .filter(Boolean),
              ).size;
              const deliveredCount = outboundOrders.filter((o: any) =>
                ['DELIVERED', 'COMPLETED'].includes(String(o?.status || '').toUpperCase()),
              ).length;
              const failedCount = outboundOrders.filter((o: any) => {
                const st = String(o?.status || '').toUpperCase();
                return ['FAILED_DELIVERY', 'RETURN_TO_WAREHOUSE'].includes(st) || (st === 'CANCELLED' && Boolean(o?.failureReason));
              }).length;
              const finishedTotal = deliveredCount + failedCount;
              const successRate =
                finishedTotal > 0 ? `${((deliveredCount / finishedTotal) * 100).toFixed(1)}%` : '0%';

              return (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', textAlign: 'center' }}>
                    <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderTop: '2px solid #0284c7', borderRadius: '6px', padding: '10px 6px' }}>
                      <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Đang Giao</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', marginTop: '3px', fontVariantNumeric: 'tabular-nums' }}>{activeVehicles} xe</div>
                    </div>

                    <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderTop: '2px solid #059669', borderRadius: '6px', padding: '10px 6px' }}>
                      <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Tỉ Lệ Giao Thành Công</div>
                      <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', marginTop: '3px', fontVariantNumeric: 'tabular-nums' }}>{successRate}</div>
                      {finishedTotal > 0 && (
                        <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '2px' }}>
                          {deliveredCount}/{finishedTotal} đơn
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ marginTop: '12px', fontSize: '11.5px', color: '#166534', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '6px', padding: '7px 10px', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 500 }}>
                    <ShieldCheck size={15} color="#16a34a" style={{ flexShrink: 0 }} />
                    <span>
                      {activeVehicles > 0
                        ? `Đang có ${activeVehicles} xe giao hàng trên lộ trình (${deliveringOrders.length} đơn đang giao).`
                        : 'Đội xe đang sẵn sàng điều phối giao hàng.'}
                    </span>
                  </div>
                </>
              );
            })()}
          </div>

        </div>

      </div>

      {/* 5. BOTTOM SECTION: RECENT OUTBOUND DISPATCH ORDERS */}
      <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '2px solid #cbd5e1', padding: '16px 20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ width: '28px', height: '28px', borderRadius: '6px', backgroundColor: '#f0f9ff', color: '#0284c7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Compass size={16} />
            </div>
            <span>Đơn Hàng Xuất Kho Cần Xử Lý Trong Ngày</span>
          </h2>
          <Link
            to="/orders"
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: '#0284c7',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              textDecoration: 'none',
            }}
          >
            <span>Xem tất cả ({outboundOrders.length})</span>
            <ChevronRight size={14} />
          </Link>
        </div>

        {outboundOrders.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#64748b', fontSize: '12.5px', padding: '24px 0', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px dashed #cbd5e1' }}>
            Hiện không có đơn hàng nào đang chờ xử lý.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
                  <th style={{ padding: '9px 12px', fontSize: '11px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Mã đơn</th>
                  <th style={{ padding: '9px 12px', fontSize: '11px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Điểm giao / Khách hàng</th>
                  <th style={{ padding: '9px 12px', fontSize: '11px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Quy mô</th>
                  <th style={{ padding: '9px 12px', fontSize: '11px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Trạng thái</th>
                  <th style={{ padding: '9px 12px', fontSize: '11px', fontWeight: 600, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em', textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {outboundOrders.slice(0, 5).map(ord => {
                  const status = (ord.status || 'PENDING').toUpperCase();
                  const isPicking = status === 'PICKING';
                  const isPacked = status === 'PACKED' || status === 'CONFIRMED';
                  const isPicked = status === 'PICKED' || status === 'PACKING';
                  const isShipped = status === 'SHIPPED' || status === 'DELIVERING' || status === 'IN_TRANSIT';

                  const badgeStyle = isShipped
                    ? { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0', label: 'Đang giao' }
                    : isPacked
                    ? { bg: '#f0f9ff', color: '#0369a1', border: '#bae6fd', label: 'Đã đóng gói' }
                    : isPicked
                    ? { bg: '#faf5ff', color: '#6d28d9', border: '#ddd6fe', label: 'Chờ đóng gói' }
                    : isPicking
                    ? { bg: '#ecfdf5', color: '#047857', border: '#a7f3d0', label: 'Đang lấy hàng' }
                    : { bg: '#fffbeb', color: '#b45309', border: '#fde68a', label: 'Chờ soạn' };

                  return (
                    <tr
                      key={ord.id}
                      onClick={() => navigate(`/orders?orderId=${ord.id}`)}
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                      onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <td style={{ padding: '10px 12px', fontWeight: 600, color: '#0f172a', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        {ord.orderCode}
                      </td>
                      <td style={{ padding: '10px 12px', color: '#334155' }}>
                        {ord.destination || ord.customerName || 'Giao tận nơi TP.HCM'}
                      </td>
                      <td style={{ padding: '10px 12px', color: '#475569', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        <span style={{ fontWeight: 600, color: '#0f172a' }}>{ord.totalItems || ord.items?.length || 1}</span> mặt hàng (<span style={{ fontWeight: 600, color: '#0f172a' }}>{ord.totalQuantity || 1}</span> SP)
                      </td>
                      <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            fontSize: '11px',
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: '4px',
                            backgroundColor: badgeStyle.bg,
                            color: badgeStyle.color,
                            border: `1px solid ${badgeStyle.border}`,
                          }}
                        >
                          {badgeStyle.label}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/orders?orderId=${ord.id}`);
                          }}
                          style={{
                            backgroundColor: '#ffffff',
                            border: '1px solid #cbd5e1',
                            padding: '4px 10px',
                            borderRadius: '5px',
                            fontSize: '11.5px',
                            fontWeight: 500,
                            color: '#334155',
                            cursor: 'pointer',
                            transition: 'background-color 0.15s ease, border-color 0.15s ease',
                          }}
                          onMouseEnter={e => {
                            e.currentTarget.style.backgroundColor = '#f1f5f9';
                            e.currentTarget.style.borderColor = '#94a3b8';
                          }}
                          onMouseLeave={e => {
                            e.currentTarget.style.backgroundColor = '#ffffff';
                            e.currentTarget.style.borderColor = '#cbd5e1';
                          }}
                        >
                          Chi tiết
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Cấu hình Ngưỡng An toàn Môi trường theo Từng Kho */}
      <WarehouseClimateThresholdModal
        isOpen={isThresholdModalOpen}
        onClose={() => setIsThresholdModalOpen(false)}
        initialWarehouseCode={effectiveWhCode}
        onSaved={(newTh) => setActiveThresholds(newTh)}
      />

    </div>
  );
};

// Styling Helpers
const kpiCardStyle = (borderColor?: string): React.CSSProperties => ({
  backgroundColor: '#ffffff',
  borderRadius: '8px',
  padding: '14px 16px',
  border: `2px solid ${borderColor || '#cbd5e1'}`,
  display: 'flex',
  flexDirection: 'column',
  transition: 'border-color 0.15s ease, background-color 0.15s ease',
});

const kpiIconStyle = (bgColor: string, color: string): React.CSSProperties => ({
  width: '32px',
  height: '32px',
  borderRadius: '6px',
  backgroundColor: bgColor,
  color,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
});

export default Dashboard;
