import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ClipboardCheck, FileSpreadsheet, ListPlus, PackagePlus, PencilLine, Plus, RotateCcw, Search, Store, Trash2, UserRound, X } from 'lucide-react';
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
  initialKind?: keyof typeof types;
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
const modes = [
  {key:'NHAP_MUA_NCC', title:'Nhập mua từ NCC', icon:Store},
  {key:'HANG_TRA_LAI', title:'Khách trả hàng', icon:RotateCcw},
  {key:'DIEU_CHUYEN', title:'Điều chuyển', icon:ArrowLeftRight},
  {key:'KIEM_KE_THUA', title:'Kiểm kê thừa', icon:ClipboardCheck},
] as const;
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
  initialKind,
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
  const [purchaseOnly, setPurchaseOnly] = useState(false);
  const [kind, setKind] = useState<keyof typeof types>(initialKind || 'NHAP_MUA_NCC');
  const [supplierId, setSupplierId] = useState('');
  const [partner, setPartner] = useState(initialKind === 'KIEM_KE_THUA' ? 'Tổ kiểm kê' : '');
  const [reference, setReference] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [deliveryNote, setDeliveryNote] = useState('');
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
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [showSuggest, setShowSuggest] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      if (query.trim()) setShowSuggest(true);
    }, 180);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(ev.target as Node)) {
        setShowSuggest(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);
  const [manual, setManual] = useState(true);
  const [file, setFile] = useState('');
  const [loading, setLoading] = useState(true);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    partner?: string;
    reference?: string;
    invoiceDate?: string;
    deliveryNote?: string;
    deliverer?: string;
    notes?: string;
  }>({});

  const validatePartner = (v: string) => {
    const t = v.trim();
    if (!t) return 'Vui lòng nhập tên đối tác / bộ phận.';
    if (t.length < 2 || !/^[\p{L}0-9\s.'-]{2,100}$/u.test(t) || !/\p{L}/u.test(t))
      return 'Từ 2–100 ký tự, phải có chữ cái và không chứa ký tự đặc biệt.';
    return '';
  };

  const validateNotes = (v: string) => {
    const t = v.trim();
    if (!t) return '';
    if (t.length > 300) return 'Ghi chú tối đa 300 ký tự.';
    if (!/[\p{L}0-9]/u.test(t)) return 'Ghi chú không hợp lệ.';
    return '';
  };

  const validateReference = (v: string) => {
    const t = v.trim();
    if (!t) return '';
    if (!/^[A-Za-z0-9][A-Za-z0-9\-_/.]{1,48}[A-Za-z0-9]$/.test(t) || (t.match(/\d/g) || []).length < 3)
      return 'Số chứng từ từ 3–50 ký tự, phải có ít nhất 3 chữ số (VD: HD-2026-00123 hoặc 0000123).';
    return '';
  };

  const validateInvoiceDate = (v: string) => {
    if (!v) return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '2020-01-01' || v > today())
      return 'Ngày chứng từ phải từ 2020 đến hôm nay.';
    return '';
  };

  const validateDeliveryNote = (v: string) => {
    const t = v.trim();
    if (!t) return '';
    if (!/^[A-Za-z0-9][A-Za-z0-9\-_/.]{1,28}[A-Za-z0-9]$/.test(t) || (t.match(/\d/g) || []).length < 2)
      return 'Số phiếu giao hàng từ 3–30 ký tự, có ít nhất 2 chữ số (VD: GH-01 hoặc PGH-2026-01).';
    return '';
  };

  const validateDeliverer = (v: string) => {
    const t = v.trim();
    if (!t) return '';
    if (!/^[\p{L}\s.'-]{2,80}$/u.test(t))
      return 'Tên người giao từ 2 ký tự, không chứa số hoặc ký tự đặc biệt.';
    return '';
  };
  const [confirmed, setConfirmed] = useState(false);
  const submitting = useRef(false);
  const purchase = kind === 'NHAP_MUA_NCC';
  const transfer = kind === 'DIEU_CHUYEN';
  const sourceLookup = transfer || kind === 'HANG_TRA_LAI';
  const canOrder = purchase && ['ADMIN','WAREHOUSE_MANAGER'].includes(operator?.role);
  const documentCode = purchaseOnly ? orderCode.replace(/^INB-/, 'PO-') : orderCode;
  const supplier = suppliers.find((s) => s.id === supplierId);
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const previous = (p: CatalogProduct) => history.includes(p.id) || history.includes(p.sku);
  const outside = purchase && rows.some((r) => r.sku && bySku.has(r.sku) && !previous(bySku.get(r.sku)!));
  const queryTokens = normalize(debouncedQuery).split(/\s+/).filter(Boolean);
  const visible = products
    .filter((p) => {
      if (onlyPrevious && !previous(p)) return false;
      if (!queryTokens.length) return true;
      const hay = normalize(p.name + ' ' + p.sku);
      return queryTokens.every((tok) => hay.includes(tok));
    })
    .sort((a, b) => Number(previous(b)) - Number(previous(a)));

  const pickProduct = (p: CatalogProduct) => {
    const free = rows.findIndex((r) => !r.sku);
    const next = { ...blankLine(), sku: p.sku };
    if (free === -1) changeRows([...rows, next]);
    else edit(free, next);
    setQuery('');
    setDebouncedQuery('');
    setShowSuggest(false);
    requestAnimationFrame(() => document.getElementById('draft-qty-' + (free < 0 ? rows.length : free))?.focus());
  };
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
        if (initialKind === 'KIEM_KE_THUA' && initialData?.items?.length)
          setRows(current=>current.map(r=>({...r,sku:items.find(p=>p.id===r.sku)?.sku || r.sku})));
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
  const lastSource = useRef('');
  const sourceRequest = useRef(0);
  useEffect(()=>{
    if(kind !== 'HANG_TRA_LAI' || loading) return;
    const ref=reference.trim().replace(/^#/, '').replace(/^ECOMM-/i,'');
    if(!/^[a-f0-9]{8}(-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?$/i.test(ref)) return;
    if(lastSource.current===reference.trim()+'|'+warehouse) return;
    const timer=window.setTimeout(()=>{void loadSource(true);},650);
    return ()=>window.clearTimeout(timer);
  },[reference,warehouse,kind,loading]);
  const loadSource = async (automatic = false) => {
    const request = ++sourceRequest.current;
    setReading(true);
    setError('');
    try {
      const ref = reference.trim().replace(/^#/, '');
      const url = transfer ? getApiHost(3007) + '/outbound-orders/' : getApiHost(3004) + '/orders/';
      const response = await fetch(url + encodeURIComponent(ref), {headers:{Authorization:'Bearer ' + (token ?? auth.token)}});
      const doc = await response.json();
      if (!response.ok || !doc?.items?.length) throw Error('Không tìm thấy chứng từ hoặc chứng từ chưa có hàng.');
      if (transfer) {
        if (doc.orderCode !== ref || doc.warehouseCode === warehouse || !['CONFIRMED','SHIPPED','DELIVERED','COMPLETED'].includes(doc.status))
          throw Error('Cần phiếu đã xuất từ kho khác.');
      } else if (doc.status !== 'COMPLETED' || doc.assignedWarehouseCode !== warehouse ||
        !doc.id.startsWith(ref.replace(/^ECOMM-/i,'').toLowerCase())) throw Error('Kiểm tra đơn đã giao và kho xuất.');
      const imported = doc.items.map((i:{sku:string;productId:string;quantity:number;requestedQuantity:number;pickedQuantity:number;price:number;batchNumber?:string;expiryDate?:string})=>{
        const product = bySku.get(i.sku) || products.find(p=>p.id===i.productId);
        if (!product) throw Error('Không tìm thấy mặt hàng ' + (i.sku || i.productId));
        return {...blankLine(),sku:product.sku,quantity:String(transfer ? (i.pickedQuantity || i.requestedQuantity) : i.quantity),price:String(transfer ? 0 : Math.round(Number(i.price || 0))),batchNumber:i.batchNumber || '',expiryDate:i.expiryDate?.slice(0,10) || ''};
      });
      if (request !== sourceRequest.current) return;
      if (!automatic && rows.some(r=>r.sku) && !window.confirm('Thay các dòng đang nhập bằng hàng trên chứng từ?')) return;
      if (transfer) setSupplierId(doc.warehouseCode);
      else setPartner(doc.customerName || 'Khách hàng');
      lastSource.current=ref+'|'+warehouse;
      setReference(ref);
      setManual(true); setOnlyPrevious(false); setQuery(''); setFile('');
      changeRows(imported);
    } catch(err) {setError(err instanceof Error ? err.message : 'Không tải được chứng từ.');}
    finally {setReading(false);}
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
    const refErr = validateReference(reference);
    if (refErr) {
      setError(refErr);
      return;
    }
    const invDateErr = validateInvoiceDate(invoiceDate);
    if (invDateErr) {
      setError(invDateErr);
      return;
    }
    if (purchase) {
      const dnErr = validateDeliveryNote(deliveryNote);
      if (dnErr) {
        setError(dnErr);
        return;
      }
    }
    const delivErr = validateDeliverer(deliverer);
    if (delivErr) {
      setError(delivErr);
      return;
    }
    if (!purchase && !transfer) {
      const pErr = validatePartner(partner);
      if (pErr) {
        setError(pErr);
        return;
      }
    }
    const notesErr = validateNotes(notes);
    if (notesErr) {
      setError(notesErr);
      return;
    }
    const seenBatchKeys = new Set<string>();
    for (const [index, row] of rows.entries()) {
      const problem = checkLine(row, bySku.get(row.sku), purchase);
      if (problem) {
        setError(`Dòng ${index + 1} · ${problem}`);
        return;
      }
      const bKey = `${row.sku}|${row.batchNumber.trim().toUpperCase()}|${row.noExpiry ? 'NONE' : row.expiryDate}`;
      if (seenBatchKeys.has(bKey)) {
        setError(`Dòng ${index + 1} bị trùng SKU, số lô và hạn dùng với dòng trước đó.`);
        return;
      }
      seenBatchKeys.add(bKey);
    }
    submitting.current = true;
    setSaving(true);
    try {
      const payload = {
        orderCode: documentCode,
        purchaseOnly,
        warehouseCode: warehouse,
        transactionType: kind,
        supplierId,
        supplierName: purchase
          ? supplier!.name
          : transfer
            ? warehouses.find((w) => w.code === supplierId)?.name
            : partner.trim(),
        delivererName: deliverer.trim(),
        invoiceNumber: reference.trim() || undefined,
        invoiceDate: purchase && invoiceDate ? invoiceDate : undefined,
        receiveNow: false,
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
        aria-label="Tạo phiếu nhập kho"
        onSubmit={submit}
      >
        <header>
          <div className="rc-title-icon"><PackagePlus size={23}/></div>
          <div className="rc-heading">
            <h2>{purchaseOnly ? 'Lập đơn đặt mua' : 'Tạo phiếu nhập kho'}</h2>
            <span>{documentCode}{!purchaseOnly && ' · Mẫu 01-VT'}</span>
          </div>
          <div className="rc-operator"><UserRound size={16}/> Người lập <b>{operator?.name || operator?.email}</b></div>
          <button type="button" aria-label="Đóng" disabled={saving} onClick={onClose}>
            <X size={19}/>
          </button>
        </header>
        <main>
          <div className="rc-modes" role="group" aria-label="Hình thức nhập">
            {modes.map(({key,title,icon:Icon})=>(
              <button key={key} type="button" aria-pressed={kind===key} disabled={reading || saving}
                onClick={()=>{
                    if (kind===key) return;
                    setPurchaseOnly(false);
                    setKind(key);
                    setSupplierId('');
                    setPartner(key === 'KIEM_KE_THUA' ? 'Tổ kiểm kê' : '');
                    setOnlyPrevious(false);
                    setQuery('');
                    setDeliverer('');
                    setReference('');
                    setInvoiceDate('');
                    setDeliveryNote('');
                    setNotes('');
                    setConfirmed(false);
                    setError('');
                }}>
                <Icon size={17}/>{title}
              </button>
            ))}
          </div>
          <section>
            <div className="rc-header">
              <h3><b>1</b> Chứng từ và nguồn hàng</h3>
              {canOrder && <label className="rc-consent rc-order-toggle"><input type="checkbox" checked={purchaseOnly}
                onChange={e=>setPurchaseOnly(e.target.checked)} />Lập đơn mua nhận nhiều đợt</label>}
            </div>
            <div className={'rc-grid' + (purchase && !purchaseOnly ? ' rc-purchase' : '')}>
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
                      changeRows([]);
                      setQuery('');
                      setShowSuggest(false);
                      setFile('');
                      setError('');
                    }}
                  >
                    <option value="">Chọn nhà cung cấp</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  {supplier?.taxCode && <small>MST {supplier.taxCode}</small>}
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
                  <input
                    required
                    placeholder={kind==='HANG_TRA_LAI' ? 'VD: Siêu thị Mini A (từ 2 ký tự)' : 'VD: Tổ kiểm kê kho (từ 2 ký tự)'}
                    style={fieldErrors.partner ? { borderColor: '#dc2626' } : undefined}
                    value={partner}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPartner(val);
                      setFieldErrors(prev => ({ ...prev, partner: validatePartner(val) }));
                    }}
                  />
                  {fieldErrors.partner && <small style={{ color: '#dc2626' }}>{fieldErrors.partner}</small>}
                </label>
              )}
              {!purchaseOnly && <>
              <div className="rc-reference">
                <label htmlFor="rc-document">{refs[kind]}</label>
                <div className="rc-inline">
                  <input id="rc-document" placeholder={kind === 'HANG_TRA_LAI' ? 'VD: OB-20261220-001' : transfer ? 'VD: PX-2026-001' : purchase ? 'VD: HD-2026-00123 (có thể bổ sung khi nhận)' : 'VD: BBKK-2026-01'}
                    style={fieldErrors.reference ? { borderColor: '#dc2626' } : undefined}
                    value={reference} onChange={e=>{sourceRequest.current++; const val = e.target.value; setReference(val); setFieldErrors(prev => ({ ...prev, reference: validateReference(val) })); if(kind==='HANG_TRA_LAI'){lastSource.current='';setPartner('');changeRows([blankLine()]);}}}
                    onKeyDown={e=>{if(sourceLookup && e.key==='Enter'){e.preventDefault();if(reference.trim() && !reading && !loading) void loadSource();}}}/>
                  {transfer && <button type="button" disabled={!reference.trim() || reading || loading}
                    onClick={()=>void loadSource()}><Search size={15}/>{reading ? 'Đang tải…' : 'Lấy hàng'}</button>}
                </div>
                {fieldErrors.reference && <small style={{ color: '#dc2626' }}>{fieldErrors.reference}</small>}
                {kind==='HANG_TRA_LAI' && <small role="status">{reading ? 'Đang lấy thông tin đơn hàng…' : 'Nhập mã đơn để tự điền khách hàng, sản phẩm, số lượng và giá.'}</small>}
              </div>
              {purchase && (
                <div className="rc-reference">
                  <label htmlFor="rc-invoice">Ngày chứng từ</label>
                  <input
                    type="date"
                    id="rc-invoice" max={today()} onInvalid={(e) => e.currentTarget.setCustomValidity('Ngày chứng từ không thể ở tương lai.')} onInput={(e) => e.currentTarget.setCustomValidity('')}
                    style={fieldErrors.invoiceDate ? { borderColor: '#dc2626' } : undefined}
                    value={invoiceDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setInvoiceDate(val);
                      setFieldErrors(prev => ({ ...prev, invoiceDate: validateInvoiceDate(val) }));
                    }}
                  />
                  {fieldErrors.invoiceDate && <small style={{ color: '#dc2626' }}>{fieldErrors.invoiceDate}</small>}
                </div>
              )}
              {purchase && (
                <label>
                  Số phiếu giao hàng
                  <input
                    placeholder="VD: GH-01 hoặc PGH-2026-01"
                    style={fieldErrors.deliveryNote ? { borderColor: '#dc2626' } : undefined}
                    value={deliveryNote}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDeliveryNote(val);
                      setFieldErrors(prev => ({ ...prev, deliveryNote: validateDeliveryNote(val) }));
                    }}
                  />
                  {fieldErrors.deliveryNote && <small style={{ color: '#dc2626' }}>{fieldErrors.deliveryNote}</small>}
                </label>
              )}
              </>}
              {!purchaseOnly && <label>
                Người giao
                <input
                  placeholder="VD: Trần Văn Bình (có thể bổ sung khi nhận hàng)"
                  style={fieldErrors.deliverer ? { borderColor: '#dc2626' } : undefined}
                  value={deliverer}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDeliverer(val);
                    setFieldErrors(prev => ({ ...prev, deliverer: validateDeliverer(val) }));
                  }}
                />
                {fieldErrors.deliverer && <small style={{ color: '#dc2626' }}>{fieldErrors.deliverer}</small>}
              </label>}
              <label className={purchaseOnly ? undefined : "rc-wide"}>
                Ghi chú và lý do nhập
                <input
                  placeholder="VD: Nhập bổ sung hàng tươi cuối tuần (tối đa 300 ký tự)"
                  maxLength={300}
                  style={fieldErrors.notes ? { borderColor: '#dc2626' } : undefined}
                  value={notes}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNotes(val);
                    setFieldErrors(prev => ({ ...prev, notes: validateNotes(val) }));
                  }}
                />
                {fieldErrors.notes && <small style={{ color: '#dc2626' }}>{fieldErrors.notes}</small>}
              </label>
            </div>
          </section>
          <section>
            <div className="rc-header">
              <h3><b>2</b> {purchaseOnly ? 'Hàng đặt mua' : 'Hàng theo chứng từ'}</h3>
              <div className="rc-actions rc-method">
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
                  <PencilLine size={14}/> Nhập tay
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
                  <FileSpreadsheet size={15}/> Excel / CSV
                </button>
              </div>
            </div>
            {loading ? (
              <p>Đang tải danh mục…</p>
            ) : manual ? (
              <>
                <div className="rc-tools">
                  <div className="rc-search" ref={searchWrapRef} style={{ position: 'relative' }}>
                    <Search size={18} aria-hidden="true"/>
                    <input
                      aria-label="Tìm sản phẩm"
                      type="search"
                      placeholder={
                        onlyPrevious && visible.length > 0
                          ? `Nhấn để chọn trong ${visible.length} sản phẩm của NCC hoặc nhập tên/SKU...`
                          : 'Tìm tương đối theo tên hoặc SKU (VD: thit heo, sua 1l...)'
                      }
                      onFocus={() => { if (query.trim() || (onlyPrevious && visible.length > 0)) setShowSuggest(true); }}
                      onKeyDown={e => {
                        if (e.key === 'Escape') {
                          setShowSuggest(false);
                          return;
                        }
                        if (e.key !== 'Enter') return;
                        e.preventDefault();
                        const p = products.find(v => normalize(v.sku) === normalize(query)) || (visible.length === 1 ? visible[0] : undefined);
                        if (!p) { setError('Nhập đúng SKU hoặc chọn sản phẩm từ danh sách gợi ý.'); return; }
                        pickProduct(p);
                      }}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {showSuggest && (debouncedQuery.trim() || (onlyPrevious && visible.length > 0)) && (
                      <div
                        role="listbox"
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 4px)',
                          left: 0,
                          right: 0,
                          zIndex: 50,
                          background: '#fff',
                          border: '1px solid #cbd5e1',
                          borderRadius: '10px',
                          boxShadow: '0 10px 25px rgba(15, 23, 42, 0.12)',
                          maxHeight: '260px',
                          overflowY: 'auto',
                        }}
                      >
                        {visible.length === 0 ? (
                          <div style={{ padding: '10px 14px', fontSize: '0.85rem', color: '#64748b' }}>
                            Không tìm thấy sản phẩm phù hợp với &ldquo;{debouncedQuery}&rdquo;.
                          </div>
                        ) : (
                          visible.slice(0, 15).map((p) => (
                            <button
                              key={p.id || p.sku}
                              type="button"
                              onClick={() => pickProduct(p)}
                              style={{
                                width: '100%',
                                textAlign: 'left',
                                padding: '9px 14px',
                                border: 'none',
                                borderBottom: '1px solid #f1f5f9',
                                background: 'transparent',
                                cursor: 'pointer',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '12px',
                              }}
                              onMouseEnter={(e) => { e.currentTarget.style.background = '#f0fdf9'; }}
                              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                            >
                              <span style={{ fontWeight: 600, color: '#0f172a', fontSize: '0.88rem' }}>{p.name}</span>
                              <span style={{ fontSize: '0.78rem', color: '#0f766e', whiteSpace: 'nowrap' }}>
                                {p.sku} · {p.unit}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  {purchase && history.length > 0 && (
                    <button type="button" onClick={() => setOnlyPrevious(!onlyPrevious)}>
                      {onlyPrevious ? 'Xem cả danh mục' : 'Chỉ hàng từng nhập từ NCC'}
                    </button>
                  )}
                  <button type="button" onClick={() => changeRows([...rows, blankLine()])}>
                    <Plus size={16}/> Thêm dòng
                  </button>
                </div>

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
                      <th>{purchaseOnly ? 'SL đặt' : 'Số lượng'} *</th>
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
                          <td data-label="Mặt hàng · SKU">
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
                            {r.sku && <small>{r.sku}</small>}
                          </td>
                          <td data-label="ĐVT">{p?.unit || '—'}</td>
                          <td data-label="Số lượng *">
                            <input
                              id={'draft-qty-'+index}
                              aria-label="Số lượng"
                              type="number"
                              required
                              min="1"
                              max="1000"
                              step="1"
                              placeholder="VD: 10"
                              value={r.quantity}
                              onKeyDown={(e) => {
                                if (['.', ',', 'e', 'E', '+', '-'].includes(e.key)) e.preventDefault();
                              }}
                              onChange={(e) => {
                                const cleaned = e.target.value.replace(/\D/g, '').replace(/^0+/, '');
                                edit(index, { quantity: cleaned });
                              }}
                            />
                          </td>
                          <td data-label="Đơn giá (₫)">
                            <input
                              aria-label="Đơn giá"
                              type="text"
                              inputMode="numeric"
                              required={purchase}
                              placeholder="VD: 150.000"
                              value={r.price ? Number(r.price).toLocaleString('vi-VN') : ''}
                              onChange={(e) => {
                                const raw = e.target.value.replace(/\D/g, '').slice(0, 12);
                                edit(index, { price: raw });
                              }}
                            />
                          </td>
                          <td data-label="Lô nhà sản xuất">
                            <input
                              aria-label="Số lô"
                              placeholder="VD: LOT-CP-01"
                              style={r.batchNumber && !/^[A-Za-z0-9][A-Za-z0-9\-_/]{0,38}[A-Za-z0-9]$/.test(r.batchNumber.trim()) ? { borderColor: '#dc2626' } : undefined}
                              value={r.batchNumber}
                              onChange={(e) => edit(index, { batchNumber: e.target.value.replace(/\s+/g, '') })}
                            />
                            {r.batchNumber && !/^[A-Za-z0-9][A-Za-z0-9\-_/]{0,38}[A-Za-z0-9]$/.test(r.batchNumber.trim()) && (
                              <small style={{ color: '#dc2626' }}>2–40 ký tự (chữ, số, -, _, /)</small>
                            )}
                          </td>
                          <td data-label="Hạn dùng">
                            <input
                              aria-label="Hạn dùng"
                              type="date"
                              min={today()}
                              disabled={!!r.noExpiry}
                              style={
                                r.noExpiry
                                  ? { opacity: 0.45, cursor: 'not-allowed' }
                                  : r.expiryDate && r.expiryDate <= today()
                                    ? { borderColor: '#dc2626' }
                                    : undefined
                              }
                              value={r.noExpiry ? '' : r.expiryDate}
                              onChange={(e) => edit(index, { expiryDate: e.target.value })}
                            />
                            {!r.noExpiry && r.expiryDate && r.expiryDate <= today() && (
                              <small style={{ color: '#dc2626', display: 'block' }}>HSD phải sau hôm nay</small>
                            )}
                            <label
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '0.75rem',
                                color: '#475569',
                                marginTop: '5px',
                                cursor: 'pointer',
                                fontWeight: 500,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={!!r.noExpiry}
                                style={{
                                  width: '14px',
                                  height: '14px',
                                  minWidth: '14px',
                                  padding: 0,
                                  margin: 0,
                                  accentColor: '#0f766e',
                                  flexShrink: 0,
                                }}
                                onChange={(e) =>
                                  edit(index, {
                                    noExpiry: e.target.checked,
                                    expiryDate: e.target.checked ? '' : r.expiryDate,
                                  })
                                }
                              />
                              Không có HSD
                            </label>
                          </td>
                          <td data-label="Thành tiền">{r.quantity && r.price ? vnd(Math.round(+r.quantity * +r.price)) : '—'}</td>
                          <td data-label="">
                            <button
                              type="button"
                              aria-label={'Bỏ dòng ' + (index + 1)}
                              onClick={() => changeRows(rows.filter((_, idx) => idx !== index))}
                            >
                              <Trash2 size={16}/>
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
            <p className="rc-caption">{purchaseOnly ? 'Gộp mỗi SKU thành một dòng. Tách lô khi nhận từng đợt.' :
              kind==='KIEM_KE_THUA' ? 'Chỉ nhập phần chênh lệch tăng. Mỗi biên bản dùng một lần và cần quản lý duyệt.' :
              kind==='HANG_TRA_LAI' ? 'Có thể giảm số lượng hoặc bỏ mặt hàng không trả. Giá trị tính theo số lượng trả, chốt sau QC. Lô và HSD đối chiếu trên hàng thực tế.' :
              'Mỗi lô một dòng. Tồn kho chỉ tăng sau kiểm định và xác nhận cất hàng.'}</p>
          </section>
        </main>
        <footer>
          {error && <p role="alert">{error}</p>}
          <div className="rc-header">
            <div>
              <span className="rc-count">{manual || file ? rows.filter(r=>r.sku).length : 0} dòng hàng</span> Giá trị {purchaseOnly ? 'đặt mua' : 'chứng từ'}{' '}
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
                <ListPlus size={17}/> {saving ? 'Đang tạo…' : purchaseOnly ? 'Lập đơn mua' : 'Tạo phiếu nhập kho'}
              </button>
            </div>
          </div>
        </footer>
      </form>
    </div>
  );
}
