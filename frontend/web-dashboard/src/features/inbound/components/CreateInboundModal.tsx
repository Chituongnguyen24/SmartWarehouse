import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/features/auth';
import { getApiHost } from '@/shared/utils/apiConfig';
import { blankLine, checkLine, downloadTemplate, normalize, readReceiptFile } from './receiptImport';
import type { CatalogProduct, DraftLine } from './receiptImport';
import '../../../../../shared-inbound/receipt.css';
import './createReceipt.css';

export interface InboundItemInput {
  sku: string;
  productName: string;
  quantity: number;
  expectedPrice?: number;
  storageType?: string;
  warehouseCode?: string;
}
export interface CreateInboundModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (order: any) => void;
  token?: string | null;
  user?: any;
  defaultWarehouse?: string;
  initialData?: { supplierName?: string; items?: InboundItemInput[]; notes?: string; reason?: string };
}
interface Supplier {
  id: string;
  name: string;
  code?: string;
  taxCode?: string;
  status: string;
}
interface Warehouse {
  code: string;
  name: string;
  isActive: boolean;
}
const types = {
  NHAP_MUA_NCC: 'Mua hàng từ nhà cung cấp',
  HANG_TRA_LAI: 'Khách trả hàng',
  DIEU_CHUYEN: 'Nhận điều chuyển vào kho',
  KIEM_KE_THUA: 'Điều chỉnh thừa sau kiểm kê',
};
const refs = {
  NHAP_MUA_NCC: 'Số hóa đơn',
  HANG_TRA_LAI: 'Mã đơn gốc',
  DIEU_CHUYEN: 'Số phiếu xuất nguồn',
  KIEM_KE_THUA: 'Số biên bản kiểm kê',
};
const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const vnd = (n: number) => n.toLocaleString('vi-VN') + ' ₫';

async function load(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error('Không tải được danh mục kho, nhà cung cấp hoặc hàng hóa.');
  return response.json();
}

export function CreateInboundModal(props: CreateInboundModalProps) {
  return props.isOpen ? <NewReceipt {...props} /> : null;
}

function NewReceipt({
  onClose,
  onSuccess,
  initialData,
  defaultWarehouse,
  user,
  token,
}: CreateInboundModalProps) {
  const auth = useAuth();
  const operator = user ?? auth.user;
  const lockedWarehouse =
    ['WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF'].includes(operator?.role) && operator?.warehouseCode;
  const [orderCode] = useState(
    () =>
      'INB-' +
      today().replace(/-/g, '') +
      '-' +
      Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase(),
  );
  const [warehouse, setWarehouse] = useState(
    lockedWarehouse || initialData?.items?.[0]?.warehouseCode || defaultWarehouse || '',
  );
  const [kind, setKind] = useState<keyof typeof types>('NHAP_MUA_NCC');
  const [supplierId, setSupplierId] = useState('');
  const [partner, setPartner] = useState('');
  const [reference, setReference] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [expectedDate, setExpectedDate] = useState(today());
  const [deliverer, setDeliverer] = useState('');
  const [notes, setNotes] = useState([initialData?.reason, initialData?.notes].filter(Boolean).join(' · '));
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [onlyPrevious, setOnlyPrevious] = useState(false);
  const [rows, setRows] = useState<DraftLine[]>(() =>
    initialData?.items?.length
      ? initialData.items.map((i) => ({
          ...blankLine(),
          sku: i.sku,
          quantity: String(i.quantity),
        }))
      : [blankLine()],
  );
  const [query, setQuery] = useState('');
  const [manual, setManual] = useState(true);
  const [file, setFile] = useState('');
  const [loading, setLoading] = useState(true);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const submitting = useRef(false);
  const purchase = kind === 'NHAP_MUA_NCC';
  const transfer = kind === 'DIEU_CHUYEN';
  const supplier = suppliers.find((s) => s.id === supplierId);
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const previous = (p: CatalogProduct) => history.includes(p.id) || history.includes(p.sku);
  const outside = purchase && rows.some((r) => r.sku && bySku.has(r.sku) && !previous(bySku.get(r.sku)!));
  const visible = products
    .filter(
      (p) => (!onlyPrevious || previous(p)) && normalize(p.name + ' ' + p.sku).includes(normalize(query)),
    )
    .sort((a, b) => Number(previous(b)) - Number(previous(a)));
  const total = rows.reduce((s, r) => s + Math.round(Number(r.quantity) * Number(r.price)), 0);
  const changeRows = (r: DraftLine[]) => {
    setRows(r);
    setConfirmed(false);
    setError('');
  };
  const edit = (index: number, patch: Partial<DraftLine>) =>
    changeRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  useEffect(() => {
    const a = new AbortController();
    const catalog = async () => {
      const all: CatalogProduct[] = [];
      let page = 1;
      while (true) {
        const data = await load(getApiHost(3010) + '/products?limit=250&page=' + page, a.signal);
        all.push(...(Array.isArray(data) ? data : data.items || data.products || []));
        if (page >= (data.totalPages || 1)) break;
        page++;
      }
      return all;
    };
    Promise.all([
      catalog(),
      load(getApiHost(3011) + '/inventory/suppliers?status=ACTIVE', a.signal),
      load(getApiHost(3005) + '/warehouses', a.signal),
    ])
      .then(([items, sup, wh]) => {
        setProducts(items);
        setSuppliers(sup);
        setWarehouses(wh.filter((w: Warehouse) => w.isActive !== false));
        const match = sup.find(
          (s: Supplier) => initialData?.supplierName && s.name === initialData.supplierName,
        );
        if (match) setSupplierId(match.id);
      })
      .catch((e) => {
        if (!a.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!a.signal.aborted) setLoading(false);
      });
    return () => a.abort();
  }, [initialData?.supplierName]);

  useEffect(() => {
    setHistory([]);
    setConfirmed(false);
    setOnlyPrevious(false);
    if (!purchase || !supplierId) return;
    const a = new AbortController();
    load(getApiHost(3011) + '/inventory/suppliers/' + encodeURIComponent(supplierId), a.signal)
      .then((data) => {
        if (!a.signal.aborted) {
          setHistory(data.productIds || []);
          setOnlyPrevious(
            data.productIds?.some((key: string) => products.some((p) => p.id === key || p.sku === key)) ||
              false,
          );
        }
      })
      .catch(() => {
        if (!a.signal.aborted) setHistory([]);
      });
    return () => a.abort();
  }, [supplierId, purchase, products]);

  const importFile = async (f?: File) => {
    if (!f) return;
    setReading(true);
    setFile('');
    changeRows([]);
    try {
      const parsed = await readReceiptFile(f, products, purchase);
      setFile(f.name);
      changeRows(parsed);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đọc được tệp.');
    } finally {
      setReading(false);
    }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting.current || reading) return;
    setError('');
    if (!rows.length || (!manual && !file)) {
      setError('Cần ít nhất một dòng hàng hợp lệ.');
      return;
    }
    if (
      !warehouses.some((w) => w.code === warehouse) ||
      (purchase && !supplier) ||
      (transfer && supplierId === warehouse)
    ) {
      setError('Kiểm tra kho nhận và đơn vị giao.');
      return;
    }
    for (const [index, row] of rows.entries()) {
      const problem = checkLine(row, bySku.get(row.sku), purchase);
      if (problem) {
        setError(`Dòng ${index + 1} · ${problem}`);
        return;
      }
    }
    submitting.current = true;
    setSaving(true);
    try {
      const payload = {
        orderCode,
        warehouseCode: warehouse,
        transactionType: kind,
        supplierId,
        supplierName: purchase
          ? supplier!.name
          : transfer
            ? warehouses.find((w) => w.code === supplierId)?.name
            : partner.trim(),
        delivererName: deliverer.trim(),
        invoiceNumber: reference.trim(),
        invoiceDate: purchase ? invoiceDate : undefined,
        expectedDate,
        notes: notes.trim(),
        deliveryNote: purchase ? deliveryNote.trim() : undefined,
        items: rows.map((i) => ({
          sku: i.sku,
          unit: bySku.get(i.sku)!.unit,
          expectedQuantity: Number(i.quantity),
          unitPrice: Number(i.price),
          batchNumber: i.batchNumber.trim(),
          expiryDate: i.expiryDate || null,
        })),
      };
      const res = await fetch(getApiHost(3006) + '/inbound-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token ?? auth.token) },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id)
        throw Error(data?.message || 'Chưa xác nhận tạo phiếu. Thử lại với cùng mã phiếu.');
      onSuccess(data);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được phiếu.');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="rc-backdrop">
      <form
        className="rc-create"
        role="dialog"
        aria-modal="true"
        aria-label="Tạo yêu cầu nhập kho"
        onSubmit={submit}
      >
        <header>
          <div>
            <h2>Tạo yêu cầu nhập kho</h2>
            <span>{orderCode} · Mẫu 01-VT</span>
          </div>
          <button type="button" aria-label="Đóng" disabled={saving} onClick={onClose}>
            ×
          </button>
        </header>
        <main>
          <section>
            <div className="rc-header">
              <h3>1. Chứng từ và nguồn hàng</h3>
              <span>Người lập · {operator?.name || operator?.email}</span>
            </div>
            <div className="rc-grid">
              <label>
                Hình thức nhập
                <select
                  disabled={reading}
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value as keyof typeof types);
                    setSupplierId('');
                    setPartner('');
                    setDeliverer('');
                    setReference('');
                    setInvoiceDate('');
                    setDeliveryNote('');
                    setNotes('');
                    setConfirmed(false);
                    setError('');
                  }}
                >
                  {Object.entries(types).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Kho nhận *
                <select
                  required
                  value={warehouse}
                  disabled={!!lockedWarehouse}
                  onChange={(e) => {
                    setWarehouse(e.target.value);
                    if (transfer) setSupplierId('');
                  }}
                >
                  <option value="">Chọn kho</option>
                  {warehouses.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </label>
              {purchase ? (
                <label>
                  Nhà cung cấp *
                  <select
                    required
                    value={supplierId}
                    onChange={(e) => {
                      setSupplierId(e.target.value);
                      setDeliverer('');
                      setReference('');
                      setInvoiceDate('');
                      setDeliveryNote('');
                    }}
                  >
                    <option value="">Chọn nhà cung cấp</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <small>{supplier?.taxCode && 'MST ' + supplier.taxCode}</small>
                </label>
              ) : transfer ? (
                <label>
                  Kho nguồn *
                  <select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">Chọn kho nguồn</option>
                    {warehouses
                      .filter((w) => w.code !== warehouse)
                      .map((w) => (
                        <option key={w.code} value={w.code}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                  </select>
                </label>
              ) : (
                <label>
                  {kind === 'HANG_TRA_LAI' ? 'Khách trả hàng' : 'Bộ phận kiểm kê'} *
                  <input required value={partner} onChange={(e) => setPartner(e.target.value)} />
                </label>
              )}
              <label>
                {refs[kind]} *
                <input required value={reference} onChange={(e) => setReference(e.target.value)} />
              </label>
              {purchase && (
                <label>
                  Ngày hóa đơn *
                  <input
                    type="date"
                    required
                    max={today()}
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                  />
                </label>
              )}
              {purchase && (
                <label>
                  Số phiếu giao hàng
                  <input
                    placeholder="Khi giao nhiều đợt"
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                  />
                </label>
              )}
              <label>
                Ngày dự kiến nhận *
                <input
                  type="date"
                  required
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                />
              </label>
              <label>
                Người giao {purchase ? '*' : ''}
                <input required={purchase} value={deliverer} onChange={(e) => setDeliverer(e.target.value)} />
              </label>
              <label className="rc-wide">
                Ghi chú và lý do nhập
                <input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </div>
          </section>
          <section>
            <div className="rc-header">
              <h3>2. Hàng theo chứng từ</h3>
              <div className="rc-actions">
                <button
                  type="button"
                  disabled={reading}
                  aria-pressed={manual}
                  onClick={() => {
                    if (!manual) {
                      setManual(true);
                      setFile('');
                      changeRows(rows.length ? rows : [blankLine()]);
                    }
                  }}
                >
                  Nhập tay
                </button>
                <button
                  type="button"
                  disabled={reading}
                  aria-pressed={!manual}
                  onClick={() => {
                    if (manual) {
                      setManual(false);
                      setFile('');
                      setError('');
                    }
                  }}
                >
                  Excel / CSV
                </button>
              </div>
            </div>
            {loading ? (
              <p>Đang tải danh mục…</p>
            ) : manual ? (
              <>
                <div className="rc-header">
                  <input
                    aria-label="Tìm sản phẩm"
                    type="search"
                    placeholder="Tìm theo tên hoặc SKU"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {purchase && history.length > 0 && (
                    <button type="button" onClick={() => setOnlyPrevious(!onlyPrevious)}>
                      {onlyPrevious ? 'Xem cả danh mục' : 'Chỉ hàng từng nhập từ NCC'}
                    </button>
                  )}
                  <button type="button" onClick={() => changeRows([...rows, blankLine()])}>
                    + Thêm dòng
                  </button>
                </div>
                <p>Chọn đúng SKU. Nếu cùng SKU thuộc hai lô sản xuất khác nhau, hãy tách thành hai dòng.</p>
              </>
            ) : (
              <>
                <div className="rc-header">
                  <button
                    type="button"
                    onClick={() => downloadTemplate().catch(() => setError('Không tạo được tệp mẫu.'))}
                  >
                    Tải mẫu Excel
                  </button>
                  <input
                    type="file"
                    accept=".csv,.xlsx"
                    disabled={reading}
                    onChange={(e) => {
                      void importFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>
                <p>
                  {reading
                    ? 'Đang kiểm tra tệp…'
                    : file ||
                      'Chọn tệp để thay danh sách. Cột SKU, SoLuong, DonGia, SoLo và HanSuDung (YYYY-MM-DD). Không có dữ liệu hợp lệ thì không thể gửi.'}
                </p>
              </>
            )}
            {(manual || !!file) && (
              <div className="rc-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Mặt hàng · SKU</th>
                      <th>ĐVT</th>
                      <th>SL chứng từ *</th>
                      <th>Đơn giá (₫) {purchase ? '*' : ''}</th>
                      <th>Lô nhà sản xuất</th>
                      <th>Hạn dùng</th>
                      <th>Thành tiền</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, index) => {
                      const p = bySku.get(r.sku);
                      const options = p && !visible.includes(p) ? [p, ...visible] : visible;
                      return (
                        <tr key={index}>
                          <td>
                            <select
                              aria-label={'Sản phẩm dòng ' + (index + 1)}
                              value={r.sku}
                              required
                              onChange={(e) => edit(index, { ...blankLine(), sku: e.target.value })}
                            >
                              <option value="">Chọn sản phẩm</option>
                              {options.map((prod) => (
                                <option key={prod.sku} value={prod.sku}>
                                  {prod.name} · {prod.sku}
                                </option>
                              ))}
                            </select>
                            <small>{r.sku || '—'}</small>
                          </td>
                          <td>{p?.unit || '—'}</td>
                          <td>
                            <input
                              aria-label="Số lượng"
                              type="number"
                              required
                              min="0.001"
                              step="any"
                              value={r.quantity}
                              onChange={(e) => edit(index, { quantity: e.target.value })}
                            />
                          </td>
                          <td>
                            <input
                              aria-label="Đơn giá"
                              type="number"
                              required={purchase}
                              min={purchase ? 1 : 0}
                              step="1"
                              value={r.price}
                              onChange={(e) => edit(index, { price: e.target.value })}
                            />
                          </td>
                          <td>
                            <input
                              aria-label="Số lô"
                              value={r.batchNumber}
                              onChange={(e) => edit(index, { batchNumber: e.target.value })}
                            />
                          </td>
                          <td>
                            <input
                              aria-label="Hạn dùng"
                              type="date"
                              value={r.expiryDate}
                              onChange={(e) => edit(index, { expiryDate: e.target.value })}
                            />
                          </td>
                          <td>{r.quantity && r.price ? vnd(Math.round(+r.quantity * +r.price)) : '—'}</td>
                          <td>
                            <button
                              type="button"
                              aria-label={'Bỏ dòng ' + (index + 1)}
                              onClick={() => changeRows(rows.filter((_, idx) => idx !== index))}
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {purchase && supplierId && outside && (manual || !!file) && (
              <label className="rc-consent">
                <input
                  type="checkbox"
                  required
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Tôi đã đối chiếu các SKU chưa có lịch sử với nhà cung cấp này trên chứng từ.
              </label>
            )}
            <p>
              Thực nhận, kết quả QC và vị trí sẽ được xác nhận khi hàng đến. Lập yêu cầu chưa làm tăng tồn.
            </p>
          </section>
        </main>
        <footer>
          {error && <p role="alert">{error}</p>}
          <div className="rc-header">
            <div>
              {manual || file ? rows.length : 0} dòng hàng · Giá trị chứng từ{' '}
              <strong>{vnd(manual || file ? total : 0)}</strong>
            </div>
            <div className="rc-actions">
              <button type="button" onClick={onClose} disabled={saving}>
                Hủy
              </button>
              <button
                className="rc-primary"
                type="submit"
                disabled={saving || loading || reading || !rows.length || (!manual && !file)}
              >
                {saving ? 'Đang tạo…' : 'Tạo yêu cầu nhập'}
              </button>
            </div>
          </div>
        </footer>
      </form>
    </div>
  );
}
