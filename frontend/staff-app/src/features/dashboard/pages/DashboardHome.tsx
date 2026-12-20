import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownToLine, Boxes, PackageCheck, Truck, ChevronRight, LogOut, Search, Map, Radio, ClipboardList, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { ShiftHandoverModal, IncidentReportModal } from '@/features/dashboard';
import { useWorkflow } from '@/shared/Workflow';
import './workflow.css';

export function DashboardHome() {
  const { user, logout } = useAuth();
  const q = useWorkflow();
  const warehouseName = (user?.warehouseName || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  const warehouseLabel = warehouseName
    ? warehouseName.includes(q.warehouse) ? warehouseName : warehouseName + ' · ' + q.warehouse
    : q.warehouse;
  const staffName = (user?.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  const [modal, setModal] = useState<'shift' | 'incident' | null>(null);
  const jobs = [
    { path: '/inbound', icon: ArrowDownToLine, name: 'Nhận hàng & cất kệ', detail: 'Kiểm tra lô, đối chiếu số lượng và vị trí nhập', count: q.inboundCount, unit: 'phiếu' },
    { path: '/picking', icon: Boxes, name: 'Soạn hàng', detail: 'Chọn đơn và lấy đúng lô theo thứ tự kệ', count: q.pickingCount, unit: 'đơn' },
    { path: '/packing', icon: PackageCheck, name: 'Đóng gói', detail: 'Kiểm tra hàng đã soạn, niêm phong và dán nhãn', count: q.packingCount, unit: 'đơn' },
    { path: '/outbound', icon: Truck, name: 'Xuất kho & bàn giao', detail: 'Xác nhận xuất và giao kiện hàng cho người nhận', count: q.shippingCount, unit: 'đơn' },
  ];
  return <main className="staff-work">
    <header><div><small>{warehouseLabel}</small><p>{staffName}</p></div>
      <button aria-label="Đăng xuất" onClick={() => window.confirm('Đăng xuất khỏi ca làm việc?') && logout()}><LogOut size={18}/></button></header>
    <h2>Công việc tại kho</h2>
    {q.error && <p role="alert">{q.error} <button onClick={q.refresh}>Thử lại</button></p>}
    <section className="staff-jobs">{jobs.map(({ path, icon: Icon, name, detail, count, unit }) =>
      <Link to={path} key={path}><Icon/><div><strong>{name}</strong><p>{detail}</p></div><b>{q.ready ? count : '…'} {unit}</b><ChevronRight size={16}/></Link>)}</section>
    <h2>Công cụ tại kho</h2><section className="staff-tools">
      <Link to="/lookup"><Search/> Tra tồn & kiểm kê</Link><Link to="/lookup?view=3d"><Map/> Sơ đồ kệ</Link>
      <Link to="/iot-center"><Radio/> Thiết bị IoT</Link><button onClick={() => setModal('incident')}><AlertTriangle/> Báo sự cố</button>
      <button onClick={() => setModal('shift')}><ClipboardList/> Bàn giao ca</button>
    </section>
    <ShiftHandoverModal isOpen={modal === 'shift'} onClose={() => setModal(null)} onSuccess={q.refresh}/>
    <IncidentReportModal isOpen={modal === 'incident'} onClose={() => setModal(null)}/>
  </main>;
}
