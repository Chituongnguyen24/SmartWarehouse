import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { csvRows } from '../../inbound/components/receiptImport';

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
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach(column => { column.width = 20; });
  [1, 2, 4, 5, 6, 7].forEach(index => { sheet.getColumn(index).numFmt = '@'; });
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
    {open && createPortal(<div style={{position:'fixed',inset:0,zIndex:9999,background:'#10283880',display:'grid',placeItems:'center',padding:16}}>
      <section role="dialog" aria-modal="true" aria-label="Nhập đơn giao hàng" style={{width:'min(950px, 100%)',maxHeight:'90vh',display:'grid',gap:14,background:'white',padding:24,borderRadius:16,overflow:'auto'}}>
        <h2 style={{margin:0}}>Nhập đơn giao hàng</h2>
        <div style={{display:'flex',gap:16,flexWrap:'wrap'}}>
          <a href="/don-giao-gv26.csv" download>Tải CSV Gò Vấp · 30 đơn</a>
          <button type="button" className="btn btn-outline" onClick={()=>void getTemplate()}>Tải Excel mẫu</button>
        </div>
        <label>Chọn tệp CSV hoặc Excel (.xlsx) <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy} onChange={e => {
          const file=e.target.files?.[0]; e.target.value=''; if(file) void process(file);
        }}/></label>
        <small>Mỗi SKU một dòng. Các dòng cùng nguồn và mã đơn dùng chung người nhận, kho và tiền thu hộ. COD bằng 0 cho đơn trả trước.</small>
        {error && <p role="alert">{error}</p>}
        {orders.length > 0 && <>
          <div role="status" style={{display:'flex',gap:16,flexWrap:'wrap'}}>
            <span>Hợp lệ: <strong>{ready}</strong></span>
            <span>Đơn trùng: <strong>{duplicate}</strong></span>
            <span>Có lỗi: <strong>{errors}</strong></span>
            <span>Đã nhận: <strong>{orders.filter(o=>o.state==='created').length}</strong></span>
          </div>
          <div style={{maxHeight:'48vh',overflow:'auto'}}><table className="table" style={{width:'100%',textAlign:'left'}}>
          <thead><tr>{['Đơn nguồn','Người nhận','Kho','Hàng hóa','COD','Kết quả'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{orders.map(o=><tr key={o.source+'/'+o.reference}><td>{o.source} · {o.reference}</td><td>{o.name}</td>
            <td>{o.warehouseCode}</td><td>{o.items.map(i=>i.sku+' × '+i.quantity).join(', ')}</td>
            <td>{o.cod.toLocaleString('vi-VN')} ₫</td><td>{labels[o.state]} {o.message}</td></tr>)}</tbody></table></div>
        </>}
        <footer style={{display:'flex',justifyContent:'flex-end',gap:12}}>
          <button className="btn btn-outline" disabled={busy} onClick={()=>setOpen(false)}>Đóng</button>
          <button className="btn btn-primary" disabled={busy || !ready} onClick={()=>void process()}>{busy?'Đang xử lý…':'Nhận '+ready+' đơn hợp lệ'}</button>
        </footer></section></div>,document.body)}</>;
}
