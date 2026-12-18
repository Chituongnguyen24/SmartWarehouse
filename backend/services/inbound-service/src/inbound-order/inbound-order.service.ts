import { createHash, randomUUID } from 'node:crypto';
import {
  ConflictException,
  ServiceUnavailableException,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import {
  advance,
  crossDock,
  day,
  done,
  needsOutbound,
  receiptPayload,
  textValue,
  validateHeader,
} from './receiving';
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { InboundOrder } from './inbound-order.entity';
import { InboundOrderItem } from './inbound-order-item.entity';

@Injectable()
export class InboundOrderService {
  constructor(
    @InjectRepository(InboundOrder)
    private orderRepo: Repository<InboundOrder>,
    @InjectRepository(InboundOrderItem)
    private itemRepo: Repository<InboundOrderItem>,
  ) {}

  async findAll(warehouseCode?: string): Promise<InboundOrder[]> {
    const whereCondition = warehouseCode ? { warehouseCode } : {};
    return this.orderRepo.find({ where: whereCondition, order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<InboundOrder> {
    return this.orderRepo.findOne({ where: { id } });
  }

  private async readCatalog(url: string) {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) }).catch(() => null);
    if (res?.status === 404 || res?.status === 400)
      throw new BadRequestException('Mã hàng hoặc đối tác không hợp lệ.');
    if (!res?.ok) throw new ServiceUnavailableException('Không tra cứu được danh mục. Vui lòng thử lại.');
    return res.json();
  }

  private readonly inventoryBase = process.env.INVENTORY_SERVICE_URL || 'http://localhost:3011';

  private async operator(authorization: string) {
    if (!authorization?.startsWith('Bearer '))
      throw new UnauthorizedException('Đăng nhập để xử lý phiếu nhập.');
    const base = process.env.USER_SERVICE_URL || 'http://localhost:3012';
    const response = await fetch(base + '/auth/me', {
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (!response || response.status >= 500)
      throw new ServiceUnavailableException('Chưa xác minh được tài khoản. Thử lại sau.');
    if (!response.ok) throw new UnauthorizedException('Phiên làm việc hết hạn. Vui lòng đăng nhập lại.');
    const user = await response.json();
    if (user?.status !== 'ACTIVE' || !['WAREHOUSE_STAFF', 'WAREHOUSE_MANAGER', 'ADMIN'].includes(user.role))
      throw new ForbiddenException('Tài khoản không có quyền xử lý nhập kho.');
    return { name: user.name || user.email, warehouse: user.role === 'ADMIN' ? null : user.warehouseCode };
  }

  async create(dto: any, authorization?: string): Promise<InboundOrder> {
    const orderCode = textValue(dto.orderCode) || 'INB-' + randomUUID();
    const automated = /^(RET-|TRF-IMP-)/.test(orderCode);
    // The order and outbound services create pending transfer/return requests without a staff session.
    if (automated && dto.transactionType)
      throw new BadRequestException('Mã phiếu này dành cho điều chuyển và hàng hoàn tự động.');
    const actor = automated && !authorization ? null : await this.operator(authorization);
    if (actor?.warehouse && actor.warehouse !== dto.warehouseCode)
      throw new ForbiddenException('Kho nhận khác kho được phân công.');
    const requestHash = createHash('sha256').update(JSON.stringify(dto)).digest('hex');
    const existing = await this.orderRepo.findOneBy({ orderCode });
    if (existing) {
      if (!automated && existing.requestHash !== requestHash)
        throw new ConflictException('Mã phiếu đã dùng cho dữ liệu khác.');
      return existing;
    }
    const transactionType = validateHeader(dto);
    const warehouseCode = textValue(dto.warehouseCode);
    const whBase = process.env.WAREHOUSE_SERVICE_URL || 'http://localhost:3005';
    const productBase = process.env.PRODUCT_SERVICE_URL || 'http://localhost:3010';
    const warehouse = await this.readCatalog(
      whBase + '/warehouses/code/' + encodeURIComponent(warehouseCode),
    );
    if (warehouse?.code !== warehouseCode || warehouse.isActive === false)
      throw new BadRequestException('Kho nhận không tồn tại.');
    let supplierId = textValue(dto.supplierId) || textValue(dto.invoiceNumber);
    let supplierName = textValue(dto.supplierName);
    let supplierTaxCode: string | null = null;
    if (transactionType === 'NHAP_MUA_NCC') {
      const suppliers = await this.readCatalog(this.inventoryBase + '/inventory/suppliers');
      const supplier = suppliers.find((s: any) => s.id === supplierId && s.status === 'ACTIVE');
      if (!supplier) throw new BadRequestException('Chọn nhà cung cấp đang hoạt động.');
      supplierName = supplier.name;
      supplierTaxCode = supplier.taxCode || null;
    } else if (transactionType === 'DIEU_CHUYEN') {
      const source = await this.readCatalog(whBase + '/warehouses/code/' + encodeURIComponent(supplierId));
      if (source?.code !== supplierId || source.isActive === false)
        throw new BadRequestException('Không tìm thấy kho nguồn.');
      supplierName = source.name || supplierId;
    }
    const items: InboundOrderItem[] = await Promise.all(
      dto.items.map(async (row: any) => {
        const sku = textValue(row.sku);
        const p = await this.readCatalog(productBase + '/products/' + encodeURIComponent(sku));
        if (!p?.sku || (p.sku !== sku && p.id !== sku) || !p.unit)
          throw new BadRequestException(`Không tìm thấy SKU ${sku} trong danh mục.`);
        const expectedQuantity = Number(row.expectedQuantity ?? row.quantity);
        if (
          (!automated && row.unit && row.unit !== p.unit) ||
          (!Number.isInteger(expectedQuantity) && !/^(kg|g|l|lít|lit|ml)$/i.test(p.unit))
        )
          throw new BadRequestException(`Kiểm tra đơn vị và số lượng của ${sku} (${p.unit}).`);
        return this.itemRepo.create({
          sku: p.sku,
          productName: p.name,
          unit: p.unit,
          storageType: p.storageType,
          expectedQuantity,
          receivedQuantity: null,
          acceptedQuantity: null,
          unitPrice: Number(row.unitPrice ?? 0),
          status: 'PENDING',
          batchNumber: textValue(row.batchNumber) || null,
          expiryDate: !automated && row.expiryDate ? new Date(day(row.expiryDate)) : null,
        });
      }),
    );
    const deliveryNote = transactionType === 'NHAP_MUA_NCC' ? textValue(dto.deliveryNote) : '';
    const documentKey =
      transactionType === 'NHAP_MUA_NCC'
        ? createHash('sha256')
            .update(
              JSON.stringify([
                warehouseCode,
                supplierId,
                day(dto.invoiceDate),
                textValue(dto.invoiceNumber).toUpperCase(),
                deliveryNote.toUpperCase(),
              ]),
            )
            .digest('hex')
        : null;
    const order = this.orderRepo.create({
      documentKey,
      deliveryNote,
      orderCode,
      requestHash,
      transactionType,
      supplierId,
      supplierName,
      supplierTaxCode,
      warehouseId: warehouse.id,
      warehouseCode,
      status: 'PENDING',
      invoiceNumber: textValue(dto.invoiceNumber),
      invoiceDate: dto.invoiceDate ? day(dto.invoiceDate) : null,
      delivererName: textValue(dto.delivererName),
      requestedBy: actor?.name || 'Hệ thống',
      notes: textValue(dto.notes),
      expectedDate: dto.expectedDate ? new Date(day(dto.expectedDate)) : new Date(),
      destinationStation: orderCode.startsWith('TRF-IMP-') ? 'PACKING_STATION' : 'STORAGE_SHELF',
      packingNote: textValue(dto.packingNote),
      items,
      totalItems: items.length,
      totalQuantity: +items.reduce((sum, i) => sum + i.expectedQuantity, 0).toFixed(3),
      totalAmount: items.reduce((sum, i) => sum + Math.round(i.expectedQuantity * i.unitPrice), 0),
    });
    // Cascade inserts header and all lines in a single transaction.
    const savedOrder = await this.orderRepo.save(order).catch(async (err) => {
      if (err.code !== '23505') throw err;
      const prior = await this.orderRepo.findOneBy({ orderCode });
      if (prior && (automated || prior.requestHash === requestHash)) return prior;
      if (documentKey) {
        const duplicate = await this.orderRepo.findOneBy({ documentKey });
        if (duplicate)
          throw new ConflictException(
            `Chứng từ đã có trên phiếu ${duplicate.orderCode}. Nếu giao nhiều đợt, nhập số phiếu giao hàng riêng của đợt này.`,
          );
      }
      throw new ConflictException('Mã phiếu đã tồn tại.');
    });

    // Broadcast realtime event so Web Dashboard & Staff App update immediately
    fetch(`http://localhost:3004/orders/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'inbound_order_created',
        payload: {
          id: savedOrder.id,
          orderCode: savedOrder.orderCode,
          warehouseCode: savedOrder.warehouseCode,
          status: savedOrder.status,
          supplierName: savedOrder.supplierName,
        },
      }),
    }).catch(() => {});

    return this.findOne(savedOrder.id);
  }

  private async locked(id: string, change: (order: InboundOrder) => void) {
    return this.orderRepo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(InboundOrder);
      // Lock only the header, then load its lines. Eager joins cannot be locked in PostgreSQL.
      const header = await repo
        .createQueryBuilder('o')
        .setLock('pessimistic_write')
        .where('o.id = :id', { id })
        .getOne();
      if (!header) throw new NotFoundException('Không tìm thấy phiếu nhập.');
      const order = await repo.findOneBy({ id });
      const before = order.revision;
      change(order);
      if (before !== order.revision) await repo.save(order);
      return order;
    });
  }

  async updateStatus(
    id: string,
    status: string,
    options: any = {},
    authorization?: string,
  ): Promise<InboundOrder> {
    const actor = await this.operator(authorization);
    let changed = false;
    const order = await this.locked(id, (o) => {
      if (actor.warehouse && actor.warehouse !== o.warehouseCode)
        throw new ForbiddenException('Phiếu không thuộc kho được phân công.');
      const revision = o.revision;
      const checking = o.status === 'QUALITY_CHECK';
      advance(o, { ...options, status });
      changed = revision !== o.revision;
      if (changed && o.status === 'RECEIVING') o.checkedBy = o.countedBy = null;
      if (changed && o.status === 'QUALITY_CHECK') o.countedBy = actor.name;
      if (changed && checking && o.status !== 'RECEIVING') o.checkedBy = actor.name;
    });
    const saved = order.status === 'POSTING' ? await this.postStock(order, authorization) : order;
    if (saved.status === 'REJECTION_PENDING') return this.resolveRejectedGoods(saved);
    if (!changed || saved !== order) return saved;
    if (order.status === 'REJECTED') this.broadcastRejection(order);
    if (crossDock(order) && done(order.status)) await this.notifyPacking(order);
    return order;
  }

  private async postStock(order: InboundOrder, authorization: string) {
    const payload = receiptPayload(order);
    const response = await fetch(this.inventoryBase + '/inventory/receipts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    }).catch(() => null);
    if (response?.status === 400) {
      // Explicit validation failure before stock commit. Only this attempt can reopen the assignment.
      await this.locked(order.id, (o) => {
        if (o.status === 'POSTING' && o.revision === order.revision) {
          o.status = 'STORING';
          o.revision++;
        }
      });
      const err = await response.json().catch(() => ({}));
      throw new BadRequestException(err.message || 'Kiểm tra lại vị trí lưu hàng.');
    }
    if (!response?.ok) {
      if (response?.status === 401 || response?.status === 403)
        throw new UnauthorizedException('Kiểm tra quyền nhập kho và đăng nhập lại để tiếp tục ghi sổ.');
      throw new ServiceUnavailableException('Chưa xác nhận được ghi tồn. Thử lại trên chính phiếu này.');
    }
    const receipt = await response.json();
    if (
      receipt.id !== order.id ||
      receipt.lines?.length !== payload.items.length ||
      payload.items.some(
        (i) => !receipt.lines.some((l) => l.itemId === i.itemId && l.quantity === i.quantity && l.lotCode),
      )
    )
      throw new ServiceUnavailableException('Phản hồi ghi sổ không khớp. Cần đối chiếu phiếu.');
    return this.locked(order.id, (o) => {
      if (done(o.status) || o.status === 'REJECTION_PENDING') return;
      if (o.status !== 'POSTING' || order.revision !== o.revision)
        throw new ConflictException('Phiếu đã thay đổi trong khi ghi tồn.');
      for (const item of o.items) {
        if (!item.acceptedQuantity) continue;
        item.lotCode = receipt.lines.find((l) => l.itemId === item.id).lotCode;
        item.status = 'STORED';
      }
      o.status = needsOutbound(o) ? 'REJECTION_PENDING' : 'COMPLETED';
      o.receivedDate = new Date();
      o.revision++;
    });
  }

  private async resolveRejectedGoods(order: InboundOrder) {
    const route = order.rejectionAction === 'DISPOSAL' ? 'disposal' : 'rtv';
    const base = process.env.OUTBOUND_SERVICE_URL || 'http://localhost:3007';
    const items = order.items
      .filter((i) => i.receivedQuantity > i.acceptedQuantity)
      .map((i) => ({
        sku: i.sku,
        productName: i.productName,
        batchNumber: i.batchNumber,
        unit: i.unit,
        requestedQuantity: +(i.receivedQuantity - i.acceptedQuantity).toFixed(3),
      }));
    const res = await fetch(`${base}/outbound-orders/${route}-from-rejected-inbound`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        inboundOrderId: order.id,
        orderCode: order.orderCode,
        invoiceNumber: order.invoiceNumber,
        supplierName: order.supplierName,
        warehouseCode: order.warehouseCode,
        rejectionReason: order.rejectionReason,
        rejectionLiability: order.rejectionLiability,
        measuredTemperature: order.measuredTemperature,
        packingNote: order.packingNote,
        items,
      }),
    }).catch(() => null);
    const result = res?.ok ? await res.json().catch(() => null) : null;
    const key = (i: any) => JSON.stringify([i.sku, Number(i.requestedQuantity)]);
    if (
      !result?.orderCode ||
      result.warehouseCode !== order.warehouseCode ||
      !Array.isArray(result.items) ||
      JSON.stringify(result.items.map(key).sort()) !== JSON.stringify(items.map(key).sort())
    ) {
      throw new ServiceUnavailableException(
        'Chưa xác nhận được phiếu trả/hủy. Hãy thử lại trên phiếu nhập này.',
      );
    }
    let changed = false;
    const saved = await this.locked(order.id, (o) => {
      if (o.status !== 'REJECTION_PENDING') return;
      o.disposalOrderCode = result.orderCode;
      o.status = o.qualityCheckPassed ? 'COMPLETED' : 'REJECTED';
      o.revision++;
      changed = true;
    });
    if (changed && saved.status === 'REJECTED') this.broadcastRejection(saved);
    return saved;
  }

  private broadcastRejection(order: InboundOrder) {
    const {
      id,
      orderCode,
      status,
      rejectionReason,
      rejectionLiability,
      rejectionAction,
      disposalOrderCode,
      warehouseCode,
    } = order;
    void fetch('http://localhost:3004/orders/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'inbound_order_rejected',
        payload: {
          id,
          orderCode,
          status,
          rejectionReason,
          rejectionLiability,
          rejectionAction,
          disposalOrderCode,
          warehouseCode,
        },
      }),
    }).catch(() => {});
  }

  private async notifyPacking(order: InboundOrder) {
    // Nếu đây là phiếu nhập điều chuyển liên kho TRF-IMP-: Tự động kích hoạt đơn hàng TMĐT sang khâu đóng gói khi đủ hàng
    if (order.orderCode && order.orderCode.startsWith('TRF-IMP-')) {
      const cleanId = order.orderCode.replace(/^TRF-IMP-/, '').split('-')[0];
      try {
        // Kiểm tra xem đơn hàng này còn phiếu nhập điều chuyển nào khác chưa hoàn tất không
        const allOrders = await this.orderRepo.find();
        const pendingSisterTransfers = allOrders.filter(
          (o) =>
            o.id !== order.id &&
            o.orderCode &&
            o.orderCode.startsWith(`TRF-IMP-${cleanId}`) &&
            o.status !== 'COMPLETED' &&
            o.status !== 'STORED',
        );

        // Chỉ khi TẤT CẢ các chân điều chuyển đã nhập về kho:
        if (pendingSisterTransfers.length === 0) {
          // 1. Sync order-service: Chuyển sang PACKING (Đang đóng gói tại trạm phân phối)
          await fetch(`http://localhost:3004/orders/sync-status/${cleanId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              status: 'PACKING',
              forcePicking: true,
              packageCondition: order.packageCondition,
              packingNote: order.packingNote,
            }),
          }).catch(() => {});

          // 2. Sync outbound-service: Chuyển đơn ECOMM sang PACKING
          await fetch(`http://localhost:3007/outbound-orders/ECOMM-${cleanId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              status: 'PACKING',
              packageCondition: order.packageCondition,
              packingNote: order.packingNote,
            }),
          }).catch(() => {});

          // 3. Live broadcast WebSocket đến Web Dashboard & Staff App
          await fetch(`http://localhost:3004/orders/broadcast`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              event: 'order_status_updated',
              payload: {
                id: cleanId,
                orderCode: `ECOMM-${cleanId}`,
                status: 'PACKING',
                warehouseCode: order.warehouseCode || 'WH-006',
                packageCondition: order.packageCondition,
                packingNote: order.packingNote,
              },
            }),
          }).catch(() => {});
        }
      } catch (e) {
        console.warn('[InboundService] Failed to notify order/outbound of transfer receipt:', e);
      }
    }
  }
}
