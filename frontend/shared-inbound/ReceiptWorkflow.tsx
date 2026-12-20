import { useEffect, useState } from 'react';
import './receipt.css';

type Row = {
  id: string;
  sku: string;
  productName: string;
  unit?: string;
  unitPrice?: number;
  expectedQuantity: number;
  receivedQuantity: number | null;
  acceptedQuantity?: number | null;
  storageType?: string;
  minTemp?: number | null;
  maxTemp?: number | null;
  minShelfLifeDays?: number | null;
  measuredTemperature?: number | null;
  manufacturedDate?: string | null;
  shortageAction?: string | null;
  packageCondition?: string | null;
  qcReason?: string | null;
  batchNumber?: string;
  lotCode?: string;
  assignedSlotId?: string;
  scannedSlot?: string;
  expiryDate?: string;
  returnCondition?: string | null;
  returnReason?: string | null;
  varianceReason?: string;
  status: string;
};
type Receipt = {
  balance?: {sku:string;accepted:number;pending:number;remaining:number;closedShort:number}[];
  deliveries?: {code:string;status:string}[];
  history?: {at:string;actor:string;action:string;detail:string}[];
  disposalApprovedBy?: string;
  id: string;
  orderCode: string;
  status: string;
  revision?: number;
  warehouseCode?: string;
  supplierName: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  arrivedAt?: string;
  deliveryNote?: string;
  countedBy?: string;
  checkedBy?: string;
  items: Row[];
  notes?: string;
  packingNote?: string;
  measuredTemperature?: number | null;
  rejectionReason?: string;
  disposalOrderCode?: string;
  acceptedAmount?: number;
  totalAmount?: number;
  rejectionAction?: string;
  receivedDate?: string;
  packageCondition?: string | null;
  transactionType?: string;
  requestedBy?: string;
};
type Slot = { code: string; zone: string; availableKg: number };
type Props = {
  role?: string;
  twin?: boolean;
  order: Receipt;
  inventoryUrl: string;
  save: (body: Record<string, unknown>) => Promise<void>;
  scan?: (onResult: (code: string) => void) => void;
  locate?: (code: string, name: string, chirp: boolean) => Promise<unknown>;
};

const money = (n: number) => n.toLocaleString('vi-VN') + ' ₫';
const zoneName: Record<string, string> = { COLD: 'Mát', FROZEN: 'Đông lạnh', DRY: 'Khô' };
const returnConditions: Record<string, string> = {
  INTACT: 'Đúng sản phẩm, còn nguyên niêm phong',
  OPENED: 'Đã mở niêm phong',
  DAMAGED: 'Hư hỏng hoặc rò rỉ',
  MISMATCH: 'Sai sản phẩm so với đơn gốc',
  UNVERIFIED: 'Không xác minh được nguồn gốc hoặc bảo quản',
};
const stageName: Record<string, string> = {
  PENDING: 'Chờ nhận hàng',
  RECEIVING: 'Kiểm đếm thực tế',
  RETURN_INSPECTION: 'Kiểm hàng khách trả',
  QUALITY_CHECK: 'Kiểm định theo lô',
  STORING: 'Xác nhận vị trí',
  POSTING: 'Chờ xác nhận ghi sổ',
  REJECTED: 'Đã từ chối',
  QUARANTINED:'Cách ly chờ phê duyệt',
  PURCHASE_OPEN:'Đơn đặt mua',
  PURCHASE_CLOSED:'Đã chốt đơn mua',
  REJECTION_PENDING: 'Chờ tạo phiếu trả hoặc hủy',
  STORED: 'Đã lưu kho',
  COMPLETED: 'Đã hoàn tất',
};
export function quantities(rows: Row[], field: 'expectedQuantity' | 'acceptedQuantity') {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const unit = row.unit || 'đơn vị';
    totals.set(unit, (totals.get(unit) || 0) + Number(row[field] ?? 0));
  }
  return [...totals].map(([u, q]) => q.toLocaleString('vi-VN') + ' ' + u).join(' · ');
}

// Remount only on a new revision. Background polling must not erase unsaved counts.
function Purchase({order, save}: Props) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [lines,setLines] = useState((order.balance || []).filter(b=>b.remaining>0).map(b=>({sku:b.sku,qty:''})));
  return <section className="rc-flow">
    <strong>{stageName[order.status]} · {order.supplierName} · {order.warehouseCode}</strong>
    {order.balance?.map(b=>{
      const row=order.items.find(i=>i.sku===b.sku);
      return <div className="rc-header" key={b.sku}><div><strong>{row?.productName} · {b.sku}</strong>
        <p>Đặt {row?.expectedQuantity} {row?.unit} · Đạt {b.accepted} · Đang nhận {b.pending} · Chốt thiếu {b.closedShort}</p>
      </div><strong>Còn nhận {b.remaining} {row?.unit}</strong></div>;
    })}
    {order.deliveries?.map(d=><p key={d.code}>{d.code} · {stageName[d.status] || d.status}</p>)}
    {!!lines.length && <form onSubmit={async e=>{
      e.preventDefault();
      if (busy) return;
      const data=new FormData(e.currentTarget);
      setBusy(true);
      try {
        await save({status:'DELIVERY', receiveNow:true, revision:order.revision, invoiceDate:data.get('invoiceDate'),
          invoiceNumber:data.get('invoiceNumber'), deliveryNote:data.get('deliveryNote'),delivererName:data.get('delivererName'),
          items:lines.filter(l=>+l.qty>0).map(l=>({sku:l.sku,expectedQuantity:+l.qty}))});
      } catch(err) {setError(err instanceof Error ? err.message : 'Không tạo được đợt nhận.');}
      finally {setBusy(false);}
    }}>
      <h3>Tạo đợt nhận hàng</h3>
      <div className="rc-fields">
        <label>Số phiếu giao<input name="deliveryNote" required /></label>
        <label>Người giao<input name="delivererName" required /></label>
        <label>Hóa đơn<input name="invoiceNumber" required /></label>
        <label>Ngày hóa đơn<input name="invoiceDate" required type="date" /></label>
      </div>
      {lines.map((l,n)=><div className="rc-actions" key={n}>
        <label>{l.sku} · SL đợt này<input type="number" min="0" step="0.001" placeholder="0" value={l.qty}
          onChange={e=>setLines(lines.map((v,k)=>n===k?{...v,qty:e.target.value}:v))}/></label>
        <button type="button" onClick={()=>setLines([...lines,{sku:l.sku,qty:''}])}>Thêm lô cùng SKU</button>
      </div>)}
      {error && <p role="alert">{error}</p>}
      <button className="rc-primary" disabled={busy||!lines.some(l=>+l.qty>0)}>Nhận hàng và kiểm đếm</button>
    </form>}
  </section>;
}

export function ReceiptWorkflow(props: Props) {
  const {order}=props;
  const View=order.status.startsWith('PURCHASE_') ? Purchase : Steps;
  return <>
    <View key={order.id + '-' + order.revision} {...props} />
    {!!order.history?.length && <details className="rc-flow">
      <summary>Lịch sử thao tác ({order.history.length})</summary>
      {order.history.map((entry,n)=><p key={n} style={{overflowWrap:'anywhere'}}>
        {new Date(entry.at).toLocaleString('vi-VN')} · <strong>{entry.actor}</strong> · {stageName[entry.action] || entry.action}
        {entry.detail && <><br/>{entry.detail}</>}
      </p>)}
    </details>}
  </>;
}

// Only WH-006 has the three-shelf demonstration unit. A lamp identifies the
// cold rack, never a specific bin. A scan still has to match the entire bin.
export function demoShelf(warehouse: string | undefined, slot: string) {
  if (warehouse !== 'WH-006') return '';
  const cold = /^WH-006_CL-([ABC])-\d+$/i.exec(slot);
  if (cold) return 'A' + ('ABC'.indexOf(cold[1].toUpperCase()) + 1);
  return /^(?:WH-006_)?(A[123])(?:-|$)/i.exec(slot)?.[1] || '';
}

function SlotMap({
  options,
  selected,
  choose,
}: {
  options: Slot[];
  selected: string;
  choose: (code: string) => void;
}) {
  const groups = new Map<string, Slot[]>();
  for (const s of options) {
    const rack = s.code.replace(/-\d+$/, '');
    if (!groups.has(rack)) groups.set(rack, []);
    groups.get(rack)!.push(s);
  }
  return (
    <details className="rc-bins">
      <summary>Chọn trên sơ đồ · {options.length} ô phù hợp</summary>
      {[...groups].map(([rack, slots]) => (
        <div key={rack}>
          <strong>{rack}</strong>
          <div>
            {slots.map((s) => (
              <button
                key={s.code}
                type="button"
                aria-label={s.code}
                title={s.code + ' · ' + s.availableKg + ' kg'}
                aria-pressed={s.code === selected}
                onClick={() => choose(s.code)}
              >
                {s.code === rack ? s.code : s.code.slice(rack.length + 1)}
              </button>
            ))}
          </div>
        </div>
      ))}
    </details>
  );
}

function Steps({ order, save, inventoryUrl, scan, locate, role, twin }: Props) {
  const { status, warehouseCode } = order;
  const receiving = status === 'RECEIVING';
  const inspecting = status === 'RETURN_INSPECTION';
  const isReturn = order.transactionType === 'HANG_TRA_LAI' || order.orderCode.startsWith('RET-');
  const qc = status === 'QUALITY_CHECK';
  const storing = status === 'STORING';
  const crossDock = order.orderCode.startsWith('TRF-IMP-');
  const [rows, setRows] = useState(() =>
    order.items.map((i) => ({
      ...i,
      measuredTemperature: String(i.measuredTemperature ?? ''),
      manufacturedDate: i.manufacturedDate || '',
      packageCondition: i.packageCondition || '',
      qcReason: i.qcReason || '',
      returnCondition: i.returnCondition || '',
      returnReason: i.returnReason || '',
      shortageAction: i.shortageAction || '',
      receivedQuantity: i.receivedQuantity == null ? '' : String(i.receivedQuantity),
      acceptedQuantity:
        i.acceptedQuantity == null ? (i.receivedQuantity === 0 ? '0' : '') : String(i.acceptedQuantity),
      expiryDate: i.expiryDate?.slice(0, 10) || '',
    })),
  );
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(storing);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [rejection, setRejection] = useState('');
  const [action, setAction] = useState(
    order.transactionType === 'HANG_TRA_LAI' && !rows.some(i => +i.receivedQuantity > i.expectedQuantity) ? 'DISPOSAL' : 'RETURN_TO_SUPPLIER_AT_DOCK',
  );
  const [liability, setLiability] = useState('SUPPLIER');
  const [note, setNote] = useState(order.packingNote || '');
  const [refresh, setRefresh] = useState(0);
  const [rejecting, setRejecting] = useState(false);
  const [decision,setDecision] = useState('');
  const [verified, setVerified] = useState<Record<string, string>>(()=>Object.fromEntries(
    rows.filter(i=>i.scannedSlot && i.scannedSlot.toUpperCase()===i.assignedSlotId?.toUpperCase()).map(i=>[i.id,i.scannedSlot!])));
  const hasGoods = rows.some((i) => Number(i.receivedQuantity) > 0);
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const qualityIssue = (i: (typeof rows)[number]) => {
    if (isReturn && i.returnCondition !== 'INTACT') return i.returnCondition ? 'Cần cách ly lô hàng trả' : 'Cần kiểm đếm lại để kiểm hàng trả';
    if (!i.batchNumber?.trim() || !i.expiryDate) return 'Thiếu mã lô hoặc hạn dùng';
    if (i.manufacturedDate && (i.manufacturedDate > today || i.manufacturedDate >= i.expiryDate))
      return 'Ngày sản xuất không hợp lệ';
    const days = (Date.parse(i.expiryDate) - Date.parse(today)) / 86400000;
    if (days < (i.minShelfLifeDays || 1)) return 'Hết hạn hoặc thiếu hạn còn lại';
    if (['COLD', 'FROZEN'].includes(i.storageType || '') && (i.minTemp == null || i.maxTemp == null))
      return 'Chưa cấu hình nhiệt độ SKU';
    if (i.minTemp != null || i.maxTemp != null) {
      if (!i.measuredTemperature) return 'Cần đo nhiệt độ';
      if ((i.minTemp != null && +i.measuredTemperature < i.minTemp) ||
          (i.maxTemp != null && +i.measuredTemperature > i.maxTemp)) return 'Nhiệt độ ngoài ngưỡng';
    }
    if (i.packageCondition !== 'PACKED_OK') return 'Cần bao bì đạt yêu cầu';
    return '';
  };
  const invalidQC = rows.some(i => i.acceptedQuantity === '' ||
    +i.acceptedQuantity < 0 || +i.acceptedQuantity > Math.min(+i.receivedQuantity, i.expectedQuantity) ||
    (+i.acceptedQuantity > 0 && !!qualityIssue(i)) ||
    (+i.acceptedQuantity < +i.receivedQuantity && !i.qcReason.trim()));
  const partial =
    !rejecting && rows.some((i) => i.acceptedQuantity !== '' && +i.acceptedQuantity < +i.receivedQuantity);
  useEffect(() => {
    if (!storing) return;
    const abort = new AbortController();
    setLoading(true);
    setError('');
    fetch(
      `${inventoryUrl}/inventory/receiving-slots?warehouseCode=${encodeURIComponent(warehouseCode || '')}`,
      { signal: abort.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw Error('Không tải được ô trống. Vui lòng tải lại.');
        const list = await r.json();
        if (!abort.signal.aborted) setSlots(list);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [warehouseCode, inventoryUrl, storing, refresh]);

  const edit = (id: string, changes: Partial<(typeof rows)[number]>) => {
    setRows((prev) => prev.map((i) => (i.id === id ? { ...i, ...changes } : i)));
    setError('');
    setInfo('');
    setConfirmed(false);
    if (changes.assignedSlotId !== undefined)
      setVerified((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
  };
  const fits = (s: Slot, i: (typeof rows)[number]) => {
    const kg =
      i.unit?.toLowerCase() === 'kg'
        ? +i.acceptedQuantity
        : i.unit?.toLowerCase() === 'g'
          ? +i.acceptedQuantity / 1000
          : 0;
    return (!i.storageType || s.zone === i.storageType) && s.availableKg >= kg;
  };
  const suggest = () => {
    const used = new Set(rows.map((i) => i.assignedSlotId).filter(Boolean));
    let missing = 0;
    const next = rows.map((i) => {
      if (!Number(i.acceptedQuantity) || i.assignedSlotId) return i;
      const slot = slots.find((s) => !used.has(s.code) && fits(s, i));
      if (!slot) {
        missing++;
        return i;
      }
      used.add(slot.code);
      return { ...i, assignedSlotId: slot.code };
    });
    setRows(next);
    setConfirmed(false);
    setError(missing ? `Còn ${missing} dòng chưa có ô phù hợp.` : '');
    setInfo('Các ô mới là đề xuất. Kiểm tra vị trí thực tế trước khi ghi sổ.');
  };
  const submit = async (next: string) => {
    if (busy) return;
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await save({
        status: next,
        reason: decision,
        revision: order.revision ?? 0,
        items: rows.map((i) => ({
          id: i.id,
          receivedQuantity: i.receivedQuantity,
          acceptedQuantity: i.acceptedQuantity,
          varianceReason: i.varianceReason,
          returnCondition: i.returnCondition,
          returnReason: i.returnReason,
          shortageAction: i.shortageAction,
          manufacturedDate: i.manufacturedDate,
          measuredTemperature: i.measuredTemperature,
          packageCondition: i.packageCondition,
          qcReason: i.qcReason,
          assignedSlotId: i.assignedSlotId,
          scannedSlot: verified[i.id] || null,
          batchNumber: i.batchNumber,
          expiryDate: i.expiryDate,
        })),
        qualityCheckPassed: qc && confirmed && next !== 'REJECTED',
        rejectionReason: rejection,
        rejectionAction: hasGoods ? action : 'RETURN_TO_SUPPLIER_AT_DOCK',
        rejectionLiability: liability,
        packingNote: note,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được phiếu.');
    } finally {
      setBusy(false);
    }
  };
  const runLocate = async (slot: string, name: string, chirp: boolean) => {
    try {
      setError('');
      setInfo('');
      await locate?.(slot, name, chirp);
      setInfo('Đã gửi lệnh đến kệ mô hình ' + slot + '. Đối chiếu mã ô trước khi lưu.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không điều khiển được kệ.');
    }
  };
  return (
    <section className="rc-flow">
      <div className="rc-header rc-workflow-toolbar">
        <strong>{stageName[status] || status}</strong>
        <span>{rows.length} mặt hàng · {warehouseCode}</span>
      </div>
      <details className="rc-receipt-info">
        <summary>Thông tin tiếp nhận</summary>
        {order.arrivedAt && <p>{new Date(order.arrivedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</p>}
        {order.countedBy && <p>Kiểm đếm · {order.countedBy}</p>}
        {order.checkedBy && <p>QC · {order.checkedBy}</p>}
        {order.notes && <p>{order.notes}</p>}
      </details>
      {inspecting && <p className="rc-caption">Đối chiếu đơn gốc và ghi tình trạng từng lô.</p>}
      {storing && order.transactionType==='KIEM_KE_THUA' && <p>Quản lý kho xác nhận biên bản và ghi tồn phần thừa.</p>}
      {storing && (
        <div className="rc-actions">
          <button type="button" disabled={loading || busy} onClick={suggest}>
            Gợi ý ô trống
          </button>
          <button type="button" disabled={loading || busy} onClick={() => setRefresh((x) => x + 1)}>
            {loading ? 'Đang tải…' : 'Tải lại ô kệ'}
          </button>
        </div>
      )}
      {receiving && <div className="rc-actions">
        <button type="button" onClick={()=>{
          setRows(rows.map(i=>i.receivedQuantity===''?{...i,receivedQuantity:String(i.expectedQuantity)}:i));
          setInfo('Đã điền số lượng.');
        }}>Điền đủ theo phiếu</button>
      </div>}
      {qc && !rejecting && <div className="rc-actions">
        <button type="button" onClick={()=>{
          setRows(rows.map(i=>i.acceptedQuantity==='' && !qualityIssue(i)
            ? {...i,acceptedQuantity:String(Math.min(i.expectedQuantity,+i.receivedQuantity))}:i));
          setConfirmed(false);
          setInfo('Chỉ điền số đạt cho lô đủ điều kiện. Xác nhận lại các dòng có chênh lệch.');
        }}>Điền số đạt</button>
      </div>}
      {receiving && scan && !twin && (
        <button
          type="button"
          onClick={() =>
            scan((code) => {
              const matches = rows.filter((i) => i.sku.toLowerCase() === code.trim().toLowerCase());
              if (matches.length !== 1) {
                setError('Mã không khớp hoặc có nhiều lô. Chọn dòng để kiểm đếm.');
                return;
              }
              const row = matches[0];
              document.getElementById('count-' + row.id)?.focus();
              setInfo('Đã tìm thấy ' + row.sku + '. Nhập số đếm thực tế.');
            })
          }
        >
          Quét SKU
        </button>
      )}
      {rows.map((row, index) => {
        const counted = row.receivedQuantity !== '';
        const accepted = row.acceptedQuantity !== '';
        const good = +row.acceptedQuantity;
        const delta = +row.receivedQuantity - row.expectedQuantity;
        const held = +row.receivedQuantity - good;
        const step = /^(kg|g|l|ml|lít|lit)$/i.test(row.unit || '') ? '0.001' : '1';
        const options = slots.filter(
          (s) => fits(s, row) && !rows.some((i) => i.id !== row.id && i.assignedSlotId === s.code),
        );
        const slot = row.assignedSlotId || '';
        const lamp = demoShelf(warehouseCode, slot);
        return (
          <article key={row.id}>
            <div className="rc-header">
              <strong>
                {index + 1}. {row.productName}
              </strong>
              <span>
                {row.sku} · {zoneName[row.storageType || '']}
              </span>
            </div>
            <div className="rc-meta">
              Cần nhận{' '}
              <b>
                {row.expectedQuantity} {row.unit}
              </b>
              {counted && !receiving && (
                <>
                  {' '}
                  · Thực nhận <b>{row.receivedQuantity}</b>
                </>
              )}
              {accepted && !qc && (
                <>
                  {' '}
                  · Đạt <b>{good}</b>
                </>
              )}
              {counted && delta !== 0 && (
                <em>
                  {delta > 0 ? 'Thừa' : 'Thiếu'} {Math.abs(delta).toLocaleString('vi-VN')}
                </em>
              )}
              {accepted && held > 0 && status !== 'REJECTED' && !rejecting && (
                <em>
                  Tách riêng {held.toLocaleString('vi-VN')} {row.unit}
                </em>
              )}
              {row.unitPrice != null && (
                <>
                  {' '}
                  · {money(Number(row.unitPrice))}/{row.unit}
                </>
              )}
            </div>
            {receiving && (
              <div className="rc-fields">
                <label>
                  Thực nhận ({row.unit})
                  <input
                    id={'count-' + row.id}
                    type="number"
                    min="0"
                    step={step}
                    value={row.receivedQuantity}
                    onChange={(e) => edit(row.id, { receivedQuantity: e.target.value })}
                  />
                </label>
                {+row.receivedQuantity > 0 && (
                  <>
                    <label>
                      Số lô nhà sản xuất
                      <input
                        value={row.batchNumber || ''}
                        onChange={(e) => edit(row.id, { batchNumber: e.target.value })}
                      />
                    </label>
                    <label>
                      Ngày sản xuất (nếu có)
                      <input type="date" max={today} value={row.manufacturedDate}
                        onChange={e => edit(row.id, { manufacturedDate: e.target.value })} />
                    </label>
                    <label>
                      Hạn sử dụng
                      <input
                        type="date"
                        value={row.expiryDate}
                        onChange={(e) => edit(row.id, { expiryDate: e.target.value })}
                      />
                    </label>
                  </>
                )}
              </div>
            )}
            {!receiving && (row.batchNumber || row.expiryDate) && (
              <p>
                Lô {row.batchNumber || '—'} · HSD {row.expiryDate || '—'}
              </p>
            )}
            {inspecting && +row.receivedQuantity > 0 && <>
              <div className="rc-fields">
                <label>Tình trạng khi khách trả *
                  <select value={row.returnCondition} onChange={e=>edit(row.id,{returnCondition:e.target.value})}>
                    <option value="">Chọn kết quả kiểm hàng</option>
                    {Object.entries(returnConditions).map(([key,title])=><option key={key} value={key}>{title}</option>)}
                  </select>
                </label>
                <label>Lý do khách trả hàng *
                  <input value={row.returnReason} onChange={e=>edit(row.id,{returnReason:e.target.value})} placeholder="Ghi lý do thực tế của lô này"/>
                </label>
              </div>
              {row.returnCondition && row.returnCondition !== 'INTACT' && <p role="alert">Cách ly lô này. Số đạt được khóa ở mức 0.</p>}
            </>}
            {!inspecting && row.returnCondition && <p>Kiểm hàng trả · {returnConditions[row.returnCondition]} · {row.returnReason}</p>}
            {receiving && !isReturn && counted && delta < 0 && (
              <label>Phần giao thiếu
                <select value={row.shortageAction} onChange={e => edit(row.id, { shortageAction: e.target.value })}>
                  <option value="">Chọn cách xử lý</option>
                  <option value="AWAIT_REPLACEMENT">Chờ giao bù</option>
                  <option value="CLOSE_SHORT">Chốt theo thực nhận</option>
                </select>
              </label>
            )}
            {!receiving && row.shortageAction && <p>{row.shortageAction === 'CLOSE_SHORT' ? 'Đã chốt thiếu' : 'Chờ giao bù'}</p>}
            {counted && delta > 0 && <p>Giữ riêng phần thừa. Trả tại cửa kho hoặc lập chứng từ bổ sung trước khi nhập.</p>}
            {qc && +row.receivedQuantity > 0 && (
              <>
                <div className="rc-fields">
                  <label>Nhiệt độ (°C) {row.minTemp != null || row.maxTemp != null
                    ? `· ${row.minTemp ?? '…'} đến ${row.maxTemp ?? '…'}` : '· nếu có'}
                    <input type="number" step="0.1" value={row.measuredTemperature}
                      onChange={e => edit(row.id, { measuredTemperature: e.target.value })} />
                  </label>
                  <label>Bao bì và ngoại quan
                    <select value={row.packageCondition} onChange={e => edit(row.id, { packageCondition: e.target.value })}>
                      <option value="">Chưa kiểm tra</option>
                      <option value="PACKED_OK">Phần nhận đạt yêu cầu</option>
                      <option value="NEEDS_PACKING">Cần đóng gói lại</option>
                      <option value="DAMAGED">Hư hỏng / rò rỉ</option>
                    </select>
                  </label>
                </div>
                <p>Hạn còn lại tối thiểu {row.minShelfLifeDays || 1} ngày
                  {row.manufacturedDate && ' · NSX ' + row.manufacturedDate}</p>
                {qualityIssue(row) && <p role="alert" style={{ color: '#b45309' }}>
                  {qualityIssue(row)}. Kiểm tra lại hoặc ghi số đạt bằng 0.
                </p>}
                {(rejecting || (accepted && held > 0)) && <label>Lý do loại hoặc trả thừa của lô
                  <input value={row.qcReason} onChange={e => edit(row.id, { qcReason: e.target.value })} />
                </label>}
              </>
            )}
            {!qc && row.packageCondition && <p>
              {row.measuredTemperature && row.measuredTemperature + ' °C · '}
              {row.packageCondition === 'PACKED_OK' ? 'Bao bì đạt' : 'Bao bì chưa đạt'}
              {row.qcReason && ' · ' + row.qcReason}
            </p>}
            {qc && !rejecting && (
              <label>
                Số đạt để nhập ({row.unit})
                <input
                  type="number"
                  min="0"
                  step={step}
                  max={Math.min(row.expectedQuantity, +row.receivedQuantity)}
                  disabled={isReturn && row.returnCondition !== 'INTACT'}
                  value={row.acceptedQuantity}
                  onChange={(e) => edit(row.id, { acceptedQuantity: e.target.value })}
                />
                {delta > 0 && (
                  <small>
                    Tối đa {row.expectedQuantity} {row.unit} theo chứng từ. Xử lý riêng phần giao thừa.
                  </small>
                )}
              </label>
            )}
            {receiving ? (counted && delta !== 0 && (
              <label>
                Lý do chênh lệch
                <input
                  value={row.varianceReason || ''}
                  onChange={(e) => edit(row.id, { varianceReason: e.target.value })}
                />
              </label>
            )) : (
              row.varianceReason && <p>{row.varianceReason}</p>
            )}
            {storing && good > 0 ? (
              <>
                <label>
                  Ô kệ thực tế
                  <select
                    disabled={loading}
                    value={slot}
                    onChange={(e) => edit(row.id, { assignedSlotId: e.target.value })}
                  >
                    <option value="">Chọn ô trống</option>
                    {slot && !options.some((s) => s.code === slot) && (
                      <option value={slot} disabled>
                        {slot} · cần kiểm tra
                      </option>
                    )}
                    {options.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.code} · {zoneName[s.zone]} · {s.availableKg} kg
                      </option>
                    ))}
                  </select>
                </label>
                {!loading &&
                  (options.length ? (
                    <SlotMap
                      options={options}
                      selected={slot}
                      choose={(code) => edit(row.id, { assignedSlotId: code })}
                    />
                  ) : (
                    <p>Chưa có ô trống đúng vùng và đủ sức chứa. Kiểm tra sức chứa hoặc tải lại ô kệ.</p>
                  ))}
                <div className="rc-actions">
                  {twin && slot && <a target="_blank" rel="noopener noreferrer"
                    href={'/inventory?tab=3d&slot='+encodeURIComponent(slot)+'&warehouseCode='+encodeURIComponent(warehouseCode || '')}>Xem ô trên Digital Twin</a>}
                  {scan && slot && (
                    <button
                      type="button"
                      onClick={() =>
                        scan((code) => {
                          const match = code.trim().toUpperCase() === slot.toUpperCase();
                          setVerified((prev) => ({ ...prev, [row.id]: match ? code.trim() : '' }));
                          setConfirmed(false);
                          setError(match ? '' : 'Sai vị trí. Ô cần xác nhận là ' + slot);
                        })
                      }
                    >
                      {verified[row.id] ? 'Đã khớp mã kệ' : 'Quét đối chiếu ô'}
                    </button>
                  )}
                  {locate && lamp && (
                    <>
                      <button type="button" onClick={() => runLocate(lamp, row.productName, false)}>
                        Đèn mô hình {lamp}
                      </button>
                      <button type="button" onClick={() => runLocate(lamp, row.productName, true)}>
                        Báo còi {lamp}
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : (
              slot && (
                <p>
                  Vị trí {slot} {row.lotCode && ' · ' + row.lotCode}
                </p>
              )
            )}
          </article>
        );
      })}
      <div className="rc-summary">
        Giá trị chứng từ <b>{money(Number(order.totalAmount ?? 0))}</b>
        {order.acceptedAmount != null && (
          <>
            {' '}
            · Giá trị đạt <b>{money(Number(order.acceptedAmount))}</b>
          </>
        )}
      </div>
      {qc && (
        <>
          <div className="rc-fields">
            <label>
              Ghi chú QC
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
          {(rejecting || partial) && (
            <div className="rc-fields">
              <label>
                {rejecting ? 'Lý do từ chối toàn phiếu' : 'Lý do loại một phần hàng'}
                <input
                  value={rejection}
                  onChange={(e) => {
                    setRejection(e.target.value);
                    setConfirmed(false);
                  }}
                />
              </label>
              {hasGoods && (
                <label>
                  Xử lý phần không đạt
                  <select
                    value={action}
                    onChange={(e) => {
                      setAction(e.target.value);
                      setConfirmed(false);
                    }}
                  >
                    <option value="RETURN_TO_SUPPLIER_AT_DOCK">Trả tại cửa kho</option>
                    <option value="QUARANTINE_FOR_RTV">Cách ly để trả NCC</option>
                    <option disabled={rows.some(i => +i.receivedQuantity > i.expectedQuantity)} value="DISPOSAL">Cách ly để tiêu hủy</option>
                  </select>
                </label>
              )}
              <label>
                Trách nhiệm
                <select value={liability} onChange={(e) => setLiability(e.target.value)}>
                  <option value="SUPPLIER">Nhà cung cấp</option>
                  <option value="WAREHOUSE">Kho</option>
                  <option value="DRIVER">Vận chuyển</option>
                  <option value="CUSTOMER">Khách hàng</option>
                </select>
              </label>
            </div>
          )}
        </>
      )}
      {(qc || storing) && (
        <label className="rc-check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          {storing
            ? 'Đã quét QR từng ô và cất đúng lô. Quét đủ mới được ghi tồn.'
            : rejecting
              ? 'Xác nhận từ chối cả phiếu'
              : 'Đã kiểm tra bao bì, hạn dùng, điều kiện bảo quản và số đạt từng lô'}
        </label>
      )}
      {['QUARANTINED','REJECTION_PENDING','REJECTED','COMPLETED'].includes(status) &&
        ['DISPOSAL','QUARANTINE_FOR_RTV'].includes(order.rejectionAction || '') && <div>
          <strong>Hàng cách ly · Không tính vào tồn bán được</strong>
          {rows.filter(r=>+r.receivedQuantity > +r.acceptedQuantity).map(r=>
            <p key={r.id}>{r.sku} · {r.batchNumber || 'Chưa rõ lô'} · {+(+r.receivedQuantity - +r.acceptedQuantity).toFixed(3)} {r.unit} · {r.qcReason}</p>)}
          {order.disposalApprovedBy && <p>Người duyệt tiêu hủy · {order.disposalApprovedBy}</p>}
          {status==='QUARANTINED' && (['ADMIN','WAREHOUSE_MANAGER'].includes(role || '') ? <>
            <label>Căn cứ quyết định<input value={decision} onChange={e=>setDecision(e.target.value)}/></label>
            <div className="rc-actions">
              <button disabled={busy||!decision.trim()} onClick={()=>submit('RETURN_INSTEAD')}>Chuyển trả NCC</button>
              <button disabled={busy||!decision.trim()} onClick={()=>submit('APPROVE_DISPOSAL')}>Duyệt lập phiếu tiêu hủy</button>
            </div>
          </> : <p>Chờ quản lý kho duyệt hướng xử lý.</p>)}
        </div>}
      {status === 'POSTING' && <p>Đang chờ kết quả ghi tồn. Có thể thử lại ngay trên phiếu này.</p>}
      {status === 'REJECTION_PENDING' && (
        <p>
          {order.receivedDate ? 'Đã ghi tồn phần đạt. ' : ''}Chỉ thử lại việc tạo phiếu trả hoặc hủy cho phần
          cách ly.
        </p>
      )}
      {order.rejectionReason && (
        <p>
          Hàng không đạt · {order.rejectionReason} ·{' '}
          {!hasGoods
            ? 'Không nhận hàng'
            : order.rejectionAction === 'DISPOSAL'
              ? 'Chờ tiêu hủy'
              : order.rejectionAction === 'QUARANTINE_FOR_RTV'
                ? 'Cách ly trả NCC'
                : 'Trả tại cửa kho'}{' '}
          {order.disposalOrderCode && ' · ' + order.disposalOrderCode}
        </p>
      )}
      {info && <p role="status">{info}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="rc-actions">
        {status === 'PENDING' && (
          <button className="rc-primary" disabled={busy} onClick={() => submit('RECEIVING')}>
            Nhận hàng và kiểm đếm
          </button>
        )}
        {status === 'REJECTION_PENDING' && (
          <button className="rc-primary" disabled={busy} onClick={() => submit('REJECTED')}>
            Thử lại tạo phiếu trả/hủy
          </button>
        )}
        {receiving && (
          <button className="rc-primary" disabled={busy} onClick={() => submit(isReturn ? 'RETURN_INSPECTION' : 'QUALITY_CHECK')}>
            {isReturn ? 'Tiếp tục kiểm hàng trả' : 'Tiếp tục QC'}
          </button>
        )}
        {inspecting && <button className="rc-primary"
          disabled={busy || rows.some(i=>+i.receivedQuantity>0 && (!i.returnCondition || !i.returnReason.trim()))}
          onClick={()=>submit('QUALITY_CHECK')}>Tiếp tục QC</button>}
        {(inspecting || qc || storing) && (
          <button disabled={busy} onClick={() => submit('RECEIVING')}>
            Kiểm đếm lại
          </button>
        )}
        {qc && (
          <>
            <button
              disabled={busy}
              onClick={() => {
                setRejecting(!rejecting);
                setConfirmed(false);
              }}
            >
              {rejecting ? 'Quay lại QC' : 'Từ chối cả phiếu'}
            </button>
            {!rejecting && confirmed && (invalidQC || !rows.some(i => +i.acceptedQuantity > 0)) &&
              <p role="alert">Kiểm tra số đạt, điều kiện từng lô và lý do tách riêng. Nếu không có hàng đạt, chọn từ chối cả phiếu.</p>}
            <button
              disabled={busy || !confirmed || (rejecting ? !rejection.trim() :
                invalidQC || !rows.some(i => +i.acceptedQuantity > 0))}
              className="rc-primary"
              onClick={() => submit(rejecting ? 'REJECTED' : crossDock ? 'COMPLETED' : 'STORING')}
            >
              {rejecting ? 'Ghi nhận từ chối' : crossDock ? 'Chuyển bàn đóng gói' : 'Lưu QC và chọn ô kệ'}
            </button>
          </>
        )}
        {storing && (
          <button disabled={busy || loading} onClick={() => submit('STORING')}>
            Lưu vị trí
          </button>
        )}
        {(storing || status === 'POSTING') && (
          <button
            className="rc-primary"
            disabled={
              busy ||
              (order.transactionType==='KIEM_KE_THUA' && !['WAREHOUSE_MANAGER','ADMIN'].includes(role || '')) ||
              (storing &&
                (!confirmed ||
                  loading ||
                  rows.some(
                    (i) =>
                      Number(i.acceptedQuantity) > 0 &&
                      (!verified[i.id] || verified[i.id].toUpperCase() !== i.assignedSlotId?.toUpperCase() ||
                        !slots.some((s) => s.code === i.assignedSlotId && fits(s, i))),
                  )))
            }
            onClick={() => submit('COMPLETED')}
          >
            {busy ? 'Đang ghi…' : storing ? 'Hoàn tất và ghi tồn' : 'Thử lại ghi tồn'}
          </button>
        )}
      </div>
    </section>
  );
}
