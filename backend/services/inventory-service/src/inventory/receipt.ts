import { BadRequestException, ConflictException } from '@nestjs/common';

export interface ReceiptLine {
  itemId: string;
  sku: string;
  batchNumber: string;
  expiryDate: string;
  location: string;
  quantity: number;
  unit: string;
}

export interface InventoryReceipt {
  id: string;
  orderCode: string;
  warehouseCode: string;
  supplierId: string;
  transactionType: string;
  items: ReceiptLine[];
}

export interface ReceivingSlot {
  code: string;
  warehouseCode: string;
  zone: string;
  zoneName?: string;
  shelfName?: string;
  rackCode?: string;
  rackUsedQty?: number;
  rackMaxCapacity?: number;
  availableKg: number;
  maxWeightKg?: number;
  currentWeightKg?: number;
  availableVolumeLiters?: number;
  maxVolumeLiters?: number;
  currentVolumeLiters?: number;
  allowSharedBin?: boolean;
  maxWeightKg?: number;
  currentWeightKg?: number;
  availableKg: number;
}

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

// Only the exact snapshot frozen by inbound-service is eligible for first posting.
export function verifyInbound(input: InventoryReceipt, source: any) {
  const lines = source?.items?.filter((i: any) => i.acceptedQuantity > 0) || [];
  if (
    source?.id !== input.id ||
    source.status !== 'POSTING' ||
    !source.qualityCheckPassed ||
    source.warehouseCode !== input.warehouseCode ||
    source.orderCode !== input.orderCode ||
    source.supplierId !== input.supplierId ||
    (source.transactionType && source.transactionType !== input.transactionType) ||
    lines.length !== input.items.length ||
    input.items.some((line) => {
      const row = lines.find((i: any) => i.id === line.itemId);
      return (
        !row ||
        row.sku !== line.sku ||
        row.unit !== line.unit ||
        row.acceptedQuantity !== line.quantity ||
        row.batchNumber !== line.batchNumber ||
        row.assignedSlotId !== line.location ||
        row.expiryDate !== line.expiryDate
      );
    })
  )
    throw new ConflictException('Dữ liệu ghi tồn không khớp với phiếu đã kiểm định.');
}

export function checkReceipt(input: InventoryReceipt) {
  if (
    !uuid.test(input?.id) ||
    !input.warehouseCode ||
    !input.orderCode ||
    !input.supplierId ||
    !Array.isArray(input.items) ||
    !input.items.length
  )
    throw new BadRequestException('Phiếu ghi sổ thiếu thông tin.');
  const ids = new Set<string>();
  const slots = new Set<string>();
  for (const line of input.items) {
    if (
      !uuid.test(line?.itemId) ||
      ids.has(line.itemId) ||
      !line.sku ||
      !line.batchNumber?.trim() ||
      !line.location ||
      slots.has(line.location) ||
      !Number.isFinite(line.quantity) ||
      line.quantity <= 0 ||
      Number(line.quantity.toFixed(3)) !== line.quantity ||
      (!/^(?:kg|g|l|ml|lít|lit)$/i.test(line.unit?.trim()) && !Number.isInteger(line.quantity))
    ) {
      throw new BadRequestException('Kiểm tra lô, vị trí và số lượng của từng dòng nhập.');
    }
    ids.add(line.itemId);
    slots.add(line.location);
  }
}
