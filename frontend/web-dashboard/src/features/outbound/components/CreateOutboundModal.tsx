import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { 
  X, Plus, Trash2, Upload, Download, FileText, 
  Package, Building, AlertCircle, CheckCircle2,
  Search, ChevronDown, AlertTriangle, Info, Maximize2
} from 'lucide-react';
import { getApiHost } from '@/shared/utils/apiConfig';
import { AddressPicker } from '@/shared/components/AddressPicker';
import { csvRows } from '../../inbound/components/receiptImport';

interface CreateOutboundModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newOrder: any) => void;
  token: string | null;
  user: any;
  defaultWarehouse?: string;
}

interface OutboundItemInput {
  sku: string;
  productName: string;
  unit: string;
  requestedQuantity: number;
  unitPrice: number;
}

interface ProductCatalogItem {
  sku: string;
  id?: string;
  name: string;
  unit: string;
  price: number;
  category?: string;
  availableStock?: number;
}

// Helper to remove Vietnamese diacritics for smart search
function removeVietnameseDiacritics(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export const CreateOutboundModal: React.FC<CreateOutboundModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  token,
  user,
  defaultWarehouse = 'WH-006'
}) => {
  const [activeTab, setActiveTab] = useState<'MANUAL' | 'FILE'>('MANUAL');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form states (MISA AMIS Enterprise Standard)
  const isAdminUser = user?.role === 'ADMIN';
  const lockedWarehouseCode = !isAdminUser ? (user?.warehouseCode || defaultWarehouse || 'WH-006') : null;
  const [transactionType, setTransactionType] = useState<'XUAT_BAN_FEFO' | 'DIEU_CHUYEN' | 'TRA_HANG_NCC' | 'XUAT_HUY'>('XUAT_BAN_FEFO');
  const [warehouseCode, setWarehouseCode] = useState<string>(
    lockedWarehouseCode || defaultWarehouse
  );
  const [requesterName, setRequesterName] = useState<string>('');
  const [receiverPhone, setReceiverPhone] = useState<string>('');
  const [destination, setDestination] = useState<string>('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [targetBranchCode, setTargetBranchCode] = useState<string>('WH-001');
  const [reason, setReason] = useState<string>('Xuất bán hàng thương mại điện tử (E-Commerce)');
  const [notes, setNotes] = useState<string>('');
  const [isPaid, setIsPaid] = useState<boolean>(false);
  const [qrZoomOpen, setQrZoomOpen] = useState<boolean>(false);
  const [priceWarningOpen, setPriceWarningOpen] = useState<boolean>(false);
  const operatorName = user?.name?.trim() || user?.email;

  // Product Catalog & Live Stock Mapping by Warehouse
  const [productCatalog, setProductCatalog] = useState<ProductCatalogItem[]>([]);
  const [warehouseStockMap, setWarehouseStockMap] = useState<Record<string, number>>({});
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string; phone?: string; address?: string }>>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  
  // Track open search popups by index and field ('name' | 'sku')
  const [activeSearch, setActiveSearch] = useState<{ index: number; field: 'name' | 'sku' } | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Shortage error banner
  const [submitting,setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    requesterName?: string;
    receiverPhone?: string;
    destination?: string;
  }>({});

  const validateRequesterName = (v: string) => {
    const t = v.trim();
    if (!t) return 'Vui lòng nhập họ và tên người nhận.';
    if (t.length < 2 || !/^[\p{L}\s.'-]+$/u.test(t))
      return 'Tên phải từ 2 ký tự, chỉ gồm chữ cái và khoảng trắng.';
    return '';
  };

  const validateReceiverPhone = (v: string) => {
    const p = v.replace(/[\s.-]/g, '');
    if (!p) return 'Vui lòng nhập số điện thoại.';
    if (!/^(0|\+84)[35789]\d{8}$/.test(p))
      return 'SĐT không hợp lệ (đúng 10 số VN, VD: 0908123456).';
    return '';
  };

  const validateDestination = (v: string) => {
    const t = v.trim();
    if (!t) return 'Vui lòng nhập địa chỉ điểm đến.';
    if (t.length < 5 || !/\p{L}/u.test(t))
      return 'Địa chỉ phải từ 5 ký tự và có tên đường/khu vực hợp lệ.';
    return '';
  };

  // Dynamic Items List
  const [items, setItems] = useState<OutboundItemInput[]>([
    {sku:'',productName:'',unit:'',requestedQuantity:1,unitPrice:0},
  ]);

  // File Upload state
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [fileParsedItems, setFileParsedItems] = useState<OutboundItemInput[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // 1. Fetch all live products from product-service
  useEffect(() => {
    fetch(`${getApiHost(3010)}/products?limit=500`)
      .then(res => res.json())
      .then(data => {
        const rawItems = Array.isArray(data) ? data : (data.items || data.products || data.data || []);
        if (Array.isArray(rawItems) && rawItems.length > 0) {
          const mapped: ProductCatalogItem[] = rawItems.map((p: any) => ({
            sku: p.sku || `SKU-${p.id}`,
            id: p.id,
            name: p.name || p.productName,
            unit: p.unit || 'Cái',
            price: Number(p.price) || 25000,
            category: p.category || 'Hàng hóa'
          }));
          
          setProductCatalog(mapped);
        }
      })
      .catch(() => {});
  }, []);

  // 1b. Fetch suppliers from DB for TRA_HANG_NCC
  useEffect(() => {
    if (!isOpen) return;
    fetch(`${getApiHost(3011)}/inventory/suppliers`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setSuppliers(data);
      })
      .catch(() => {});
  }, [isOpen]);

  // 2. Fetch live stock for the selected warehouse
  useEffect(() => {
    if (!isOpen || !productCatalog.length) return;
    const abort = new AbortController();
    setWarehouseStockMap({});
    const skus = productCatalog.map(p => p.sku).filter(Boolean);
    const chunks:string[][] = [];
    while (skus.length) chunks.push(skus.splice(0,120));
    async function load() {
      const map:Record<string,number> = {};
      for (const chunk of chunks) {
        const res = await fetch(getApiHost(3011) + '/inventory/warehouse-stock?skus=' +
          encodeURIComponent(chunk.join(',')), {signal:abort.signal});
        if (!res.ok) throw new Error('Chưa tải được tồn khả dụng.');
        Object.assign(map,(await res.json())[warehouseCode] || {});
      }
      if (!abort.signal.aborted) setWarehouseStockMap(map);
    }
    load().catch(() => { if (!abort.signal.aborted) setValidationError('Chưa tải được tồn khả dụng.'); });
    return () => abort.abort();
  }, [isOpen, warehouseCode, productCatalog]);

  // Helper to get available stock of a product in the currently selected warehouse
  const getProductStock = useCallback((sku: string, id?: string): number => {
    if (!sku) return 0;
    // Check exact SKU or UUID in warehouseStockMap
    if (warehouseStockMap[sku] !== undefined) return warehouseStockMap[sku];
    if (id && warehouseStockMap[id] !== undefined) return warehouseStockMap[id];
    
    return 0;
  }, [warehouseStockMap, warehouseCode]);

  // 3. Lazy Search: When query is empty, do NOT show all items!
  const filteredCatalog = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      return []; // LAZY SEARCH: Empty list when not typing
    }
    const cleanQ = removeVietnameseDiacritics(trimmed);
    return productCatalog.filter(p => {
      const cleanName = removeVietnameseDiacritics(p.name);
      const cleanSku = removeVietnameseDiacritics(p.sku);
      const cleanCategory = p.category ? removeVietnameseDiacritics(p.category) : '';
      return cleanName.includes(cleanQ) || cleanSku.includes(cleanQ) || cleanCategory.includes(cleanQ);
    });
  }, [productCatalog, searchQuery]);

  if (!isOpen) return null;

  // Add Item Row (always blank so user picks/types product cleanly)
  const handleAddItem = () => {
    setItems(prev => [
      ...prev,
      {
        sku: '',
        productName: '',
        unit: '',
        requestedQuantity: 1,
        unitPrice: 0,
      },
    ]);
  };

  // Remove Item Row
  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) {
      alert('Phiếu xuất kho phải có ít nhất 1 mặt hàng!');
      return;
    }
    setItems(prev => prev.filter((_, i) => i !== index));
    setValidationError(null);
  };

  // Select Product from Search Dropdown
  const handleSelectProduct = (index: number, product: ProductCatalogItem) => {
    setItems(prev => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        sku: product.sku,
        productName: product.name,
        unit: product.unit,
        unitPrice: transactionType === 'XUAT_BAN_FEFO' ? product.price : 0
      };
      return next;
    });
    setActiveSearch(null);
    setSearchQuery('');
    setValidationError(null);
  };

  // Direct edit of fields
  const handleItemFieldChange = (index: number, field: keyof OutboundItemInput, value: any) => {
    setItems(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
    setValidationError(null);
  };

  // Download Smart Excel Template populated with REAL in-stock products of the selected warehouse
  const handleDownloadTemplate = async () => {
    const { Workbook } = await import('exceljs');
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Phieu xuat kho');
    const headers = ['STT', 'SKU', 'TenSanPham', 'DonViTinh', 'SoLuong', 'DonGia', 'NguoiNhan', 'SDT', 'DiaChi', 'LyDoXuat'];
    sheet.addRow(headers);
    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    sheet.columns.forEach(col => { col.width = 20; });

    const inStockProducts = productCatalog
      .map(p => ({ ...p, stock: getProductStock(p.sku, p.id) }))
      .filter(p => p.stock > 0)
      .sort((a, b) => b.stock - a.stock);

    const sampleRows = inStockProducts.slice(0, 3);
    if (sampleRows.length > 0) {
      sampleRows.forEach((p, idx) => {
        const price = transactionType === 'XUAT_BAN_FEFO' ? p.price : 0;
        sheet.addRow([
          idx + 1,
          p.sku,
          p.name,
          p.unit,
          1,
          price,
          requesterName || '',
          receiverPhone || '',
          destination || '',
          reason || '',
        ]);
      });
    } else {
      sheet.addRow([1, 'SKU-MAU-01', 'Sản phẩm mẫu', 'Cái', 1, 0, requesterName || '', receiverPhone || '', destination || '', reason || '']);
    }

    const refSheet = workbook.addWorksheet(`Ton kho ${warehouseCode}`);
    refSheet.addRow(['SKU', 'Tên sản phẩm', 'Đơn vị', 'Tồn khả dụng', 'Đơn giá bán (₫)']);
    refSheet.getRow(1).font = { bold: true };
    refSheet.columns.forEach(col => { col.width = 24; });
    inStockProducts.forEach(p => {
      refSheet.addRow([p.sku, p.name, p.unit, p.stock, p.price]);
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer]));
    const link = document.createElement('a');
    link.href = url;
    link.download = `Mau_Phieu_Xuat_${warehouseCode}.xlsx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Parse Uploaded Excel (.xlsx) or CSV File
  const processUploadedFile = async (file: File) => {
    setUploadedFileName(file.name);
    setUploadError(null);

    try {
      let rows: string[][] = [];
      if (/\.xlsx$/i.test(file.name)) {
        const { Workbook } = await import('exceljs');
        const workbook = new Workbook();
        await workbook.xlsx.load(await file.arrayBuffer());
        const sheet = workbook.worksheets[0];
        if (!sheet) throw new Error('Không tìm thấy trang tính trong tệp Excel.');
        sheet.eachRow({ includeEmpty: false }, row => {
          const vals: string[] = [];
          row.eachCell({ includeEmpty: true }, cell => {
            vals.push((cell.text ?? String(cell.value ?? '')).trim());
          });
          if (vals.some(v => v)) rows.push(vals);
        });
      } else {
        rows = csvRows(await file.text());
      }

      if (rows.length <= 1) {
        setUploadError('File rỗng hoặc không có dữ liệu hàng!');
        return;
      }

      const header = rows[0].map(h => h.toLowerCase().trim());
      const colIdx = (keys: string[], fallback: number) => {
        const found = header.findIndex(h => keys.some(k => h.includes(k)));
        return found >= 0 ? found : fallback;
      };

      const skuCol = colIdx(['sku', 'ma'], 1);
      const nameCol = colIdx(['ten', 'name'], 2);
      const unitCol = colIdx(['donvi', 'dvt', 'unit'], 3);
      const qtyCol = colIdx(['soluong', 'qty', 'sl'], 4);
      const priceCol = colIdx(['dongia', 'gia', 'price'], 5);
      const recCol = colIdx(['nguoinhan', 'receiver'], 6);
      const phoneCol = colIdx(['sdt', 'dienthoai', 'phone'], 7);
      const destCol = colIdx(['diachi', 'diemden', 'address'], 8);
      const reasonCol = colIdx(['lydo', 'reason'], 9);

      const parsed: OutboundItemInput[] = [];
      let extractedDest = '';
      let extractedReceiver = '';
      let extractedPhone = '';
      let extractedReason = '';

      for (let i = 1; i < rows.length; i++) {
        const cols = rows[i];
        const rawSku = (cols[skuCol] || '').trim();
        const rawName = (cols[nameCol] || '').trim();
        if (!rawSku && !rawName) continue;

        const matchedProd = rawSku
          ? productCatalog.find(p => p.sku.toLowerCase() === rawSku.toLowerCase())
          : productCatalog.find(p => p.name.toLowerCase() === rawName.toLowerCase());
        const sku = matchedProd?.sku || rawSku || `SKU-${i}`;
        const name = matchedProd?.name || rawName || sku;
        const unit = (cols[unitCol] || '').trim() || matchedProd?.unit || 'Cái';
        const qty = Math.max(1, parseInt(cols[qtyCol] || '1', 10) || 1);
        const parsedPrice = parseFloat(cols[priceCol] || '');
        const price = !Number.isNaN(parsedPrice)
          ? parsedPrice
          : transactionType === 'XUAT_BAN_FEFO'
          ? (matchedProd?.price || 0)
          : 0;

        if (cols[recCol]?.trim()) extractedReceiver = cols[recCol].trim();
        if (cols[phoneCol]?.trim()) extractedPhone = cols[phoneCol].trim();
        if (cols[destCol]?.trim()) extractedDest = cols[destCol].trim();
        if (cols[reasonCol]?.trim()) extractedReason = cols[reasonCol].trim();

        parsed.push({ productName: name, sku, unit, requestedQuantity: qty, unitPrice: price });
      }

      if (parsed.length === 0) {
        setUploadError('Không thể trích xuất sản phẩm từ file. Vui lòng dùng đúng file mẫu!');
        return;
      }

      setFileParsedItems(parsed);
      if (extractedReceiver && !requesterName) setRequesterName(extractedReceiver);
      if (extractedPhone && !receiverPhone) setReceiverPhone(extractedPhone);
      if (extractedDest && !destination) setDestination(extractedDest);
      if (extractedReason) setReason(extractedReason);

      // Immediate strict stock & SKU check upon file load
      const qtyBySku = new Map<string, { name: string; req: number; unit: string }>();
      for (const pItem of parsed) {
        const prev = qtyBySku.get(pItem.sku);
        if (prev) prev.req += pItem.requestedQuantity;
        else qtyBySku.set(pItem.sku, { name: pItem.productName, req: pItem.requestedQuantity, unit: pItem.unit });
      }
      const fileIssues: string[] = [];
      for (const [sku, info] of qtyBySku.entries()) {
        const inCatalog = productCatalog.some(p => p.sku.toLowerCase() === sku.toLowerCase());
        const avail = getProductStock(sku);
        if (!inCatalog) {
          fileIssues.push(`Mã "${sku}" (${info.name}) không tồn tại trong danh mục sản phẩm.`);
        } else if (avail <= 0 || info.req > avail) {
          fileIssues.push(`"${info.name}" (${sku}): Kho ${warehouseCode} còn ${avail} ${info.unit}, file yêu cầu ${info.req}.`);
        }
      }
      if (fileIssues.length > 0) {
        setUploadError(`Kiểm tra tồn kho tại ${warehouseCode} chưa đạt:\n• ${fileIssues.join('\n• ')}`);
      }
    } catch (err: any) {
      setUploadError(err?.message || 'Lỗi đọc file! Vui lòng kiểm tra định dạng .xlsx hoặc .csv.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void processUploadedFile(file);
  };

  // Submit Handler with Stock Shortage & Input Verification
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !operatorName) return setValidationError('Vui lòng đăng nhập lại để lập phiếu xuất.');
    setValidationError(null);

    const trimmedName = requesterName.trim();
    const normalizedPhone = receiverPhone.replace(/[\s.-]/g, '');
    const trimmedDest = destination.trim();

    const nameErr = validateRequesterName(requesterName);
    const phoneErr = validateReceiverPhone(receiverPhone);
    const destErr = validateDestination(destination);
    setFieldErrors({ requesterName: nameErr, receiverPhone: phoneErr, destination: destErr });

    if (nameErr || phoneErr || destErr) {
      setValidationError(nameErr || phoneErr || destErr);
      return;
    }

    const finalItems = activeTab === 'FILE' && fileParsedItems.length > 0 ? fileParsedItems : items;

    if (!finalItems.length) {
      setValidationError('Vui lòng thêm ít nhất 1 mặt hàng xuất kho!');
      return;
    }

    for (const it of finalItems) {
      if (!Number.isFinite(it.requestedQuantity) || it.requestedQuantity < 1) {
        setValidationError(`Số lượng xuất của "${it.productName || it.sku}" phải lớn hơn hoặc bằng 1.`);
        return;
      }
      if (!Number.isFinite(it.unitPrice) || it.unitPrice < 0) {
        setValidationError(`Đơn giá của "${it.productName || it.sku}" không được âm.`);
        return;
      }
    }

    // 4. Check for Stock Shortages & Anomalies (aggregate quantities per SKU)
    const qtyBySku = new Map<string, { name: string; requested: number }>();
    for (const it of finalItems) {
      const prev = qtyBySku.get(it.sku);
      if (prev) prev.requested += it.requestedQuantity;
      else qtyBySku.set(it.sku, { name: it.productName || it.sku, requested: it.requestedQuantity });
    }
    const shortageItems: { name: string; sku: string; requested: number; available: number }[] = [];
    for (const [sku, info] of qtyBySku.entries()) {
      const available = getProductStock(sku);
      if (info.requested > available || available <= 0) {
        shortageItems.push({
          name: info.name,
          sku,
          requested: info.requested,
          available
        });
      }
    }

    if (shortageItems.length > 0) {
      const errorMsg = `CẢNH BÁO THIẾU HỤT TỒN KHO:\n` + shortageItems.map(s => `• ${s.name} (${s.sku}): Tồn kho ${warehouseCode} chỉ còn ${s.available}, yêu cầu xuất ${s.requested}!`).join('\n') + `\n\nVui lòng điều chỉnh số lượng xuất hoặc kiểm tra lại tồn kho.`;
      setValidationError(errorMsg);
      alert(errorMsg);
      return;
    }

    // Warn if non-sale transaction has non-zero unitPrice
    if (transactionType !== 'XUAT_BAN_FEFO' && finalItems.some((it) => Number(it.unitPrice || 0) > 0)) {
      setPriceWarningOpen(true);
      return;
    }

    await executeCreateOrder(finalItems);
  };

  const executeCreateOrder = async (finalItems: OutboundItemInput[]) => {
    const trimmedName = requesterName.trim();
    const normalizedPhone = receiverPhone.replace(/[\s.-]/g, '');
    const trimmedDest = destination.trim();
    const calcTotal = finalItems.reduce((sum, it) => sum + (it.requestedQuantity * it.unitPrice), 0);

    if (submitting) return;
    setSubmitting(true);
    try {
      if (transactionType === 'XUAT_BAN_FEFO') {
        const ecomPayload = {
          customerName: trimmedName,
          customerPhone: normalizedPhone,
          customerAddress: trimmedDest,
          deliveryMethod: 'delivery',
          shippingLat: coords?.lat,
          shippingLng: coords?.lng,
          assignedWarehouseCode: warehouseCode,
          totalAmount: calcTotal,
          paymentStatus: isPaid ? 'PAID' : 'UNPAID',
          paymentMethod: isPaid ? 'vnpay' : 'cod',
          note: `[Lý do: ${reason}]${notes ? ' - Ghi chú: ' + notes : ''}`,
          idempotencyKey: `web-outbound-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          items: finalItems.map(it => {
            const matched = productCatalog.find(p => p.sku === it.sku);
            return {
              productId: matched?.id || it.sku,
              sku: it.sku,
              productName: it.productName,
              unit: it.unit,
              quantity: it.requestedQuantity,
              price: it.unitPrice,
            };
          }),
        };

        const res = await fetch(`${getApiHost(3004)}/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify(ecomPayload),
        });

        const created = await res.json().catch(() => ({}));
        if (!res.ok || !created?.id) {
          setValidationError(`Lỗi tạo đơn ECOM: ${created?.message || 'Thất bại'}`);
          return;
        }

        // Chờ đồng bộ sang outbound-service để UI hiển thị ngay phiếu ECOMM-...
        const ecomCode = `ECOMM-${String(created.id).slice(0, 8).toUpperCase()}`;
        let syncedOutbound: any = null;
        for (let attempt = 0; attempt < 5; attempt++) {
          const checkRes = await fetch(`${getApiHost(3007)}/outbound-orders/${encodeURIComponent(ecomCode)}`).catch(() => null);
          if (checkRes && checkRes.ok) {
            const ob = await checkRes.json().catch(() => null);
            if (ob?.id) {
              syncedOutbound = ob;
              break;
            }
          }
          await new Promise(r => setTimeout(r, 250));
        }

        onSuccess(syncedOutbound || { ...created, orderCode: ecomCode });
        onClose();
        return;
      }

      const payload = {
        warehouseCode,
        warehouseId: warehouseCode,
        requesterName: trimmedName,
        customerPhone: normalizedPhone,
        destination: `${trimmedDest} (SĐT: ${normalizedPhone})`,
        latitude: coords?.lat,
        longitude: coords?.lng,
        notes: `[${transactionType}] [Lý do: ${reason}] ${notes ? '- Ghi chú: ' + notes : ''}`,
        totalAmount: calcTotal,
        paymentStatus: isPaid ? 'PAID' : 'UNPAID',
        paymentMethod: isPaid ? 'BANK_TRANSFER' : 'COD',
        items: finalItems.map(it => ({
          sku: it.sku,
          productName: it.productName,
          requestedQuantity: it.requestedQuantity,
          unit:it.unit,
          unitPrice: it.unitPrice
        }))
      };

      const res = await fetch(`${getApiHost(3007)}/outbound-orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const newOrder = await res.json();
        onSuccess(newOrder);
        onClose();
      } else {
        const err = await res.json().catch(() => ({}));
        setValidationError(`Lỗi tạo phiếu xuất: ${err.message || 'Thất bại'}`);
      }
    } catch (err) {
      console.error(err);
      setValidationError('Có lỗi xảy ra khi tạo phiếu xuất kho');
    } finally { setSubmitting(false); }
  };

  const currentItems = activeTab === 'FILE' && fileParsedItems.length > 0 ? fileParsedItems : items;
  const totalQty = currentItems.reduce((s, i) => s + (Number(i.requestedQuantity) || 0), 0);
  const totalAmount = currentItems.reduce((s, i) => s + ((Number(i.requestedQuantity) || 0) * (Number(i.unitPrice) || 0)), 0);

  return (
    <div 
      onClick={() => {
        setActiveSearch(null);
        onClose();
      }}
      style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
        padding: '20px',
        cursor: 'pointer',
      }}
    >
      <div 
        onClick={e => e.stopPropagation()}
        style={{
          cursor: 'default',
          background: '#fff',
          borderRadius: '20px',
          maxWidth: '980px',
          width: '100%',
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          border: '1px solid #e2e8f0',
          overflow: 'hidden'
        }}
      >
        {/* Header */}
        <div style={{
          padding: '18px 24px',
          background: '#0f766e',
          color: '#fff',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <FileText size={24} />
            <div>
              <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Tạo Yêu Cầu Xuất Kho (Mẫu số 02 - VT)</h3>
              <p style={{ margin: '2px 0 0 0', fontSize: '0.8rem', opacity: 0.9 }}>
                Lập phiếu xuất kho theo quy định Thông tư 200/2014/TT-BTC & kiểm soát tồn kho thực tế
              </p>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
            <X size={22} />
          </button>
        </div>

        {/* Tab Switcher */}
        <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', padding: '6px 24px' }}>
          <button
            type="button"
            onClick={() => setActiveTab('MANUAL')}
            style={{
              padding: '10px 20px',
              border: 'none',
              background: 'none',
              fontWeight: 800,
              fontSize: '0.9rem',
              cursor: 'pointer',
              color: activeTab === 'MANUAL' ? '#0f766e' : '#64748b',
              borderBottom: activeTab === 'MANUAL' ? '3px solid #0f766e' : '3px solid transparent',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <FileText size={16} /> 1. Nhập danh mục mặt hàng
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('FILE')}
            style={{
              padding: '10px 20px',
              border: 'none',
              background: 'none',
              fontWeight: 800,
              fontSize: '0.9rem',
              cursor: 'pointer',
              color: activeTab === 'FILE' ? '#0f766e' : '#64748b',
              borderBottom: activeTab === 'FILE' ? '3px solid #0f766e' : '3px solid transparent',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Upload size={16} /> 2. Nhập từ File Excel / CSV
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} style={{ flex: 1, overflowY: 'auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          
          {/* Validation Alert Banner */}
          {validationError && (
            <div style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '12px',
              padding: '12px 16px',
              color: '#991b1b',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '10px',
              fontSize: '0.875rem',
              whiteSpace: 'pre-line'
            }}>
              <AlertTriangle size={20} color="#dc2626" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <p style={{ margin: 0, fontWeight: 700 }}>Cảnh báo không đủ điều kiện xuất kho:</p>
                <div style={{ marginTop: '4px' }}>{validationError}</div>
              </div>
            </div>
          )}

          {/* General Information Card */}
          <div style={{ background: '#f8fafc', padding: '18px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
            <h4 style={{ margin: '0 0 14px 0', fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Building size={16} color="#0f766e" /> Thông Tin Phiếu Xuất & Địa Điểm Kho
            </h4>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Hình Thức Xuất Kho *
                </label>
                <select
                  value={transactionType}
                  onChange={e => {
                    const nextType = e.target.value as 'XUAT_BAN_FEFO' | 'DIEU_CHUYEN' | 'TRA_HANG_NCC' | 'XUAT_HUY';
                    setTransactionType(nextType);
                    setIsPaid(false);
                    if (nextType === 'XUAT_BAN_FEFO') {
                      setReason('Xuất bán hàng thương mại điện tử (E-Commerce)');
                      setItems(prev => prev.map(it => {
                        const prod = productCatalog.find(p => p.sku === it.sku);
                        return { ...it, unitPrice: prod ? prod.price : it.unitPrice };
                      }));
                    } else {
                      setItems(prev => prev.map(it => ({ ...it, unitPrice: 0 })));
                      if (nextType === 'DIEU_CHUYEN') {
                        setReason('Xuất điều chuyển nội bộ giữa các kho');
                        const branchAddrMap: Record<string, { dest: string; lat: number; lng: number }> = {
                          'WH-001': { dest: '12 Tô Ký, Tân Chánh Hiệp, Quận 12, TP.HCM', lat: 10.8672, lng: 106.6412 },
                          'WH-002': { dest: '1 Võ Văn Ngân, Linh Chiểu, TP. Thủ Đức, TP.HCM', lat: 10.8504, lng: 106.7719 },
                          'WH-005': { dest: '150 Điện Biên Phủ, Phường 17, Bình Thạnh, TP.HCM', lat: 10.8033, lng: 106.6997 },
                          'WH-006': { dest: '350 Quang Trung, Phường 10, Gò Vấp, TP.HCM', lat: 10.8385, lng: 106.6660 },
                        };
                        const b = branchAddrMap[targetBranchCode];
                        if (b) {
                          setDestination(b.dest);
                          setCoords({ lat: b.lat, lng: b.lng });
                        }
                      } else if (nextType === 'TRA_HANG_NCC') {
                        setReason('Xuất trả hàng lỗi / cận hạn cho nhà cung cấp');
                        setSelectedSupplierId('');
                        setRequesterName('');
                        setReceiverPhone('');
                        setDestination('');
                        setCoords(null);
                      } else if (nextType === 'XUAT_HUY') {
                        setReason('Xuất tiêu hủy hàng hết hạn / hư hỏng');
                        setDestination('');
                        setCoords(null);
                      }
                    }
                  }}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 700, background: '#fff', color: '#1e293b' }}
                >
                  <option value="XUAT_BAN_FEFO">1. Xuất bán hàng (Ưu tiên hạn dùng)</option>
                  <option value="DIEU_CHUYEN">2. Điều chuyển chi nhánh</option>
                  <option value="TRA_HANG_NCC">3. Trả hàng lỗi cho NCC</option>
                  <option value="XUAT_HUY">4. Xuất tiêu hủy sản phẩm</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Kho Xuất Hàng *
                </label>
                <select
                  value={lockedWarehouseCode || warehouseCode}
                  disabled={Boolean(lockedWarehouseCode)}
                  onChange={e => {
                    if (!lockedWarehouseCode) setWarehouseCode(e.target.value);
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontWeight: 600,
                    background: lockedWarehouseCode ? '#f1f5f9' : '#fff',
                    color: '#0f766e',
                    cursor: lockedWarehouseCode ? 'not-allowed' : 'pointer',
                  }}
                >
                  {[
                    { code: 'WH-006', label: 'Kho Gò Vấp (WH-006) - 350 Quang Trung' },
                    { code: 'WH-001', label: 'Kho Quận 12 (WH-001) - 12 Tô Ký' },
                    { code: 'WH-002', label: 'Kho Thủ Đức (WH-002) - 1 Võ Văn Ngân' },
                    { code: 'WH-005', label: 'Kho Bình Thạnh (WH-005) - 150 Điện Biên Phủ' },
                  ]
                    .filter(w => !lockedWarehouseCode || w.code === lockedWarehouseCode)
                    .map(w => (
                      <option key={w.code} value={w.code}>{w.label}</option>
                    ))}
                </select>
              </div>

              {transactionType === 'TRA_HANG_NCC' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Chọn Nhà Cung Cấp (Từ Hệ Thống) *
                  </label>
                  <select
                    value={selectedSupplierId}
                    onChange={e => {
                      const id = e.target.value;
                      setSelectedSupplierId(id);
                      setItems([{ sku: '', productName: '', unit: '', requestedQuantity: 1, unitPrice: 0 }]);
                      setActiveSearch(null);
                      setSearchQuery('');
                      const sup = suppliers.find(s => s.id === id);
                      if (sup) {
                        setRequesterName(sup.name || '');
                        setReceiverPhone(sup.phone || '');
                        setDestination(sup.address || '');
                        setCoords(null);
                        setFieldErrors(prev => ({
                          ...prev,
                          requesterName: validateRequesterName(sup.name || ''),
                          receiverPhone: sup.phone ? validateReceiverPhone(sup.phone) : '',
                          destination: sup.address ? validateDestination(sup.address) : '',
                        }));
                      }
                    }}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 600, background: '#fff', color: '#0f766e' }}
                  >
                    <option value="">-- Chọn nhà cung cấp --</option>
                    {suppliers.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}{s.phone ? ` (${s.phone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  {transactionType === 'DIEU_CHUYEN'
                    ? 'Người Phụ Trách Nhận (Chi Nhánh) *'
                    : transactionType === 'TRA_HANG_NCC'
                    ? 'Tên Nhà Cung Cấp / Người Nhận Trả *'
                    : transactionType === 'XUAT_HUY'
                    ? 'Đơn Vị / Người Giám Sát Tiêu Hủy *'
                    : 'Họ và Tên Người Nhận Hàng *'}
                </label>
                <input
                  required
                  type="text"
                  value={requesterName}
                  onChange={e => {
                    const val = e.target.value;
                    setRequesterName(val);
                    setFieldErrors(prev => ({ ...prev, requesterName: validateRequesterName(val) }));
                  }}
                  placeholder={
                    transactionType === 'DIEU_CHUYEN'
                      ? 'VD: Trần Minh (Quản lý kho nhận)'
                      : transactionType === 'TRA_HANG_NCC'
                      ? 'VD: Công ty CP Sữa Đà Lạt'
                      : transactionType === 'XUAT_HUY'
                      ? 'VD: Trạm xử lý Đa Phước / Nguyễn Văn B'
                      : 'Nhập họ và tên người nhận...'
                  }
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: `1px solid ${fieldErrors.requesterName ? '#dc2626' : '#cbd5e1'}`, fontSize: '0.9rem' }}
                />
                {fieldErrors.requesterName && (
                  <div style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '4px' }}>{fieldErrors.requesterName}</div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  {transactionType === 'TRA_HANG_NCC'
                    ? 'SĐT Liên Hệ NCC *'
                    : transactionType === 'XUAT_HUY'
                    ? 'SĐT Người Giám Sát *'
                    : 'Số Điện Thoại Người Nhận *'}
                </label>
                <input
                  required
                  type="text"
                  value={receiverPhone}
                  onChange={e => {
                    const val = e.target.value;
                    setReceiverPhone(val);
                    setFieldErrors(prev => ({ ...prev, receiverPhone: validateReceiverPhone(val) }));
                  }}
                  placeholder="Nhập SĐT 10 số (VD: 0908123456)..."
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: `1px solid ${fieldErrors.receiverPhone ? '#dc2626' : '#cbd5e1'}`, fontSize: '0.9rem' }}
                />
                {fieldErrors.receiverPhone && (
                  <div style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '4px' }}>{fieldErrors.receiverPhone}</div>
                )}
              </div>

              {transactionType === 'DIEU_CHUYEN' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Kho / Chi Nhánh Đích *
                  </label>
                  <select
                    value={targetBranchCode}
                    onChange={e => {
                      const code = e.target.value;
                      setTargetBranchCode(code);
                      const branchAddrMap: Record<string, { dest: string; lat: number; lng: number }> = {
                        'WH-001': { dest: '12 Tô Ký, Tân Chánh Hiệp, Quận 12, TP.HCM', lat: 10.8672, lng: 106.6412 },
                        'WH-002': { dest: '1 Võ Văn Ngân, Linh Chiểu, TP. Thủ Đức, TP.HCM', lat: 10.8504, lng: 106.7719 },
                        'WH-005': { dest: '150 Điện Biên Phủ, Phường 17, Bình Thạnh, TP.HCM', lat: 10.8033, lng: 106.6997 },
                        'WH-006': { dest: '350 Quang Trung, Phường 10, Gò Vấp, TP.HCM', lat: 10.8385, lng: 106.6660 },
                      };
                      const b = branchAddrMap[code];
                      if (b) {
                        setDestination(b.dest);
                        setCoords({ lat: b.lat, lng: b.lng });
                        setFieldErrors(prev => ({ ...prev, destination: '' }));
                      }
                    }}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 600, background: '#fff' }}
                  >
                    <option value="WH-001">Kho Quận 12 (WH-001)</option>
                    <option value="WH-002">Kho Thủ Đức (WH-002)</option>
                    <option value="WH-005">Kho Bình Thạnh (WH-005)</option>
                    <option value="WH-006">Kho Gò Vấp (WH-006)</option>
                  </select>
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Lý Do Xuất Kho *
                </label>
                <select
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem', background: '#fff' }}
                >
                  {transactionType === 'XUAT_BAN_FEFO' && (
                    <>
                      <option value="Xuất bán hàng thương mại điện tử (E-Commerce)">Xuất bán hàng thương mại điện tử (E-Commerce)</option>
                      <option value="Xuất bán buôn cho đại lý / cửa hàng">Xuất bán buôn cho đại lý / cửa hàng</option>
                    </>
                  )}
                  {transactionType === 'DIEU_CHUYEN' && (
                    <option value="Xuất điều chuyển nội bộ giữa các kho">Xuất điều chuyển nội bộ giữa các kho</option>
                  )}
                  {transactionType === 'TRA_HANG_NCC' && (
                    <>
                      <option value="Xuất trả hàng lỗi / cận hạn cho nhà cung cấp">Xuất trả hàng lỗi / cận hạn cho nhà cung cấp</option>
                      <option value="Xuất trả hàng không đạt kiểm định QC">Xuất trả hàng không đạt kiểm định QC</option>
                    </>
                  )}
                  {transactionType === 'XUAT_HUY' && (
                    <>
                      <option value="Xuất tiêu hủy hàng hết hạn / hư hỏng">Xuất tiêu hủy hàng hết hạn / hư hỏng</option>
                      <option value="Xuất hủy hàng bị vỡ / biến chất">Xuất hủy hàng bị vỡ / biến chất</option>
                    </>
                  )}
                </select>
              </div>

              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  {transactionType === 'DIEU_CHUYEN'
                    ? 'Địa Chỉ Kho Nhận *'
                    : transactionType === 'TRA_HANG_NCC'
                    ? 'Địa Chỉ Trả Hàng NCC *'
                    : transactionType === 'XUAT_HUY'
                    ? 'Địa Điểm Tiêu Hủy *'
                    : 'Địa Chỉ Điểm Đến / Giao Hàng *'}
                </label>
                <AddressPicker
                  key={
                    transactionType === 'DIEU_CHUYEN'
                      ? `branch-${targetBranchCode}`
                      : transactionType === 'TRA_HANG_NCC'
                      ? `sup-${selectedSupplierId}`
                      : transactionType
                  }
                  initialAddress={destination}
                  placeholder="Nhập địa chỉ để gợi ý vị trí chính xác..."
                  onAddressChange={(addr, c) => {
                    setDestination(addr);
                    if (c) setCoords(c);
                    setFieldErrors(prev => ({ ...prev, destination: validateDestination(addr) }));
                  }}
                />
                {fieldErrors.destination && (
                  <div style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '4px' }}>{fieldErrors.destination}</div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Người Lập Phiếu
                </label>
                <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>
                  {operatorName || 'Chưa đăng nhập'}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Ghi Chú Đơn Xuất
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Yêu cầu đóng gói, giờ giao..."
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
                />
              </div>
            </div>
          </div>

          {/* TAB 1: MANUAL ITEM ENTRY WITH SEARCH & SHORTAGE ALERTS */}
          {activeTab === 'MANUAL' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Package size={16} color="#0f766e" /> Danh Mục Mặt Hàng Xuất Kho ({items.length})
                </h4>

                <button
                  type="button"
                  onClick={handleAddItem}
                  style={{
                    padding: '6px 14px', borderRadius: '8px',
                    background: '#f0fdfa', color: '#0f766e', fontWeight: 800, fontSize: '0.85rem',
                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', border: '1px solid #99f6e4'
                  }}
                >
                  <Plus size={14} /> Thêm Dòng
                </button>
              </div>

              <div style={{ border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'visible' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                    <tr>
                      <th style={{ padding: '10px 10px', width: '32px', textAlign: 'center' }}>STT</th>
                      <th style={{ padding: '10px 12px', minWidth: '260px' }}>Tên Sản Phẩm</th>
                      <th style={{ padding: '10px 12px', width: '170px' }}>Mã Sản Phẩm</th>
                      <th style={{ padding: '10px 8px', width: '60px', textAlign: 'center' }}>ĐVT</th>
                      <th style={{ padding: '10px 8px', width: '130px', textAlign: 'center' }}>Tồn Kho / SL Xuất</th>
                      <th style={{ padding: '10px 10px', width: '100px', textAlign: 'right' }}>Đơn Giá (₫)</th>
                      <th style={{ padding: '10px 10px', width: '110px', textAlign: 'right' }}>Thành Tiền (₫)</th>
                      <th style={{ padding: '10px 8px', width: '34px', textAlign: 'center' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, idx) => {
                      const itemTotal = (it.requestedQuantity || 0) * (it.unitPrice || 0);
                      const isNameActive = activeSearch?.index === idx && activeSearch?.field === 'name';
                      const isSkuActive = activeSearch?.index === idx && activeSearch?.field === 'sku';
                      
                      const hasProduct = Boolean(it.sku && it.sku.trim().length > 0);
                      const availableStock = hasProduct ? getProductStock(it.sku) : 0;
                      const isShortage = hasProduct && ((it.requestedQuantity || 0) > availableStock || availableStock <= 0);

                      return (
                        <tr 
                          key={idx} 
                          style={{ 
                            borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none',
                            background: isShortage ? '#fff5f5' : 'transparent'
                          }}
                        >
                          <td style={{ padding: '8px 10px', textAlign: 'center', fontWeight: 700, color: '#64748b' }}>{idx + 1}</td>
                          
                          {/* PRODUCT NAME INPUT */}
                          <td style={{ padding: '8px 12px', position: 'relative' }}>
                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                              <input
                                type="text"
                                value={isNameActive ? searchQuery : it.productName}
                                placeholder="Nhập tên sản phẩm để tìm kiếm..."
                                onFocus={() => {
                                  setActiveSearch({ index: idx, field: 'name' });
                                  setSearchQuery('');
                                }}
                                onChange={e => {
                                  setSearchQuery(e.target.value);
                                  handleItemFieldChange(idx, 'productName', e.target.value);
                                }}
                                style={{
                                  width: '100%',
                                  padding: '7px 28px 7px 10px',
                                  borderRadius: '8px',
                                  border: isNameActive ? '2px solid #0f766e' : (isShortage ? '1.5px solid #ef4444' : '1px solid #cbd5e1'),
                                  fontSize: '0.85rem',
                                  fontWeight: 600,
                                  color: '#0f172a',
                                  background: '#fff',
                                  outline: 'none'
                                }}
                              />
                              <Search size={14} color="#94a3b8" style={{ position: 'absolute', right: '10px', pointerEvents: 'none' }} />
                            </div>

                            {/* Shortage warning */}
                            {isShortage && (
                              <div style={{ fontSize: '0.72rem', color: '#dc2626', fontWeight: 700, marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <AlertTriangle size={12} /> Kho {warehouseCode} chỉ còn {availableStock} {it.unit}. Vượt quá tồn khả dụng!
                              </div>
                            )}

                            {/* SEARCH DROPDOWN: ONLY OPENS WHEN USER TYPES */}
                            {isNameActive && searchQuery.trim().length > 0 && (
                              <div 
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '12px',
                                  right: '12px',
                                  zIndex: 9999,
                                  background: '#fff',
                                  borderRadius: '10px',
                                  boxShadow: '0 12px 28px -4px rgba(0, 0, 0, 0.25)',
                                  border: '1px solid #0f766e',
                                  maxHeight: '260px',
                                  overflowY: 'auto',
                                  marginTop: '4px'
                                }}
                              >
                                {filteredCatalog.length === 0 ? (
                                  <div style={{ padding: '14px', fontSize: '0.8rem', color: '#94a3b8', textAlign: 'center' }}>
                                    Không tìm thấy sản phẩm khớp với "<b>{searchQuery}</b>"
                                  </div>
                                ) : (
                                  filteredCatalog.map(p => {
                                    const stock = getProductStock(p.sku, p.id);
                                    const hasStock = stock > 0;

                                    return (
                                      <div
                                        key={p.sku}
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          handleSelectProduct(idx, p);
                                        }}
                                        style={{
                                          padding: '9px 12px',
                                          borderBottom: '1px solid #f1f5f9',
                                          cursor: 'pointer',
                                          display: 'flex',
                                          justifyContent: 'space-between',
                                          alignItems: 'center',
                                          background: it.sku === p.sku ? '#f0fdfa' : '#fff'
                                        }}
                                        onMouseEnter={e => (e.currentTarget.style.background = '#f8fafc')}
                                        onMouseLeave={e => (e.currentTarget.style.background = it.sku === p.sku ? '#f0fdfa' : '#fff')}
                                      >
                                        <div>
                                          <p style={{ margin: 0, fontWeight: 700, color: '#0f172a', fontSize: '0.85rem' }}>{p.name}</p>
                                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '2px' }}>
                                            <span style={{ fontSize: '0.72rem', color: '#0f766e', fontFamily: 'monospace', fontWeight: 700, background: '#ccfbf1', padding: '1px 6px', borderRadius: '4px' }}>
                                              {p.sku}
                                            </span>
                                            {p.category && (
                                              <span style={{ fontSize: '0.7rem', color: '#64748b' }}>• {p.category}</span>
                                            )}
                                          </div>
                                        </div>

                                        <div style={{ textAlign: 'right' }}>
                                          <span style={{ 
                                            fontSize: '0.72rem', fontWeight: 800, padding: '2px 8px', borderRadius: '6px',
                                            background: hasStock ? '#dcfce7' : '#fee2e2',
                                            color: hasStock ? '#15803d' : '#b91c1c',
                                            display: 'inline-block', marginBottom: '2px'
                                          }}>
                                            {hasStock ? `Tồn: ${stock.toLocaleString('vi-VN')} ${p.unit}` : 'Hết hàng (0)'}
                                          </span>
                                          <span style={{ fontWeight: 800, color: '#ea580c', fontSize: '0.85rem', display: 'block' }}>
                                            {p.price.toLocaleString('vi-VN')} ₫
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </td>

                          {/* SKU INPUT */}
                          <td style={{ padding: '8px 12px', position: 'relative' }}>
                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                              <input
                                type="text"
                                value={isSkuActive ? searchQuery : it.sku}
                                placeholder="Nhập mã sản phẩm..."
                                onFocus={() => {
                                  setActiveSearch({ index: idx, field: 'sku' });
                                  setSearchQuery('');
                                }}
                                onChange={e => {
                                  setSearchQuery(e.target.value);
                                  handleItemFieldChange(idx, 'sku', e.target.value);
                                }}
                                style={{
                                  width: '100%',
                                  padding: '7px 24px 7px 8px',
                                  borderRadius: '8px',
                                  border: isSkuActive ? '2px solid #0f766e' : (isShortage ? '1.5px solid #ef4444' : '1px solid #cbd5e1'),
                                  fontFamily: 'monospace',
                                  fontSize: '0.8rem',
                                  fontWeight: 700,
                                  color: '#0f766e',
                                  background: '#f8fafc',
                                  outline: 'none'
                                }}
                              />
                              <ChevronDown size={13} color="#94a3b8" style={{ position: 'absolute', right: '8px', pointerEvents: 'none' }} />
                            </div>

                            {/* SKU SEARCH DROPDOWN: ONLY OPENS WHEN USER TYPES */}
                            {isSkuActive && searchQuery.trim().length > 0 && (
                              <div 
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '12px',
                                  width: '300px',
                                  zIndex: 9999,
                                  background: '#fff',
                                  borderRadius: '10px',
                                  boxShadow: '0 12px 28px -4px rgba(0, 0, 0, 0.25)',
                                  border: '1px solid #0f766e',
                                  maxHeight: '260px',
                                  overflowY: 'auto',
                                  marginTop: '4px'
                                }}
                              >
                                {filteredCatalog.length === 0 ? (
                                  <div style={{ padding: '12px', fontSize: '0.8rem', color: '#94a3b8', textAlign: 'center' }}>
                                    Không tìm thấy sản phẩm
                                  </div>
                                ) : (
                                  filteredCatalog.map(p => {
                                    const stock = getProductStock(p.sku, p.id);
                                    const hasStock = stock > 0;

                                    return (
                                      <div
                                        key={p.sku}
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          handleSelectProduct(idx, p);
                                        }}
                                        style={{
                                          padding: '8px 12px',
                                          borderBottom: '1px solid #f1f5f9',
                                          cursor: 'pointer',
                                          display: 'flex',
                                          justifyContent: 'space-between',
                                          alignItems: 'center',
                                          background: it.sku === p.sku ? '#f0fdfa' : '#fff'
                                        }}
                                        onMouseEnter={e => (e.currentTarget.style.background = '#f8fafc')}
                                        onMouseLeave={e => (e.currentTarget.style.background = it.sku === p.sku ? '#f0fdfa' : '#fff')}
                                      >
                                        <div>
                                          <p style={{ margin: 0, fontWeight: 700, color: '#0f766e', fontSize: '0.8rem', fontFamily: 'monospace' }}>{p.sku}</p>
                                          <p style={{ margin: '1px 0 0 0', fontSize: '0.75rem', color: '#64748b' }}>{p.name}</p>
                                        </div>
                                        <div style={{ textAlign: 'right' }}>
                                          <span style={{ fontSize: '0.7rem', color: hasStock ? '#16a34a' : '#dc2626', fontWeight: 700, display: 'block' }}>
                                            {hasStock ? `Tồn: ${stock}` : 'Hết hàng'}
                                          </span>
                                          <span style={{ fontWeight: 700, color: '#ea580c', fontSize: '0.8rem' }}>
                                            {p.price.toLocaleString('vi-VN')} ₫
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </td>

                          {/* UNIT (Read-only from catalog) */}
                          <td style={{ padding: '8px 8px' }}>
                            <input
                              type="text"
                              readOnly
                              tabIndex={-1}
                              value={it.unit || '—'}
                              title="Đơn vị tính lấy từ danh mục sản phẩm, không thể sửa"
                              style={{ width: '100%', padding: '6px 4px', borderRadius: '6px', border: '1px solid #e2e8f0', backgroundColor: '#f8fafc', color: '#475569', fontWeight: 600, textAlign: 'center', fontSize: '0.85rem', cursor: 'not-allowed', outline: 'none' }}
                            />
                          </td>

                          {/* STOCK & QUANTITY */}
                          <td style={{ padding: '8px 8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'center' }}>
                              <span style={{ 
                                fontSize: '0.75rem', fontWeight: 700, 
                                color: !hasProduct ? '#64748b' : availableStock > 0 ? '#15803d' : '#dc2626',
                                background: !hasProduct ? '#f1f5f9' : availableStock > 0 ? '#dcfce7' : '#fee2e2',
                                padding: '3px 6px', borderRadius: '6px'
                              }}>
                                {hasProduct ? `Tồn: ${availableStock}` : 'Tồn: —'}
                              </span>

                              <input
                                type="number"
                                min={1}
                                max={1000}
                                value={it.requestedQuantity}
                                onChange={e => handleItemFieldChange(idx, 'requestedQuantity', Math.min(1000, Math.max(1, parseInt(e.target.value, 10) || 1)))}
                                style={{ 
                                  width: '65px', padding: '6px 4px', borderRadius: '6px', 
                                  border: isShortage ? '2px solid #ef4444' : '1px solid #cbd5e1', 
                                  textAlign: 'center', fontWeight: 800, fontSize: '0.9rem',
                                  background: isShortage ? '#fff' : '#fff'
                                }}
                              />
                            </div>
                          </td>

                          {/* UNIT PRICE (VND vi-VN formatted) */}
                          <td style={{ padding: '8px 10px' }}>
                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={Number(it.unitPrice || 0).toLocaleString('vi-VN')}
                                onChange={e => {
                                  const rawDigits = e.target.value.replace(/\D/g, '');
                                  handleItemFieldChange(idx, 'unitPrice', rawDigits ? parseInt(rawDigits, 10) : 0);
                                }}
                                style={{ width: '100%', padding: '6px 20px 6px 6px', borderRadius: '6px', border: '1px solid #cbd5e1', textAlign: 'right', fontSize: '0.85rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                              />
                              <span style={{ position: 'absolute', right: '6px', fontSize: '0.75rem', color: '#64748b', pointerEvents: 'none' }}>₫</span>
                            </div>
                          </td>

                          {/* ITEM TOTAL */}
                          <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 900, color: '#0f766e', fontSize: '0.9rem' }}>
                            {itemTotal.toLocaleString('vi-VN')} ₫
                          </td>

                          {/* DELETE ROW */}
                          <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              style={{ background: 'none', border: 'none', color: '#be123c', cursor: 'pointer', padding: '4px' }}
                              title="Xóa dòng"
                            >
                              <Trash2 size={15} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: FILE UPLOAD (EXCEL/CSV) */}
          {activeTab === 'FILE' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f0fdfa', padding: '14px 18px', borderRadius: '12px', border: '1px solid #ccfbf1' }}>
                <div>
                  <h4 style={{ margin: 0, color: '#0f766e', fontWeight: 800, fontSize: '0.95rem' }}>File Mẫu Thông Minh (Excel .xlsx)</h4>
                  <p style={{ margin: '2px 0 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                    Tự động điền sẵn các sản phẩm đang còn tồn tại <b>{warehouseCode}</b> kèm sheet tra cứu tồn kho.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDownloadTemplate()}
                  style={{
                    padding: '8px 16px', borderRadius: '8px', border: 'none',
                    background: '#0f766e', color: '#fff', fontWeight: 700, fontSize: '0.85rem',
                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 2px 4px rgba(15,118,110,0.2)'
                  }}
                >
                  <Download size={16} /> Tải File Mẫu (.xlsx)
                </button>
              </div>

              {/* Dropzone */}
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                  e.preventDefault();
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) void processUploadedFile(dropped);
                }}
                style={{
                  border: '2px dashed #0f766e',
                  borderRadius: '16px',
                  padding: '30px 20px',
                  textAlign: 'center',
                  background: '#f8fafc',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease'
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.txt"
                  onChange={handleFileUpload}
                  style={{ display: 'none' }}
                />
                <Upload size={36} color="#0f766e" style={{ margin: '0 auto 10px' }} />
                <p style={{ margin: 0, fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>
                  {uploadedFileName ? `Đã chọn: ${uploadedFileName}` : 'Nhấn vào đây hoặc kéo thả file Excel / CSV'}
                </p>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Hỗ trợ .XLSX và .CSV (tự động nhận diện cột SKU, tên, số lượng, đơn giá, SĐT, địa chỉ)
                </p>
              </div>

              {uploadError && (
                <div style={{ background: '#ffe4e6', color: '#be123c', padding: '10px 14px', borderRadius: '8px', fontSize: '0.85rem', display: 'flex', alignItems: 'flex-start', gap: '8px', whiteSpace: 'pre-line', lineHeight: 1.45 }}>
                  <AlertCircle size={16} style={{ marginTop: '2px', flexShrink: 0 }} />
                  <div>{uploadError}</div>
                </div>
              )}

              {/* Parsed Items Preview */}
              {fileParsedItems.length > 0 && (
                <div>
                  <h4 style={{ margin: '0 0 10px 0', fontSize: '0.9rem', fontWeight: 800, color: '#0f766e', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CheckCircle2 size={16} /> Xem Trước Danh Sách Đọc Từ File ({fileParsedItems.length} sản phẩm)
                  </h4>
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                      <thead style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                        <tr>
                          <th style={{ padding: '8px 12px', width: '38px', textAlign: 'center' }}>STT</th>
                          <th style={{ padding: '8px 12px' }}>Tên Sản Phẩm</th>
                          <th style={{ padding: '8px 12px' }}>Mã Sản Phẩm</th>
                          <th style={{ padding: '8px 12px', textAlign: 'center' }}>ĐVT</th>
                          <th style={{ padding: '8px 12px', textAlign: 'center' }}>Tồn ({warehouseCode})</th>
                          <th style={{ padding: '8px 12px', textAlign: 'center' }}>Số Lượng</th>
                          <th style={{ padding: '8px 12px', textAlign: 'right' }}>Đơn Giá</th>
                          <th style={{ padding: '8px 12px', textAlign: 'right' }}>Thành Tiền</th>
                        </tr>
                      </thead>
                      <tbody>
                        {fileParsedItems.map((it, idx) => {
                          const inCatalog = productCatalog.some(p => p.sku.toLowerCase() === it.sku.toLowerCase());
                          const avail = getProductStock(it.sku);
                          const rowShortage = !inCatalog || avail <= 0 || it.requestedQuantity > avail;
                          return (
                            <tr key={idx} style={{ borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none', background: rowShortage ? '#fff5f5' : 'transparent' }}>
                              <td style={{ padding: '8px 12px', textAlign: 'center' }}>{idx + 1}</td>
                              <td style={{ padding: '8px 12px', fontWeight: 600 }}>{it.productName}</td>
                              <td style={{ padding: '8px 12px', fontFamily: 'monospace' }}>{it.sku}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'center' }}>{it.unit}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'center', fontWeight: 700, color: rowShortage ? '#dc2626' : '#15803d' }}>
                                {!inCatalog ? 'Sai mã' : `${avail}`}
                              </td>
                              <td style={{ padding: '8px 12px', textAlign: 'center', fontWeight: 700, color: rowShortage ? '#dc2626' : '#0f172a' }}>{it.requestedQuantity}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right' }}>{it.unitPrice.toLocaleString('vi-VN')} ₫</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 800, color: '#0f766e' }}>
                                {(it.requestedQuantity * it.unitPrice).toLocaleString('vi-VN')} ₫
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Summary, VietQR & Actions */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '16px',
            flexWrap: 'wrap',
            background: '#f8fafc',
            padding: '14px 18px',
            borderRadius: '14px',
            border: '1px solid #e2e8f0',
            marginTop: 'auto'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
              {totalAmount > 0 && (
                <button
                  type="button"
                  onClick={() => setQrZoomOpen(true)}
                  title="Bấm để phóng to mã QR thanh toán"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    background: '#ffffff',
                    padding: '6px 10px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <img
                    src={`https://img.vietqr.io/image/MB-0909123456-compact2.png?amount=${Math.round(totalAmount)}&addInfo=${encodeURIComponent(`CITYMART ${receiverPhone || 'XUATKHO'}`)}&accountName=${encodeURIComponent('CONG TY CITYMART')}`}
                    alt="QR thanh toán"
                    style={{ width: '68px', height: '68px', borderRadius: '6px', objectFit: 'contain', border: '1px solid #e2e8f0' }}
                  />
                  <div style={{ fontSize: '11.5px', color: '#334155', lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 700, color: '#0f766e', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span>Mã QR thanh toán</span>
                      <Maximize2 size={12} color="#0f766e" />
                    </div>
                    <div>Bấm để phóng to gửi khách</div>
                    <div style={{ fontSize: '10.5px', color: '#64748b' }}>Chưa trả vẫn tạo phiếu (COD)</div>
                  </div>
                </button>
              )}

              <div>
                <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                  Tổng Số Lượng: <b style={{ color: '#0f172a', fontSize: '0.95rem' }}>{totalQty} sản phẩm</b>
                </p>
                <p style={{ margin: '2px 0 6px 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Tổng Giá Trị Phiếu: <b style={{ color: '#ea580c', fontSize: '1.15rem' }}>{totalAmount.toLocaleString('vi-VN')} ₫</b>
                </p>
                {totalAmount > 0 && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: isPaid ? '#15803d' : '#475569', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={isPaid}
                      onChange={(e) => setIsPaid(e.target.checked)}
                    />
                    <span>{isPaid ? 'Khách đã thanh toán (0đ COD)' : 'Khách đã thanh toán trước'}</span>
                  </label>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={onClose}
                style={{ padding: '10px 18px', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 700 }}
              >
                Hủy Bỏ
              </button>
              <button
                type="submit" disabled={submitting}
                style={{
                  padding: '10px 24px', borderRadius: '10px', border: 'none',
                  background: '#0f766e', color: '#fff', cursor: 'pointer', fontWeight: 800,
                  fontSize: '0.95rem', boxShadow: '0 4px 10px rgba(15,118,110,0.3)',
                  display: 'flex', alignItems: 'center', gap: '6px'
                }}
              >
                <CheckCircle2 size={18} /> Tạo Phiếu Xuất Kho
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Modal phóng to mã QR thanh toán */}
      {qrZoomOpen && totalAmount > 0 && (
        <div
          onClick={() => setQrZoomOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            zIndex: 1300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              padding: '24px',
              maxWidth: '380px',
              width: '100%',
              textAlign: 'center',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
                Mã QR Thanh Toán Đơn Xuất
              </h4>
              <button
                type="button"
                onClick={() => setQrZoomOpen(false)}
                style={{ border: 'none', background: '#f1f5f9', borderRadius: '8px', padding: '6px', cursor: 'pointer' }}
              >
                <X size={18} color="#475569" />
              </button>
            </div>
            <img
              src={`https://img.vietqr.io/image/MB-0909123456-compact2.png?amount=${Math.round(totalAmount)}&addInfo=${encodeURIComponent(`CITYMART ${receiverPhone || 'XUATKHO'}`)}&accountName=${encodeURIComponent('CONG TY CITYMART')}`}
              alt="QR thanh toán phóng to"
              style={{ width: '260px', height: '260px', objectFit: 'contain', borderRadius: '12px', border: '1px solid #e2e8f0', margin: '0 auto' }}
            />
            <div style={{ marginTop: '12px', fontSize: '1.15rem', fontWeight: 800, color: '#ea580c' }}>
              {totalAmount.toLocaleString('vi-VN')} ₫
            </div>
            <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: '4px' }}>
              Nội dung: <b>CITYMART {receiverPhone || 'XUATKHO'}</b>
            </div>
            <button
              type="button"
              onClick={() => setQrZoomOpen(false)}
              style={{
                marginTop: '16px',
                width: '100%',
                padding: '10px',
                borderRadius: '10px',
                border: 'none',
                background: '#0f766e',
                color: '#fff',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Modal cảnh báo nếu nhập đơn giá > 0 ở hình thức không phải Xuất bán hàng */}
      {priceWarningOpen && (
        <div
          onClick={() => setPriceWarningOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            zIndex: 1300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              padding: '22px',
              maxWidth: '460px',
              width: '100%',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.3)',
              border: '1px solid #fde68a',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
              <AlertTriangle size={22} color="#d97706" />
              <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#92400e' }}>
                Xác nhận đơn giá xuất kho
              </h4>
            </div>
            <p style={{ margin: '0 0 16px 0', fontSize: '0.88rem', color: '#334155', lineHeight: 1.5 }}>
              Bạn đang chọn hình thức <b>{transactionType === 'DIEU_CHUYEN' ? 'Điều chuyển chi nhánh' : transactionType === 'TRA_HANG_NCC' ? 'Trả hàng lỗi cho NCC' : 'Xuất tiêu hủy sản phẩm'}</b> nhưng có mặt hàng đang có đơn giá lớn hơn 0 ₫ (Tổng: <b>{totalAmount.toLocaleString('vi-VN')} ₫</b>). Bạn muốn xử lý thế nào?
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const source = activeTab === 'FILE' && fileParsedItems.length > 0 ? fileParsedItems : items;
                  const zeroed = source.map(it => ({ ...it, unitPrice: 0 }));
                  setItems(prev => prev.map(it => ({ ...it, unitPrice: 0 })));
                  setPriceWarningOpen(false);
                  await executeCreateOrder(zeroed);
                }}
                style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0f766e',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Đặt đơn giá về 0 ₫ &amp; Tạo phiếu
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const source = activeTab === 'FILE' && fileParsedItems.length > 0 ? fileParsedItems : items;
                  setPriceWarningOpen(false);
                  await executeCreateOrder(source);
                }}
                style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid #d97706',
                  background: '#fffbeb',
                  color: '#92400e',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Giữ nguyên đơn giá &amp; Tạo phiếu
              </button>
              <button
                type="button"
                onClick={() => setPriceWarningOpen(false)}
                style={{
                  padding: '9px 14px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#475569',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Quay lại chỉnh sửa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
