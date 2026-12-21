import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { driverApi } from '@/shared';
import type { DeliveryTask } from '@/types/driver';

export function PickupAction({ task }: { task: DeliveryTask }) {
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState(false);
  const [error, setError] = useState('');
  async function arrive() {
    if (busy || !task.outboundId) return;
    setBusy(true);
    setError('');
    try {
      await driverApi.arriveForPickup(task.outboundId);
      setReported(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể báo đến kho.');
    } finally {
      setBusy(false);
    }
  }
  return <View style={{ flex: 1, gap: 6 }}>
    {task.driverArrivedAt || reported
      ? <Text style={{ color: '#0f766e', fontWeight: '700' }}>Đã đến {task.pickupWarehouse} · Chờ kho xác nhận bàn giao</Text>
      : <TouchableOpacity disabled={busy} onPress={arrive} style={{ backgroundColor: '#0f766e', padding: 12, borderRadius: 10 }}>
          <Text style={{ color: 'white', textAlign: 'center', fontWeight: '700' }}>
            {busy ? 'Đang gửi…' : 'Tôi đã đến kho ' + (task.pickupWarehouse || '')}
          </Text>
        </TouchableOpacity>}
    {!!error && <Text style={{ color: '#b91c1c' }}>{error}</Text>}
  </View>;
}
