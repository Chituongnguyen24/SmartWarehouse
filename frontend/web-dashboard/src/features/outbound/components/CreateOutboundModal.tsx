import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { 
  X, Plus, Trash2, Upload, Download, FileText, 
  Package, Building, AlertCircle, CheckCircle2,
  Search, ChevronDown, AlertTriangle, Info
} from 'lucide-react';
import { getApiHost } from '@/shared/utils/apiConfig';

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
  const [transactionType, setTransactionType] = useState<'XUAT_BAN_FEFO' | 'DIEU_CHUYEN' | 'TRA_HANG_NCC' | 'XUAT_HUY'>('XUAT_BAN_FEFO');
  const [warehouseCode, setWarehouseCode] = useState<string>(
    user?.role === 'WAREHOUSE_MANAGER' && user?.warehouseCode ? user.warehouseCode : defaultWarehouse
  );
  const [requesterName, setRequesterName] = useState<string>('Lê Chung');
  const [receiverPhone, setReceiverPhone] = useState<string>('0908123456');
  const [destination, setDestination] = useState<string>('18 Quang Trung, Phường 10, Gò Vấp, TP.HCM');
  const [reason, setReason] = useState<string>('Xuất bán hàng thương mại điện tử (E-Commerce)');
  const [notes, setNotes] = useState<string>('');
  const operatorName = user?.name?.trim() || user?.email;

  // Product Catalog & Live Stock Mapping by Warehouse
  const [productCatalog, setProductCatalog] = useState<ProductCatalogItem[]>([]);
  const [warehouseStockMap, setWarehouseStockMap] = useState<Record<string, number>>({});
  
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
        const res = await fetch(getApiHost(3011) + '/internal/inventory/warehouse-stock?skus=' +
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

  // Add Item Row
  const handleAddItem = () => {
    const defaultItem = productCatalog[0] || { sku: '', name: '', unit: 'Cái', price: 0, category: 'Hàng hóa' };
    setItems(prev => [
      ...prev,
      {
        sku: defaultItem.sku,
        productName: defaultItem.name,
        unit: defaultItem.unit,
        requestedQuantity: 1,
        unitPrice: defaultItem.price
      }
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
        unitPrice: product.price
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

  // Download Sample CSV Template
  const handleDownloadTemplate = () => {
    const csvContent = 
`STT,TenSanPham,SKU,DonViTinh,SoLuong,DonGia,DiemDen,NguoiNhan,LyDoXuat
1,Nước mắm Knorr chai 500ml,BEV-KNOR-500ML,Chai,5,27500,18 Quang Trung Gò Vấp,Lê Chung,Xuất bán hàng Online
2,Thịt heo Tulip 40% Less Sodium 340g,250108805,Hộp,2,115200,18 Quang Trung Gò Vấp,Lê Chung,Xuất bán hàng Online
3,Dây điện Cadivi 4.0 100m,DAYDIEN-CADIVI-4.0,Cuộn,3,1507000,18 Quang Trung Gò Vấp,Lê Chung,Xuất bán hàng Online`;

    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Mau_Phieu_Xuat_Kho_02VT.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  // Parse Uploaded CSV File
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadedFileName(file.name);
    setUploadError(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
        
        if (lines.length <= 1) {
          setUploadError('File rỗng hoặc không có dữ liệu hàng!');
          return;
        }

        const parsed: OutboundItemInput[] = [];
        let extractedDest = '';
        let extractedReceiver = '';
        let extractedReason = '';

        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',').map(c => c.trim().replace(/^"|"$/g, ''));
          if (cols.length >= 5) {
            const name = cols[1] || 'Sản phẩm xuất';
            const sku = cols[2] || `SKU-${i}`;
            const unit = cols[3] || 'Cái';
            const qty = Math.max(1, parseInt(cols[4], 10) || 1);
            const price = parseFloat(cols[5]) || 25000;

            if (cols[6]) extractedDest = cols[6];
            if (cols[7]) extractedReceiver = cols[7];
            if (cols[8]) extractedReason = cols[8];

            parsed.push({
              productName: name,
              sku,
              unit,
              requestedQuantity: qty,
              unitPrice: price
            });
          }
        }

        if (parsed.length === 0) {
          setUploadError('Không thể trích xuất sản phẩm từ file. Vui lòng dùng đúng file mẫu!');
          return;
        }

        setFileParsedItems(parsed);
        if (extractedDest) setDestination(extractedDest);
        if (extractedReceiver) setRequesterName(extractedReceiver);
        if (extractedReason) setReason(extractedReason);
      } catch (err) {
        setUploadError('Lỗi đọc file: ' + (err as Error).message);
      }
    };
    reader.readAsText(file);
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

    // 4. Check for Stock Shortages & Anomalies
    const shortageItems: { name: string; sku: string; requested: number; available: number }[] = [];
    for (const it of finalItems) {
      const available = getProductStock(it.sku);
      if (it.requestedQuantity > available || available <= 0) {
        shortageItems.push({
          name: it.productName,
          sku: it.sku,
          requested: it.requestedQuantity,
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

    if (submitting) return;
    setSubmitting(true);
    try {
      const payload = {
        warehouseCode,
        warehouseId: warehouseCode,
        requesterName: trimmedName,
        destination: `${trimmedDest} (SĐT: ${normalizedPhone})`,
        notes: `[Lý do: ${reason}] ${notes ? '- Ghi chú: ' + notes : ''}`,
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
                  onChange={e => setTransactionType(e.target.value as any)}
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
                  value={warehouseCode}
                  onChange={e => setWarehouseCode(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 600, background: '#fff', color: '#0f766e' }}
                >
                  <option value="WH-006">Kho Gò Vấp (WH-006) - 350 Quang Trung</option>
                  <option value="WH-001">Kho Quận 12 (WH-001) - 12 Tô Ký</option>
                  <option value="WH-002">Kho Thủ Đức (WH-002) - 1 Võ Văn Ngân</option>
                  <option value="WH-005">Kho Bình Thạnh (WH-005) - 150 Điện Biên Phủ</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Họ và Tên Người Nhận Hàng *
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
                  placeholder="VD: Nguyễn Văn An (tối thiểu 2 chữ cái)"
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: `1px solid ${fieldErrors.requesterName ? '#dc2626' : '#cbd5e1'}`, fontSize: '0.9rem' }}
                />
                {fieldErrors.requesterName && (
                  <div style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '4px' }}>{fieldErrors.requesterName}</div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Số Điện Thoại Người Nhận *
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
                  placeholder="VD: 0908123456 (10 số di động VN)"
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: `1px solid ${fieldErrors.receiverPhone ? '#dc2626' : '#cbd5e1'}`, fontSize: '0.9rem' }}
                />
                {fieldErrors.receiverPhone && (
                  <div style={{ color: '#dc2626', fontSize: '0.75rem', marginTop: '4px' }}>{fieldErrors.receiverPhone}</div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Lý Do Xuất Kho *
                </label>
                <select
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem', background: '#fff' }}
                >
                  <option value="Xuất bán hàng thương mại điện tử (E-Commerce)">Xuất bán hàng thương mại điện tử (E-Commerce)</option>
                  <option value="Xuất điều chuyển nội bộ giữa các kho">Xuất điều chuyển nội bộ giữa các kho</option>
                  <option value="Xuất bán buôn cho đại lý / cửa hàng">Xuất bán buôn cho đại lý / cửa hàng</option>
                  <option value="Xuất trả hàng nhà cung cấp">Xuất trả hàng nhà cung cấp</option>
                </select>
              </div>

              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Địa Chỉ Điểm Đến (Nơi Nhận Hàng) *
                </label>
                <input
                  required
                  type="text"
                  value={destination}
                  onChange={e => {
                    const val = e.target.value;
                    setDestination(val);
                    setFieldErrors(prev => ({ ...prev, destination: validateDestination(val) }));
                  }}
                  placeholder="VD: 120 Quang Trung, P.10, Q.Gò Vấp, TP.HCM"
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: `1px solid ${fieldErrors.destination ? '#dc2626' : '#cbd5e1'}`, fontSize: '0.9rem' }}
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
                      
                      const availableStock = getProductStock(it.sku);
                      const isShortage = (it.requestedQuantity || 0) > availableStock || availableStock <= 0;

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

                          {/* UNIT */}
                          <td style={{ padding: '8px 8px' }}>
                            <input
                              type="text"
                              value={it.unit}
                              onChange={e => handleItemFieldChange(idx, 'unit', e.target.value)}
                              style={{ width: '100%', padding: '6px 4px', borderRadius: '6px', border: '1px solid #cbd5e1', textAlign: 'center', fontSize: '0.85rem' }}
                            />
                          </td>

                          {/* STOCK & QUANTITY */}
                          <td style={{ padding: '8px 8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'center' }}>
                              <span style={{ 
                                fontSize: '0.75rem', fontWeight: 700, 
                                color: availableStock > 0 ? '#15803d' : '#dc2626',
                                background: availableStock > 0 ? '#dcfce7' : '#fee2e2',
                                padding: '3px 6px', borderRadius: '6px'
                              }}>
                                Tồn: {availableStock}
                              </span>

                              <input
                                type="number"
                                min={1}
                                value={it.requestedQuantity}
                                onChange={e => handleItemFieldChange(idx, 'requestedQuantity', parseInt(e.target.value, 10) || 1)}
                                style={{ 
                                  width: '65px', padding: '6px 4px', borderRadius: '6px', 
                                  border: isShortage ? '2px solid #ef4444' : '1px solid #cbd5e1', 
                                  textAlign: 'center', fontWeight: 800, fontSize: '0.9rem',
                                  background: isShortage ? '#fff' : '#fff'
                                }}
                              />
                            </div>
                          </td>

                          {/* UNIT PRICE */}
                          <td style={{ padding: '8px 10px' }}>
                            <input
                              type="number"
                              min={0}
                              value={it.unitPrice}
                              onChange={e => handleItemFieldChange(idx, 'unitPrice', parseFloat(e.target.value) || 0)}
                              style={{ width: '100%', padding: '6px 6px', borderRadius: '6px', border: '1px solid #cbd5e1', textAlign: 'right', fontSize: '0.85rem' }}
                            />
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
                  <h4 style={{ margin: 0, color: '#0f766e', fontWeight: 800, fontSize: '0.95rem' }}>File Mẫu Chuẩn (Template CSV/Excel)</h4>
                  <p style={{ margin: '2px 0 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                    Tải file mẫu về máy, điền thông tin hàng hóa cần xuất và tải lên lại hệ thống.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  style={{
                    padding: '8px 16px', borderRadius: '8px', border: 'none',
                    background: '#0f766e', color: '#fff', fontWeight: 700, fontSize: '0.85rem',
                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 2px 4px rgba(15,118,110,0.2)'
                  }}
                >
                  <Download size={16} /> Tải File Mẫu (.csv)
                </button>
              </div>

              {/* Dropzone */}
              <div
                onClick={() => fileInputRef.current?.click()}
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
                  accept=".csv,.xlsx,.xls,.txt"
                  onChange={handleFileUpload}
                  style={{ display: 'none' }}
                />
                <Upload size={36} color="#0f766e" style={{ margin: '0 auto 10px' }} />
                <p style={{ margin: 0, fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>
                  {uploadedFileName ? `Đã chọn: ${uploadedFileName}` : 'Nhấn vào đây để tải file danh sách xuất kho'}
                </p>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Hỗ trợ định dạng: .CSV, .XLSX (Tự động đọc mã sản phẩm, số lượng, đơn vị, giá)
                </p>
              </div>

              {uploadError && (
                <div style={{ background: '#ffe4e6', color: '#be123c', padding: '10px 14px', borderRadius: '8px', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertCircle size={16} /> {uploadError}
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
                          <th style={{ padding: '8px 12px', textAlign: 'center' }}>Số Lượng</th>
                          <th style={{ padding: '8px 12px', textAlign: 'right' }}>Đơn Giá</th>
                          <th style={{ padding: '8px 12px', textAlign: 'right' }}>Thành Tiền</th>
                        </tr>
                      </thead>
                      <tbody>
                        {fileParsedItems.map((it, idx) => (
                          <tr key={idx} style={{ borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none' }}>
                            <td style={{ padding: '8px 12px', textAlign: 'center' }}>{idx + 1}</td>
                            <td style={{ padding: '8px 12px', fontWeight: 600 }}>{it.productName}</td>
                            <td style={{ padding: '8px 12px', fontFamily: 'monospace' }}>{it.sku}</td>
                            <td style={{ padding: '8px 12px', textAlign: 'center' }}>{it.unit}</td>
                            <td style={{ padding: '8px 12px', textAlign: 'center', fontWeight: 700 }}>{it.requestedQuantity}</td>
                            <td style={{ padding: '8px 12px', textAlign: 'right' }}>{it.unitPrice.toLocaleString('vi-VN')} ₫</td>
                            <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 800, color: '#0f766e' }}>
                              {(it.requestedQuantity * it.unitPrice).toLocaleString('vi-VN')} ₫
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Summary & Actions */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: '#f8fafc',
            padding: '16px 20px',
            borderRadius: '14px',
            border: '1px solid #e2e8f0',
            marginTop: 'auto'
          }}>
            <div>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                Tổng Số Lượng: <b style={{ color: '#0f172a', fontSize: '0.95rem' }}>{totalQty} sản phẩm</b>
              </p>
              <p style={{ margin: '2px 0 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                Tổng Giá Trị Phiếu: <b style={{ color: '#ea580c', fontSize: '1.15rem' }}>{totalAmount.toLocaleString('vi-VN')} ₫</b>
              </p>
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
    </div>
  );
};
