import { useState } from 'react';
import { useWorkflow, awaitingHandover } from '@/shared/Workflow';
import { confirmOutboundOrder, shipOutboundOrder, type ApiOutboundOrder } from '@/shared/services/api';

export function OutboundShipping() {
  const q = useWorkflow();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const orders = q.outbound.filter(awaitingHandover).filter(o =>
    [o.orderCode, o.destination].some(v => v?.toLowerCase().includes(query.trim().toLowerCase()))
  ).sort((a,b) => a.createdAt.localeCompare(b.createdAt));
  async function advance(o: ApiOutboundOrder) {
    const packed = o.status === 'PACKED';
    if (busy || !window.confirm(packed ? 'Xác nhận xuất kho và ghi nhận trừ tồn cho ' + o.orderCode + '?' : 'Đã giao đủ kiện hàng của ' + o.orderCode + ' cho người nhận?')) return;
    setBusy(o.id);
    try {
      await (packed ? confirmOutboundOrder(o.id) : shipOutboundOrder(o.id));
      setMessage(o.orderCode + (packed ? ' đã xác nhận xuất kho.' : ' đã bàn giao.'));
      q.refresh();
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Cập nhật thất bại.'); }
    finally { setBusy(''); }
  }
  return <main className="staff-work staff-ship"><header><div><small>{q.warehouse}</small><h1>Xuất kho & bàn giao</h1></div></header>
    <input aria-label="Tìm phiếu xuất" placeholder="Tìm mã đơn hoặc điểm giao" value={query} onChange={e => setQuery(e.target.value)}/>
    {message && <p role="status">{message}</p>}
    {q.error && <p role="alert">{q.error} <button onClick={q.refresh}>Thử lại</button></p>}
    {orders.map(o => <article key={o.id}><strong>{o.orderCode}</strong><p>{o.destination}</p><p>{o.status === 'PACKED' ? 'Đã đóng gói · Chờ xuất kho' : 'Đã xuất kho · Chờ bàn giao'}</p>
      <button disabled={!!busy} onClick={() => advance(o)}>{busy === o.id ? 'Đang ghi nhận…' : o.status === 'PACKED' ? 'Xác nhận xuất kho' : 'Xác nhận đã bàn giao'}</button></article>)}
    {!orders.length && !q.error && <p>{!q.ready ? 'Đang tải phiếu xuất…' : query ? 'Không tìm thấy phiếu phù hợp.' : 'Chưa có kiện hàng chờ xuất hoặc bàn giao.'}</p>}
  </main>;
}
