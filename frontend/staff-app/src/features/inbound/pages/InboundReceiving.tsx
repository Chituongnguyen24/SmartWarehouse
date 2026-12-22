import { receivingVisible } from '@/shared/Workflow';
import React, { useState, useEffect, useMemo } from 'react';
import { ReceiptWorkflow, quantities } from '../../../../../shared-inbound/ReceiptWorkflow';
import { API_URLS } from '@/shared/services/api';
import {
  Download,
  ScanBarcode,
  CheckCircle2,
  PackageCheck,
  AlertTriangle,
  Building,
  Thermometer,
  ShieldCheck,
  ShieldAlert,
  MapPin,
  FileText,
  RefreshCw,
  Boxes,
  Truck,
  X,
  AlertOctagon,
  ChevronRight,
  Radio,
  Lightbulb,
  Check,
  ArrowRight,
} from 'lucide-react';
import { InboundReceipt } from '@/types';
import { CameraScannerModal } from '@/shared';
import { fetchInboundOrdersApi, updateInboundStatusApi, locateShelfIotApi, chirpShelfIotApi } from '@/shared';
import { useStaffWebSocket } from '@/features/dashboard';
import { useAuth } from '@/features/auth';

export const isTransferInbound = (orderCode?: string, supplierName?: string): boolean => {
  const code = (orderCode || '').toUpperCase().trim();
  if (
    code.startsWith('TRF') ||
    code.includes('TRF-') ||
    code.includes('TRF_') ||
    code.startsWith('DC-') ||
    code.startsWith('CK-') ||
    code.includes('TRANSFER')
  ) {
    return true;
  }
  const sup = (supplierName || '').toLowerCase();
  if (sup.includes('kho tổng') || sup.includes('kho chi nhánh') || sup.includes('wh-') || sup.includes('trung chuyển')) {
    return true;
  }
  return false;
};

export interface EnrichedInbound extends InboundReceipt {
  items: React.ComponentProps<typeof ReceiptWorkflow>['order']['items'];
  revision?: number;
  transactionType?: string;
  warehouseCode: string;
  riskLevel: 'NORMAL' | 'RISK' | 'CRITICAL';
  riskReason?: string;
}

export const InboundReceiving: React.FC = () => {
  const { user, activeWarehouse } = useAuth();
  const [inbounds, setInbounds] = useState<EnrichedInbound[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [selectedInbound, setSelectedInbound] = useState<EnrichedInbound | null>(null);
  const [riskFilter, setRiskFilter] = useState<'ALL' | 'NORMAL' | 'RISK' | 'CRITICAL' | 'STORED'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scanResult,setScanResult] = useState<((code:string)=>void) | null>(null);
  const [notice,setNotice] = useState('');

  const { lastEvent } = useStaffWebSocket();

  const loadInbounds = async () => {
    setIsLoading(true);
    try {
      const warehouse = user?.warehouseCode || activeWarehouse;
      if (!warehouse && user?.role !== 'ADMIN') {
        setInbounds([]);
        setNotice('Chọn kho làm việc để xem phiếu nhập.');
        return;
      }
      const data = await fetchInboundOrdersApi(warehouse);
      if (Array.isArray(data) && data.length > 0) {
        const mapped: EnrichedInbound[] = data.filter((d:any)=>receivingVisible(d.status)).map((d: any) => {
          const items = d.items || [];
          const discrepancy = items.some((i: any) => i.receivedQuantity != null &&
            (i.expectedQuantity !== i.receivedQuantity || (i.acceptedQuantity != null && i.receivedQuantity !== i.acceptedQuantity)));
          return {
            ...d, items, itemsCount: items.length,
            riskLevel: ['REJECTED','QUARANTINED'].includes(d.status) ? 'CRITICAL' : (['POSTING','REJECTION_PENDING'].includes(d.status) || discrepancy) ? 'RISK' : 'NORMAL',
            riskReason: d.rejectionReason || (discrepancy ? 'Có chênh lệch kiểm đếm' : ''),
            temperatureRequired: d.measuredTemperature != null ? d.measuredTemperature + ' °C' : 'Chưa đo nhiệt độ',
          };
        });
        setInbounds(mapped);
      } else {
        setInbounds([]);
      }
    } catch (err) {
      setNotice('Không tải được danh sách phiếu nhập. Vui lòng thử lại.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setSelectedInbound(null);
    setInbounds([]);
    setNotice('');
    void loadInbounds();
  }, [user?.warehouseCode, activeWarehouse, user?.role]);

  useEffect(() => {
    if (lastEvent) {
      loadInbounds();
    }
  }, [lastEvent]);

  // Statistics
  const stats = useMemo(() => {
    const total = inbounds.length;
    const normal = inbounds.filter(i => i.riskLevel === 'NORMAL' && i.status !== 'STORED' && i.status !== 'COMPLETED').length;
    const risk = inbounds.filter(i => i.riskLevel === 'RISK' && i.status !== 'STORED' && i.status !== 'COMPLETED').length;
    const critical = inbounds.filter(i => i.riskLevel === 'CRITICAL' && i.status !== 'STORED' && i.status !== 'COMPLETED').length;
    const stored = inbounds.filter(i => i.status === 'STORED' || i.status === 'COMPLETED').length;
    return { total, normal, risk, critical, stored };
  }, [inbounds]);

  // Filtered inbounds
  const filteredInbounds = useMemo(() => {
    return inbounds.filter(inb => {
      const isDone = inb.status === 'STORED' || inb.status === 'COMPLETED';
      if (riskFilter === 'STORED') {
        if (!isDone) return false;
      } else if (riskFilter !== 'ALL') {
        if (inb.riskLevel !== riskFilter || isDone) return false;
      }

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        inb.orderCode.toLowerCase().includes(q) ||
        inb.supplierName.toLowerCase().includes(q)
      );
    });
  }, [inbounds, riskFilter, searchQuery]);

  const handleOpenQC = (inb: EnrichedInbound) => {
    setSelectedInbound(inb);
    setNotice('');
  };

  const saveReceipt = async (body: Record<string, unknown>) => {
    if (!selectedInbound) return;
    try {
      const saved = await updateInboundStatusApi(selectedInbound.id, String(body.status),
        body.qualityCheckPassed === true, null, body);
      setSelectedInbound(prev => prev?.id === saved.id ? {...prev, ...saved} : prev);
      setNotice(saved.status === 'COMPLETED' ? 'Đã hoàn tất nhập hàng.' : 'Đã lưu phiếu.');
      void loadInbounds();
    } catch (e) {
      const fresh = await fetchInboundOrdersApi(selectedInbound.warehouseCode).catch(()=>[]);
      const found = fresh.find((i:any)=> i.id === selectedInbound.id);
      if(found) setSelectedInbound(prev=>prev?.id===found.id ? {...prev,...found}:prev);
      setNotice(e instanceof Error ? e.message : 'Không lưu được phiếu.');
      throw e;
    }
  };

  const getRiskBadge = (level: 'NORMAL' | 'RISK' | 'CRITICAL') => {
    switch (level) {
      case 'CRITICAL':
        return { label: 'BÁO ĐỘNG', bg: '#fee2e2', color: '#dc2626', border: '#fca5a5', icon: <AlertOctagon size={12} /> };
      case 'RISK':
        return { label: 'CÓ NGUY CƠ', bg: '#fef3c7', color: '#b45309', border: '#fcd34d', icon: <AlertTriangle size={12} /> };
      case 'NORMAL':
      default:
        return { label: 'BÌNH THƯỜNG', bg: '#dcfce7', color: '#059669', border: '#86efac', icon: <ShieldCheck size={12} /> };
    }
  };

  return (
    <div style={{ padding: '16px', paddingBottom: '90px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      
      {!selectedInbound && notice && <p role="status">{notice}</p>}
      {/* Header Search & Actions */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          alignItems: 'center',
          backgroundColor: '#ffffff',
          padding: '10px 14px',
          borderRadius: '16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
        }}
      >
        <Truck size={18} color="#059669" />
        <input
          type="text"
          placeholder="Tìm mã phiếu nhập, nhà cung cấp..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          style={{
            flex: 1,
            backgroundColor: 'transparent',
            border: 'none',
            outline: 'none',
            color: '#0f172a',
            fontSize: '13px',
            fontWeight: 600,
          }}
        />
        <button
          onClick={() => setIsScannerOpen(true)}
          style={{
            backgroundColor: '#0284c7',
            color: '#ffffff',
            border: 'none',
            borderRadius: '10px',
            padding: '8px 12px',
            fontSize: '11.5px',
            fontWeight: 800,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            boxShadow: '0 2px 6px rgba(2, 132, 199, 0.25)',
          }}
        >
          <ScanBarcode size={16} />
          <span>Quét</span>
        </button>
        <button
          onClick={loadInbounds}
          style={{
            backgroundColor: '#f1f5f9',
            color: '#475569',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '8px',
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Risk Filter Metrics Bar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
        <div
          onClick={() => setRiskFilter('ALL')}
          style={{
            backgroundColor: riskFilter === 'ALL' ? '#e2e8f0' : '#ffffff',
            border: `1.5px solid ${riskFilter === 'ALL' ? '#0284c7' : '#e2e8f0'}`,
            borderRadius: '12px',
            padding: '8px 4px',
            textAlign: 'center',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700 }}>Tất cả</div>
          <div style={{ fontSize: '15px', fontWeight: 900, color: '#0f172a', marginTop: '2px' }}>{stats.total}</div>
        </div>

        <div
          onClick={() => setRiskFilter('NORMAL')}
          style={{
            backgroundColor: riskFilter === 'NORMAL' ? '#ecfdf5' : '#ffffff',
            border: `1.5px solid ${riskFilter === 'NORMAL' ? '#059669' : '#e2e8f0'}`,
            borderRadius: '12px',
            padding: '8px 4px',
            textAlign: 'center',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ fontSize: '10px', color: '#059669', fontWeight: 600 }}>An toàn</div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#059669', marginTop: '2px' }}>{stats.normal}</div>
        </div>

        <div
          onClick={() => setRiskFilter('RISK')}
          style={{
            backgroundColor: riskFilter === 'RISK' ? '#fef3c7' : '#ffffff',
            border: `1.5px solid ${riskFilter === 'RISK' ? '#d97706' : '#e2e8f0'}`,
            borderRadius: '8px',
            padding: '8px 4px',
            textAlign: 'center',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ fontSize: '10px', color: '#d97706', fontWeight: 600 }}>Nguy cơ</div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#d97706', marginTop: '2px' }}>{stats.risk}</div>
        </div>

        <div
          onClick={() => setRiskFilter('STORED')}
          style={{
            backgroundColor: riskFilter === 'STORED' ? '#eff6ff' : '#ffffff',
            border: `1.5px solid ${riskFilter === 'STORED' ? '#0284c7' : '#e2e8f0'}`,
            borderRadius: '8px',
            padding: '8px 4px',
            textAlign: 'center',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ fontSize: '10px', color: '#0284c7', fontWeight: 600 }}>Đã nhập</div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#0284c7', marginTop: '2px' }}>{stats.stored}</div>
        </div>
      </div>

      {selectedInbound && (
        <div style={{position:'fixed',inset:0,zIndex:6000,background:'#0c243481',display:'flex',alignItems:'flex-end'}}>
          <div role="dialog" aria-modal="true" aria-label="Nhận hàng"
            style={{width:'100%',maxWidth:720,maxHeight:'92dvh',margin:'0 auto',background:'#f5f8fa',borderRadius:'20px 20px 0 0',overflowY:'auto',WebkitOverflowScrolling:'touch',padding:'0 16px calc(32px + env(safe-area-inset-bottom, 0px))',boxSizing:'border-box'}}>
            <div style={{position:'sticky',top:0,zIndex:1,background:'#f5f8fa',display:'flex',alignItems:'center',justifyContent:'space-between',padding:'15px 0'}}>
              <strong style={{overflowWrap:'anywhere'}}>{selectedInbound.orderCode}</strong>
              <button type="button" aria-label="Đóng" onClick={()=>setSelectedInbound(null)}><X size={20}/></button>
            </div>
            {notice && <p role="status">{notice}</p>}
            <ReceiptWorkflow role={user?.role} order={selectedInbound} inventoryUrl={API_URLS.INVENTORY}
              save={saveReceipt} scan={cb=>setScanResult(()=>cb)}
              locate={async (shelfCode,productName,chirp)=>{
                const warehouseCode=selectedInbound.warehouseCode;
                const result = chirp ? await chirpShelfIotApi({warehouseCode,shelfCode})
                  : await locateShelfIotApi({warehouseCode,shelfCode,productName,orderId:selectedInbound.orderCode});
                if (!result?.success) throw Error(result?.message || 'Không gửi được lệnh đến kệ.');
              }} />
          </div>
        </div>
      )}

      {/* Inbound List */}
      <div>
        <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', marginBottom: '8px' }}>
          DANH SÁCH CHUYẾN XE ĐẾN KHO ({filteredInbounds.length}):
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {filteredInbounds.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94a3b8' }}>
              <Boxes size={36} style={{ margin: '0 auto 8px auto', opacity: 0.5 }} />
              <div style={{ fontSize: '13px', fontWeight: 600 }}>Không có chuyến xe nhập hàng nào</div>
            </div>
          ) : (
            filteredInbounds.map(it => {
              const isDone = it.status === 'STORED' || it.status === 'COMPLETED';
              const isRejected = it.status === 'REJECTED';
              const isTransfer = it.transactionType ? it.transactionType === 'DIEU_CHUYEN' : isTransferInbound(it.orderCode,it.supplierName);
              const isReturn = it.orderCode.startsWith('RET') || it.supplierName.toLowerCase().includes('trả lại') || it.supplierName.toLowerCase().includes('hoàn');
              const badge = getRiskBadge(it.riskLevel);

              return (
                <div
                  key={it.id}
                  style={{
                    backgroundColor: '#ffffff',
                    borderRadius: '8px',
                    padding: '14px',
                    border: `1.5px solid ${isDone ? '#86efac' : isRejected ? '#fca5a5' : isReturn ? '#fca5a5' : isTransfer ? '#7dd3fc' : it.riskLevel === 'CRITICAL' ? '#fca5a5' : it.riskLevel === 'RISK' ? '#fcd34d' : '#e2e8f0'}`,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div style={{ flex: 1, marginRight: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0284c7' }}>{it.orderCode}</span>
                      {isReturn && (
                        <span style={{ fontSize: '9px', backgroundColor: '#fef2f2', color: '#b91c1c', padding: '1px 5px', borderRadius: '4px', fontWeight: 700, border: '1px solid #fecaca' }}>
                          KHÁCH HÀNG TRẢ LẠI
                        </span>
                      )}
                      {isTransfer && !isReturn && (
                        <span style={{ fontSize: '9px', backgroundColor: '#e0f2fe', color: '#0369a1', padding: '1px 5px', borderRadius: '4px', fontWeight: 700, border: '1px solid #bae6fd' }}>
                          ĐIỀU CHUYỂN CHI NHÁNH
                        </span>
                      )}
                      {isDone ? (
                        <span style={{ fontSize: '9.5px', backgroundColor: '#dcfce7', color: '#059669', padding: '1px 6px', borderRadius: '4px', fontWeight: 600, border: '1px solid #bbf7d0' }}>
                          {it.orderCode.startsWith('TRF-IMP-') ? 'Đã chuyển bàn đóng gói' : 'Đã lưu kho'}
                        </span>
                      ) : isRejected ? (
                        <span style={{ fontSize: '9.5px', backgroundColor: '#fee2e2', color: '#dc2626', padding: '1px 6px', borderRadius: '4px', fontWeight: 600, border: '1px solid #fecaca' }}>
                          Đã Từ Chối
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: '9.5px',
                            backgroundColor: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                            padding: '1px 5px',
                            borderRadius: '4px',
                            fontWeight: 900,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '2px',
                          }}
                        >
                          {badge.icon} {badge.label}
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0f172a' }}>
                      {it.supplierName}
                    </div>

                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                      {quantities(it.items,'expectedQuantity')} · {it.temperatureRequired}
                    </div>
                  </div>

                  {!isDone && !isRejected && (
                    <button
                      onClick={() => handleOpenQC(it)}
                      style={{
                        backgroundColor: isReturn ? '#0f766e' : isTransfer ? '#0f766e' : it.riskLevel === 'CRITICAL' ? '#dc2626' : '#059669',
                        color: '#ffffff',
                        border: 'none',
                        padding: '8px 14px',
                        borderRadius: '10px',
                        fontSize: '11.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        boxShadow: '0 2px 6px rgba(0,0,0,0.1)',
                      }}
                    >
                      {it.status === 'RETURN_INSPECTION'
                        ? 'Kiểm hàng trả'
                        : it.status === 'QUARANTINED'
                          ? 'Cách ly chờ duyệt'
                          : it.status === 'REJECTION_PENDING'
                            ? 'Thử lại trả/hủy'
                            : it.status === 'POSTING'
                              ? 'Thử lại ghi tồn'
                              : isReturn
                                ? 'Nhập Hồi Kho'
                                : isTransfer
                                  ? 'Tiếp Nhận Dock'
                                  : it.status === 'PENDING'
                                    ? 'Nhận hàng'
                                    : it.status === 'RECEIVING'
                                      ? 'Kiểm đếm'
                                      : it.status === 'STORING'
                                        ? 'Chọn vị trí'
                                        : 'Kiểm QC'}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Camera Scanner Modal for Inbound Delivery Orders */}
      <CameraScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        scannerType="INBOUND"
        title="Quét Mã Phiếu Giao Hàng & Xe Nhập Kho"
        onScanResult={(code) => {
          setSearchQuery(code);
          const match = inbounds.find(i => i.orderCode.toLowerCase() === code.trim().toLowerCase());
          if (match) {
            handleOpenQC(match);
          }
        }}
      />

      <CameraScannerModal isOpen={!!scanResult} onClose={()=>setScanResult(null)}
        scannerType="INBOUND" title="Đối chiếu mã hàng hoặc mã ô"
        onScanResult={code=>{scanResult?.(code);setScanResult(null);}} />

    </div>
  );
};
