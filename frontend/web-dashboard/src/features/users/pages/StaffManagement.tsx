import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  Users, UserPlus, Search, Edit, Trash2, 
  Clock, Phone, Mail, MapPin, Building, 
  Truck, Package, X, UserCheck, RefreshCw, Key, Shield, ShieldCheck,
  AlertCircle, CheckCircle2, Lock, Eye, EyeOff
} from 'lucide-react';
import { useAuth } from '@/features/auth';
import { useWarehouse } from '@/shared';
import { getApiHost } from '@/shared/utils/apiConfig';

const USER_API = getApiHost(3012);

export interface WarehouseStaffMember {
  id: string;
  code?: string;
  name: string;
  email: string;
  phone?: string;
  role: 'WAREHOUSE_STAFF' | 'WAREHOUSE_MANAGER' | 'DRIVER' | 'ADMIN' | 'SALES_STAFF';
  department?: string;
  warehouseCode?: string;
  assignedZone?: string;
  shift?: 'CA_SANG' | 'CA_CHIEU' | 'CA_DEM' | 'HANH_CHINH' | string;
  status: 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE' | 'OFF_DUTY' | string;
  rating?: number;
  tasksCompleted?: number;
  createdAt?: string;
}

export const StaffManagement: React.FC = () => {
  const { user: currentUser, token, logout } = useAuth();
  const { warehouses, selectedWarehouseCode, setSelectedWarehouseCode } = useWarehouse();

  const isAdmin = currentUser?.role === 'ADMIN';
  const isManager = currentUser?.role === 'WAREHOUSE_MANAGER';
  const myWarehouseCode = currentUser?.warehouseCode || 'WH-006';

  const [staffList, setStaffList] = useState<WarehouseStaffMember[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<string>('ALL');
  const [selectedShiftFilter, setSelectedShiftFilter] = useState<string>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('ALL');
  const [activeWhFilter, setActiveWhFilter] = useState<string>(() => {
    return isManager ? myWarehouseCode : (selectedWarehouseCode || 'WH-006');
  });

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingStaff, setEditingStaff] = useState<WarehouseStaffMember | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    code: '',
    name: '',
    email: '',
    phone: '',
    password: '',
    role: 'WAREHOUSE_STAFF' as WarehouseStaffMember['role'],
    warehouseCode: 'WH-006',
    department: 'Vận hành kho',
    assignedZone: 'Khu Khô C & Soạn hàng',
    shift: 'CA_SANG',
    status: 'ACTIVE',
  });

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Helper to get active JWT token with localStorage fallback
  const getActiveToken = useCallback((): string | null => {
    return token || (typeof window !== 'undefined' ? localStorage.getItem('auth-token') : null);
  }, [token]);

  // Fetch Staff list from real user-service DB
  const fetchStaffData = useCallback(async () => {
    const activeToken = getActiveToken();
    if (!activeToken) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      let url = `${USER_API}/users/staff?`;
      if (activeWhFilter && activeWhFilter !== 'ALL') {
        url += `warehouseCode=${encodeURIComponent(activeWhFilter)}&`;
      }
      if (selectedRoleFilter && selectedRoleFilter !== 'ALL') {
        url += `role=${encodeURIComponent(selectedRoleFilter)}&`;
      }
      if (selectedStatusFilter && selectedStatusFilter !== 'ALL') {
        url += `status=${encodeURIComponent(selectedStatusFilter)}&`;
      }
      if (searchQuery.trim()) {
        url += `search=${encodeURIComponent(searchQuery.trim())}&`;
      }

      const res = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${activeToken}`,
        },
      });

      if (res.status === 401) {
        showToast('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.', 'error');
        logout();
        return;
      }

      if (res.ok) {
        const data = await res.json();
        setStaffList(Array.isArray(data) ? data : []);
      } else {
        showToast('Không thể tải danh sách nhân viên từ máy chủ', 'error');
      }
    } catch (err: any) {
      console.error('Fetch staff error:', err);
      showToast(`Lỗi kết nối user-service: ${err.message}`, 'error');
    } finally {
      setIsLoading(false);
    }
  }, [activeWhFilter, selectedRoleFilter, selectedStatusFilter, searchQuery, getActiveToken, logout]);

  useEffect(() => {
    fetchStaffData();
  }, [fetchStaffData]);

  // Sync with WarehouseContext
  useEffect(() => {
    if (isManager && myWarehouseCode) {
      setActiveWhFilter(myWarehouseCode);
    } else if (selectedWarehouseCode) {
      setActiveWhFilter(selectedWarehouseCode);
    }
  }, [isManager, myWarehouseCode, selectedWarehouseCode]);

  // Filtered staff list by shift and UI search
  const filteredStaff = useMemo(() => {
    return staffList.filter(s => {
      if (selectedShiftFilter !== 'ALL' && s.shift !== selectedShiftFilter) return false;
      return true;
    });
  }, [staffList, selectedShiftFilter]);

  // Staff KPI Summary
  const stats = useMemo(() => {
    const total = filteredStaff.length;
    const active = filteredStaff.filter(s => s.status === 'ACTIVE').length;
    const onLeave = filteredStaff.filter(s => s.status === 'ON_LEAVE').length;
    const totalTasks = filteredStaff.reduce((sum, s) => sum + (s.tasksCompleted || 0), 0);
    const avgRating = total > 0 
      ? (filteredStaff.reduce((sum, s) => sum + (s.rating || 5), 0) / total).toFixed(1) 
      : '5.0';

    return { total, active, onLeave, totalTasks, avgRating };
  }, [filteredStaff]);

  // Open Modal for Add
  const handleOpenAdd = () => {
    setEditingStaff(null);
    setShowPassword(false);
    setFormData({
      code: `NV-${activeWhFilter.replace('WH-', '') || 'GV'}${Math.floor(10 + Math.random() * 90)}`,
      name: '',
      email: '',
      phone: '',
      password: 'password123',
      role: 'WAREHOUSE_STAFF',
      warehouseCode: activeWhFilter !== 'ALL' ? activeWhFilter : (myWarehouseCode || 'WH-006'),
      department: 'Vận hành kho',
      assignedZone: 'Khu Khô C & Soạn hàng',
      shift: 'CA_SANG',
      status: 'ACTIVE',
    });
    setIsModalOpen(true);
  };

  // Open Modal for Edit
  const handleOpenEdit = (staff: WarehouseStaffMember) => {
    setEditingStaff(staff);
    setShowPassword(false);
    setFormData({
      code: staff.code || '',
      name: staff.name || '',
      email: staff.email || '',
      phone: staff.phone || '',
      password: '', // Blank means keep old password
      role: staff.role || 'WAREHOUSE_STAFF',
      warehouseCode: staff.warehouseCode || 'WH-006',
      department: staff.department || 'Vận hành kho',
      assignedZone: staff.assignedZone || 'Toàn bộ kho',
      shift: staff.shift || 'CA_SANG',
      status: staff.status || 'ACTIVE',
    });
    setIsModalOpen(true);
  };

  // Submit Add / Edit Form
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      if (editingStaff) {
        // UPDATE API
        const payload: any = {
          name: formData.name,
          email: formData.email,
          phone: formData.phone,
          role: formData.role,
          warehouseCode: formData.warehouseCode,
          department: formData.department,
          assignedZone: formData.assignedZone,
          shift: formData.shift,
          status: formData.status,
          code: formData.code,
        };
        if (formData.password.trim()) {
          payload.password = formData.password.trim();
        }

        const activeToken = getActiveToken();
        const res = await fetch(`${USER_API}/users/staff/${editingStaff.id}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
          },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          showToast(`Đã cập nhật thông tin nhân viên ${formData.name}!`);
          setIsModalOpen(false);
          fetchStaffData();
        } else {
          const err = await res.json().catch(() => ({}));
          showToast(`Lỗi: ${err.message || 'Cập nhật thất bại'}`, 'error');
        }
      } else {
        // CREATE API
        const payload = {
          name: formData.name,
          email: formData.email,
          password: formData.password || 'password123',
          phone: formData.phone,
          role: formData.role,
          warehouseCode: formData.warehouseCode,
          department: formData.department,
          assignedZone: formData.assignedZone,
          shift: formData.shift,
          status: formData.status,
          code: formData.code,
        };

        const activeToken = getActiveToken();
        const res = await fetch(`${USER_API}/users/staff`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
          },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          showToast(`Cấp tài khoản nhân viên ${formData.name} thành công! Mật khẩu mặc định: ${formData.password || 'password123'}`);
          setIsModalOpen(false);
          fetchStaffData();
        } else {
          const err = await res.json().catch(() => ({}));
          showToast(`Lỗi: ${err.message || 'Không thể tạo nhân viên'}`, 'error');
        }
      }
    } catch (err: any) {
      showToast(`Lỗi kết nối: ${err.message}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Toggle Staff Status (Quick Action)
  const handleToggleStatus = async (staff: WarehouseStaffMember) => {
    const newStatus = staff.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const activeToken = getActiveToken();
    try {
      const res = await fetch(`${USER_API}/users/staff/${staff.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({ status: newStatus }),
      });

      if (res.ok) {
        showToast(`Đã chuyển trạng thái của ${staff.name} sang ${newStatus === 'ACTIVE' ? 'Hoạt động' : 'Tạm khóa'}`);
        setStaffList(prev => prev.map(s => s.id === staff.id ? { ...s, status: newStatus } : s));
        fetchStaffData();
      }
    } catch (err: any) {
      showToast(`Lỗi đổi trạng thái: ${err.message}`, 'error');
    }
  };

  // Delete Staff Member
  const handleDeleteStaff = async (staff: WarehouseStaffMember) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa tài khoản nhân viên "${staff.name}" (${staff.email}) khỏi hệ thống?`)) {
      return;
    }

    const activeToken = getActiveToken();
    try {
      const res = await fetch(`${USER_API}/users/staff/${staff.id}`, {
        method: 'DELETE',
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
      });

      if (res.ok) {
        showToast(`Đã xóa tài khoản nhân viên ${staff.name} thành công`);
        setStaffList(prev => prev.filter(s => s.id !== staff.id));
        fetchStaffData();
      } else {
        showToast('Không thể xóa tài khoản này', 'error');
      }
    } catch (err: any) {
      showToast(`Lỗi xóa: ${err.message}`, 'error');
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'WAREHOUSE_MANAGER':
        return <span style={{ padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, backgroundColor: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' }}>Thủ Kho / Quản Lý</span>;
      case 'WAREHOUSE_STAFF':
        return <span style={{ padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, backgroundColor: '#ccfbf1', color: '#0f766e', border: '1px solid #99f6e4' }}>Nhân Viên Trực Kho</span>;
      case 'DRIVER':
        return <span style={{ padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, backgroundColor: '#e0e7ff', color: '#4338ca', border: '1px solid #c7d2fe' }}>Tài Xế Giao Hàng</span>;
      case 'ADMIN':
        return <span style={{ padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, backgroundColor: '#fee2e2', color: '#b91c1c', border: '1px solid #fecaca' }}>Quản Trị Viên</span>;
      default:
        return <span style={{ padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 600, backgroundColor: '#f1f5f9', color: '#475569' }}>{role}</span>;
    }
  };

  const getShiftBadge = (shift?: string) => {
    switch (shift) {
      case 'CA_SANG':
        return <span style={{ fontSize: '11px', fontWeight: 600, color: '#0284c7' }}>Ca Sáng (06:00 - 14:00)</span>;
      case 'CA_CHIEU':
        return <span style={{ fontSize: '11px', fontWeight: 600, color: '#d97706' }}>Ca Chiều (14:00 - 22:00)</span>;
      case 'CA_DEM':
        return <span style={{ fontSize: '11px', fontWeight: 600, color: '#7c3aed' }}>Ca Đêm (22:00 - 06:00)</span>;
      default:
        return <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569' }}>Hành Chính (08:00 - 17:00)</span>;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', paddingBottom: '40px' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            zIndex: 99999,
            backgroundColor: toastMessage.type === 'success' ? '#0f766e' : '#dc2626',
            color: '#ffffff',
            padding: '12px 20px',
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontWeight: 600,
            fontSize: '13px',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          {toastMessage.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#fff', padding: '16px 20px', borderRadius: '8px', border: '1px solid #e2e8f0', flexWrap: 'wrap', gap: '16px', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '8px', background: '#0f766e', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
            <Users size={22} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>
              Quản Lý Nhân Viên Trực Kho & Cấp Tài Khoản
            </h2>
            <p style={{ margin: '2px 0 0 0', fontSize: '0.85rem', color: '#64748b', fontWeight: 500 }}>
              Dữ liệu nhân sự thực tế từ cơ sở dữ liệu kho vận — Quản lý phân quyền và ca trực theo chi nhánh
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {/* Warehouse Selector for Admin */}
          {isAdmin ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#f8fafc', padding: '6px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
              <Building size={16} color="#0f766e" />
              <select
                value={activeWhFilter}
                onChange={e => {
                  const code = e.target.value;
                  setActiveWhFilter(code);
                  setSelectedWarehouseCode(code);
                }}
                style={{ border: 'none', background: 'transparent', fontWeight: 600, fontSize: '0.85rem', color: '#0f172a', outline: 'none', cursor: 'pointer' }}
              >
                <option value="ALL">Tất cả kho hàng</option>
                {warehouses.map(w => (
                  <option key={w.code} value={w.code}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#f0fdfa', padding: '8px 14px', borderRadius: '8px', border: '1px solid #99f6e4', color: '#0f766e', fontWeight: 600, fontSize: '0.85rem' }}>
              <Building size={16} />
              <span>Kho Trực Thuộc: {warehouses.find(w => w.code === myWarehouseCode)?.name || myWarehouseCode}</span>
            </div>
          )}

          <button
            onClick={() => fetchStaffData()}
            disabled={isLoading}
            style={{
              padding: '10px 14px',
              borderRadius: '12px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#f8fafc',
              color: '#0f172a',
              fontSize: '0.85rem',
              fontWeight: 800,
              cursor: isLoading ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={15} style={{ animation: isLoading ? 'spin 1s linear infinite' : 'none' }} />
          </button>

          <button
            onClick={handleOpenAdd}
            style={{
              padding: '10px 18px',
              borderRadius: '12px',
              border: 'none',
              backgroundColor: '#0f766e',
              color: '#fff',
              fontSize: '0.85rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 4px 14px rgba(15, 118, 110, 0.35)',
            }}
          >
            <UserPlus size={16} />
            <span>Cấp Tài Khoản Nhân Viên Mới</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
        <div style={{ background: '#fff', padding: '16px 20px', borderRadius: '16px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#e0f2fe', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0284c7' }}>
            <Users size={22} />
          </div>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748b' }}>TỔNG NHÂN SỰ TẠI KHO</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#0f172a' }}>{stats.total} nhân viên</div>
          </div>
        </div>

        <div style={{ background: '#fff', padding: '16px 20px', borderRadius: '16px', border: '1px solid #ccfbf1', display: 'flex', alignItems: 'center', gap: '14px', backgroundColor: '#f0fdfa' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#ccfbf1', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0f766e' }}>
            <UserCheck size={22} />
          </div>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#0f766e' }}>ĐANG TRONG CA TRỰC</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#0f766e' }}>{stats.active} nhân sự</div>
          </div>
        </div>

        <div style={{ background: '#fff', padding: '16px 20px', borderRadius: '16px', border: '1px solid #fde68a', display: 'flex', alignItems: 'center', gap: '14px', backgroundColor: '#fffbeb' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706' }}>
            <Clock size={22} />
          </div>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#b45309' }}>NGHỈ PHÉP / TẠM VẮNG</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#b45309' }}>{stats.onLeave} nhân viên</div>
          </div>
        </div>

        <div style={{ background: '#fff', padding: '16px 20px', borderRadius: '16px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#f3e8ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#7c3aed' }}>
            <Package size={22} />
          </div>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#6b21a8' }}>TÁC VỤ HOÀN TẤT</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#6b21a8' }}>{stats.totalTasks.toLocaleString()} đơn/lô</div>
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', background: '#ffffff', padding: '12px 16px', borderRadius: '8px', border: '2px solid #cbd5e1' }}>
        <div style={{ flex: '1 1 280px', minWidth: '240px' }}>
          <div style={{ position: 'relative', width: '100%', maxWidth: '400px' }}>
            <Search style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} size={15} />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Tìm theo Tên, Mã NV, Email, SĐT, Phân khu..."
              style={{
                width: '100%',
                height: '36px',
                padding: '0 12px 0 36px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                fontSize: '13px',
                fontWeight: 500,
                color: '#0f172a',
                boxSizing: 'border-box',
                outline: 'none',
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          {/* Role Filter */}
          <select
            value={selectedRoleFilter}
            onChange={e => setSelectedRoleFilter(e.target.value)}
            style={{ height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 500, fontSize: '12.5px', color: '#0f172a', background: '#f8fafc', outline: 'none', cursor: 'pointer' }}
          >
            <option value="ALL">Tất cả chức vụ</option>
            <option value="WAREHOUSE_STAFF">Nhân viên trực kho</option>
            <option value="WAREHOUSE_MANAGER">Thủ kho / Quản lý</option>
            <option value="DRIVER">Tài xế giao hàng</option>
            <option value="ADMIN">Quản trị viên</option>
          </select>

          {/* Shift Filter */}
          <select
            value={selectedShiftFilter}
            onChange={e => setSelectedShiftFilter(e.target.value)}
            style={{ height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 500, fontSize: '12.5px', color: '#0f172a', background: '#f8fafc', outline: 'none', cursor: 'pointer' }}
          >
            <option value="ALL">Tất cả ca trực</option>
            <option value="CA_SANG">Ca Sáng (06:00 - 14:00)</option>
            <option value="CA_CHIEU">Ca Chiều (14:00 - 22:00)</option>
            <option value="CA_DEM">Ca Đêm (22:00 - 06:00)</option>
            <option value="HANH_CHINH">Hành chính (08:00 - 17:00)</option>
          </select>

          {/* Status Filter */}
          <select
            value={selectedStatusFilter}
            onChange={e => setSelectedStatusFilter(e.target.value)}
            style={{ height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 500, fontSize: '12.5px', color: '#0f172a', background: '#f8fafc', outline: 'none', cursor: 'pointer' }}
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="ON_LEAVE">Nghỉ phép</option>
            <option value="INACTIVE">Tạm khóa</option>
          </select>
        </div>
      </div>

      {/* Staff Table */}
      <div style={{ background: '#ffffff', borderRadius: '8px', border: '2px solid #cbd5e1', overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12.5px' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontWeight: 600, textTransform: 'uppercase', fontSize: '11px', letterSpacing: '0.03em' }}>
                <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Mã NV & Họ Tên</th>
                <th style={{ padding: '11px 10px', whiteSpace: 'nowrap' }}>Chức Vụ</th>
                <th style={{ padding: '11px 10px', whiteSpace: 'nowrap' }}>Kho</th>
                <th style={{ padding: '11px 10px', whiteSpace: 'nowrap' }}>Phân Khu / Phương Tiện</th>
                <th style={{ padding: '11px 10px', whiteSpace: 'nowrap' }}>Ca Trực</th>
                <th style={{ padding: '11px 10px', whiteSpace: 'nowrap' }}>Trạng Thái</th>
                <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Thao Tác</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={7} style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
                    <RefreshCw size={28} style={{ animation: 'spin 1s linear infinite', color: '#0f766e', margin: '0 auto 10px' }} />
                    <div>Đang tải dữ liệu nhân sự từ máy chủ...</div>
                  </td>
                </tr>
              ) : filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
                    <Users size={40} style={{ color: '#cbd5e1', margin: '0 auto 10px' }} />
                    <div style={{ fontWeight: 600, color: '#0f172a' }}>Không tìm thấy nhân viên nào</div>
                    <div style={{ fontSize: '12px', marginTop: '4px' }}>Thử thay đổi bộ lọc hoặc cấp tài khoản mới.</div>
                  </td>
                </tr>
              ) : (
                filteredStaff.map((staff, idx) => {
                  const whName = warehouses.find(w => w.code === staff.warehouseCode)?.name || staff.warehouseCode || 'Kho Tổng';
                  const isActive = staff.status === 'ACTIVE';

                  return (
                    <tr
                      key={staff.id}
                      style={{
                        borderBottom: idx === filteredStaff.length - 1 ? 'none' : '1px solid #f1f5f9',
                        backgroundColor: '#ffffff',
                        transition: 'background-color 0.15s ease',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                      onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#ffffff')}
                    >
                      {/* Name & Contact */}
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: '#f1f5f9', color: '#0f766e', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '12.5px', border: '1px solid #e2e8f0', flexShrink: 0 }}>
                            {staff.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap' }}>
                              <span style={{ fontWeight: 600, color: '#0f172a', fontSize: '13px', whiteSpace: 'nowrap' }}>{staff.name}</span>
                              <span style={{ fontFamily: 'monospace', fontWeight: 600, fontSize: '11px', color: '#0f766e', background: '#f0fdfa', border: '1px solid #ccfbf1', padding: '1px 6px', borderRadius: '4px', whiteSpace: 'nowrap' }}>
                                {staff.code || `NV-${staff.id.slice(0, 4)}`}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', fontSize: '11.5px', color: '#64748b', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                              <span>{staff.email}</span>
                              {staff.phone && <span>• {staff.phone}</span>}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Role */}
                      <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>{getRoleBadge(staff.role)}</div>
                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>{staff.department || 'Vận hành'}</div>
                      </td>

                      {/* Warehouse */}
                      <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a', fontSize: '12.5px' }}>{staff.warehouseCode || 'Tất cả kho'}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748b', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={whName}>{whName}</div>
                      </td>

                      {/* Assigned Zone */}
                      <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: '#f8fafc', padding: '4px 9px', borderRadius: '6px', border: '1px solid #e2e8f0', fontWeight: 500, color: '#334155', fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                          <MapPin size={12} color="#0f766e" style={{ flexShrink: 0 }} />
                          <span>{staff.assignedZone || 'Toàn bộ kho'}</span>
                        </span>
                      </td>

                      {/* Shift */}
                      <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                        {getShiftBadge(staff.shift)}
                      </td>

                      {/* Status */}
                      <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                        <span
                          onClick={() => handleToggleStatus(staff)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '3px 10px',
                            borderRadius: '20px',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            backgroundColor: isActive ? '#f0fdf4' : '#fef2f2',
                            color: isActive ? '#15803d' : '#b91c1c',
                            border: `1px solid ${isActive ? '#bbf7d0' : '#fecaca'}`,
                          }}
                          title="Bấm để bật/tắt trạng thái hoạt động"
                        >
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: isActive ? '#16a34a' : '#dc2626', flexShrink: 0 }} />
                          <span>{isActive ? 'Hoạt động' : staff.status === 'ON_LEAVE' ? 'Nghỉ phép' : 'Tạm khóa'}</span>
                        </span>
                      </td>

                      {/* Actions */}
                      <td style={{ padding: '12px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' }}>
                          <button
                            onClick={() => handleOpenEdit(staff)}
                            style={{
                              height: '30px',
                              padding: '0 10px',
                              borderRadius: '6px',
                              border: '1px solid #cbd5e1',
                              background: '#ffffff',
                              color: '#334155',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: 500,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              whiteSpace: 'nowrap',
                            }}
                            title="Sửa thông tin / Cấp lại mật khẩu"
                          >
                            <Edit size={13} />
                            <span>Sửa</span>
                          </button>

                          <button
                            onClick={() => handleDeleteStaff(staff)}
                            style={{
                              height: '30px',
                              width: '30px',
                              padding: 0,
                              borderRadius: '6px',
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              color: '#dc2626',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                            title="Xóa tài khoản"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────── */}
      {/*  MODAL: CREATE & EDIT STAFF / PROVISION ACCOUNT           */}
      {/* ───────────────────────────────────────────────────────── */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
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
            onClick={e => e.stopPropagation()}
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              maxWidth: '640px',
              width: '100%',
              maxHeight: '92vh',
              overflowY: 'auto',
              boxShadow: '0 12px 32px rgba(15, 23, 42, 0.16)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 22px', borderBottom: '1px solid #e2e8f0', backgroundColor: '#ffffff' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '38px', height: '38px', borderRadius: '8px', backgroundColor: '#f0fdfa', border: '1px solid #99f6e4', color: '#0f766e', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {editingStaff ? <Edit size={18} /> : <UserPlus size={18} />}
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em' }}>
                    {editingStaff ? 'Cập Nhật Nhân Viên & Cấp Mật Khẩu' : 'Cấp Tài Khoản Nhân Viên Trực Kho'}
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '12.5px', color: '#64748b' }}>
                    Tài khoản được cấp sẽ dùng để đăng nhập vào Staff App / Driver App
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setIsModalOpen(false)}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  backgroundColor: 'transparent',
                  border: '1px solid transparent',
                  color: '#64748b',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background-color 150ms ease, color 150ms ease',
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.backgroundColor = '#f1f5f9';
                  e.currentTarget.style.color = '#0f172a';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.backgroundColor = 'transparent';
                  e.currentTarget.style.color = '#64748b';
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmitForm} style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Section 1: Thông tin định danh & đăng nhập */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', paddingBottom: '4px', borderBottom: '1px solid #f1f5f9' }}>
                    1. Thông tin tài khoản
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Mã Nhân Viên
                      </label>
                      <input
                        type="text"
                        value={formData.code}
                        onChange={e => setFormData({ ...formData, code: e.target.value })}
                        style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', color: '#0f172a', fontSize: '13px', fontWeight: 600, fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', boxSizing: 'border-box', outline: 'none' }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Họ và Tên Nhân Viên <span style={{ color: '#dc2626' }}>*</span>
                      </label>
                      <input
                        required
                        type="text"
                        value={formData.name}
                        onChange={e => setFormData({ ...formData, name: e.target.value })}
                        placeholder="Ví dụ: Trần Văn Bình"
                        style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, boxSizing: 'border-box', outline: 'none' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Email Đăng Nhập <span style={{ color: '#dc2626' }}>*</span>
                      </label>
                      <input
                        required
                        type="email"
                        value={formData.email}
                        onChange={e => setFormData({ ...formData, email: e.target.value })}
                        placeholder="binh.tran@sfwms.vn"
                        style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, boxSizing: 'border-box', outline: 'none' }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Số Điện Thoại
                      </label>
                      <input
                        type="text"
                        value={formData.phone}
                        onChange={e => setFormData({ ...formData, phone: e.target.value })}
                        placeholder="0912345678"
                        style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, fontVariantNumeric: 'tabular-nums', boxSizing: 'border-box', outline: 'none' }}
                      />
                    </div>
                  </div>

                  {/* Password */}
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                      {editingStaff ? 'Mật Khẩu Mới (Để trống nếu không đổi)' : <>Mật Khẩu Khởi Tạo <span style={{ color: '#dc2626' }}>*</span></>}
                    </label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required={!editingStaff}
                        value={formData.password}
                        onChange={e => setFormData({ ...formData, password: e.target.value })}
                        placeholder={editingStaff ? 'Nhập mật khẩu mới để đổi...' : 'Mặc định: password123'}
                        style={{ width: '100%', height: '38px', padding: '0 38px 0 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, boxSizing: 'border-box', outline: 'none' }}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        onClick={() => setShowPassword(!showPassword)}
                        style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '4px' }}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Section 2: Phân công & Ca trực */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', paddingBottom: '4px', borderBottom: '1px solid #f1f5f9' }}>
                    2. Phân công & Quyền hạn
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Vai Trò Quyền Hạn <span style={{ color: '#dc2626' }}>*</span>
                      </label>
                      <select
                        value={formData.role}
                        onChange={e => {
                          const r = e.target.value as any;
                          const dept = r === 'DRIVER' ? 'Vận chuyển (Fleet)' : r === 'WAREHOUSE_MANAGER' ? 'Quản trị kho' : 'Vận hành kho';
                          setFormData({ ...formData, role: r, department: dept });
                        }}
                        style={{ width: '100%', height: '38px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, boxSizing: 'border-box', outline: 'none', cursor: 'pointer' }}
                      >
                        <option value="WAREHOUSE_STAFF">Nhân viên trực kho (Đa năng)</option>
                        <option value="WAREHOUSE_MANAGER">Thủ kho / Quản lý kho</option>
                        <option value="DRIVER">Tài xế giao hàng (Driver App)</option>
                        <option value="ADMIN">Quản trị viên hệ thống</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Kho Làm Việc <span style={{ color: '#dc2626' }}>*</span>
                      </label>
                      <select
                        value={formData.warehouseCode}
                        onChange={e => setFormData({ ...formData, warehouseCode: e.target.value })}
                        style={{ width: '100%', height: '38px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, boxSizing: 'border-box', outline: 'none', cursor: 'pointer' }}
                      >
                        {warehouses.map(w => (
                          <option key={w.code} value={w.code}>
                            {w.name} ({w.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Phân Khu / Phương Tiện
                      </label>
                      <input
                        type="text"
                        value={formData.assignedZone}
                        onChange={e => setFormData({ ...formData, assignedZone: e.target.value })}
                        placeholder="Ví dụ: Khu Khô C & Soạn hàng"
                        style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, boxSizing: 'border-box', outline: 'none' }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Ca Trực
                      </label>
                      <select
                        value={formData.shift}
                        onChange={e => setFormData({ ...formData, shift: e.target.value })}
                        style={{ width: '100%', height: '38px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, boxSizing: 'border-box', outline: 'none', cursor: 'pointer' }}
                      >
                        <option value="CA_SANG">Ca Sáng (06:00 - 14:00)</option>
                        <option value="CA_CHIEU">Ca Chiều (14:00 - 22:00)</option>
                        <option value="CA_DEM">Ca Đêm (22:00 - 06:00)</option>
                        <option value="HANH_CHINH">Hành chính (08:00 - 17:00)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                      Trạng Thái Hoạt Động
                    </label>
                    <select
                      value={formData.status}
                      onChange={e => setFormData({ ...formData, status: e.target.value })}
                      style={{ width: '100%', height: '38px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#0f172a', fontSize: '13px', fontWeight: 500, boxSizing: 'border-box', outline: 'none', cursor: 'pointer' }}
                    >
                      <option value="ACTIVE">Đang hoạt động / Đang trong ca trực</option>
                      <option value="ON_LEAVE">Đang nghỉ phép</option>
                      <option value="INACTIVE">Tạm khóa tài khoản</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Action Buttons Footer */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '10px', padding: '14px 22px', backgroundColor: '#f8fafc', borderTop: '1px solid #e2e8f0' }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSubmitting}
                  style={{
                    height: '36px',
                    padding: '0 16px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    color: '#334155',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    transition: 'background-color 150ms ease, border-color 150ms ease',
                  }}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    height: '36px',
                    padding: '0 18px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#0f766e',
                    color: '#ffffff',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'background-color 150ms ease',
                  }}
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} />
                      <span>Đang lưu...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={15} />
                      <span>{editingStaff ? 'Lưu Thay Đổi' : 'Xác Nhận Cấp Tài Khoản'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default StaffManagement;
