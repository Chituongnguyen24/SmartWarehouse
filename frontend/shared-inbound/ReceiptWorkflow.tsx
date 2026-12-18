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
  batchNumber?: string;
  lotCode?: string;
  assignedSlotId?: string;
  expiryDate?: string;
  varianceReason?: string;
  status: string;
};
type Receipt = {
  id: string;
  orderCode: string;
  status: string;
  revision?: number;
  warehouseCode?: string;
  supplierName: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  expectedDate?: string;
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
  order: Receipt;
  inventoryUrl: string;
  save: (body: Record<string, unknown>) => Promise<void>;
  scan?: (onResult: (code: string) => void) => void;
  locate?: (code: string, name: string, chirp: boolean) => Promise<unknown>;
};

const money = (n: number) => n.toLocaleString('vi-VN') + ' ₫';
const zoneName: Record<string, string> = { COLD: 'Mát', FROZEN: 'Đông lạnh', DRY: 'Khô' };
const stageName: Record<string, string> = {
  PENDING: 'Chờ nhận hàng',
  RECEIVING: 'Kiểm đếm thực tế',
  QUALITY_CHECK: 'Kiểm định theo lô',
  STORING: 'Xác nhận vị trí',
  POSTING: 'Chờ xác nhận ghi sổ',
  REJECTED: 'Đã từ chối',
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
export function ReceiptWorkflow(props: Props) {
  return <Steps key={props.order.id + '-' + props.order.revision} {...props} />;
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

function Steps({ order, save, inventoryUrl, scan, locate }: Props) {
  const { status, warehouseCode } = order;
  const receiving = status === 'RECEIVING';
  const qc = status === 'QUALITY_CHECK';
  const storing = status === 'STORING';
  const crossDock = order.orderCode.startsWith('TRF-IMP-');
  const [rows, setRows] = useState(() =>
    order.items.map((i) => ({
      ...i,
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
    order.transactionType === 'HANG_TRA_LAI' ? 'DISPOSAL' : 'RETURN_TO_SUPPLIER_AT_DOCK',
  );
  const [liability, setLiability] = useState('SUPPLIER');
  const [temperature, setTemperature] = useState(String(order.measuredTemperature ?? ''));
  const [note, setNote] = useState(order.packingNote || '');
  const [condition, setCondition] = useState(order.packageCondition || 'PACKED_OK');
  const [refresh, setRefresh] = useState(0);
  const [rejecting, setRejecting] = useState(false);
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const hasGoods = rows.some((i) => Number(i.receivedQuantity) > 0);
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
        revision: order.revision ?? 0,
        items: rows.map((i) => ({
          id: i.id,
          receivedQuantity: i.receivedQuantity,
          acceptedQuantity: i.acceptedQuantity,
          varianceReason: i.varianceReason,
          assignedSlotId: i.assignedSlotId,
          batchNumber: i.batchNumber,
          expiryDate: i.expiryDate,
        })),
        qualityCheckPassed: qc && confirmed && next !== 'REJECTED',
        measuredTemperature: temperature,
        rejectionReason: rejection,
        rejectionAction: hasGoods ? action : 'RETURN_TO_SUPPLIER_AT_DOCK',
        rejectionLiability: liability,
        packageCondition: condition,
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
      <div className="rc-header">
        <div>
          <strong>
            {stageName[status] || status} · {warehouseCode}
          </strong>
          <p>
            {order.supplierName} · {order.invoiceNumber || 'Chưa có chứng từ'}{' '}
            {order.invoiceDate && ' · ' + order.invoiceDate}
          </p>
          {order.deliveryNote && <p>Phiếu giao hàng {order.deliveryNote}</p>}
          {order.countedBy && (
            <p>
              Kiểm đếm · {order.countedBy} {order.checkedBy && ' · Kiểm định · ' + order.checkedBy}
            </p>
          )}
          {order.notes && <p>{order.notes}</p>}
        </div>
        <span>
          {rows.length} dòng · {quantities(order.items, 'expectedQuantity')}
        </span>
      </div>
      {receiving && (
        <p>
          Đếm hàng thực tế theo từng lô. Nhập 0 nếu không nhận được hàng. Có thể từ chối lô thiếu hạn dùng ở
          bước kiểm định.
        </p>
      )}
      {qc && <p>Điền số đạt sau kiểm tra và chọn cách xử lý phần không đạt. Chỉ số đạt mới được ghi tồn.</p>}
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
      {receiving && scan && (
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
              Theo chứng từ{' '}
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
                  Không đạt {held.toLocaleString('vi-VN')} {row.unit}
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
                {!crossDock && (
                  <>
                    <label>
                      Số lô nhà sản xuất
                      <input
                        value={row.batchNumber || ''}
                        onChange={(e) => edit(row.id, { batchNumber: e.target.value })}
                      />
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
            {qc && !rejecting && (
              <label>
                Số đạt để nhập ({row.unit})
                <input
                  type="number"
                  min="0"
                  step={step}
                  max={Math.min(row.expectedQuantity, +row.receivedQuantity)}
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
            {receiving ? (
              <label>
                Lý do chênh lệch kiểm đếm
                <input
                  value={row.varianceReason || ''}
                  onChange={(e) => edit(row.id, { varianceReason: e.target.value })}
                />
              </label>
            ) : (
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
                  {scan && slot && (
                    <button
                      type="button"
                      onClick={() =>
                        scan((code) => {
                          const match = code.trim().toUpperCase() === slot.toUpperCase();
                          setVerified((prev) => ({ ...prev, [row.id]: match }));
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
              Nhiệt độ đo được (°C)
              <input
                type="number"
                step="0.1"
                value={temperature}
                onChange={(e) => setTemperature(e.target.value)}
              />
            </label>
            <label>
              Tình trạng đóng gói
              <select value={condition} onChange={(e) => setCondition(e.target.value)}>
                <option value="PACKED_OK">Nguyên vẹn</option>
                <option value="NEEDS_PACKING">Cần đóng gói lại</option>
              </select>
            </label>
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
                    <option value="DISPOSAL">Cách ly để tiêu hủy</option>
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
            ? 'Đã đối chiếu lô và cất đúng vị trí'
            : rejecting
              ? 'Xác nhận từ chối cả phiếu'
              : 'Đã kiểm tra bao bì, hạn dùng, điều kiện bảo quản và số đạt từng lô'}
        </label>
      )}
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
            Bắt đầu nhận hàng
          </button>
        )}
        {status === 'REJECTION_PENDING' && (
          <button className="rc-primary" disabled={busy} onClick={() => submit('REJECTED')}>
            Thử lại tạo phiếu trả/hủy
          </button>
        )}
        {receiving && (
          <button className="rc-primary" disabled={busy} onClick={() => submit('QUALITY_CHECK')}>
            Lưu kiểm đếm và chuyển QC
          </button>
        )}
        {(qc || storing) && (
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
            <button
              disabled={busy || !confirmed}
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
              (storing &&
                (!confirmed ||
                  loading ||
                  rows.some(
                    (i) =>
                      Number(i.acceptedQuantity) > 0 &&
                      (verified[i.id] === false ||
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
