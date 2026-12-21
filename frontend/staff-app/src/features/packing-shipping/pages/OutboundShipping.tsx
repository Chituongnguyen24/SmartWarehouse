import { useEffect, useRef, useState } from 'react';
import { useWorkflow, awaitingHandover } from '@/shared/Workflow';
import { confirmOutboundOrder, shipOutboundOrder, type ApiOutboundOrder } from '@/shared/services/api';
import './OutboundShipping.css';

import { needsLotAllocation } from '@/shared/services/api';

function DriverInfo({ order }: { order: ApiOutboundOrder }) {
  if (!order.assignedDriverId || order.status === 'PACKED') return null;
  return <div className="staff-shipping-confirm-order">
    <strong>Tài xế C.T Mart · {order.assignedDriverName || order.assignedDriverId}</strong>
    <p>{[order.assignedDriverId, order.assignedDriverPhone, order.assignedDriverPlate].filter(Boolean).join(' · ')}</p>
  </div>;
}

export function OutboundShipping() {
  const q = useWorkflow();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<ApiOutboundOrder | null>(null);
  const [actionError, setActionError] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (pending && dialog && !dialog.open) dialog.showModal();
    else if (!pending && dialog?.open) dialog.close();
  }, [pending]);
  const orders = q.outbound.filter(awaitingHandover).filter(o =>
    [o.orderCode, o.destination].some(v => v?.toLowerCase().includes(query.trim().toLowerCase()))
  ).sort((a,b) => Number(needsLotAllocation(a)) - Number(needsLotAllocation(b)) || a.createdAt.localeCompare(b.createdAt));
  async function advance(o: ApiOutboundOrder) {
    const packed = o.status === 'PACKED';
    if (submitting.current) return;
    if (needsLotAllocation(o)) {
      setActionError('Phiếu chưa có lô được phân bổ. Cần quản lý phân bổ FEFO và soạn lại.');
      return;
    }
    submitting.current = true;
    setBusy(o.id);
    setActionError('');
    try {
      await (packed ? confirmOutboundOrder(o.id) : shipOutboundOrder(o));
      setMessage(o.orderCode + (packed ? ' đã xác nhận xuất kho.' : ' đã bàn giao.'));
      setPending(null);
      q.refresh();
    } catch (err) { setActionError(err instanceof Error ? err.message : 'Cập nhật thất bại.'); }
    finally { submitting.current = false; setBusy(''); }
  }
  return <main className="staff-work staff-ship"><header><div><small>{q.warehouse}</small><h1>Xuất kho & bàn giao</h1></div></header>
    <input aria-label="Tìm phiếu xuất" placeholder="Tìm mã đơn hoặc điểm giao" value={query} onChange={e => setQuery(e.target.value)}/>
    {message && <p role="status">{message}</p>}
    {q.error && <p role="alert">{q.error} <button onClick={q.refresh}>Thử lại</button></p>}
    {orders.map(o => <article key={o.id}><strong>{o.orderCode}</strong><p>{o.destination}</p><p>{o.status === 'PACKED' ? 'Đã đóng gói · Chờ xuất kho' : !o.assignedDriverId ? 'Đã xuất kho · Chờ quản lý điều phối' : o.driverArrivedAt ? 'Tài xế đã đến kho · Chờ bàn giao' : 'Đã phân công · Chờ tài xế đến kho'}</p>
      <DriverInfo order={o}/>
      {needsLotAllocation(o) && <p className="staff-shipping-allocation-error" role="alert">Chưa phân bổ lô. Cần quản lý kiểm tra tồn còn hạn, phân bổ FEFO và giao soạn lại trước khi xuất.</p>}
      <button disabled={!!busy || needsLotAllocation(o) || (o.status !== 'PACKED' && (!o.assignedDriverId || !o.driverArrivedAt))} onClick={() => { setActionError(''); setPending(o); }}>{busy === o.id ? 'Đang ghi nhận…' : needsLotAllocation(o) ? 'Chờ phân bổ lô' : o.status === 'PACKED' ? 'Xác nhận xuất kho' : !o.assignedDriverId ? 'Chờ điều phối' : !o.driverArrivedAt ? 'Chờ tài xế' : 'Xác nhận bàn giao'}</button></article>)}
    {!orders.length && !q.error && <p>{!q.ready ? 'Đang tải phiếu xuất…' : query ? 'Không tìm thấy phiếu phù hợp.' : 'Chưa có kiện hàng chờ xuất hoặc bàn giao.'}</p>}
    <dialog ref={dialogRef} className="staff-shipping-confirm" aria-labelledby="shipping-confirm-title" aria-describedby="shipping-confirm-description"
      onCancel={event => { if (submitting.current) event.preventDefault(); else setPending(null); }}>
      {pending && <>
        <h2 id="shipping-confirm-title">{pending.status === 'PACKED' ? 'Xác nhận xuất kho' : 'Xác nhận bàn giao'}</h2>
        <div className="staff-shipping-confirm-order"><strong>{pending.orderCode}</strong><p>{pending.destination}</p></div>
        <DriverInfo order={pending}/>
        <p id="shipping-confirm-description">{pending.status === 'PACKED'
          ? 'Xác nhận hàng đã được kiểm tra, đóng gói đầy đủ. Hệ thống sẽ ghi nhận xuất kho và trừ tồn khi hoàn tất.'
          : 'Đối chiếu mã nhân viên và biển số xe. Chỉ xác nhận sau khi đã giao đủ hàng cho tài xế trên.'}</p>
        {actionError && <p role="alert" className="staff-shipping-confirm-error">{actionError}</p>}
        <div className="staff-shipping-confirm-actions">
          <button type="button" autoFocus disabled={!!busy} onClick={() => setPending(null)}>Hủy</button>
          <button type="button" className="staff-shipping-confirm-submit" disabled={!!busy} onClick={() => advance(pending)}>
            {busy ? 'Đang ghi nhận…' : pending.status === 'PACKED' ? 'Xác nhận xuất kho' : 'Xác nhận bàn giao'}
          </button>
        </div>
      </>}
    </dialog>
  </main>;
}
