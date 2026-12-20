import React, { useState, useEffect } from 'react';
import {
  X,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
  User,
  ShieldCheck,
  Printer,
  Copy,
  Check,
  TrendingUp,
  Package,
  Boxes,
  AlertTriangle,
  Send,
  Calendar,
  Layers,
} from 'lucide-react';
import { useAuth } from '@/features/auth';
import { useWorkflow } from '@/shared/Workflow';
import { voiceAssistant } from '@/features/picking';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const ShiftHandoverModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { user, logout } = useAuth();
  const [copied, setCopied] = useState(false);
  const [selectedNextShift, setSelectedNextShift] = useState('Ngày làm việc tiếp theo');
  const [nextStaffName, setNextStaffName] = useState('');
  const [handoverNotes, setHandoverNotes] = useState('');
  const q = useWorkflow();
  const stats = { inbound: q.inboundCount, picking: q.pickingCount, packing: q.packingCount, handover: q.shippingCount };
  const tasks = [
    ['Nhận hàng & cất kệ', stats.inbound, 'phiếu'],
    ['Soạn hàng', stats.picking, 'đơn'],
    ['Đóng gói', stats.packing, 'đơn'],
    ['Xuất kho & bàn giao', stats.handover, 'đơn'],
  ] as const;
  const canSave = q.ready && !q.error && !!nextStaffName.trim();

  // Handle ESC key to dismiss modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const todayDateStr = new Date().toLocaleDateString('vi-VN');
  const currentTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

  const handleCopyReport = () => {
    const text = `BIÊN BẢN TỔNG KẾT VẬN HÀNH TRONG NGÀY - CITYMART WMS
- Nhân viên phụ trách: ${user?.name || 'Nhân viên kho'} (${user?.code || 'NV-001'})
- Kho trực thuộc: ${user?.warehouseName || 'Kho Gò Vấp'} (${user?.warehouseCode || 'WH-006'})
- Ngày ghi nhận: ${todayDateStr} (${currentTimeStr})
- Người nhận bàn giao: ${nextStaffName} (${selectedNextShift})

CÔNG VIỆC CÒN CHỜ:
${tasks.map(([name, count, unit]) => name + ': ' + count + ' ' + unit).join('\n')}

GHI CHÚ VẬN HÀNH & BÀN GIAO:
${handoverNotes}

---
Xác nhận bởi CityMart WMS Smart Warehouse`;

    navigator.clipboard.writeText(text);
    setCopied(true);
    voiceAssistant.playTone('SUCCESS');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleConfirmHandover = () => {
    voiceAssistant.playTone('COMPLETE');

    // Persist daily record to localStorage
    const dailyRecord = {
      id: `DAILY-${Date.now()}`,
      staff: user?.name || 'Nhân viên',
      warehouse: user?.warehouseName || 'Kho Gò Vấp',
      date: todayDateStr,
      time: currentTimeStr,
      nextStaff: nextStaffName,
      nextShift: selectedNextShift,
      stats,
      notes: handoverNotes,
    };
    const prevHistory = JSON.parse(localStorage.getItem('citymart_daily_history') || localStorage.getItem('citymart_shift_history') || '[]');
    prevHistory.unshift(dailyRecord);
    localStorage.setItem('citymart_daily_history', JSON.stringify(prevHistory.slice(0, 20)));

    alert('Đã lưu biên bản bàn giao ca trên thiết bị.');
    if (onSuccess) onSuccess();
    onClose();
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          maxWidth: '520px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '22px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '8px',
                backgroundColor: '#008848',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
              }}
            >
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>Biên bản bàn giao ca</h3>
              <p style={{ margin: '2px 0 0 0', fontSize: '11.5px', color: '#64748b' }}>
                Ghi nhận công việc còn chờ và lưu ý cho ca sau
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: '6px' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Staff & Date Info */}
        <div
          style={{
            backgroundColor: '#f8fafc',
            borderRadius: '8px',
            padding: '12px 16px',
            border: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '12px',
          }}
        >
          <div>
            <div style={{ fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 4 }}>
              <User size={13} /> {user?.name || 'Nhân viên kho'} ({user?.code || 'NV-001'})
            </div>
            <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px', display: 'flex', alignItems: 'center', gap: 4 }}>
              <Calendar size={12} /> {user?.warehouseName || 'Kho Gò Vấp'} ({user?.warehouseCode || 'WH-006'}) • Ngày {todayDateStr}
            </div>
          </div>
          <div style={{ textAlign: 'right', color: '#059669', fontWeight: 600, fontSize: '11.5px' }}>
            <Clock size={13} style={{ display: 'inline', marginRight: '4px' }} />
            {currentTimeStr}
          </div>
        </div>

        <section><h3>Công việc còn chờ tại kho</h3>
          {q.error ? <p role="alert">{q.error} <button onClick={q.refresh}>Thử lại</button></p> :
            tasks.map(([name, count, unit]) => <p key={name}>{name} · <strong>{q.ready ? count : '…'} {unit}</strong></p>)}
        </section>

        {/* Handover Assignment Form */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
              Bàn giao phiên / ca tiếp theo:
            </label>
            <select
              value={selectedNextShift}
              onChange={e => setSelectedNextShift(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 10px',
                backgroundColor: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#0f172a',
                outline: 'none',
              }}
            >
              <option value="Ngày làm việc tiếp theo">Ngày làm việc tiếp theo</option>
              <option value="Ca tiếp theo trong ngày">Ca tiếp theo trong ngày</option>
              <option value="Trực vận hành ca đêm">Trực vận hành ca đêm</option>
              <option value="Bộ phận kiểm soát ngày mới">Bộ phận kiểm soát ngày mới</option>
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
              Nhân viên nhận bàn giao:
            </label>
            <input
              type="text"
              value={nextStaffName}
              onChange={e => setNextStaffName(e.target.value)}
              placeholder="Họ tên người nhận bàn giao"
              style={{
                width: '100%',
                padding: '8px 10px',
                backgroundColor: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#0f172a',
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* Handover Notes */}
        <div>
          <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
            Ghi chú vận hành & bàn giao trong ngày:
          </label>
          <textarea
            value={handoverNotes}
            onChange={(e) => setHandoverNotes(e.target.value)}
            rows={3}
            style={{
              width: '100%',
              padding: '10px',
              backgroundColor: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              fontSize: '12px',
              color: '#0f172a',
              outline: 'none',
              resize: 'none',
            }}
          />
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '8px', paddingTop: '4px' }}>
          <button
            disabled={!canSave} onClick={handleCopyReport}
            style={{
              flex: 1,
              padding: '11px',
              backgroundColor: '#f1f5f9',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              color: '#334155',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            {copied ? <Check size={16} color="#059669" /> : <Copy size={16} />}
            <span>{copied ? 'Đã sao chép' : 'Sao chép biên bản'}</span>
          </button>

          <button
            disabled={!canSave} onClick={handleConfirmHandover}
            style={{
              flex: 1.6,
              padding: '11px',
              backgroundColor: '#008848',
              border: 'none',
              borderRadius: '6px',
              color: '#ffffff',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <CheckCircle2 size={16} />
            <span>Lưu bàn giao ca</span>
          </button>
        </div>
      </div>
    </div>
  );
};
