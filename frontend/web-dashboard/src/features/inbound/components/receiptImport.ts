export type CatalogProduct = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  storageType: string;
};
export type DraftLine = {
  sku: string;
  quantity: string;
  price: string;
  batchNumber: string;
  expiryDate: string;
};
export const blankLine = (): DraftLine => ({
  sku: '',
  quantity: '',
  price: '',
  batchNumber: '',
  expiryDate: '',
});
export const columns = ['SKU', 'SoLuong', 'DonGia', 'SoLo', 'HanSuDung'];
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .trim();

export function csvRows(source: string) {
  const data = source.replace(/^\uFEFF/, '');
  const sep = data.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false;
  for (let i = 0; i <= data.length; i++) {
    const ch = i === data.length ? '\n' : data[i];
    if (ch === '"') {
      if (quoted && data[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (ch === sep || ch === '\n' || ch === '\r')) {
      row.push(cell.trim());
      cell = '';
      if (ch !== sep) {
        rows.push(row);
        row = [];
        if (ch === '\r' && data[i + 1] === '\n') i++;
      }
    } else cell += ch;
  }
  if (quoted) throw Error('Tệp CSV có dấu ngoặc kép chưa đóng.');
  return rows;
}

export function checkLine(line: DraftLine, product: CatalogProduct | undefined, purchase: boolean) {
  if (!product) return 'SKU không có trong danh mục.';
  if (!/^\d+(\.\d{1,3})?$/.test(line.quantity) || +line.quantity <= 0)
    return 'Số lượng phải dương, tối đa 3 chữ số thập phân.';
  if (!/^(kg|l|g|lít|lit|ml)$/i.test(product.unit) && !Number.isInteger(+line.quantity))
    return 'Đơn vị này phải nhập số nguyên.';
  if ((purchase && !(+line.price > 0)) || (line.price && !/^\d+$/.test(line.price)))
    return 'Kiểm tra đơn giá theo đồng, không dùng dấu phân cách.';
  if (line.expiryDate) {
    const date = new Date(line.expiryDate);
    if (
      !Number.isFinite(+date) ||
      date.toISOString().slice(0, 10) !== line.expiryDate ||
      line.expiryDate <= new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)
    )
      return 'Hạn dùng phải sau hôm nay và có dạng YYYY-MM-DD.';
  }
  return '';
}

export function parseRows(rows: string[][], products: CatalogProduct[], purchase: boolean) {
  const [header, ...data] = rows;
  const normalized = (header || []).map((h) => normalize(h).replace(/\s+/g, ''));
  if (
    !normalized.includes('sku') ||
    !normalized.includes('soluong') ||
    (purchase && !normalized.includes('dongia')) ||
    normalized.some((h) => !columns.some((c) => c.toLowerCase() === h)) ||
    new Set(normalized).size !== normalized.length
  )
    throw Error('Sai tiêu đề cột. Hãy tải mẫu mới và giữ nguyên tên cột.');
  const result: DraftLine[] = [];
  const errors: string[] = [];
  data.forEach((cells, idx) => {
    if (!cells.some((v) => v.trim())) return;
    const read = (col: string) => (cells[normalized.indexOf(col)] ?? '').trim();
    const product = products.find((p) => p.sku.toLowerCase() === read('sku').toLowerCase());
    const row: DraftLine = {
      sku: product?.sku || '',
      quantity: read('soluong').replace(',', '.'),
      price: read('dongia'),
      batchNumber: read('solo'),
      expiryDate: read('hansudung'),
    };
    const error =
      cells.length > header.length ? 'Dư cột, kiểm tra dấu phẩy.' : checkLine(row, product, purchase);
    if (error) errors.push(`Dòng ${idx + 2} · ${error}`);
    result.push(row);
  });
  if (errors.length)
    throw Error(
      errors.slice(0, 10).join('\n') + (errors.length > 10 ? `\nVà ${errors.length - 10} dòng khác.` : ''),
    );
  if (!result.length) throw Error('Tệp chưa có dòng hàng.');
  return result;
}

export async function readReceiptFile(file: File, products: CatalogProduct[], purchase: boolean) {
  if (/\.csv$/i.test(file.name)) return parseRows(csvRows(await file.text()), products, purchase);
  if (!/\.xlsx$/i.test(file.name)) throw Error('Vui lòng dùng tệp .xlsx hoặc .csv.');
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  if (!sheet) throw Error('Không tìm thấy trang tính.');
  const data: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row) => {
    const values: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell) => {
      if (cell.formula) throw Error('Ô ' + cell.address + ' có công thức. Hãy dán giá trị trước khi nhập.');
      values.push(cell.value instanceof Date ? cell.value.toISOString().slice(0, 10) : cell.text.trim());
    });
    data.push(values);
  });
  return parseRows(data, products, purchase);
}

export async function downloadTemplate() {
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  const sheet = book.addWorksheet('Phiếu nhập');
  sheet.addRow(columns);
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((col) => {
    col.width = 24;
  });
  sheet.getColumn(1).numFmt = '@';
  sheet.getColumn(4).numFmt = '@';
  sheet.getColumn(5).numFmt = 'yyyy-mm-dd';
  const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Mau_nhap_kho_01VT.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
