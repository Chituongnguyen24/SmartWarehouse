import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { globalDataCache, useWarehouse } from '@/shared';
import { quantities, ReceiptWorkflow } from '../../../../../shared-inbound/ReceiptWorkflow';
import { getApiHost } from '@/shared/utils/apiConfig';
import { BarcodeQRScannerModal } from '@/shared';
import { 
  Download, PackageCheck, AlertCircle, ArrowRight, CheckCircle2, 
  Layers, Plus, X, Search, FileText, ScanBarcode, Printer,
  ChevronLeft, ChevronRight, RefreshCw, Warehouse, ShieldCheck,
  MapPin, Check, Box, Truck, DollarSign, AlertTriangle
} from 'lucide-react';
import { InboundReceiptModal } from '../components/InboundReceiptModal';
import { CreateInboundModal } from '../components/CreateInboundModal';

const API_BASE = getApiHost(3006); // inbound-service
const INVENTORY_API = getApiHost(3011); // inventory-service

interface InboundOrderItem {
  id: string;
  sku: string;
  productName: string;
  expectedQuantity: number;
  receivedQuantity: number;
  unit?: string;
  unitPrice?: number;
  expiryDate: string;
  status: string;
  lotCode?: string;
  assignedZone?: string;
  assignedSlotId?: string;
}

interface InboundOrder {
  transactionType?: InboundTransactionType;
  acceptedAmount?: number;
  revision?: number;
  id: string;
  orderCode: string;
  supplierId: string;
  supplierName: string;
  warehouseCode?: string;
  warehouseName?: string;
  invoiceNumber?: string;
  delivererName?: string;
  requestedBy?: string;
  status: string;
  arrivedAt?: string;
  receivedDate?: string;
  totalAmount?: number;
  totalItems: number;
  totalQuantity: number;
  qualityCheckPassed: boolean;
  packageCondition?: 'PACKED_OK' | 'NEEDS_PACKING' | null;
  destinationStation?: string;
  packingNote?: string;
  rejectionReason?: string;
  rejectionLiability?: 'CUSTOMER' | 'DRIVER' | 'WAREHOUSE' | string;
  rejectionAction?: string;
  measuredTemperature?: number | null;
  evidencePhotoUrl?: string;
  disposalOrderCode?: string;
  notes?: string;
  createdAt: string;
  items: InboundOrderItem[];
}

// ── PHÂN LOẠI HÌNH THỨC NHẬP KHO (INBOUND LOGISTICS) ──
export type InboundTransactionType = 'NHAP_MUA_NCC' | 'HANG_TRA_LAI' | 'DIEU_CHUYEN' | 'KIEM_KE_THUA';

export const INBOUND_TYPE_CONFIG: Record<InboundTransactionType, { label: string; bg: string; color: string; border: string }> = {
  NHAP_MUA_NCC: { label: 'Nhập mua NCC', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  HANG_TRA_LAI: { label: 'Khách hàng trả lại', bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' },
  DIEU_CHUYEN:  { label: 'Điều chuyển chi nhánh', bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' },
  KIEM_KE_THUA: { label: 'Nhập kiểm kê thừa', bg: '#faf5ff', color: '#7c3aed', border: '#e9d5ff' },
};

export function detectInboundClassification(order: InboundOrder | null): InboundTransactionType {
  if (!order) return 'NHAP_MUA_NCC';
  if (order.transactionType) return order.transactionType;

  const code = (order.orderCode || (order as any).order_code || '').toUpperCase().trim();
  const invoice = (order.invoiceNumber || (order as any).invoice_number || '').toUpperCase().trim();
  const deliverer = (order.delivererName || (order as any).deliverer_name || '').toLowerCase();
  const supplier = (order.supplierName || (order as any).supplier_name || '').toLowerCase();
  const notes = (order.packingNote || order.notes || (order as any).packing_note || '').toLowerCase();
  const text = `${code} ${supplier} ${notes} ${invoice} ${deliverer}`.toLowerCase();

  // 1. Kiểm tra trực tiếp phiếu hàng hoàn / Khách hàng trả lại
  if (
    code.startsWith('RET') ||
    code.includes('RET-') ||
    code.includes('RETURN') ||
    invoice.startsWith('RET') ||
    supplier.includes('trả lại') ||
    supplier.includes('customer_return') ||
    text.includes('trả lại') ||
    text.includes('hàng hoàn') ||
    text.includes('hoàn') ||
    text.includes('return') ||
    text.includes('tra hang')
  ) {
    return 'HANG_TRA_LAI';
  }

  // 2. Kiểm tra trực tiếp theo tiền tố mã phiếu điều chuyển
  if (
    code.startsWith('TRF') ||
    code.includes('TRF-') ||
    code.includes('TRF_') ||
    code.startsWith('DC-') ||
    code.startsWith('CK-') ||
    code.includes('TRANSFER')
  ) {
    return 'DIEU_CHUYEN';
  }

  // 3. Kiểm tra theo số chứng từ / hóa đơn tham chiếu
  if (invoice.startsWith('TRF') || invoice.includes('TRF-') || invoice.includes('TRF_')) {
    return 'DIEU_CHUYEN';
  }

  // 4. Kiểm tra đơn vị xuất / xe trung chuyển / ghi chú
  if (deliverer.includes('trung chuyển') || deliverer.includes('điều chuyển') || deliverer.includes('xe trung chuyển')) {
    return 'DIEU_CHUYEN';
  }

  if (supplier.includes('kho tổng') || supplier.includes('kho chi nhánh') || supplier.includes('wh-') || supplier.includes('trung chuyển')) {
    return 'DIEU_CHUYEN';
  }

  if (
    text.includes('điều chuyển') ||
    text.includes('chuyển kho') ||
    text.includes('transfer') ||
    text.includes('chi nhánh') ||
    text.includes('trf') ||
    text.includes('trung chuyển') ||
    text.includes('liên kho')
  ) {
    return 'DIEU_CHUYEN';
  }
  if (text.includes('kiểm kê') || text.includes('thừa') || text.includes('audit')) return 'KIEM_KE_THUA';
  return 'NHAP_MUA_NCC';
}

const STEPS = [
  { key: 'PENDING', label: '1. Lập chứng từ', icon: <FileText size={16} /> },
  { key: 'RECEIVING', label: '2. Nhận hàng', icon: <Download size={16} /> },
  { key: 'QUALITY_CHECK', label: '3. Kiểm định QC', icon: <AlertCircle size={16} /> },
  { key: 'STORING', label: '4. Lưu kho & Gán Lô', icon: <Layers size={16} /> },
  { key: 'COMPLETED', label: '5. Hoàn tất & Ghi sổ', icon: <CheckCircle2 size={16} /> }
];

const RETURN_STEPS = [
  STEPS[0],
  { ...STEPS[1], label: '2. Kiểm đếm' },
  { key: 'RETURN_INSPECTION', label: '3. Kiểm hàng trả', icon: <PackageCheck size={16} /> },
  { ...STEPS[2], label: '4. Kiểm định QC' },
  { ...STEPS[3], label: '5. Cất hàng' },
  { ...STEPS[4], label: '6. Ghi tồn' },
];

const TRANSFER_STEPS = [
  { key: 'PENDING', label: '1. Chờ xe trung chuyển', icon: <Truck size={16} /> },
  { key: 'RECEIVING', label: '2. Tiếp nhận tại Dock', icon: <Download size={16} /> },
  { key: 'QUALITY_CHECK', label: '3. Kiểm tra đóng gói', icon: <PackageCheck size={16} /> },
  { key: 'COMPLETED', label: '4. Chuyển Bàn Đóng Gói', icon: <CheckCircle2 size={16} /> }
];

const STATUS_CONFIG: Record<string, { label: string; bg: string; color: string; border: string }> = {
  POSTING: { label: 'Chờ ghi tồn', bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' },
  QUARANTINED: {label:'Cách ly chờ duyệt', bg:'#fff7ed',color:'#9a3412',border:'#fed7aa'},
  PURCHASE_OPEN: {label:'Đơn mua đang mở', bg:'#eff6ff',color:'#1d4ed8',border:'#bfdbfe'},
  PURCHASE_CLOSED: {label:'Đã chốt đơn mua', bg:'#ecfdf5',color:'#047857',border:'#a7f3d0'},
  REJECTION_PENDING: { label: 'Chờ trả/hủy', bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' },
  PENDING: { label: 'Chờ nhận hàng', bg: '#fef3c7', color: '#b45309', border: '#fde68a' },
  RECEIVING: { label: 'Đang nhận hàng', bg: '#e0f2fe', color: '#0369a1', border: '#bae6fd' },
  RETURN_INSPECTION: { label: 'Kiểm hàng trả', bg: '#fff7ed', color: '#9a3412', border: '#fed7aa' },
  QUALITY_CHECK: { label: 'Kiểm định (QC)', bg: '#faf5ff', color: '#7c3aed', border: '#ddd6fe' },
  STORING: { label: 'Đang lưu kho', bg: '#ccfbf1', color: '#0f766e', border: '#99f6e4' },
  STORED: { label: 'Đã lưu kho', bg: '#f0fdf4', color: '#166534', border: '#bbf7d0' },
  COMPLETED: { label: 'Đã hoàn tất', bg: '#dcfce7', color: '#15803d', border: '#bbf7d0' },
  REJECTED: { label: 'Từ chối (Lỗi QC)', bg: '#fef2f2', color: '#991b1b', border: '#fecaca' },
  DAMAGED: { label: 'Hàng lỗi / Hư hại', bg: '#fef2f2', color: '#991b1b', border: '#fecaca' },
  CANCELLED: { label: 'Đã hủy', bg: '#ffe4e6', color: '#be123c', border: '#fecdd3' },
};

const InboundOrders: React.FC = () => {
  const { token, user } = useAuth();
  const { warehouses, selectedWarehouseCode } = useWarehouse();
  const [orders, setOrders] = useState<InboundOrder[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<InboundOrder | null>(null);

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedOrderId) setSelectedOrderId(null);
        setShowScanner(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedOrderId]);
  
  // Toast state
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  const isManager = user?.role === 'WAREHOUSE_MANAGER' || user?.role === 'WAREHOUSE_STAFF';
  const myWarehouseCode = user?.warehouseCode || (
    user?.email?.includes('001') || user?.email?.includes('q12') ? 'WH-001' :
    user?.email?.includes('002') ? 'WH-002' :
    user?.email?.includes('005') ? 'WH-005' :
    (user?.email?.includes('govap') || user?.email?.includes('006')) ? 'WH-006' :
    'WH-006'
  );

  // URL Search & Highlight synchronization from GlobalSearch
  const [searchParams] = useSearchParams();
  const urlSearch = searchParams.get('search') || '';
  const urlHighlight = searchParams.get('highlight') || '';

  const [highlightCode, setHighlightCode] = useState<string>(urlHighlight);

  useEffect(() => {
    if (urlHighlight) {
      setHighlightCode(urlHighlight);
      const timer = setTimeout(() => setHighlightCode(''), 7000);
      return () => clearTimeout(timer);
    }
  }, [urlHighlight]);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState(urlSearch);
  const [statusTab, setStatusTab] = useState<string>('ALL');

  useEffect(() => {
    if (urlSearch) {
      setSearchQuery(urlSearch);
      setStatusTab('ALL');
      setInboundTypeFilter('ALL');
      setDateFilter('ALL');
      setCurrentPage(1);
    }
  }, [urlSearch]);
  const [selectedWhFilter, setSelectedWhFilter] = useState<string>(() => {
    if (isManager) return myWarehouseCode;
    return selectedWarehouseCode || 'ALL';
  });
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [auditDraft,setAuditDraft] = useState(()=> {
    const quantity = Number(searchParams.get('surplus'));
    const sku = searchParams.get('sku');
    if (!sku || !(quantity > 0)) return undefined;
    return {notes:'Kiểm kê lô ' + (searchParams.get('lot') || ''),items:[{
      sku,productName:sku,quantity,warehouseCode:searchParams.get('warehouseCode') || undefined}]};
  });
  const [inboundTypeFilter, setInboundTypeFilter] = useState<string>(auditDraft ? 'KIEM_KE_THUA' : 'ALL');

  useEffect(() => {
    if (isManager) {
      setSelectedWhFilter(myWarehouseCode);
    } else if (selectedWarehouseCode) {
      setSelectedWhFilter(selectedWarehouseCode);
    }
  }, [isManager, myWarehouseCode, selectedWarehouseCode]);

  const activeWh = isManager ? myWarehouseCode : selectedWhFilter;

  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 8;

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(!!auditDraft);
  const [showScanner, setShowScanner] = useState(false);

  const [scanResult,setScanResult] = useState<((code: string) => void) | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  }, []);

  const fetchOrders = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsRefreshing(true);
    try {
      const url = activeWh && activeWh !== 'ALL'
        ? `${API_BASE}/inbound-orders?warehouseCode=${encodeURIComponent(activeWh)}`
        : `${API_BASE}/inbound-orders`;
      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) throw Error('Không tải được phiếu nhập.');
      const data = await res.json();
      if (!Array.isArray(data)) throw Error('Dữ liệu không hợp lệ.');
      setOrders(data);
    } catch (error) {
      showToast('Không cập nhật được danh sách phiếu nhập. Kiểm tra kết nối và thử lại.', 'error');
    } finally {
      setInitialLoading(false);
      if (showSpinner) setIsRefreshing(false);
    }
  }, [token, activeWh, showToast]);

  useEffect(() => {
    fetchOrders(false);
    const timer = setInterval(() => {
      fetchOrders(false);
    }, 3000);
    return () => clearInterval(timer);
  }, [fetchOrders]);

  // Selected Order memo
  const selectedOrder = useMemo(() => {
    if (!selectedOrderId) return null;
    return orders.find(o => o.id === selectedOrderId) || null;
  }, [orders, selectedOrderId]);

  const saveReceipt = async (body: Record<string, unknown>) => {
    if (!selectedOrder) return;
    try {
      const res = await fetch(`${API_BASE}/inbound-orders/${selectedOrder.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data?.id) throw Error(data.message || 'Chưa lưu được phiếu nhập.');
      if (body.status === 'DELIVERY') {
        setOrders(prev => [data,...prev.filter(o=>o.id!==data.id)]);
        setSelectedOrderId(data.id);
        void fetchOrders();
      } else {
        setOrders(prev => prev.map(o => o.id === data.id ? data : o));
        if (data.purchaseOrderId) void fetchOrders();
      }
      if (data.status === 'COMPLETED') globalDataCache.invalidate('products');
      showToast(data.status === 'COMPLETED' ? 'Đã hoàn tất phiếu nhập.' : 'Đã lưu phiếu nhập.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Lỗi khi cập nhật phiếu.';
      showToast(message, 'error');
      void fetchOrders();
      throw error;
    }
  };


  // Memoized KPIs
  const kpiStats = useMemo(() => {
    const relevant = orders.filter(o => {
      if (o.status.startsWith('PURCHASE_')) return false;
      if (!activeWh || activeWh === 'ALL') return true;
      return o.warehouseCode === activeWh;
    });

    const total = relevant.length;
    const pending = relevant.filter(o => o.status === 'PENDING').length;
    const receiving = relevant.filter(o => ['RECEIVING','RETURN_INSPECTION'].includes(o.status)).length;
    const qc = relevant.filter(o => o.status === 'QUALITY_CHECK').length;
    const storing = relevant.filter(o => o.status === 'STORING').length;
    const completed = relevant.filter(o => o.status === 'COMPLETED' || o.status === 'STORED').length;
    const totalAmount = relevant.filter(o=>['COMPLETED','STORED'].includes(o.status) && !o.orderCode.startsWith('TRF-IMP-'))
      .reduce((sum,o)=>sum+Number(o.acceptedAmount ?? o.totalAmount ?? 0),0);

    return { total, pending, receiving, qc, storing, completed, totalAmount };
  }, [orders, activeWh]);

  // Memoized Filtered Orders
  const filteredOrders = useMemo(() => {
    return orders.filter(o => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch = 
        !q ||
        o.orderCode.toLowerCase().includes(q) ||
        o.supplierName.toLowerCase().includes(q) ||
        (o.invoiceNumber && o.invoiceNumber.toLowerCase().includes(q)) ||
        (o.delivererName && o.delivererName.toLowerCase().includes(q)) ||
        o.items?.some(i => i.sku.toLowerCase().includes(q) || i.productName.toLowerCase().includes(q));

      // Warehouse filter
      let matchWh = true;
      if (activeWh && activeWh !== 'ALL') {
        matchWh = o.warehouseCode === activeWh;
      }

      // Status tab filter
      let matchStatus = true;
      if (statusTab !== 'ALL') {
        if (statusTab === 'COMPLETED') {
          matchStatus = o.status === 'COMPLETED' || o.status === 'STORED';
        } else if (statusTab === 'STORED') {
          matchStatus = o.status === 'STORED';
        } else if (statusTab === 'STORING') {
          matchStatus = o.status === 'STORING';
        } else {
          matchStatus = o.status === statusTab;
        }
      }

      // Date filter
      let matchDate = true;
      if (dateFilter !== 'ALL' && o.createdAt) {
        const orderDate = new Date(o.createdAt);
        const now = new Date();
        if (dateFilter === 'TODAY') {
          matchDate = orderDate.toDateString() === now.toDateString();
        } else if (dateFilter === 'WEEK') {
          const sevenDaysAgo = new Date();
          sevenDaysAgo.setDate(now.getDate() - 7);
          matchDate = orderDate >= sevenDaysAgo;
        }
      }

      // Inbound Type filter
      let matchType = true;
      if (inboundTypeFilter !== 'ALL') {
        const cls = detectInboundClassification(o);
        matchType = cls === inboundTypeFilter;
      }

      return matchSearch && matchWh && matchStatus && matchDate && matchType;
    });
  }, [orders, searchQuery, activeWh, statusTab, dateFilter, inboundTypeFilter]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / pageSize));
  const paginatedOrders = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, currentPage]);

  const renderStepper = (status: string, isTransfer?: boolean) => {
    const isOrderDone = status === 'COMPLETED' || status === 'STORED';
    const activeSteps = isTransfer ? TRANSFER_STEPS :
      selectedOrder && detectInboundClassification(selectedOrder) === 'HANG_TRA_LAI' ? RETURN_STEPS : STEPS;
    const maxIdx = activeSteps.length - 1;
    const currentIndex = isOrderDone ? maxIdx : activeSteps.findIndex(s => s.key === (status === 'POSTING' ? 'STORING' : status));
    const progressPercent = maxIdx > 0 ? (Math.max(0, currentIndex) / maxIdx) * 100 : 0;

    return (
      <div style={{ display: 'flex', justifyContent: 'space-between', margin: '1.5rem 0', position: 'relative' }}>
        <div style={{ position: 'absolute', top: '15px', left: '10%', right: '10%', height: '2px', background: '#e2e8f0', zIndex: 1 }}>
          <div style={{ height: '100%', background: '#0f766e', width: `${progressPercent}%`, transition: 'width 0.3s ease' }}></div>
        </div>
        {activeSteps.map((step, idx) => {
          const isCompleted = idx < currentIndex || isOrderDone;
          const isCurrent = idx === currentIndex && !isOrderDone;
          return (
            <div key={step.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 2, width: `${100 / activeSteps.length}%` }}>
              <div style={{ 
                width: '32px', height: '32px', borderRadius: '50%', 
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: isCompleted ? '#0f766e' : isCurrent ? '#fff' : '#f8fafc',
                border: `2px solid ${isCompleted || isCurrent ? '#0f766e' : '#cbd5e1'}`,
                color: isCompleted ? '#fff' : isCurrent ? '#0f766e' : '#94a3b8',
                marginBottom: '0.4rem', fontWeight: 700
              }}>
                {isCompleted ? <CheckCircle2 size={16} /> : step.icon}
              </div>
              <span style={{ fontSize: '0.75rem', fontWeight: isCurrent ? 700 : 500, color: isCurrent ? '#0f766e' : '#64748b' }}>
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', padding: '24px', background: '#f8fafc', minHeight: '100vh', position: 'relative' }}>
      
      {/* Toast Notification Floating Banner */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          top: '24px',
          right: '24px',
          zIndex: 9999,
          background: toastMessage.type === 'success' ? '#0f766e' : toastMessage.type === 'error' ? '#be123c' : '#1e293b',
          color: '#fff',
          padding: '12px 20px',
          borderRadius: '12px',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontSize: '0.9rem',
          fontWeight: 700,
          animation: 'slideIn 0.2s ease-out'
        }}>
          <CheckCircle2 size={18} />
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#fff', padding: '20px 24px', borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.03)', flexWrap: 'wrap', gap: '15px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ background: '#f0fdfa', padding: '10px', borderRadius: '12px', color: '#0f766e' }}>
              <PackageCheck size={26} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                Quản lý Nhập Kho (Inbound)
              </h2>
              <p style={{ color: '#64748b', fontSize: '0.85rem', margin: '2px 0 0 0' }}>
                Quy trình tiếp nhận hàng từ NCC, quét mã vạch kiểm tra, kiểm định chất lượng (QC), lưu kho và in Phiếu nhập kho Mẫu 01-VT.
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {!isManager && (
            <select
              value={selectedWhFilter}
              onChange={e => setSelectedWhFilter(e.target.value)}
              style={{
                padding: '9px 14px',
                borderRadius: '10px',
                border: '1px solid #0f766e',
                background: '#f0fdfa',
                color: '#0f766e',
                fontWeight: 700,
                fontSize: '0.85rem',
                cursor: 'pointer'
              }}
            >
              <option value="ALL">Tất cả các Kho ({orders.length} phiếu)</option>
              {warehouses.map(w => (
                <option key={w.id || w.code} value={w.code}>
                  {w.name} ({w.code})
                </option>
              ))}
            </select>
          )}

          <select
            value={dateFilter}
            onChange={e => setDateFilter(e.target.value)}
            style={{
              padding: '9px 14px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#334155',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: 'pointer'
            }}
          >
            <option value="ALL">Toàn thời gian</option>
            <option value="TODAY">Hôm nay</option>
            <option value="WEEK">7 ngày qua</option>
          </select>

          <button 
            className="btn btn-primary" 
            style={{ padding: '9px 16px', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.85rem' }} 
            onClick={() => setShowCreateModal(true)}
          >
            <Plus size={16} /> {inboundTypeFilter === 'ALL' ? 'Tạo phiếu nhập kho' : 'Tạo phiếu · ' + INBOUND_TYPE_CONFIG[inboundTypeFilter as InboundTransactionType].label}
          </button>

          <button
            onClick={() => fetchOrders(true)}
            style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '0.85rem' }}
          >
            <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '14px' }}>
        <div style={{ background: '#fff', padding: '16px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '0.8rem', fontWeight: 700 }}>
            <span>TỔNG PHIẾU NHẬP</span>
            <FileText size={16} color="#3b82f6" />
          </div>
          <p style={{ fontSize: '1.6rem', fontWeight: 800, color: '#1e293b', margin: '8px 0 0 0' }}>{kpiStats.total}</p>
        </div>

        <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '14px', border: '1px solid #cbd5e1' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155', fontSize: '0.8rem', fontWeight: 700 }}>
            <span>GIÁ TRỊ ĐÃ NHẬP KHO</span>
            <DollarSign size={16} color="#0f766e" />
          </div>
          <p style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f766e', margin: '8px 0 0 0', fontVariantNumeric: 'tabular-nums' }}>
            {kpiStats.totalAmount >= 1000000000 
              ? `${(kpiStats.totalAmount / 1000000000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} Tỷ ₫`
              : kpiStats.totalAmount >= 1000000
              ? `${(kpiStats.totalAmount / 1000000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} Tr ₫`
              : `${kpiStats.totalAmount.toLocaleString('vi-VN')} ₫`}
          </p>
        </div>

        <div style={{ background: '#fffbeb', padding: '16px', borderRadius: '14px', border: '1px solid #fde68a' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b45309', fontSize: '0.8rem', fontWeight: 700 }}>
            <span>CHỜ TIẾP NHẬN</span>
            <Download size={16} color="#f59e0b" />
          </div>
          <p style={{ fontSize: '1.6rem', fontWeight: 800, color: '#b45309', margin: '8px 0 0 0' }}>{kpiStats.pending}</p>
        </div>

        <div style={{ background: '#f0f9ff', padding: '16px', borderRadius: '14px', border: '1px solid #bae6fd' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0369a1', fontSize: '0.8rem', fontWeight: 700 }}>
            <span>ĐANG NHẬN HÀNG</span>
            <ScanBarcode size={16} color="#0284c7" />
          </div>
          <p style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0369a1', margin: '8px 0 0 0' }}>{kpiStats.receiving}</p>
        </div>

        <div style={{ background: '#faf5ff', padding: '16px', borderRadius: '14px', border: '1px solid #ddd6fe' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6d28d9', fontSize: '0.8rem', fontWeight: 700 }}>
            <span>KIỂM ĐỊNH (QC)</span>
            <ShieldCheck size={16} color="#8b5cf6" />
          </div>
          <p style={{ fontSize: '1.6rem', fontWeight: 800, color: '#6d28d9', margin: '8px 0 0 0' }}>{kpiStats.qc}</p>
        </div>

        <div style={{ background: '#f0fdfa', padding: '16px', borderRadius: '14px', border: '1px solid #99f6e4' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0f766e', fontSize: '0.8rem', fontWeight: 700 }}>
            <span>ĐANG LƯU KHO</span>
            <Layers size={16} color="#0f766e" />
          </div>
          <p style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0f766e', margin: '8px 0 0 0' }}>{kpiStats.storing}</p>
        </div>

        <div style={{ background: '#f0fdf4', padding: '16px', borderRadius: '14px', border: '1px solid #bbf7d0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d', fontSize: '0.8rem', fontWeight: 700 }}>
            <span>HOÀN TẤT NHẬP</span>
            <CheckCircle2 size={16} color="#22c55e" />
          </div>
          <p style={{ fontSize: '1.6rem', fontWeight: 800, color: '#15803d', margin: '8px 0 0 0' }}>{kpiStats.completed}</p>
        </div>
      </div>

      {/* Main Table Card */}
      <div style={{ background: '#ffffff', borderRadius: '8px', border: '2px solid #cbd5e1', overflow: 'hidden' }}>
        
        {/* Controls Row: Status Tabs & Search */}
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', flexWrap: 'wrap' }}>
            {[
              { key: 'ALL', label: 'Tất cả trạng thái' },
              { key: 'PENDING', label: 'Chờ nhận' },
              { key: 'RECEIVING', label: 'Đang nhận' },
              { key: 'RETURN_INSPECTION', label: 'Kiểm hàng trả' },
              { key: 'QUALITY_CHECK', label: 'Kiểm định (QC)' },
              { key: 'STORING', label: 'Đang lưu kho' },
              { key: 'POSTING', label: 'Chờ ghi tồn' },
              { key:'PURCHASE_OPEN', label:'Đơn mua mở' },
              { key:'PURCHASE_CLOSED', label:'Đơn mua đã chốt' },
              { key:'QUARANTINED', label:'Cách ly chờ duyệt' },
              { key: 'REJECTION_PENDING', label: 'Chờ trả/hủy' },
              { key: 'REJECTED', label: 'Từ chối' },
              { key: 'STORED', label: 'Đã lưu kho' },
              { key: 'COMPLETED', label: 'Hoàn tất' },
            ].map(tab => (
              <button
                key={tab.key}
                onClick={() => setStatusTab(tab.key)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: statusTab === tab.key ? '1px solid #0f766e' : '1px solid transparent',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  background: statusTab === tab.key ? '#0f766e' : '#f1f5f9',
                  color: statusTab === tab.key ? '#ffffff' : '#475569',
                  transition: 'all 0.15s ease'
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#ffffff', border: '1px solid #cbd5e1', padding: '0 12px', height: '36px', borderRadius: '6px', flex: '1 1 320px', maxWidth: '440px', boxSizing: 'border-box' }}>
            <Search size={15} color="#64748b" style={{ flexShrink: 0 }} />
            <input 
              type="text" 
              placeholder="Tìm mã phiếu, nhà cung cấp, số HĐ, người giao..." 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%', fontSize: '13px', color: '#0f172a' }}
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex', alignItems: 'center' }}>
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Inbound Type Filter Bar */}
        <div style={{ padding: '10px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '8px', overflowX: 'auto' }}>
          <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#475569', whiteSpace: 'nowrap' }}>
            Hình thức nhập kho:
          </span>
          {[
            { key: 'ALL', label: 'Tất cả hình thức' },
            { key: 'NHAP_MUA_NCC', label: 'Nhập mua từ NCC' },
            { key: 'HANG_TRA_LAI', label: 'Khách hàng trả lại' },
            { key: 'DIEU_CHUYEN', label: 'Điều chuyển chi nhánh' },
            { key: 'KIEM_KE_THUA', label: 'Nhập kiểm kê thừa' },
          ].map(typeTab => (
            <button
              key={typeTab.key}
              onClick={() => setInboundTypeFilter(typeTab.key)}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: inboundTypeFilter === typeTab.key ? '1px solid #0f766e' : '1px solid #cbd5e1',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                background: inboundTypeFilter === typeTab.key ? '#0f766e' : '#ffffff',
                color: inboundTypeFilter === typeTab.key ? '#ffffff' : '#334155',
                transition: 'all 0.15s ease',
              }}
            >
              {typeTab.label}
            </button>
          ))}
        </div>

        {/* Table Content */}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: '1040px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
            <thead style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
              <tr>
                <th style={{ padding: '11px 16px', color: '#475569', fontWeight: 600, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>Số Phiếu Nhập</th>
                <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 600, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>Hình Thức Nhập</th>
                <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 600, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>Kho Nhận Hàng</th>
                <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 600, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>Nhà Cung Cấp / HĐ</th>
                <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 600, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>Tổng Hàng</th>
                <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 600, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.03em', textAlign: 'right', whiteSpace: 'nowrap' }}>Tổng Tiền Hàng</th>
                <th style={{ padding: '11px 14px', color: '#475569', fontWeight: 600, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>Trạng Thái</th>
                <th style={{ padding: '11px 16px', color: '#475569', fontWeight: 600, fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.03em', textAlign: 'right', whiteSpace: 'nowrap' }}>Thao Tác</th>
              </tr>
            </thead>
            <tbody>
              {initialLoading ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>
                    <RefreshCw size={22} className="animate-spin" style={{ margin: '0 auto 8px' }} />
                    Đang tải danh sách phiếu nhập kho...
                  </td>
                </tr>
              ) : paginatedOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>
                    <PackageCheck size={36} color="#cbd5e1" style={{ margin: '0 auto 10px' }} />
                    <p style={{ margin: 0, fontWeight: 600 }}>Không tìm thấy phiếu nhập kho nào</p>
                  </td>
                </tr>
              ) : (
                paginatedOrders.map((o) => {
                  const statusCfg = STATUS_CONFIG[o.status] || { label: o.status, bg: '#f8fafc', color: '#334155', border: '#e2e8f0' };
                  const isGoVap = o.warehouseCode === 'WH-006' || !o.warehouseCode;
                  const cls = detectInboundClassification(o);
                  const typeCfg = INBOUND_TYPE_CONFIG[cls] || INBOUND_TYPE_CONFIG.NHAP_MUA_NCC;

                  const isTargetHighlight = Boolean(highlightCode && (
                    o.orderCode.toLowerCase().includes(highlightCode.toLowerCase()) ||
                    o.id === highlightCode
                  ));

                  return (
                    <tr
                      key={o.id}
                      ref={isTargetHighlight ? (el) => { if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } : undefined}
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        backgroundColor: isTargetHighlight ? '#f0fdf4' : '#ffffff',
                        boxShadow: isTargetHighlight ? 'inset 0 0 0 2px #0f766e' : undefined,
                        transition: 'background-color 0.15s ease',
                      }}
                      onMouseEnter={e => { if (!isTargetHighlight) e.currentTarget.style.backgroundColor = '#f8fafc'; }}
                      onMouseLeave={e => { if (!isTargetHighlight) e.currentTarget.style.backgroundColor = '#ffffff'; }}
                    >
                      <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px', fontVariantNumeric: 'tabular-nums' }}>
                          <span>{o.orderCode}</span>
                          {isTargetHighlight && (
                            <span style={{ backgroundColor: '#0f766e', color: '#fff', fontSize: '10px', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                              Đang tìm
                            </span>
                          )}
                        </div>
                      </td>

                      <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                        <span style={{ fontSize: '11.5px', padding: '3px 8px', borderRadius: '4px', background: typeCfg.bg, color: typeCfg.color, fontWeight: 600, border: `1px solid ${typeCfg.border}`, whiteSpace: 'nowrap' }}>
                          {typeCfg.label}
                        </span>
                      </td>

                      <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                        <span style={{ 
                          fontSize: '11.5px', padding: '3px 8px', borderRadius: '6px',
                          background: isGoVap ? '#f0fdfa' : '#f1f5f9',
                          color: isGoVap ? '#0f766e' : '#475569',
                          fontWeight: 600, border: `1px solid ${isGoVap ? '#99f6e4' : '#e2e8f0'}`,
                          whiteSpace: 'nowrap'
                        }}>
                          {o.warehouseCode === 'WH-006' ? 'Kho Gò Vấp (WH-006)' : o.warehouseCode || 'Kho Hàng Gò Vấp'}
                        </span>
                      </td>

                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a', whiteSpace: 'nowrap' }}>{o.supplierName}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748b', whiteSpace: 'nowrap' }}>
                          {o.invoiceNumber || 'Chưa có chứng từ'}
                          {o.delivererName ? ` • Giao: ${o.delivererName}` : ''}
                        </div>
                      </td>

                      <td style={{ padding: '12px 14px', fontWeight: 600, color: '#0f172a', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {o.totalItems || o.items?.length || 0} mặt hàng
                        <div style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 400 }}>
                          {quantities(o.items || [],'expectedQuantity')}
                        </div>
                      </td>

                      <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 600, color: '#0f172a', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        <div>{Number(o.acceptedAmount ?? o.totalAmount ?? 0).toLocaleString('vi-VN')} ₫</div>
                        <small>{o.acceptedAmount == null ? 'Theo chứng từ' : 'Đạt QC'}</small>
                      </td>

                      <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                        {o.orderCode.startsWith('TRF-IMP-') && (o.status === 'COMPLETED' || o.status === 'STORED') ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                            <span style={{ 
                              fontSize: '11.5px', padding: '3px 9px', borderRadius: '12px',
                              background: '#f0fdf4', color: '#166534', fontWeight: 600,
                              border: '1px solid #bbf7d0', whiteSpace: 'nowrap'
                            }}>
                              Đã chuyển Bàn Đóng Gói
                            </span>
                            {o.packageCondition && (
                              <span style={{ fontSize: '11px', color: o.packageCondition === 'PACKED_OK' ? '#15803d' : '#c2410c', fontWeight: 500 }}>
                                {o.packageCondition === 'PACKED_OK' ? 'Đóng gói đạt chuẩn' : 'Cần gộp đơn đóng lại'}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span style={{ 
                            display: 'inline-block',
                            fontSize: '11.5px', padding: '3px 10px', borderRadius: '12px',
                            background: statusCfg.bg, color: statusCfg.color, fontWeight: 600,
                            border: `1px solid ${statusCfg.border}`, whiteSpace: 'nowrap'
                          }}>
                            {statusCfg.label}
                          </span>
                        )}
                      </td>

                      <td style={{ padding: '12px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center' }}>
                          <button 
                            className="btn btn-outline" 
                            style={{ height: '30px', padding: '0 12px', fontSize: '12px', fontWeight: 500, whiteSpace: 'nowrap', borderRadius: '6px' }} 
                            onClick={() => setSelectedOrderId(o.id)}
                          >
                            {o.status==='PURCHASE_OPEN' ? 'Nhận theo đợt' : o.status==='PENDING' ? 'Nhận hàng'
                              : o.status==='QUARANTINED' ? 'Xem cách ly' : 'Chi tiết'}
                          </button>
                          {!o.status.startsWith('PURCHASE_') && <button
                            style={{
                              height: '30px',
                              padding: '0 12px', fontSize: '12px', fontWeight: 600, 
                              background: '#f0fdfa', color: '#0f766e', 
                              border: '1px solid #99f6e4', borderRadius: '6px', 
                              display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer',
                              whiteSpace: 'nowrap'
                            }} 
                            onClick={() => setReceiptOrder(o)}
                            title="In Phiếu Nhập Kho Mẫu số 01 - VT (Thông tư Bộ Tài Chính)"
                          >
                            <Printer size={13} />
                            <span>In Phiếu 01-VT</span>
                          </button>}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filteredOrders.length > 0 && (
          <div style={{ padding: '14px 20px', borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#fafafa', fontSize: '0.85rem', color: '#64748b' }}>
            <div>
              Hiển thị <b>{Math.min(filteredOrders.length, (currentPage - 1) * pageSize + 1)} - {Math.min(filteredOrders.length, currentPage * pageSize)}</b> trên tổng số <b>{filteredOrders.length}</b> phiếu nhập
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                style={{
                  padding: '6px 12px', borderRadius: '8px', border: '1px solid #cbd5e1',
                  background: '#fff', cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
                  opacity: currentPage <= 1 ? 0.5 : 1, display: 'flex', alignItems: 'center', gap: '4px'
                }}
              >
                <ChevronLeft size={16} /> Trước
              </button>

              <span style={{ fontWeight: 700, color: '#0f172a' }}>
                Trang {currentPage} / {totalPages}
              </span>

              <button
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                style={{
                  padding: '6px 12px', borderRadius: '8px', border: '1px solid #cbd5e1',
                  background: '#fff', cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
                  opacity: currentPage >= totalPages ? 0.5 : 1, display: 'flex', alignItems: 'center', gap: '4px'
                }}
              >
                Sau <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Inbound Detail Modal */}
      {selectedOrder && (
        <div 
          onClick={() => setSelectedOrderId(null)}
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}
        >
          <div 
            onClick={e => e.stopPropagation()}
            className="card" style={{ width: '880px', maxWidth: '94%', maxHeight: '92vh', overflowY: 'auto', padding: '2rem', borderRadius: '16px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                    {selectedOrder.status.startsWith('PURCHASE_') ? 'Đơn mua' : 'Phiếu nhập'} · {selectedOrder.orderCode}
                  </h3>
                  {!selectedOrder.status.startsWith('PURCHASE_') && <button
                    onClick={() => setReceiptOrder(selectedOrder)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '5px',
                      padding: '5px 12px', borderRadius: '8px',
                      background: '#0f766e', color: '#fff',
                      border: 'none', fontWeight: 700, fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    <Printer size={14} /> Mẫu số 01 - VT
                  </button>}
                </div>
                <p className="text-muted text-sm" style={{ marginTop: '4px' }}>
                  Đơn vị giao <b>{selectedOrder.supplierName}</b> {selectedOrder.invoiceNumber && ' · Chứng từ ' + selectedOrder.invoiceNumber}
                </p>
              </div>
              <button onClick={() => setSelectedOrderId(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={22} />
              </button>
            </div>

            {(() => {
              const isTransfer = selectedOrder.orderCode.startsWith('TRF-IMP-');
              return (
                <>
                  {!selectedOrder.status.startsWith('PURCHASE_') && renderStepper(selectedOrder.status, isTransfer)}

                  {isTransfer && (
                    <div style={{
                      backgroundColor: '#fff7ed',
                      border: '1px solid #fed7aa',
                      borderRadius: '10px',
                      padding: '12px 16px',
                      marginBottom: '1rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      color: '#c2410c',
                      fontSize: '0.84rem',
                      fontWeight: 600
                    }}>
                      <PackageCheck size={20} color="#ea580c" style={{ flexShrink: 0 }} />
                      <span>
                        <b>Hàng điều chuyển liên kho (Cross-Docking):</b> Mặt hàng này phục vụ trực tiếp cho đơn hàng thương mại đang chờ tại kho. Sau khi tiếp nhận và kiểm tra quy cách đóng gói, hàng sẽ được chuyển thẳng về <b>Bàn Đóng Gói (Packing Station)</b> để xuất kho, bỏ qua khâu cất kệ lưu kho.
                      </span>
                    </div>
                  )}
                </>
              );
            })()}

            <ReceiptWorkflow role={user?.role} twin order={selectedOrder}
              locate={async (shelfCode,productName,chirp)=>{
                const response = await fetch(getApiHost(3002)+'/api/iot/shelf/'+(chirp?'chirp':'locate'),{
                  method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer '+token},
                  body:JSON.stringify({warehouseCode:selectedOrder.warehouseCode,shelfCode,productName,orderId:selectedOrder.orderCode})
                });
                const data=await response.json();
                if (!response.ok || !data.success) throw Error(data.message || 'Không kết nối được kệ.');
              }} inventoryUrl={INVENTORY_API} save={saveReceipt}
              scan={onResult=>{setScanResult(()=>onResult);setShowScanner(true);}} />
          </div>
        </div>
      )}

      {showScanner && (
        <BarcodeQRScannerModal 
          isOpen={showScanner}
          onScanSuccess={(code) => { scanResult?.(code); setShowScanner(false); }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Create Inbound Modal (Manual & CSV Upload with Searchable Combobox) */}
      <CreateInboundModal
        initialData={auditDraft}
        initialKind={inboundTypeFilter === 'ALL' ? undefined : inboundTypeFilter as InboundTransactionType}
        isOpen={showCreateModal}
        onClose={() => {setShowCreateModal(false); setAuditDraft(undefined);}}
        onSuccess={(newOrder) => {
          setOrders(prev => [newOrder, ...prev.filter(o=>o.id!==newOrder.id)]);
          if (newOrder.status !== 'PENDING' && newOrder.status !== 'PURCHASE_OPEN') {
            setSelectedOrderId(newOrder.id);
          }
          showToast(
            newOrder.status === 'PURCHASE_OPEN'
              ? 'Đã lập đơn đặt mua.'
              : newOrder.status === 'PENDING'
                ? 'Đã tạo phiếu nhập kho (Chờ nhận hàng).'
                : 'Đã ghi giờ nhận hàng. Tiếp tục kiểm đếm.',
            'success'
          );
        }}
        token={token}
        user={user}
        defaultWarehouse={activeWh !== 'ALL' ? activeWh : (selectedWarehouseCode || 'WH-006')}
      />

      {/* Inbound Receipt Modal (Mẫu số 01 - VT) */}
      {receiptOrder && (
        <InboundReceiptModal
          order={receiptOrder}
          onClose={() => setReceiptOrder(null)}
        />
      )}
    </div>
  );
};

export default InboundOrders;
