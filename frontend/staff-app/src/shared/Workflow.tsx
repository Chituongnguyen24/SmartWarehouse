import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/features/auth';
import { useStaffWebSocket } from '@/features/dashboard';
import { fetchInboundOrdersApi, fetchOutboundOrders, needsLotAllocation, type ApiOutboundOrder } from './services/api';

export const awaitingHandover = (o: ApiOutboundOrder) => ['PACKED', 'CONFIRMED', 'READY_FOR_DELIVERY'].includes(o.status);
export const receivingVisible = (status: string) => !status.startsWith('PURCHASE_') && status !== 'CANCELLED';

function useQueues() {
  const { user, activeWarehouse, isAuthenticated } = useAuth();
  const warehouse = user?.warehouseCode || activeWarehouse || 'WH-006';
  const { lastEvent } = useStaffWebSocket();
  const [snapshot, setSnapshot] = useState<{ warehouse: string; outbound: ApiOutboundOrder[]; inboundCount: number }>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('staff_badge_refresh', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('staff_badge_refresh', refresh); };
  }, [isAuthenticated, refresh]);
  useEffect(() => {
    if (!isAuthenticated) { setSnapshot(undefined); return; }
    let current = true;
    Promise.all([fetchOutboundOrders(warehouse), fetchInboundOrdersApi(warehouse)]).then(([outbound, inbound]) => {
      if (!current) return;
      const inboundCount = inbound.filter(i => receivingVisible(i.status) && !['STORED', 'COMPLETED'].includes(i.status)).length;
      setSnapshot({ warehouse, outbound, inboundCount });
      setError('');
    }).catch(() => { if (current) setError('Chưa cập nhật được hàng đợi của kho.'); });
    return () => { current = false; };
  }, [warehouse, isAuthenticated, revision, lastEvent]);
  const data = snapshot?.warehouse === warehouse ? snapshot : undefined;
  const outbound = data?.outbound || [];
  return { warehouse, ready: !!data, error, refresh, outbound, inboundCount: data?.inboundCount || 0,
    pickingCount: outbound.filter(o => o.status === 'PICKING' && !needsLotAllocation(o)).length,
    packingCount: outbound.filter(o => o.status === 'PACKING' && !needsLotAllocation(o)).length,
    shippingCount: outbound.filter(o => awaitingHandover(o) && !needsLotAllocation(o) && (o.status === 'PACKED' || (o.assignedDriverId && o.driverArrivedAt))).length };
}

const Queues = createContext<ReturnType<typeof useQueues> | null>(null);
export function WorkflowProvider({ children }: { children: ReactNode }) {
  return <Queues.Provider value={useQueues()}>{children}</Queues.Provider>;
}
export function useWorkflow() {
  const value = useContext(Queues);
  if (!value) throw new Error('WorkflowProvider missing');
  return value;
}
