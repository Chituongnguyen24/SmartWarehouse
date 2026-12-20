import { useMemo, useState } from 'react';
import { ChevronDown, Layers, Check } from 'lucide-react';
import { pickWaves, zoneFor } from '../../../../../../shared/pick-path';
import type { OutboundOrder } from '../pages/OutboundOrders';
import './pick-waves.css';

const labels = {DRY:'Khô', COOL:'Mát', FROZEN:'Đông'};
type Props = {
  orders:OutboundOrder[];
  openOrder:(id:string)=>void;
  request:(order:OutboundOrder, lineId?:string)=>Promise<void>;
  refresh:()=>Promise<void>;
};

export function PickWaves({orders,openOrder,request,refresh}:Props) {
  const [active,setActive] = useState('');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const plan = useMemo(() => {
    const candidates = orders.filter(o => ['PENDING','PICKING'].includes(o.status) &&
      !/^(DISP-|RTV-|TRF-EXP-|HUY-)/.test(o.orderCode) && !o.notes?.startsWith('[XUẤT TIÊU HỦY'));
    const ready = candidates.filter(o => o.warehouseCode && !o.holdCommand && o.items?.length &&
      o.items.every(i => i.lotCode && i.slotId && i.slotId !== 'TRANSFER_DOCK' && zoneFor(i.slotId,i.zone)));
    const waves = pickWaves(ready.flatMap(order => order.items.map(item => ({
      order, item, orderId:order.id, warehouse:order.warehouseCode!, slot:item.slotId!,
      zone:zoneFor(item.slotId!,item.zone)!,
    }))));
    return {waves, count:ready.length, excluded:candidates.length-ready.length};
  },[orders]);
  const wave = plan.waves.find(g => g.id === active) || plan.waves[0];
  const lines = wave?.stops.flatMap(s => s.lines) || [];
  const pending = [...new Map(lines.filter(l => l.order.status === 'PENDING').map(l => [l.orderId,l.order])).values()];
  const before = plan.waves.reduce((n,g) => n+g.visitsBefore,0);
  const after = plan.waves.reduce((n,g) => n+g.stops.length,0);

  async function run(jobs:OutboundOrder[],lineId?:string) {
    setBusy(true);
    setMessage('');
    const errors:string[] = [];
    try {
      for (const order of jobs) {
        try { await request(order,lineId); }
        catch (error) { errors.push(order.orderCode + ' · ' + (error instanceof Error ? error.message : 'Lỗi kết nối')); }
      }
      await refresh();
      setMessage(errors.join(' • '));
    } finally { setBusy(false); }
  }

  return <details className="pick-waves">
    <summary>
      <Layers size={19}/><b>Đợt soạn tự động</b>
      <span>{plan.count} đơn · {plan.waves.length} đợt</span>
      {before > 0 && <strong>{before} → {after} lượt ghé kệ · giảm {Math.round((before-after)*100/before)}%</strong>}
      <ChevronDown size={17}/>
    </summary>
    <div className="pw-body">
      {plan.excluded > 0 && <p>{plan.excluded} phiếu chưa xếp đợt do đang cập nhật, chờ hàng hoặc thiếu thông tin lô, kệ, khu.</p>}
      {message && <p role="alert">{message}</p>}
      {!wave ? <p>Chưa có phiếu chờ duyệt hoặc đang soạn đủ thông tin để gom đợt.</p> : <>
        <div className="pw-row">
          {plan.waves.map(g => <button type="button" key={g.id} aria-pressed={wave.id === g.id}
            onClick={() => setActive(g.id)}>{g.warehouse} · {labels[g.zone]} ({g.orders} đơn)</button>)}
        </div>
        <div className="pw-row pw-stats">
          <b>Soạn riêng → soạn theo đợt</b>
          <strong>{wave.visitsBefore} → {wave.stops.length} lượt ghé</strong>
          {wave.mapped && <strong>≈ {Math.round(wave.metersBefore)} → {Math.round(wave.metersAfter)} m</strong>}
          {pending.length > 0 && <button type="button" disabled={busy} onClick={() => run(pending)}>
            {busy ? 'Đang cập nhật…' : 'Duyệt ' + pending.length + ' phiếu để soạn'}
          </button>}
        </div>
        <p>Mỗi lượt đi từ bàn đóng gói, chọn kệ gần nhất theo lối đi vuông góc rồi quay về bàn.
          So sánh từng đơn trong cùng khu với một lượt chung. {wave.mapped ? 'Khoảng cách ước tính theo sơ đồ 3D.' : 'Chưa đủ tọa độ để tính khoảng cách.'}
          {pending.length > 0 && ' Duyệt áp dụng cho toàn phiếu ở mọi khu. Vị trí dự kiến có thể đổi khi giữ lô.'}</p>
        <div className="pw-route">
          {wave.stops.map((stop,index) => <section key={stop.shelf}>
            <h4><span>{index+1}</span>{stop.shelf} · {stop.lines.length} dòng</h4>
            {stop.lines.map(({order,item,slot}) => <div key={item.id} className="pw-line">
              <div><b>{item.productName || item.sku}</b><small>{slot} · {item.sku} · {item.lotCode}
                {item.expiryDate && ' · HSD ' + new Date(item.expiryDate).toLocaleDateString('vi-VN')}</small></div>
              <button type="button" onClick={() => openOrder(order.id)}>{order.orderCode}</button>
              <b>{item.pickedQuantity || 0} / {item.requestedQuantity} {item.unit}</b>
              {order.status === 'PENDING' ? <small>{order.reservationId ? 'Đã giữ · chờ duyệt' : 'Dự kiến'}</small>
                : item.pickedQuantity >= item.requestedQuantity ? <strong>Đã lấy</strong>
                : <button type="button" disabled={busy} onClick={() => run([order],item.id)}><Check size={14}/> Lấy đủ</button>}
            </div>)}
          </section>)}
        </div>
      </>}
    </div>
  </details>;
}
