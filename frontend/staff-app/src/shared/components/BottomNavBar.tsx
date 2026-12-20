import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { LayoutDashboard, PackageCheck, Download, Truck, Compass } from 'lucide-react';
import { useWorkflow } from '../Workflow';

export const BottomNavBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { pickingCount, packingCount, inboundCount, shippingCount } = useWorkflow();

  const NAV_ITEMS = [
    { path: '/', label: 'Tổng Quan', icon: <LayoutDashboard size={20} /> },
    {
      path: '/inbound',
      label: 'Nhập Kho',
      icon: <Download size={20} />,
      badge: inboundCount > 0 ? String(inboundCount) : undefined,
      badgeColor: '#059669',
    },
    {
      path: '/picking',
      label: 'Soạn hàng',
      icon: <Compass size={20} />,
      badge: pickingCount > 0 ? String(pickingCount) : undefined,
      badgeColor: '#ea580c',
    },
    {
      path: '/packing',
      label: 'Đóng Gói',
      icon: <PackageCheck size={20} />,
      badge: packingCount > 0 ? String(packingCount) : undefined,
      badgeColor: '#9333ea',
    },
    { path: '/outbound', label: 'Bàn giao', icon: <Truck size={20} />, badge: shippingCount || undefined, badgeColor: '#0f766e' },
  ];

  return (
    <nav
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        backdropFilter: 'blur(12px)',
        borderTop: '1px solid #e2e8f0',
        display: 'flex',
        justifyContent: 'space-around',
        alignItems: 'center',
        padding: '8px 10px 16px 10px',
        zIndex: 5000,
        boxShadow: '0 -4px 20px rgba(0, 0, 0, 0.05)',
      }}
    >
      {NAV_ITEMS.map(item => {
        const isActive = location.pathname === item.path;

        return (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            style={{
              background: 'none',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              padding: '6px 8px',
              borderRadius: '12px',
              color: isActive ? '#008848' : '#64748b',
              cursor: 'pointer',
              position: 'relative',
              transition: 'all 0.15s ease',
            }}
          >
            <div
              style={{
                position: 'relative',
                transform: isActive ? 'scale(1.1)' : 'scale(1)',
                transition: 'transform 0.15s ease',
              }}
            >
              {item.icon}
              {item.badge && (
                <span
                  style={{
                    position: 'absolute',
                    top: '-6px',
                    right: '-10px',
                    backgroundColor: item.badgeColor || '#0284c7',
                    color: '#ffffff',
                    fontSize: '9.5px',
                    fontWeight: 900,
                    borderRadius: '999px',
                    minWidth: '16px',
                    height: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 4px',
                    boxShadow: '0 0 6px rgba(0, 0, 0, 0.2)',
                  }}
                >
                  {item.badge}
                </span>
              )}
            </div>
            <span
              style={{
                fontSize: '11px',
                fontWeight: isActive ? 800 : 600,
                letterSpacing: '-0.1px',
              }}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};

