import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface OrderQrCodeProps {
  value: string;
  size?: number;
  label?: string;
}

export const OrderQrCode: React.FC<OrderQrCodeProps> = ({
  value,
  size = 132,
  label = 'Quét bằng Driver App để xác nhận xếp hàng',
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!value || !dataUrl) return null;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '14px',
        padding: '12px 14px',
        borderRadius: '12px',
        backgroundColor: '#f0fdfa',
        border: '1px solid #99f6e4',
        marginBottom: '14px',
      }}
    >
      <div
        style={{
          width: `${size}px`,
          height: `${size}px`,
          padding: '6px',
          backgroundColor: '#ffffff',
          borderRadius: '8px',
          border: '1px solid #cbd5e1',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <img src={dataUrl} alt={value} style={{ width: '100%', height: '100%' }} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#0f766e', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
          Mã QR Đơn Hàng (Xếp Xe)
        </div>
        <div style={{ fontSize: '15px', fontWeight: 800, fontFamily: 'monospace', color: '#0f172a', marginTop: '4px', wordBreak: 'break-all' }}>
          {value}
        </div>
        <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px', lineHeight: 1.4 }}>
          {label}
        </div>
      </div>
    </div>
  );
};
