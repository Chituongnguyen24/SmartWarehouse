import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { 
  LayoutDashboard, 
  Package, 
  Boxes, 
  Wifi, 
  ArrowUpRight, 
  ArrowDownLeft,
  TrendingUp, 
  Truck, 
  Layers, 
  BarChart3, 
  Users,
  Settings,
  LogOut,
  Send,
  Building2,
  Activity,
  Receipt,
  Zap,
  Tag,
  FolderTree,
  MessageSquare,
  ChevronDown,
  X
} from 'lucide-react';
import { useAuth, ROLE_LABELS, type UserRole } from '@/features/auth';

interface MenuItem {
  path: string;
  label: string;
  icon: React.ReactNode;
  allowedRoles: UserRole[];
}

interface MenuHub {
  id: string;
  label: string;
  icon: React.ReactNode;
  allowedRoles: UserRole[];
  items: MenuItem[];
}

const pinnedItems: MenuItem[] = [
  { path: '/', label: 'Dashboard Tổng quan', icon: <LayoutDashboard size={17} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'] },
];

const menuHubs: MenuHub[] = [
  {
    id: 'warehouse',
    label: 'Kho Vận & IoT',
    icon: <Boxes size={17} />,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'],
    items: [
      { path: '/inventory', label: 'Sản phẩm & Tồn kho', icon: <Layers size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'] },
      { path: '/inbound', label: 'Nhập kho', icon: <ArrowDownLeft size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'] },
      { path: '/outbound', label: 'Xuất kho', icon: <ArrowUpRight size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'] },
      { path: '/demand-forecast', label: 'Dự báo & Đề xuất (ROP)', icon: <TrendingUp size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'SALES_STAFF'] },
      { path: '/iot-controller', label: 'Giám sát IoT & Nhiệt ẩm', icon: <Wifi size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'] },
    ],
  },
  {
    id: 'sales',
    label: 'Đơn Hàng & Bán Hàng',
    icon: <Package size={17} />,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'SALES_STAFF'],
    items: [
      { path: '/orders', label: 'Tiếp nhận & Điều phối Đơn', icon: <Send size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'SALES_STAFF'] },
      { path: '/sales', label: 'Đơn hàng Online & Tư vấn', icon: <Package size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'SALES_STAFF'] },
      { path: '/sales?tab=chat', label: 'Hỗ trợ & Chat Khách hàng', icon: <MessageSquare size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'SALES_STAFF'] },
      { path: '/products', label: 'Danh mục Sản phẩm', icon: <Boxes size={16} />, allowedRoles: ['ADMIN', 'SALES_STAFF'] },
      { path: '/categories', label: 'Quản lý Ngành hàng', icon: <FolderTree size={16} />, allowedRoles: ['ADMIN', 'SALES_STAFF'] },
      { path: '/flash-sale', label: 'Chương trình Flash Sale', icon: <Zap size={16} />, allowedRoles: ['ADMIN', 'SALES_STAFF'] },
      { path: '/vouchers', label: 'Mã Giảm Giá & Voucher', icon: <Tag size={16} />, allowedRoles: ['ADMIN', 'SALES_STAFF'] },
    ],
  },
  {
    id: 'reports',
    label: 'Báo Cáo & Tài Chính',
    icon: <BarChart3 size={17} />,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'],
    items: [
      { path: '/reports', label: 'Báo cáo Thống kê', icon: <BarChart3 size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'] },
      { path: '/cod-reconciliation', label: 'Đối soát Quỹ COD', icon: <Receipt size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'] },
    ],
  },
  {
    id: 'system',
    label: 'Nhân Sự & Hệ Thống',
    icon: <Settings size={17} />,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'],
    items: [
      { path: '/staff', label: 'Nhân viên Trực kho', icon: <Users size={16} />, allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'] },
      { path: '/users', label: 'Quản lý Người dùng', icon: <Users size={16} />, allowedRoles: ['ADMIN'] },
      { path: '/suppliers', label: 'Nhà cung cấp', icon: <Building2 size={16} />, allowedRoles: ['ADMIN'] },
      { path: '/audit-log', label: 'Nhật ký Hệ thống', icon: <Activity size={16} />, allowedRoles: ['ADMIN'] },
      { path: '/settings', label: 'Cài đặt Hệ thống', icon: <Settings size={16} />, allowedRoles: ['ADMIN'] },
    ],
  },
  {
    id: 'staff-ops',
    label: 'Nhân Viên Kho',
    icon: <Boxes size={17} />,
    allowedRoles: ['WAREHOUSE_STAFF'],
    items: [
      { path: '/orders', label: 'Soạn hàng & Bàn giao', icon: <Boxes size={16} />, allowedRoles: ['WAREHOUSE_STAFF'] },
      { path: '/iot-controller', label: 'Điều khiển Kệ IoT', icon: <Wifi size={16} />, allowedRoles: ['WAREHOUSE_STAFF'] },
      { path: '/inventory', label: 'Tồn kho & Vị trí kệ', icon: <Layers size={16} />, allowedRoles: ['WAREHOUSE_STAFF'] },
    ],
  },
  {
    id: 'driver-ops',
    label: 'Vận Hành Giao Hàng',
    icon: <Truck size={17} />,
    allowedRoles: ['DRIVER'],
    items: [
      { path: '/transport', label: 'Tối ưu vận chuyển', icon: <Truck size={16} />, allowedRoles: ['DRIVER'] },
    ],
  },
];

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({ isOpen = false, onClose }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const currentRole = user?.role || 'ADMIN';

  const visiblePinned = pinnedItems.filter(item => item.allowedRoles.includes(currentRole));
  const visibleHubs = menuHubs
    .filter(hub => hub.allowedRoles.includes(currentRole))
    .map(hub => ({
      ...hub,
      items: hub.items.filter(item => item.allowedRoles.includes(currentRole)),
    }))
    .filter(hub => hub.items.length > 0);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const isItemActive = (itemPath: string) => {
    if (itemPath.includes('?')) {
      const url = new URL(itemPath, window.location.origin);
      const itemTab = url.searchParams.get('tab');
      const currentParams = new URLSearchParams(location.search);
      const currentTab = currentParams.get('tab') || 'tasks';
      return location.pathname === url.pathname && currentTab === itemTab;
    }
    if (itemPath === '/sales' && location.pathname === '/sales') {
      const currentTab = new URLSearchParams(location.search).get('tab');
      return currentTab !== 'chat';
    }
    return location.pathname === itemPath;
  };

  const [openHubs, setOpenHubs] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const hub of visibleHubs) {
      if (hub.items.some(it => isItemActive(it.path))) {
        initial[hub.id] = true;
      }
    }
    // Default expand first hub if none active (e.g. on '/')
    if (Object.keys(initial).length === 0 && visibleHubs[0]) {
      initial[visibleHubs[0].id] = true;
    }
    return initial;
  });

  // Auto-expand the hub containing the active route on navigation
  useEffect(() => {
    const activeHub = visibleHubs.find(hub => hub.items.some(it => isItemActive(it.path)));
    if (activeHub) {
      setOpenHubs(prev => (prev[activeHub.id] ? prev : { ...prev, [activeHub.id]: true }));
    }
  }, [location.pathname, location.search]);

  const toggleHub = (hubId: string) => {
    setOpenHubs(prev => ({ ...prev, [hubId]: !prev[hubId] }));
  };

  return (
    <aside className={`sidebar ${isOpen ? 'mobile-open' : ''}`}>
      <div className="sidebar-header" style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <div style={{ background: '#fff', borderRadius: '10px', padding: '4px 6px', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 6px rgba(0,0,0,0.08)' }}>
          <img src="/logos/logo_icon.png" alt="C.T Mart Logo" style={{ height: '32px', width: 'auto', objectFit: 'contain' }} />
        </div>
        <div className="brand-info">
          <h1 style={{ fontSize: '1.15rem', fontWeight: 700, color: '#fff', letterSpacing: '-0.02em', margin: 0, lineHeight: 1.2 }}>C.T Mart</h1>
          <p style={{ fontSize: '0.72rem', color: '#99f6e4', margin: '2px 0 0 0', fontWeight: 600 }}>Kho Thực Phẩm Thông Minh</p>
        </div>
        <button
          type="button"
          className="sidebar-close-btn"
          onClick={onClose}
          title="Đóng menu"
        >
          <X size={18} />
        </button>
      </div>

      {/* Pinned Top Navigation */}
      {visiblePinned.length > 0 && (
        <div className="nav-section" style={{ marginBottom: '6px' }}>
          {visiblePinned.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={() => onClose?.()}
              className={() => `nav-item ${isItemActive(item.path) ? 'active' : ''}`}
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </div>
      )}

      {/* Collapsible Hub Dropdowns */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, overflowY: 'auto', paddingRight: '2px' }}>
        {visibleHubs.map((hub) => {
          const isOpenHub = Boolean(openHubs[hub.id]);
          const hasActiveChild = hub.items.some(it => isItemActive(it.path));

          return (
            <div key={hub.id} style={{ display: 'flex', flexDirection: 'column' }}>
              <button
                type="button"
                onClick={() => toggleHub(hub.id)}
                aria-expanded={isOpenHub}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: hasActiveChild
                    ? 'rgba(255, 255, 255, 0.12)'
                    : isOpenHub
                    ? 'rgba(255, 255, 255, 0.06)'
                    : 'transparent',
                  color: hasActiveChild ? '#ffffff' : 'rgba(255, 255, 255, 0.85)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  textAlign: 'left',
                  transition: 'background-color 150ms ease, color 150ms ease',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                  <span style={{ color: hasActiveChild ? '#5eead4' : 'rgba(255,255,255,0.7)', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                    {hub.icon}
                  </span>
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {hub.label}
                  </span>
                </span>
                <ChevronDown
                  size={15}
                  style={{
                    transform: isOpenHub ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 150ms ease',
                    opacity: 0.75,
                    flexShrink: 0,
                  }}
                />
              </button>

              {isOpenHub && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    marginTop: '3px',
                    marginBottom: '4px',
                    marginLeft: '14px',
                    paddingLeft: '8px',
                    borderLeft: '1px solid rgba(255, 255, 255, 0.16)',
                  }}
                >
                  {hub.items.map((item) => (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      onClick={() => onClose?.()}
                      className={() => `nav-item ${isItemActive(item.path) ? 'active' : ''}`}
                      style={{
                        padding: '7px 10px',
                        fontSize: '0.8rem',
                      }}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="sidebar-footer">
        {/* User info & Logout */}
        <div style={{
          marginTop: '0.75rem',
          padding: '0.75rem',
          borderRadius: 8,
          background: 'rgba(255,255,255,0.05)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
        }}>
          <NavLink
            to="/profile"
            title="Xem hồ sơ, bảo mật & đổi mật khẩu"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              flex: 1,
              minWidth: 0,
              textDecoration: 'none',
              color: 'inherit',
            }}
          >
            <div style={{
              width: 32, height: 32, borderRadius: '50%',
              background: 'var(--color-primary-600)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: '#fff', fontSize: '0.75rem', fontWeight: 600, flexShrink: 0,
            }}>
              {user?.name?.split(' ').pop()?.charAt(0) || 'U'}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: '#fff', fontSize: '0.75rem', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.name || 'User'}
              </div>
              <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: '0.65rem' }}>
                {ROLE_LABELS[currentRole]}
              </div>
            </div>
          </NavLink>
          <button
            onClick={handleLogout}
            title="Đăng xuất"
            style={{
              background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)',
              cursor: 'pointer', padding: 4, borderRadius: 4,
              transition: 'color 0.2s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#ef4444')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255,255,255,0.5)')}
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
