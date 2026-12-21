import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Upload, Download, FileSpreadsheet, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { csvRows } from '../../inbound/components/receiptImport';
import { getApiHost } from '@/shared/utils/apiConfig';

const columns = ['nguon', 'ma_don', 'nguoi_nhan', 'dien_thoai', 'dia_chi', 'kho', 'sku', 'so_luong', 'cod'];
type Entry = { source: string; reference: string; name: string; phone: string; address: string;
  warehouseCode: string; cod: number; items: { sku: string; quantity: number }[];
  state: 'pending' | 'ready' | 'duplicate' | 'created' | 'error'; message: string };

function parseOrderRows(rows: string[][]): Entry[] {
  const [header, ...data] = rows;
  const names = (header || []).map(cell => cell.toLowerCase());
  if (names.length !== columns.length || columns.some(key => names.filter(name => name === key).length !== 1))
    throw Error('Thiếu hoặc trùng tên cột. Hãy tải tệp mẫu để đối chiếu.');
  const grouped = new Map<string, Entry>();
  data.forEach((row, index) => {
    if (row.every(cell => !cell)) return;
    const [source, reference, name, phone, address, warehouseCode, sku, qty, amount] =
      columns.map(key => row[names.indexOf(key)] || '');
    if (!reference || !source) throw Error('Thiếu nguồn hoặc mã đơn ở dòng dữ liệu ' + (index + 1));
    const key = JSON.stringify([source.toUpperCase(), reference.toUpperCase()]);
    const cod = Number(amount);
    const order = grouped.get(key) || { source, reference, name, phone, address, warehouseCode, cod,
      items: [], state: 'pending', message: '' } as Entry;
    if (row.length !== header.length || !/^\d+$/.test(amount) || !/^\d+$/.test(qty) || Number(qty) < 1 || !sku ||
        order.name !== name || order.phone !== phone || order.address !== address ||
        order.warehouseCode !== warehouseCode || order.cod !== cod) {
      order.state = 'error';
      order.message = 'Dòng ' + (index + 2) + ': kiểm tra số cột, số lượng, COD và thông tin chung của đơn.';
    }
    const item = order.items.find(i => i.sku === sku);
    if (item) item.quantity += Number(qty);
    else if (sku) order.items.push({ sku, quantity: Number(qty) });
    grouped.set(key, order);
  });
  if (!grouped.size || grouped.size > 200) throw Error('Mỗi tệp cần có từ 1 đến 200 đơn.');
  return [...grouped.values()];
}

function parseOrderCsv(text: string): Entry[] {
  return parseOrderRows(csvRows(text));
}

async function parseOrderFile(file: File): Promise<Entry[]> {
  if (/\.csv$/i.test(file.name)) return parseOrderCsv(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw Error('Vui lòng chọn tệp .csv hoặc .xlsx.');
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.worksheets[0];
  if (!sheet) throw Error('Không tìm thấy trang tính trong tệp Excel.');
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, row => {
    const values: string[] = [];
    row.eachCell({ includeEmpty: true }, cell => {
      if (cell.formula) throw Error('Ô ' + cell.address + ' có công thức. Hãy dán giá trị trước khi nhập.');
      values.push(cell.text.trim());
    });
    rows.push(values);
  });
  return parseOrderRows(rows);
}

async function downloadXlsxTemplate() {
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Don giao hang');
  sheet.addRow(columns);
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  sheet.columns.forEach(column => { column.width = 22; });
  [1, 2, 4, 5, 6, 7].forEach(index => { sheet.getColumn(index).numFmt = '@'; });

  // Fetch real in-stock products from WH-006 for smart template rows & reference sheet
  let sampleSkus: Array<{ sku: string; name: string; unit: string; price: number; available: number }> = [];
  try {
    const [lotsRes, prodRes] = await Promise.all([
      fetch(`${getApiHost(3011)}/inventory/lots?warehouseCode=WH-006`),
      fetch(`${getApiHost(3010)}/products?limit=500`),
    ]);
    const lotsData = lotsRes.ok ? await lotsRes.json() : [];
    const prodData = prodRes.ok ? await prodRes.json() : [];
    const lots = Array.isArray(lotsData) ? lotsData : (lotsData?.items || lotsData?.data || []);
    const prods = Array.isArray(prodData) ? prodData : (prodData?.items || prodData?.products || prodData?.data || []);
    const prodMap = new Map<string, any>();
    prods.forEach((p: any) => {
      if (p.id) prodMap.set(p.id, p);
      if (p.sku) prodMap.set(p.sku, p);
    });
    const skuStock = new Map<string, { sku: string; name: string; unit: string; price: number; available: number }>();
    lots.forEach((l: any) => {
      const rem = Number(l.remainingQty || 0);
      if (rem <= 0) return;
      const p = prodMap.get(l.productId) || prodMap.get(l.sku);
      const sku = p?.sku || l.sku;
      if (!sku) return;
      const prev = skuStock.get(sku);
      if (prev) prev.available += rem;
      else {
        skuStock.set(sku, {
          sku,
          name: p?.name || l.productName || sku,
          unit: p?.unit || 'SP',
          price: Number(p?.price || 35000),
          available: rem,
        });
      }
    });
    sampleSkus = Array.from(skuStock.values()).sort((a, b) => b.available - a.available);
  } catch {
    // Fallback if offline
  }

  const s1 = sampleSkus[0] || { sku: 'SKU-MAU-01', name: 'Sản phẩm mẫu 1', unit: 'Hộp', price: 35000, available: 10 };
  const s2 = sampleSkus[1] || s1;
  const demoCode = `DH-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-01`;
  sheet.addRow(['WEBSITE', demoCode, 'Nguyễn Văn An', '0908123456', '18 Quang Trung, Gò Vấp, Hồ Chí Minh', 'WH-006', s1.sku, 1, s1.price + s2.price]);
  sheet.addRow(['WEBSITE', demoCode, 'Nguyễn Văn An', '0908123456', '18 Quang Trung, Gò Vấp, Hồ Chí Minh', 'WH-006', s2.sku, 1, s1.price + s2.price]);

  // Add Excel dropdown validations for nguon and kho
  for (let r = 2; r <= 50; r++) {
    sheet.getCell(`A${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"SHOPEE,WEBSITE,HOTLINE,DAILY"'],
    };
    sheet.getCell(`F${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"WH-006,WH-001,WH-002,WH-005"'],
    };
  }

  // Reference Sheet 2: Available products & warehouses
  const refSheet = workbook.addWorksheet('San pham & Kho hop le');
  refSheet.addRow(['SKU hợp lệ', 'Tên sản phẩm', 'Đơn vị', 'Đơn giá tham khảo', 'Tồn khả dụng (WH-006)', 'Mã kho hợp lệ']);
  refSheet.getRow(1).font = { bold: true };
  refSheet.columns.forEach(c => { c.width = 24; });
  const whCodes = ['WH-006 (Kho Gò Vấp)', 'WH-001 (Kho Quận 12)', 'WH-002 (Kho Thủ Đức)', 'WH-005 (Kho Bình Thạnh)'];
  sampleSkus.slice(0, 40).forEach((item, idx) => {
    refSheet.addRow([item.sku, item.name, item.unit, item.price, item.available, whCodes[idx] || '']);
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer]));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Mau_nhap_don_giao.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ImportOrdersCsv({ api, token, refresh }: { api: string; token?: string | null; refresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [orders, setOrders] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const ready = orders.filter(o => o.state === 'ready').length;
  const duplicate = orders.filter(o => o.state === 'duplicate').length;
  const errors = orders.filter(o => o.state === 'error').length;
  async function process(file?: File) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    let changed = false;
    try {
      if (file && file.size > 2_000_000) throw Error('Tệp vượt quá 2 MB.');
      const list = file ? await parseOrderFile(file) : [...orders];
      setOrders([...list]);
      for (const [idx, order] of list.entries()) {
        if (order.state !== (file ? 'pending' : 'ready')) continue;
        try {
          const payload = {
            source: order.source, reference: order.reference, name: order.name,
            phone: order.phone, address: order.address, warehouseCode: order.warehouseCode,
            cod: order.cod, items: order.items,
          };
          const response = await fetch(api + '/import-csv?preview=' + Boolean(file), {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
            body: JSON.stringify(payload), signal: AbortSignal.timeout(60000),
          });
          const data = await response.json();
          if (!response.ok || !['created','duplicate','ready'].includes(data.status)) throw Error(data.message || 'Nhận đơn thất bại.');
          changed ||= data.status === 'created';
          list[idx] = { ...order, state: data.status, message: data.id ? 'ECOMM-' + data.id.slice(0,8).toUpperCase() : '' };
        } catch (e) { list[idx] = { ...order, state: 'error', message: e instanceof Error ? e.message : 'Lỗi kết nối' }; }
        setOrders([...list]);
      }
    } catch (e) { setOrders([]); setError(e instanceof Error ? e.message : 'Không đọc được CSV.'); }
    finally { lock.current = false; setBusy(false); if (changed) refresh(); }
  }
  async function getTemplate() {
    setError('');
    try { await downloadXlsxTemplate(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Không tạo được tệp Excel mẫu.'); }
  }
  const labels = { pending: 'Đang kiểm tra', ready: 'Hợp lệ', duplicate: 'Đã có', created: 'Đã nhận', error: 'Lỗi' };
  return <><button className="btn btn-outline" onClick={() => setOpen(true)}>Nhập đơn Excel/CSV</button>
    {open && createPortal(<div onClick={() => !busy && setOpen(false)} style={{position:'fixed',inset:0,zIndex:9999,background:'#10283880',display:'grid',placeItems:'center',padding:16}}>
      <section role="dialog" aria-modal="true" aria-label="Nhập đơn giao hàng" onClick={e => e.stopPropagation()} style={{width:'min(950px, 100%)',maxHeight:'90vh',display:'grid',gap:14,background:'white',padding:24,borderRadius:16,overflow:'auto',boxShadow:'0 24px 48px rgba(15,23,42,0.25)'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'1px solid #e2e8f0',paddingBottom:12}}>
          <div>
            <h2 style={{margin:0,fontSize:'1.15rem',fontWeight:800,color:'#0f172a',display:'flex',alignItems:'center',gap:8}}>
              <FileSpreadsheet size={20} color="#0f766e" /> Nhập đơn giao hàng từ Excel / CSV
            </h2>
            <p style={{margin:'4px 0 0 0',fontSize:'0.82rem',color:'#64748b'}}>
              File mẫu tự động điền sẵn sản phẩm đang còn tồn ở kho để bạn sửa nhanh hoặc tham chiếu đối chiếu.
            </p>
          </div>
          <button type="button" disabled={busy} onClick={() => setOpen(false)} style={{border:'none',background:'#f1f5f9',borderRadius:8,padding:6,cursor:'pointer'}}>
            <X size={18} color="#475569" />
          </button>
        </div>

        <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',background:'#f0fdfa',padding:'12px 16px',borderRadius:12,border:'1px solid #ccfbf1'}}>
          <div style={{fontSize:'0.83rem',color:'#0f766e',fontWeight:600}}>
            Bước 1: Tải file mẫu thông minh (có sẵn SKU tồn kho &amp; dropdown chọn kho)
          </div>
          <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
            <a href="/don-giao-gv26.csv" download className="btn btn-outline" style={{fontSize:'0.82rem',padding:'6px 12px',textDecoration:'none'}}>Tải CSV mẫu 30 đơn</a>
            <button type="button" className="btn btn-primary" style={{background:'#0f766e',fontSize:'0.82rem',padding:'6px 14px',display:'inline-flex',alignItems:'center',gap:6}} onClick={()=>void getTemplate()}>
              <Download size={15} /> Tải Excel mẫu (.xlsx)
            </button>
          </div>
        </div>

        <div
          onClick={() => !busy && fileInputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={e => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped && !busy) void process(dropped);
          }}
          style={{
            border: `2px dashed ${isDragging ? '#0284c7' : '#0f766e'}`,
            background: isDragging ? '#f0f9ff' : '#f8fafc',
            borderRadius: 12,
            padding: '22px 16px',
            textAlign: 'center',
            cursor: busy ? 'wait' : 'pointer',
          }}
        >
          <input ref={fileInputRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy} style={{display:'none'}} onChange={e => {
            const file=e.target.files?.[0]; e.target.value=''; if(file) void process(file);
          }}/>
          <Upload size={28} color="#0f766e" style={{margin:'0 auto 6px'}} />
          <div style={{fontWeight:700,fontSize:'0.9rem',color:'#0f172a'}}>Bước 2: Nhấn chọn hoặc kéo thả file Excel (.xlsx) / CSV vào đây</div>
          <small style={{color:'#64748b'}}>Mỗi SKU 1 dòng. Các dòng cùng nguồn và mã đơn tự động gộp chung người nhận, kho và COD (0đ cho đơn trả trước).</small>
        </div>

        {error && <p role="alert" style={{margin:0,padding:'10px 12px',borderRadius:8,background:'#fef2f2',color:'#b91c1c',border:'1px solid #fecaca',display:'flex',alignItems:'center',gap:6,fontSize:'0.85rem',fontWeight:600}}><AlertCircle size={16}/> {error}</p>}
        {orders.length > 0 && <>
          <div role="status" style={{display:'flex',gap:16,flexWrap:'wrap',fontSize:'0.85rem'}}>
            <span style={{color:'#0369a1'}}>Hợp lệ: <strong>{ready}</strong></span>
            <span style={{color:'#b45309'}}>Đơn trùng: <strong>{duplicate}</strong></span>
            <span style={{color:'#dc2626'}}>Có lỗi: <strong>{errors}</strong></span>
            <span style={{color:'#15803d'}}>Đã nhận: <strong>{orders.filter(o=>o.state==='created').length}</strong></span>
          </div>
          <div style={{maxHeight:'40vh',overflow:'auto',border:'1px solid #e2e8f0',borderRadius:10}}><table className="table" style={{width:'100%',textAlign:'left',margin:0}}>
          <thead><tr>{['Đơn nguồn','Người nhận','Kho','Hàng hóa','COD','Kết quả'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{orders.map(o=><tr key={o.source+'/'+o.reference}><td>{o.source} · {o.reference}</td><td>{o.name}</td>
            <td>{o.warehouseCode}</td><td>{o.items.map(i=>i.sku+' × '+i.quantity).join(', ')}</td>
            <td>{o.cod.toLocaleString('vi-VN')} ₫</td><td><span style={{fontWeight:700,color:o.state==='created'?'#15803d':o.state==='error'?'#dc2626':o.state==='duplicate'?'#b45309':'#0369a1'}}>{labels[o.state]}</span> {o.message}</td></tr>)}</tbody></table></div>
        </>}
        <footer style={{display:'flex',justifyContent:'flex-end',gap:12}}>
          <button className="btn btn-outline" disabled={busy} onClick={()=>setOpen(false)}>Đóng</button>
          <button className="btn btn-primary" disabled={busy || !ready} onClick={()=>void process()}>{busy?'Đang xử lý…':'Nhận '+ready+' đơn hợp lệ'}</button>
        </footer></section></div>,document.body)}</>;
}
