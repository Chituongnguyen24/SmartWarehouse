import { BadRequestException, ConflictException } from '@nestjs/common';
import { InboundOrder } from './inbound-order.entity';
import { InboundOrderItem } from './inbound-order-item.entity';

export const textValue = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const done = (s: string) => s === 'STORED' || s === 'COMPLETED';
export const crossDock = (order: InboundOrder) => order.orderCode.startsWith('TRF-IMP-');

function ensure(condition: unknown, message: string) {
  if (!condition) throw new BadRequestException(message);
}

export function day(value: string) {
  const d = textValue(value).slice(0, 10);
  const time = Date.parse(d);
  ensure(
    /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === d,
    'Ngày không hợp lệ.',
  );
  return d;
}

export function quantity(value: unknown, unit: string, label: string, verifyUnitInCatalog = false) {
  const numeric =
    typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d{1,3})?$/.test(value.trim()));
  const n = Number(value);
  const weighed = verifyUnitInCatalog || /^(kg|g|l|lít|lit|ml)$/i.test(textValue(unit));
  ensure(
    numeric &&
      Number.isFinite(n) &&
      n >= 0 &&
      n < 1e12 &&
      (weighed ? +n.toFixed(3) === n : Number.isInteger(n)),
    `${label} phải là số không âm${weighed ? ', tối đa 3 số lẻ' : ', không có phần lẻ'}.`,
  );
  return n;
}

export function typeOfReceipt(input: any) {
  const type =
    input.transactionType ||
    (input.orderCode?.startsWith('TRF-IMP-')
      ? 'DIEU_CHUYEN'
      : input.orderCode?.startsWith('RET-')
        ? 'HANG_TRA_LAI'
        : 'NHAP_MUA_NCC');
  ensure(
    ['NHAP_MUA_NCC', 'DIEU_CHUYEN', 'HANG_TRA_LAI', 'KIEM_KE_THUA'].includes(type),
    'Loại phiếu không hợp lệ.',
  );
  return type;
}

export function validateHeader(input: any) {
  const type = typeOfReceipt(input);
  ensure(textValue(input.warehouseCode) && textValue(input.supplierName), 'Chọn kho và đơn vị giao hàng.');
  ensure(textValue(input.invoiceNumber), 'Nhập số hóa đơn hoặc chứng từ gốc.');
  if (type === 'NHAP_MUA_NCC') {
    ensure(
      textValue(input.supplierId) && textValue(input.delivererName),
      'Chọn nhà cung cấp và nhập người giao.',
    );
    ensure(
      day(input.invoiceDate) <= new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10),
      'Ngày hóa đơn không thể ở tương lai.',
    );
  }
  if (type === 'DIEU_CHUYEN')
    ensure(input.supplierId && input.supplierId !== input.warehouseCode, 'Chọn kho nguồn khác kho nhận.');
  ensure(Array.isArray(input.items) && input.items.length, 'Cần ít nhất một dòng hàng.');
  for (const line of input.items) {
    ensure(textValue(line?.sku), 'Thiếu mã SKU.');
    const count = quantity(
      line.expectedQuantity ?? line.quantity,
      line.unit,
      line.sku,
      /^(RET-|TRF-IMP-)/.test(input.orderCode),
    );
    ensure(count > 0, 'Số lượng chứng từ phải lớn hơn 0.');
    const price = quantity(line.unitPrice ?? (type === 'NHAP_MUA_NCC' ? null : 0), 'VND', 'Đơn giá');
    ensure(Number.isSafeInteger(Math.round(count * price)), 'Giá trị dòng hàng quá lớn.');
    if (type === 'NHAP_MUA_NCC') ensure(price > 0, 'Nhập giá mua theo chứng từ.');
    if (line.expiryDate) {
      const exp = day(line.expiryDate);
      ensure(
        exp > new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10),
        'Hạn sử dụng phải sau hôm nay.',
      );
      if (line.manufacturedDate) ensure(day(line.manufacturedDate) < exp, 'Hạn dùng phải sau ngày sản xuất.');
    }
  }
  return type;
}

function lineData(order: InboundOrder, input: any) {
  ensure(
    Array.isArray(input.items) && input.items.length === order.items.length && input.items.length > 0,
    'Phải kiểm tra đầy đủ từng dòng hàng.',
  );
  const byId = new Map<string, any>(input.items.map((i: any) => [i?.id, i]));
  return order.items.map((item) => {
    ensure(byId.has(item.id), 'Dòng hàng bị thiếu hoặc không thuộc phiếu.');
    return { item, row: byId.get(item.id) };
  });
}

export function advance(order: InboundOrder, input: any) {
  const status = input.status === 'STORED' ? 'COMPLETED' : input.status;
  if (done(order.status) && status === 'COMPLETED') return;
  if (order.status === 'POSTING' && status === 'COMPLETED') return;
  if (order.status === 'REJECTION_PENDING' && status === 'REJECTED') return;
  if (order.status === 'REJECTED' && status === 'REJECTED') return;
  if (input.revision !== order.revision)
    throw new ConflictException('Phiếu đã thay đổi. Hãy mở lại để xem dữ liệu mới.');
  const transfer = crossDock(order);
  const allowed = {
    PENDING: ['RECEIVING'],
    RECEIVING: ['QUALITY_CHECK'],
    QUALITY_CHECK: [transfer ? 'COMPLETED' : 'STORING', 'REJECTED', 'RECEIVING'],
    STORING: ['STORING', 'COMPLETED', 'RECEIVING'],
  };
  ensure(
    allowed[order.status]?.includes(status),
    `Không thể chuyển phiếu từ ${order.status} sang ${status}.`,
  );
  ensure(order.items.length, 'Phiếu không có mặt hàng.');
  if (!order.transactionType && order.items.some((i) => i.status === 'STORED')) {
    throw new ConflictException('Phiếu cũ đã có dòng lưu kho. Cần đối chiếu tồn trước khi chốt.');
  }
  if (status === 'RECEIVING') {
    order.qualityCheckPassed = false;
    order.rejectionReason = order.rejectionAction = order.rejectionLiability = null;
    order.evidencePhotoUrl = null;
    order.measuredTemperature = null;
    order.packageCondition = null;
    order.acceptedAmount = null;
    for (const item of order.items) {
      if (order.status === 'PENDING') item.receivedQuantity = null;
      item.acceptedQuantity = null;
      item.status = 'PENDING';
      item.assignedSlotId = null;
      item.assignedZone = null;
    }
  } else if (status === 'QUALITY_CHECK') {
    for (const { item, row } of lineData(order, input)) {
      item.receivedQuantity = quantity(row.receivedQuantity, item.unit, item.sku);
      item.varianceReason = textValue(row.varianceReason);
      ensure(
        item.receivedQuantity === item.expectedQuantity || item.varianceReason,
        `${item.sku} cần lý do chênh lệch kiểm đếm.`,
      );
      item.batchNumber = textValue(row.batchNumber);
      item.expiryDate = row.expiryDate ? new Date(day(row.expiryDate) + 'T00:00:00Z') : null;
      item.status = 'RECEIVED';
    }
  } else if (order.status === 'QUALITY_CHECK') {
    const rejected = status === 'REJECTED';
    ensure(rejected || input.qualityCheckPassed === true, 'Cần xác nhận kết quả kiểm định.');
    order.packingNote = textValue(input.packingNote);
    order.packageCondition = input.packageCondition || null;
    if (input.measuredTemperature != null && input.measuredTemperature !== '') {
      ensure(Number.isFinite(Number(input.measuredTemperature)), 'Nhiệt độ không hợp lệ.');
      order.measuredTemperature = Number(input.measuredTemperature);
    }
    for (const { item, row } of lineData(order, input)) {
      const accepted = rejected ? 0 : quantity(row.acceptedQuantity, item.unit, item.sku);
      ensure(
        item.receivedQuantity != null && accepted <= item.receivedQuantity,
        `${item.sku} có SL đạt vượt thực nhận hoặc chưa kiểm đếm.`,
      );
      if (!rejected) {
        ensure(
          accepted <= item.expectedQuantity,
          `${item.sku} có số đạt vượt chứng từ. Tách phần giao thừa để trả hoặc lập chứng từ bổ sung.`,
        );
        if (transfer)
          ensure(
            accepted === item.expectedQuantity && accepted === item.receivedQuantity,
            'Chuyển thẳng sang đóng gói cần đủ số lượng theo lệnh điều chuyển.',
          );
        if (accepted > 0 && !transfer) {
          ensure(
            validBatch(item),
            `${item.sku} cần số lô và hạn sử dụng còn hiệu lực. Quay lại kiểm đếm để sửa.`,
          );
        }
      }
      item.acceptedQuantity = accepted;
      item.status = accepted > 0 ? 'QC_PASSED' : item.receivedQuantity ? 'QUARANTINE' : 'SHORT';
    }
    ensure(
      rejected || order.items.some((i) => i.acceptedQuantity > 0),
      'Không có hàng đạt. Chọn từ chối phiếu và ghi lý do.',
    );
    order.qualityCheckPassed = !rejected;
    if (rejected || order.items.some((i) => i.receivedQuantity > i.acceptedQuantity)) {
      order.rejectionReason = textValue(input.rejectionReason);
      ensure(order.rejectionReason, 'Ghi lý do xử lý phần hàng không đạt.');
      order.rejectionAction = input.rejectionAction || 'RETURN_TO_SUPPLIER_AT_DOCK';
      ensure(
        ['RETURN_TO_SUPPLIER_AT_DOCK', 'QUARANTINE_FOR_RTV', 'DISPOSAL'].includes(order.rejectionAction),
        'Chọn cách xử lý hàng không đạt.',
      );
      const dock = order.rejectionAction === 'RETURN_TO_SUPPLIER_AT_DOCK';
      ensure(
        dock || order.items.some((i) => i.receivedQuantity > 0),
        'Không nhận được hàng thì không thể tạo phiếu xuất trả hoặc hủy.',
      );
      order.rejectionLiability = textValue(input.rejectionLiability) || null;
      order.evidencePhotoUrl = textValue(input.evidencePhotoUrl);
      const destination = dock ? 'DOCK_RETURN' : 'QUARANTINE_SHELF';
      if (rejected) order.destinationStation = destination;
      for (const i of order.items) {
        if (i.acceptedQuantity || !i.receivedQuantity) continue;
        i.status = dock ? 'REJECTED' : 'QUARANTINE';
        i.assignedSlotId = destination;
        i.assignedZone = dock
          ? destination
          : order.rejectionAction === 'DISPOSAL'
            ? 'Z-DISPOSAL'
            : 'Z-QUARANTINE';
      }
    }
    order.acceptedAmount = order.items.reduce(
      (sum, i) => sum + Math.round(i.acceptedQuantity * Number(i.unitPrice)),
      0,
    );
    if (transfer && !rejected) {
      order.destinationStation = 'PACKING_STATION';
      for (const item of order.items) {
        item.assignedSlotId = 'PACKING_STATION';
        item.assignedZone = 'Z-PACKING';
        item.status = 'TRANSFERRED_TO_PACKING';
      }
      order.receivedDate = new Date();
    }
  } else {
    ensure(
      order.qualityCheckPassed && order.items.some((i) => i.acceptedQuantity > 0),
      'Cần kiểm định trước khi nhập kho.',
    );
    const slots = new Set<string>();
    for (const { item, row } of lineData(order, input)) {
      if (!item.acceptedQuantity) continue;
      const slot = textValue(row.assignedSlotId);
      ensure(slot && !slots.has(slot), 'Mỗi lô đạt cần một ô kệ riêng.');
      ensure(validBatch(item), `Kiểm tra lại lô và hạn dùng của ${item.sku}.`);
      slots.add(slot);
      item.assignedSlotId = slot;
      item.assignedZone = 'Z-' + (item.storageType === 'COLD' ? 'COOL' : item.storageType);
      item.status = 'ASSIGNED';
    }
  }
  order.status = status === 'COMPLETED' && !transfer ? 'POSTING' : status;
  if (status === 'REJECTED' && needsOutbound(order)) order.status = 'REJECTION_PENDING';
  order.revision++;
}

function validBatch(item: InboundOrderItem) {
  return (
    item.batchNumber &&
    item.expiryDate &&
    item.expiryDate.toISOString().slice(0, 10) > new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)
  );
}

export const needsOutbound = (order: InboundOrder) =>
  ['QUARANTINE_FOR_RTV', 'DISPOSAL'].includes(order.rejectionAction);

export function receiptPayload(order: InboundOrder) {
  return {
    id: order.id,
    orderCode: order.orderCode,
    warehouseCode: order.warehouseCode,
    transactionType: typeOfReceipt(order),
    supplierId: order.supplierId,
    items: order.items
      .filter((i) => i.acceptedQuantity > 0)
      .map((i) => ({
        itemId: i.id,
        sku: i.sku,
        unit: i.unit,
        quantity: i.acceptedQuantity,
        batchNumber: i.batchNumber,
        location: i.assignedSlotId,
        expiryDate: i.expiryDate.toISOString(),
      })),
  };
}
