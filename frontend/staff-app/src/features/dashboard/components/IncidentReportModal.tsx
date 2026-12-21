import React, { useState } from 'react';
import {
  X,
  AlertTriangle,
  ShieldAlert,
  Camera,
  Send,
  CheckCircle2,
  ThermometerSnowflake,
  Package,
  Layers,
} from 'lucide-react';
import { useAuth } from '@/features/auth';
import { useStaffWebSocket } from '@/features/dashboard';
import { API_URLS } from '@/shared';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  defaultLocation?: string;
  defaultSku?: string;
}

export const IncidentReportModal: React.FC<Props> = ({
  isOpen,
  onClose,
  defaultLocation = '',
  defaultSku = '',
}) => {
  const { user } = useAuth();
  const { sendMessage } = useStaffWebSocket();

  const [incidentType, setIncidentType] = useState<
    | 'DAMAGED_PACKAGE'
    | 'PRODUCT_QUALITY'
    | 'BARCODE_UNREADABLE'
    | 'IOT_SENSOR_FAULT'
    | 'IOT_LED_BUZZER_FAULT'
    | 'TEMPERATURE_LEAK'
    | 'BROKEN_SHELF'
    | 'OTHER'
  >('DAMAGED_PACKAGE');
  const [severity, setSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('HIGH');
  const [location, setLocation] = useState<string>(defaultLocation);
  const [skuOrLot, setSkuOrLot] = useState<string>(defaultSku);
  const [description, setDescription] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [success, setSuccess] = useState<boolean>(false);
  const [locationOptions, setLocationOptions] = useState<Array<{ value: string; label: string; isIot?: boolean; isCold?: boolean }>>([]);
  const [loadingLocations, setLoadingLocations] = useState<boolean>(false);
  const [iotDevice, setIotDevice] = useState<string>('Cảm biến nhiệt độ & độ ẩm');

  const isIotIncident = ['IOT_SENSOR_FAULT', 'IOT_LED_BUZZER_FAULT', 'TEMPERATURE_LEAK'].includes(incidentType);
  const isProductIncident = ['DAMAGED_PACKAGE', 'PRODUCT_QUALITY', 'BARCODE_UNREADABLE'].includes(incidentType);
  const isRackOrOther = ['BROKEN_SHELF', 'OTHER'].includes(incidentType);

  // Load shelves/zones dynamically from DB when modal opens
  React.useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const whCode = user?.warehouseCode || 'WH-006';
    setLoadingLocations(true);
    fetch(`${API_URLS.INVENTORY}/inventory/receiving-slots?warehouseCode=${encodeURIComponent(whCode)}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((slots: any[]) => {
        if (cancelled || !Array.isArray(slots)) return;
        const zoneLabelMap: Record<string, string> = {
          COOL: 'Kho Lạnh',
          COLD: 'Kho Lạnh',
          FROZEN: 'Kho Đông',
          DRY: 'Kho Khô',
        };
        const rackMap = new Map<string, { code: string; label: string; isIot: boolean; isCold: boolean }>();

        slots.forEach((s) => {
          const rackCode = String(s.rackCode || '').trim().toUpperCase();
          if (!rackCode || rackMap.has(rackCode)) return;
          const zoneUpper = String(s.zone || '').toUpperCase();
          const zLabel = zoneLabelMap[zoneUpper] || s.zoneName?.split(' - ')[0] || 'Kho';
          const isIot = ['A1', 'A2', 'A3'].includes(rackCode);
          const isCold = isIot || ['COLD', 'COOL', 'FROZEN'].includes(zoneUpper);
          const iotTag = isIot ? ' · IoT' : '';
          rackMap.set(rackCode, {
            code: rackCode,
            label: `Kệ ${rackCode} (${zLabel}${iotTag})`,
            isIot,
            isCold,
          });
        });

        const cleanRacks = Array.from(rackMap.values())
          .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
          .map((r) => ({ value: r.label, label: r.label, isIot: r.isIot, isCold: r.isCold }));

        setLocationOptions(cleanRacks);
        setLocation((prev) => {
          if (defaultLocation) return defaultLocation;
          if (prev && cleanRacks.some((o) => o.value === prev)) return prev;
          return cleanRacks[0]?.value || '';
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingLocations(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, user?.warehouseCode, defaultLocation]);

  // Keep selected location synced with filtered options when switching incidentType
  React.useEffect(() => {
    if (locationOptions.length === 0) return;
    const filtered = isIotIncident
      ? locationOptions.filter((o) => (incidentType === 'TEMPERATURE_LEAK' ? o.isCold : o.isIot))
      : isRackOrOther && incidentType === 'OTHER'
      ? [...locationOptions, { value: 'Khu vực chung / Lối đi / Cửa kho', label: 'Khu vực chung / Lối đi / Cửa kho' }]
      : locationOptions;
    if (filtered.length > 0 && !filtered.some((o) => o.value === location)) {
      setLocation(filtered[0].value);
    }
  }, [incidentType, locationOptions, isIotIncident, isRackOrOther, location]);

  // Handle ESC key to dismiss modal
  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    const reportPayload = {
      type: 'INCIDENT_REPORTED',
      reportedBy: user?.name || 'Nhân viên trực ca',
      warehouseCode: user?.warehouseCode || 'WH-006',
      incidentType,
      severity,
      location,
      skuOrLot: isIotIncident ? iotDevice : skuOrLot,
      description: description || 'Báo cáo sự cố từ thiết bị PDA nhân viên',
      reportedAt: new Date().toISOString(),
    };

    // Send realtime alert via WebSocket
    sendMessage('INCIDENT_ALERT', reportPayload);

    setTimeout(() => {
      setIsSubmitting(false);
      setSuccess(true);
      setTimeout(() => {
        setSuccess(false);
        onClose();
      }, 1500);
    }, 600);
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(15, 23, 42, 0.6)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          maxWidth: '460px',
          width: '100%',
          padding: '20px',
          border: '1px solid #fecaca',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid #fee2e2' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                backgroundColor: '#dc2626',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
              }}
            >
              <AlertTriangle size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 900, color: '#991b1b' }}>Báo Cáo Sự Cố Kho Khẩn Cấp</h3>
              <p style={{ margin: 0, fontSize: '11px', color: '#64748b' }}>
                Gửi cảnh báo tức thì đến Quản lý kho CityMart
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: '4px' }}
          >
            <X size={18} />
          </button>
        </div>

        {success ? (
          <div
            style={{
              padding: '30px 20px',
              backgroundColor: '#ecfdf5',
              borderRadius: '14px',
              border: '1.5px solid #059669',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <CheckCircle2 size={40} color="#059669" />
            <div style={{ fontSize: '14px', fontWeight: 900, color: '#065f46' }}>
              Đã Gửi Cảnh Báo Sự Cố Thành Công!
            </div>
            <div style={{ fontSize: '11.5px', color: '#047857' }}>
              Trưởng ca & Quản lý kho đã nhận được thông báo thời gian thực trên Web Dashboard.
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {/* Incident Type */}
            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                Loại sự cố phát hiện:
              </label>
              <select
                value={incidentType}
                onChange={(e) => setIncidentType(e.target.value as any)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#0f172a',
                  outline: 'none',
                }}
              >
                <optgroup label="Sự cố Sản phẩm / Hàng hóa">
                  <option value="DAMAGED_PACKAGE">Sản phẩm rách bao bì / Bể vỡ / Móp méo</option>
                  <option value="PRODUCT_QUALITY">Sản phẩm hư hỏng / Biến chất / Sai quy cách</option>
                  <option value="BARCODE_UNREADABLE">Mã vạch / Tem QR sản phẩm mờ, không quét được</option>
                </optgroup>
                <optgroup label="Sự cố Cảm biến & Thiết bị IoT">
                  <option value="IOT_SENSOR_FAULT">Cảm biến IoT (nhiệt độ / độ ẩm) mất kết nối hoặc sai số</option>
                  <option value="IOT_LED_BUZZER_FAULT">Đèn Pick-to-Light / Còi báo kệ IoT không hoạt động</option>
                  <option value="TEMPERATURE_LEAK">Cảnh báo nhiệt độ buồng lạnh / tủ đông bất thường</option>
                </optgroup>
                <optgroup label="Kệ hàng & Khác">
                  <option value="BROKEN_SHELF">Kệ hàng bị lún / Xô lệch kết cấu</option>
                  <option value="OTHER">Sự cố khác...</option>
                </optgroup>
              </select>
            </div>

            {/* Severity Level */}
            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                Mức độ khẩn cấp:
              </label>
              <div style={{ display: 'flex', gap: '6px' }}>
                {[
                  { key: 'LOW', label: 'Thấp', bg: '#f1f5f9', border: '#cbd5e1', activeBg: '#64748b' },
                  { key: 'MEDIUM', label: 'Vừa', bg: '#fffbeb', border: '#fde68a', activeBg: '#d97706' },
                  { key: 'HIGH', label: 'Khẩn cấp', bg: '#fef2f2', border: '#fecaca', activeBg: '#dc2626' },
                ].map(s => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setSeverity(s.key as any)}
                    style={{
                      flex: 1,
                      padding: '7px 4px',
                      borderRadius: '8px',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      border: `1.5px solid ${severity === s.key ? s.activeBg : s.border}`,
                      backgroundColor: severity === s.key ? s.activeBg : s.bg,
                      color: severity === s.key ? '#ffffff' : '#334155',
                      cursor: 'pointer',
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Location & Context-Specific Field */}
            {(() => {
              const filteredLocs = isIotIncident
                ? locationOptions.filter((o) => (incidentType === 'TEMPERATURE_LEAK' ? o.isCold : o.isIot))
                : isRackOrOther && incidentType === 'OTHER'
                ? [...locationOptions, { value: 'Khu vực chung / Lối đi / Cửa kho', label: 'Khu vực chung / Lối đi / Cửa kho' }]
                : locationOptions;
              const activeLocValue = filteredLocs.some((o) => o.value === location) ? location : (filteredLocs[0]?.value || location);

              return (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                      {isIotIncident ? 'Kệ / Khu vực IoT:' : 'Vị trí kệ / Khu vực:'}
                    </label>
                    {filteredLocs.length > 0 ? (
                      <select
                        value={activeLocValue}
                        onChange={(e) => setLocation(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: '8px',
                          fontSize: '11.5px',
                          color: '#0f172a',
                          fontWeight: 700,
                          outline: 'none',
                        }}
                        required
                      >
                        {filteredLocs.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder={loadingLocations ? 'Đang tải vị trí từ DB...' : 'Chọn hoặc nhập vị trí kệ...'}
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: '8px',
                          fontSize: '11.5px',
                          color: '#0f172a',
                          fontWeight: 700,
                        }}
                        required
                      />
                    )}
                  </div>

                  {isIotIncident ? (
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                        Thiết bị / Cảm biến IoT:
                      </label>
                      <select
                        value={iotDevice}
                        onChange={(e) => setIotDevice(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: '8px',
                          fontSize: '11.5px',
                          color: '#0f172a',
                          fontWeight: 700,
                          outline: 'none',
                        }}
                      >
                        <option value="Cảm biến nhiệt độ & độ ẩm">Cảm biến nhiệt độ &amp; độ ẩm</option>
                        <option value="Đèn LED Pick-to-Light">Đèn LED Pick-to-Light</option>
                        <option value="Còi báo động (Buzzer)">Còi báo động (Buzzer)</option>
                        <option value="Bo mạch ESP32 / MQTT">Bo mạch ESP32 / Kết nối MQTT</option>
                      </select>
                    </div>
                  ) : isProductIncident ? (
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                        Mã Lô / Mã SKU sản phẩm:
                      </label>
                      <input
                        type="text"
                        value={skuOrLot}
                        onChange={(e) => setSkuOrLot(e.target.value)}
                        placeholder="VD: LOT-SRC1-2883 hoặc SKU..."
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: '8px',
                          fontSize: '11.5px',
                          color: '#0f172a',
                          fontWeight: 700,
                        }}
                      />
                    </div>
                  ) : (
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                        Bộ phận / Điểm ảnh hưởng:
                      </label>
                      <input
                        type="text"
                        value={skuOrLot}
                        onChange={(e) => setSkuOrLot(e.target.value)}
                        placeholder={incidentType === 'BROKEN_SHELF' ? 'VD: Thanh đỡ tầng 2, cột B...' : 'VD: Cửa kho lạnh, lối đi...'}
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: '8px',
                          fontSize: '11.5px',
                          color: '#0f172a',
                          fontWeight: 700,
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Description */}
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: '#334155', marginBottom: '3px' }}>
                Mô tả chi tiết sự cố:
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  isIotIncident
                    ? 'VD: Nhiệt độ hiển thị bất thường, đèn LED không sáng hoặc còi không kêu...'
                    : isProductIncident
                    ? 'Nhập tình trạng bao bì/chất lượng và số lượng sản phẩm bị ảnh hưởng...'
                    : 'Nhập mô tả chi tiết sự cố kệ hàng hoặc vấn đề tại khu vực...'
                }
                rows={2}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  fontSize: '11.5px',
                  color: '#0f172a',
                  outline: 'none',
                  resize: 'none',
                }}
                required
              />
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '8px', paddingTop: '4px' }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  flex: 1,
                  padding: '9px',
                  backgroundColor: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  color: '#334155',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Hủy
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                style={{
                  flex: 2,
                  padding: '9px',
                  backgroundColor: '#dc2626',
                  border: 'none',
                  borderRadius: '10px',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 900,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 8px rgba(220, 38, 38, 0.25)',
                }}
              >
                <Send size={14} />
                <span>{isSubmitting ? 'Đang gửi...' : 'Phát Lệnh Cảnh Báo'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
