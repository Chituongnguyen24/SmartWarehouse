import { randomUUID } from "node:crypto";
import { ServiceUnavailableException, Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Like, Not, IsNull } from 'typeorm';
import { HoldCommand, OutboundOrder } from './outbound-order.entity';
import { OutboundOrderItem } from './outbound-order-item.entity';
import * as amqp from 'amqp-connection-manager';
import Redis from 'ioredis';
import { OutboxService } from '../outbox/outbox.service';
import { OutboundSagaOrchestrator } from '../saga/outbound-saga.orchestrator';

export interface CreateOutboundOrderDto {
  orderCode?: string;
  reservationId?: string;
  requestedBy: string;
  requesterName?: string;
  destination?: string;
  warehouseId?: string;
  warehouseCode?: string;
  latitude?: number;
  longitude?: number;
  items: Array<{
    sku: string;
    productName: string;
    requestedQuantity: number;
    lotId?: string;
    lotCode?: string;
    slotId?: string;
    zone?: string;
    unit?: string;
    expiryDate?: string;
  }>;
  notes?: string;
  assignedDriverId?: string;
  assignedDriverName?: string;
  assignedDriverPhone?: string;
  assignedDriverPlate?: string;
  customerPhone?: string;
}

@Injectable()
export class OutboundOrderService implements OnModuleInit, OnModuleDestroy {
  private rmqConnection: any;
  private rmqChannel: any;
  private redisClient: Redis;

  constructor(
    @InjectRepository(OutboundOrder)
    private orderRepository: Repository<OutboundOrder>,
    @InjectRepository(OutboundOrderItem)
    private itemRepository: Repository<OutboundOrderItem>,
    private outboxService: OutboxService,
    private sagaOrchestrator: OutboundSagaOrchestrator,
  ) {
    this.redisClient = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT) || 6379,
      maxRetriesPerRequest: null,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 100, 3000),
    });

    this.redisClient.on('error', (err) => {
      console.warn(`[OutboundOrderService] Redis warning: ${err.message}`);
    });
  }

  onModuleInit() {
    const rabbitUrl = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
    this.rmqConnection = amqp.connect([rabbitUrl]);
    this.rmqChannel = this.rmqConnection.createChannel({
      json: true,
      setup: (channel) => {
        return channel.assertExchange('outbound.events', 'topic', { durable: true });
      },
    });

    this.recoveryTimer = setInterval(() => this.recoverHolds().catch(e => console.warn(e.message)), 20000);
    // Auto-sync existing pending orders with correct lot locations from inventory-service
    setTimeout(() => {
      this.syncLotLocationsForAllPendingOrders().catch(e => console.warn('[OUTBOUND] Auto-sync lot locations error:', e.message));
    }, 2000);
  }

  onModuleDestroy() {
    clearInterval(this.recoveryTimer);
    if (this.rmqConnection) {
      this.rmqConnection.close();
    }
  }

  private async getAuthToken(): Promise<string> {
    try {
      const response = await fetch('http://localhost:3012/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@sfwms.vn',
          password: 'password123',
        }),
      });

      if (!response.ok) {
        throw new Error(`Login failed with status ${response.status}`);
      }

      const data = await response.json();
      return data.access_token;
    } catch (err) {
      console.error('[OUTBOUND SERVICE] Authentication failed with user-service:', err.message);
      throw err;
    }
  }

  private recoveryTimer: NodeJS.Timeout;
  private recovering = false;

  private async recoverHolds() {
    if (this.recovering) return;
    this.recovering = true;
    try {
      const pending = await this.orderRepository.findBy({holdCommand:Not(IsNull())});
      for (const order of pending) {
        await this.finishHold(order.id).catch(e => console.warn(order.orderCode, e.message));
      }
    } finally {
      this.recovering = false;
    }
  }

  private async inventoryCommand(payload: object, saleId?:string) {
    const base = process.env.INVENTORY_SERVICE_URL || 'http://localhost:3011';
    const endpoint = saleId ? 'http://localhost:3004/orders/' + saleId + '/resize-hold' : base + '/internal/inventory/reserve';
    const response = await fetch(endpoint, {
      method:'POST', signal:AbortSignal.timeout(15000),
      headers:{'Content-Type':'application/json','x-warehouse-key':process.env.WAREHOUSE_INTERNAL_KEY || 'local-service'},
      body:JSON.stringify(payload),
    }).catch(() => null);
    if (!response || response.status >= 500)
      throw new ServiceUnavailableException('Kho chưa phản hồi. Hệ thống sẽ đối chiếu lại yêu cầu giữ hàng.');
    const data = await response.json();
    if (!response.ok) throw new ConflictException(data.message || 'Kho từ chối yêu cầu giữ hàng.');
    return data;
  }

  private async verifyHold(order: OutboundOrder, action: 'check' | 'post' = 'check') {
    if (!order.reservationId) return;
    const hold = await this.inventoryCommand({reservationId:order.reservationId,
      revision:order.holdRevision, action, actor:order.confirmedBy});
    if (action === 'check' && hold.state !== 'HELD' || action === 'post' && hold.state !== 'POSTED')
      throw new ConflictException('Chưa xác minh được trạng thái giữ hàng.');
  }

  private isSale(order: OutboundOrder) {
    return !/^(ECOMM-|TRF-EXP-|RTV-|DISP-|HUY-)/.test(order.orderCode) &&
      !/^\[XUẤT TIÊU HỦY/.test(order.notes || '');
  }

  private async queueHold(order: OutboundOrder, nextStatus: string,
      lines = order.items as HoldCommand['lines'], warehouse = order.warehouseCode, changes?: HoldCommand['changes']) {
    await this.orderRepository.manager.transaction(async manager => {
      const current = await manager.findOne(OutboundOrder,{where:{id:order.id}, lock:{mode:'pessimistic_write'}});
      if (!current || current.confirmedAt || current.holdCommand || current.status !== order.status ||
          current.holdRevision !== order.holdRevision || +current.updatedAt !== +order.updatedAt)
        throw new ConflictException('Phiếu vừa thay đổi. Vui lòng tải lại.');
      current.holdCommand = {revision:randomUUID(), warehouse, nextStatus, changes,
        lines:lines.map(({sku,productName,unit,requestedQuantity,preferredLotId,excludeLotCodes,preservedPicked}) =>
          ({sku,productName,unit,requestedQuantity,preferredLotId,excludeLotCodes,preservedPicked}))};
      await manager.save(current);
    });
    return this.finishHold(order.id);
  }

  // Persist intent before the HTTP call. A timeout or process restart replays the same revision.
  private async finishHold(id: string): Promise<OutboundOrder> {
    const rejection = await this.orderRepository.manager.transaction(async manager => {
      const current = await manager.findOne(OutboundOrder,{where:{id},lock:{mode:'pessimistic_write'}});
      if (!current) throw new ConflictException('Phiếu không còn tồn tại.');
      const cmd = current.holdCommand;
      if (!cmd) return;
      const saleId = current.orderCode.startsWith('ECOMM-') ? current.reservationId : undefined;
      const cancel = cmd.nextStatus === 'CANCELLED';
      let result;
      try {
        result = await this.inventoryCommand({
          action:cancel ? 'release' : 'hold', reservationId:saleId || id, previous:current.holdRevision,
          revision:cancel ? current.holdRevision : cmd.revision,
          items:cancel ? [] : cmd.lines.map(line => ({
            sku:line.sku, quantity:line.requestedQuantity, warehouseId:cmd.warehouse,
            preferredLotId:line.preferredLotId, excludeLotCodes:line.excludeLotCodes,
          })),
        },saleId);
      } catch (e) {
        if (!(e instanceof ConflictException)) throw e;
        if (current.status === 'ALLOCATING') await manager.delete(OutboundOrder,id);
        else await manager.update(OutboundOrder,id,{holdCommand:null});
        return e;
      }
      if (!cancel) {
        if (!result.allocations?.length || result.revision !== cmd.revision || result.state !== 'HELD')
          throw new ServiceUnavailableException('Đang đối chiếu phân bổ lô.');
        const planned = result.allocations.map(lot => {
          const line = cmd.lines.find(row => row.sku === lot.sku);
          const kept = Math.min(lot.requestedQuantity, Number(line?.preservedPicked || 0));
          return manager.create(OutboundOrderItem,{outboundOrderId:id, productName:line.productName, unit:line.unit,
            sku:lot.sku, lotId:lot.lotId, lotCode:lot.lotCode, slotId:lot.slotId, zone:lot.zone,
            expiryDate:new Date(lot.expiryDate), requestedQuantity:lot.requestedQuantity,
            pickedQuantity:kept, status:kept >= lot.requestedQuantity ? 'PICKED' : cmd.nextStatus === 'PICKING' ? 'SUGGESTED' : 'PENDING'});
        });
        await manager.delete(OutboundOrderItem,{outboundOrderId:id});
        await manager.save(OutboundOrderItem,planned);
        current.reservationId = saleId || id;
        current.holdRevision = cmd.revision;
        if (cmd.warehouse !== current.warehouseCode) current.warehouseId = cmd.warehouse;
        current.warehouseCode = cmd.warehouse;
        current.totalItems = planned.length;
        current.totalQuantity = +planned.reduce((n,l) => n + l.requestedQuantity,0).toFixed(3);
        Object.assign(current,cmd.changes);
      } else if (result.state !== 'RELEASED') throw new ConflictException('Kho chưa hoàn giữ hàng.');
      current.status = cmd.nextStatus;
      current.holdCommand = null;
      await manager.save(current);
    });
    if (rejection) throw rejection;
    const updated = await this.findOne(id);
    this.broadcastOrderEvent('outbound_order_updated',updated);
    return updated;
  }

  private async generateOrderCode(): Promise<string> {
    const today = new Date();
    const dateStr = today.toISOString().slice(0, 10).replace(/-/g, '');
    return 'OB-' + dateStr + '-' + randomUUID().slice(0,8).toUpperCase();
  }

  // Bước 1: Bộ phận bán hàng yêu cầu xuất sản phẩm
  async create(dto: CreateOutboundOrderDto, inventoryAuth?: string): Promise<OutboundOrder> {
    const orderCode = dto.orderCode || await this.generateOrderCode();

    // Check if an outbound order with this orderCode already exists (Idempotency)
    const existing = await this.orderRepository.findOne({ where: { orderCode } });
    if (existing) {
      if (dto.reservationId && existing.reservationId !== dto.reservationId)
        throw new ConflictException('Mã phiếu đã gắn với đơn khác.');
      return existing.holdCommand ? this.finishHold(existing.id) : this.findOne(existing.id);
    }

    // 1. Phân tích địa chỉ khách hàng để lấy tọa độ mock (geocoding) nếu chưa truyền
    let lat = dto.latitude;
    let lng = dto.longitude;
    
    if (!lat || !lng) {
      const destLower = (dto.destination || '').toLowerCase();
      const districtLookup: Record<string, { lat: number; lng: number }> = {
        'gò vấp': { lat: 10.8252, lng: 106.6631 },
        'go vap': { lat: 10.8252, lng: 106.6631 },
        'quận 12': { lat: 10.8671, lng: 106.6713 },
        'quan 12': { lat: 10.8671, lng: 106.6713 },
        'thủ đức': { lat: 10.8494, lng: 106.7725 },
        'thu duc': { lat: 10.8494, lng: 106.7725 },
        'bình chánh': { lat: 10.6868, lng: 106.5932 },
        'binh chanh': { lat: 10.6868, lng: 106.5932 },
        'quận 7': { lat: 10.7324, lng: 106.7214 },
        'quan 7': { lat: 10.7324, lng: 106.7214 },
        'bình thạnh': { lat: 10.8016, lng: 106.7135 },
        'binh thanh': { lat: 10.8016, lng: 106.7135 },
        'quận 1': { lat: 10.7769, lng: 106.7009 },
        'quan 1': { lat: 10.7769, lng: 106.7009 },
        'quận 5': { lat: 10.7574, lng: 106.6635 },
        'quan 5': { lat: 10.7574, lng: 106.6635 },
        'tân bình': { lat: 10.7938, lng: 106.6509 },
        'tan binh': { lat: 10.7938, lng: 106.6509 },
        'bình tân': { lat: 10.7492, lng: 106.6025 },
        'binh tan': { lat: 10.7492, lng: 106.6025 },
        'hóc môn': { lat: 10.8833, lng: 106.5931 },
        'hoc mon': { lat: 10.8833, lng: 106.5931 },
        'nhà bè': { lat: 10.6953, lng: 106.7231 },
        'nha be': { lat: 10.6953, lng: 106.7231 },
        'phú nhuận': { lat: 10.7992, lng: 106.6803 },
        'phu nhuan': { lat: 10.7992, lng: 106.6803 },
        'quận 8': { lat: 10.7239, lng: 106.6342 },
        'quan 8': { lat: 10.7239, lng: 106.6342 },
        'củ chi': { lat: 10.9625, lng: 106.4981 },
        'cu chi': { lat: 10.9625, lng: 106.4981 },
        'quận 10': { lat: 10.7719, lng: 106.6669 },
        'quan 10': { lat: 10.7719, lng: 106.6669 },
      };

      for (const [k, c] of Object.entries(districtLookup)) {
        if (destLower.includes(k)) {
          lat = c.lat;
          lng = c.lng;
          break;
        }
      }

      if (!lat || !lng) {
        lat = 10.8252;
        lng = 106.6631; // Default to Go Vap center
      }
    }

    // 2. Tự động tính toán kho hàng gần nhất và ĐỦ hàng
    let finalWarehouseId = dto.warehouseId;
    let finalWarehouseCode = dto.warehouseCode;

    if (!finalWarehouseCode) {
      try {
        const calcResult = await this.calculateNearestWarehouse({
          latitude: lat,
          longitude: lng,
          items: dto.items.map(i => ({ sku: i.sku, requestedQuantity: i.requestedQuantity })),
        });
        
        const recommended = calcResult.warehouses.find((w: any) => w.isRecommended);
        if (recommended) {
          finalWarehouseId = recommended.warehouse.id;
          finalWarehouseCode = recommended.warehouse.code;
          console.log(`[OUTBOUND AUTO-ROUTING] Order ${orderCode} routed to ${finalWarehouseCode} (${recommended.distanceKm} km away, fulfillment: ${recommended.fulfillmentRate}%)`);
        }
      } catch (err) {
        console.error('[OUTBOUND AUTO-ROUTING] Error calculating nearest warehouse, fallback to WH-001:', err.message);
        finalWarehouseCode = 'WH-001';
        finalWarehouseId = '11111111-1111-1111-1111-111111111111';
      }
    }

    const rawDest = (dto.destination || '').toLowerCase();
    const rawNote = (dto.notes || '').toLowerCase();
    const isDisposal = rawDest.includes('tiêu hủy') || rawDest.includes('đa phước') || rawNote.includes('tiêu hủy') || rawNote.includes('hết hạn');

    const initialDriverId = dto.assignedDriverId || (isDisposal ? 'NV-TK01' : undefined);
    const initialDriverName = dto.assignedDriverName || (isDisposal ? 'Đặng Hoàng Phúc (Tài xế Xe Tải)' : undefined);
    const initialDriverPhone = dto.assignedDriverPhone || (isDisposal ? '0944 778 899' : undefined);
    const initialDriverPlate = dto.assignedDriverPlate || (isDisposal ? '51D-892.45' : undefined);

    const order = this.orderRepository.create({
      orderCode,
      status: 'PENDING',
      requestedBy: dto.requestedBy,
      requesterName: dto.requesterName,
      destination: dto.destination,
      warehouseId: finalWarehouseId,
      warehouseCode: finalWarehouseCode,
      latitude: lat,
      longitude: lng,
      totalItems: dto.items.length,
      totalQuantity: dto.items.reduce((sum, i) => sum + i.requestedQuantity, 0),
      notes: dto.notes,
      assignedDriverId: initialDriverId,
      assignedDriverName: initialDriverName,
      assignedDriverPhone: initialDriverPhone,
      assignedDriverPlate: initialDriverPlate,
      customerPhone: dto.customerPhone || (isDisposal ? '1900 6868' : '0944778899'),
      totalAmount: Number((dto as any).totalAmount || 0),
      paymentStatus: (dto as any).paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
      paymentMethod: (dto as any).paymentMethod || 'COD',
      paidAt: (dto as any).paymentStatus === 'PAID' ? new Date() : null,
    });

    const linked = /^(ECOMM-|TRF-EXP-)/.test(orderCode);
    if (!dto.items?.length || !finalWarehouseCode) throw new BadRequestException('Thiếu kho hoặc mặt hàng.');
    let createdOrder: OutboundOrder;
    if (this.isSale(order)) {
      order.status = 'ALLOCATING';
      order.holdCommand = {revision:randomUUID(), warehouse:finalWarehouseCode, nextStatus:'PENDING', lines:dto.items};
      await this.orderRepository.save(order);
      createdOrder = await this.finishHold(order.id);
    } else {
      if (linked && dto.reservationId) {
        order.reservationId = dto.reservationId;
        order.holdRevision = dto.reservationId;
      }
      await this.orderRepository.manager.transaction(async manager => {
        await manager.save(order);
        for (const item of dto.items) {
          await manager.save(OutboundOrderItem, manager.create(OutboundOrderItem, {
            outboundOrderId:order.id, sku:item.sku, productName:item.productName, unit:item.unit,
            requestedQuantity:item.requestedQuantity, status:'PENDING', lotId:item.lotId,
            lotCode:item.lotCode, slotId:item.slotId, zone:item.zone,
            expiryDate:item.expiryDate ? new Date(item.expiryDate) : null,
          }));
        }
      });
      createdOrder = await this.findOne(order.id);
    }
    const savedOrder = createdOrder;

    // Save to Transactional Outbox for 100% Guaranteed Delivery
    await this.outboxService.recordEvent('OUTBOUND_ORDER', savedOrder.id, 'outbound_order_created', {
      orderId: savedOrder.id,
      orderCode: savedOrder.orderCode,
      destination: savedOrder.destination,
      warehouseCode: savedOrder.warehouseCode,
      totalItems: savedOrder.totalItems,
      totalQuantity: savedOrder.totalQuantity,
      status: 'PENDING',
      order: createdOrder,
    });

    this.broadcastOrderEvent('outbound_order_created', {
      orderId: savedOrder.id,
      orderCode: savedOrder.orderCode,
      destination: savedOrder.destination,
      warehouseCode: savedOrder.warehouseCode,
      totalItems: savedOrder.totalItems,
      totalQuantity: savedOrder.totalQuantity,
      status: 'PENDING',
      order: createdOrder,
    });

    return createdOrder;
  }

  async splitCreate(dto: CreateOutboundOrderDto): Promise<OutboundOrder[]> {
    const lat = dto.latitude || 10.8231;
    const lng = dto.longitude || 106.6297;
    
    // Evaluate all warehouses
    const calcResult = await this.calculateNearestWarehouse({
      latitude: lat,
      longitude: lng,
      items: dto.items.map(i => ({ sku: i.sku, requestedQuantity: i.requestedQuantity })),
    });

    const createdOrders: OutboundOrder[] = [];
    const planned: CreateOutboundOrderDto[] = [];
    
    // Remaining items to be fulfilled
    let remainingItems = dto.items.map(i => ({ ...i }));
    
    // Iterate through ranked warehouses
    for (const cand of calcResult.warehouses) {
      if (remainingItems.length === 0) break;
      
      const fulfillableItems = [];
      const newRemainingItems = [];
      
      for (const reqItem of remainingItems) {
        const candItemInfo = cand.items.find((ci: any) => ci.sku === reqItem.sku);
        const availableQty = candItemInfo ? candItemInfo.availableQty : 0;
        
        if (availableQty > 0) {
          const qtyToTake = Math.min(availableQty, reqItem.requestedQuantity);
          fulfillableItems.push({ ...reqItem, requestedQuantity: qtyToTake });
          
          if (reqItem.requestedQuantity > qtyToTake) {
            newRemainingItems.push({ ...reqItem, requestedQuantity: reqItem.requestedQuantity - qtyToTake });
          }
        } else {
          newRemainingItems.push(reqItem);
        }
      }
      
      // If this warehouse can fulfill anything, create an order for it
      if (fulfillableItems.length > 0) {
        planned.push({...dto, items:fulfillableItems,
          orderCode:(dto.orderCode || await this.generateOrderCode()) + '-' + cand.warehouse.code,
          warehouseCode:cand.warehouse.code, warehouseId:cand.warehouse.id});
      }

      remainingItems = newRemainingItems;
    }
    
    if (remainingItems.length) {
      throw new ConflictException('Không đủ hàng ở các kho.');
    }
    try {
      for (const job of planned) {
        const before = await this.orderRepository.findOneBy({orderCode:job.orderCode});
        if (before) throw new ConflictException('Phiếu tách đã tồn tại.');
        createdOrders.push(await this.create(job));
      }
      return createdOrders;
    } catch (e) {
      for (const job of createdOrders) await this.cancel(job.id);
      throw e;
    }
  }

  // Thuật toán tính toán và đề xuất kho hàng gần nhất đáp ứng đủ tồn kho
  async calculateNearestWarehouse(dto: {
    latitude: number;
    longitude: number;
    items: Array<{ sku: string; requestedQuantity: number }>;
  }): Promise<any> {
    // 1. Lấy danh sách các kho hàng từ warehouse-service
    let warehouses = [];
    try {
      const res = await fetch('http://localhost:3005/warehouses');
      if (res.ok) {
        warehouses = await res.json();
      } else {
        throw new Error(`Failed to fetch warehouses: ${res.statusText}`);
      }
    } catch (err) {
      console.error('[OUTBOUND SERVICE] Error fetching warehouses:', err.message);
      // Fallback mặc định các kho nếu warehouse-service không phản hồi
      warehouses = [
        { id: '11111111-1111-1111-1111-111111111111', code: 'WH-001', name: 'Kho Hàng Quận 12 (HCM North)', latitude: 10.8671, longitude: 106.6713, address: '12 Tô Ký, Quận 12' },
        { id: '22222222-2222-2222-2222-222222222222', code: 'WH-002', name: 'Kho Hàng Thủ Đức (HCM East)', latitude: 10.8494, longitude: 106.7725, address: '1 Võ Văn Ngân, Thủ Đức' },
        { id: '33333333-3333-3333-3333-333333333333', code: 'WH-003', name: 'Kho Hàng Bình Chánh (HCM West)', latitude: 10.6868, longitude: 106.5932, address: 'Tỉnh lộ 10, Bình Chánh' },
        { id: '44444444-4444-4444-4444-444444444444', code: 'WH-004', name: 'Kho Hàng Quận 7 (HCM South)', latitude: 10.7324, longitude: 106.7214, address: '1025 Nguyễn Văn Linh, Quận 7' },
        { id: '55555555-5555-5555-5555-555555555555', code: 'WH-005', name: 'Kho Hàng Bình Thạnh (HCM Center-East)', latitude: 10.8016, longitude: 106.7135, address: '150 Điện Biên Phủ, Bình Thạnh' },
        { id: '66666666-6666-6666-6666-666666666666', code: 'WH-006', name: 'Kho Hàng Gò Vấp (HCM Northwest)', latitude: 10.8252, longitude: 106.6631, address: '350 Quang Trung, Gò Vấp' },
        { id: '77777777-7777-7777-7777-777777777777', code: 'WH-007', name: 'Kho Hàng Quận 1 (HCM Center)', latitude: 10.7769, longitude: 106.7009, address: '85 Lê Lợi, Quận 1' },
        { id: '88888888-8888-8888-8888-888888888888', code: 'WH-008', name: 'Kho Hàng Quận 5 (HCM South-West)', latitude: 10.7574, longitude: 106.6635, address: '105 An Dương Vương, Quận 5' },
        { id: '99999999-9999-9999-9999-999999999999', code: 'WH-009', name: 'Kho Hàng Tân Bình (HCM West-Center)', latitude: 10.7938, longitude: 106.6509, address: '20 Trường Chinh, Tân Bình' },
        { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', code: 'WH-010', name: 'Kho Hàng Bình Tân (HCM Deep-West)', latitude: 10.7492, longitude: 106.6025, address: '88 Kinh Dương Vương, Bình Tân' },
        { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', code: 'WH-011', name: 'Kho Hàng Hóc Môn (HCM Far-North)', latitude: 10.8833, longitude: 106.5931, address: '14 Nguyễn Ảnh Thủ, Hóc Môn' },
        { id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', code: 'WH-012', name: 'Kho Hàng Nhà Bè (HCM Far-South)', latitude: 10.6953, longitude: 106.7231, address: '500 Huỳnh Tấn Phát, Nhà Bè' },
        { id: 'dddddddd-dddd-dddd-dddd-dddddddddddd', code: 'WH-013', name: 'Kho Hàng Phú Nhuận (HCM Mid-Center)', latitude: 10.7992, longitude: 106.6803, address: '18 Phan Xích Long, Phú Nhuận' },
        { id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', code: 'WH-014', name: 'Kho Hàng Quận 8 (HCM South-West-Line)', latitude: 10.7239, longitude: 106.6342, address: '1020 Phạm Thế Hiển, Quận 8' },
        { id: 'ffffffff-ffff-ffff-ffff-ffffffffffff', code: 'WH-015', name: 'Kho Hàng Củ Chi (HCM Northwest-Zone)', latitude: 10.9625, longitude: 106.4981, address: '450 Quốc lộ 22, Củ Chi' },
        { id: '00000000-0000-0000-0000-000000000000', code: 'WH-016', name: 'Kho Hàng Quận 10 (HCM Center-West)', latitude: 10.7719, longitude: 106.6669, address: '123 Đường 3 Tháng 2, Quận 10' },
      ];
    }

    // 2. Lấy thông tin tồn kho của từng SKU từ inventory-service
    let warehouseStock = {};
    try {
      const skus = dto.items.map(item => item.sku).join(',');
      const token = await this.getAuthToken();
      const res = await fetch(`http://localhost:3011/inventory/warehouse-stock?skus=${skus}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        warehouseStock = await res.json();
      }
    } catch (err) {
      console.error('[OUTBOUND SERVICE] Error fetching warehouse stock:', err.message);
    }

    // Tính khoảng cách địa lý nhanh chóng & tức thì 0ms (Haversine với hệ số đường phố HCM 1.25x)
    const getRoutingDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
      const R = 6371; 
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) *
          Math.cos(lat2 * Math.PI / 180) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return R * c * 1.25;
    };

    // Đánh giá từng kho hàng (chạy đồng bộ cực nhanh 0.05ms, loại bỏ hoàn toàn độ trễ mạng ngoại vi)
    const candidates = warehouses.map((wh) => {
      const distance = getRoutingDistance(dto.latitude, dto.longitude, wh.latitude, wh.longitude);
      
      let fulfilledItems = 0;
      const itemDetails = dto.items.map(item => {
        const stockInWh = (warehouseStock[wh.code] && warehouseStock[wh.code][item.sku]) || 0;
        const fulfilled = Math.min(stockInWh, item.requestedQuantity);
        if (fulfilled >= item.requestedQuantity) {
          fulfilledItems++;
        }
        return {
          sku: item.sku,
          requestedQty: item.requestedQuantity,
          availableQty: stockInWh,
          fulfillmentPercent: item.requestedQuantity > 0 ? Math.round((fulfilled / item.requestedQuantity) * 100) : 100,
        };
      });

      const fulfillmentRate = dto.items.length > 0 ? Math.round((fulfilledItems / dto.items.length) * 100) : 100;

      return {
        warehouse: {
          id: wh.id,
          code: wh.code,
          name: wh.name,
          address: wh.address,
          latitude: wh.latitude,
          longitude: wh.longitude,
        },
        distanceKm: Math.round(distance * 100) / 100,
        fulfillmentRate,
        items: itemDetails,
      };
    });

    // Sắp xếp các kho hàng ứng viên:
    // 1. Tỷ lệ đáp ứng tồn kho giảm dần (ưu tiên kho đủ hàng trước)
    // 2. Khoảng cách địa lý tăng dần (ưu tiên kho gần hơn)
    candidates.sort((a, b) => {
      if (b.fulfillmentRate !== a.fulfillmentRate) {
        return b.fulfillmentRate - a.fulfillmentRate;
      }
      return a.distanceKm - b.distanceKm;
    });

    // Kho đầu tiên trong danh sách là kho được đề xuất
    const rankedCandidates = candidates.map((cand, index) => ({
      ...cand,
      isRecommended: index === 0,
    }));

    return {
      destination: {
        latitude: dto.latitude,
        longitude: dto.longitude,
      },
      warehouses: rankedCandidates,
    };
  }

  async findAll(status?: string, warehouseCode?: string): Promise<OutboundOrder[]> {
    const where: any = {};
    if (status && status !== 'ALL') where.status = status;
    if (warehouseCode && warehouseCode !== 'ALL') {
      if (warehouseCode === 'WH-006' || warehouseCode === 'GV') {
        where.warehouseCode = In(['WH-006', 'GV']);
      } else {
        where.warehouseCode = warehouseCode;
      }
    }
    
    return this.orderRepository.find({
      where,
      relations: ['items'],
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string): Promise<OutboundOrder> {
    const rawId = (id || '').trim();
    const cleanId = rawId.replace(/^ECOMM-/, '').replace(/^OB-/, '').replace(/^OUT-/, '').trim();
    const obId = `OB-${cleanId}`;

    const isUuid = (val: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
    const whereConditions: any[] = [];
    if (isUuid(rawId)) whereConditions.push({ id: rawId });
    if (cleanId && isUuid(cleanId)) whereConditions.push({ id: cleanId });
    if (rawId) whereConditions.push({ orderCode: rawId });
    if (cleanId) {
      whereConditions.push({ orderCode: cleanId });
      whereConditions.push({ orderCode: obId });
      whereConditions.push({ orderCode: `ECOMM-${cleanId}` });
    }

    let order = await this.orderRepository.findOne({
      where: whereConditions,
      relations: ['items'],
    }).catch(() => null);

    if (!order) throw new NotFoundException(`OutboundOrder ${id} not found`);
    return order;
  }

  private async saveActive(order: OutboundOrder, saveItems = false) {
    return this.orderRepository.manager.transaction(async manager => {
      const current = await manager.findOne(OutboundOrder, {
        where: { id: order.id }, lock: { mode: 'pessimistic_write' },
      });
      if (current?.holdCommand || current?.holdRevision !== order.holdRevision ||
          +current?.updatedAt !== +order.updatedAt) throw new ConflictException('Phiếu vừa thay đổi. Tải lại phiếu.');
      if (!current || current.status === 'CANCELLED') throw new ConflictException('Đơn đã hủy. Dừng xử lý hàng.');
      if (current.confirmedAt && (!order.confirmedAt || (order.status === 'CANCELLED' && !['FAILED_DELIVERY','RETURN_TO_WAREHOUSE'].includes(current.status))))
        throw new ConflictException('Phiếu đã xuất. Cần lập phiếu nhập hoàn.');
      if (!current.confirmedAt && order.confirmedAt)
        throw new ConflictException('Hãy xác nhận xuất kho trước.');
      if (!current.confirmedAt && !['READY_FOR_DELIVERY', 'CONFIRMED', 'SHIPPED', 'DELIVERING', 'DELIVERED', 'COMPLETED', 'FAILED_DELIVERY', 'RETURN_TO_WAREHOUSE'].includes(current.status) && (order.reservationId || !/^(ECOMM-|TRF-EXP-)/.test(order.orderCode)) &&
          ['CONFIRMED','SHIPPED','DELIVERED','DELIVERING','COMPLETED','FAILED_DELIVERY','RETURN_TO_WAREHOUSE'].includes(order.status))
        throw new ConflictException('Cần xác nhận xuất kho trước khi giao.');
      if (saveItems) {
        await manager.save(OutboundOrderItem,order.items);
        order.updatedAt = new Date();
      }
      return manager.save(OutboundOrder, order);
    });
  }

  async stopFulfillment(code: string, returned: boolean, allowPackedCancel = false) {
    if (!/^ECOMM-[0-9A-F]{8}$/.test(code)) throw new BadRequestException('Mã đơn không hợp lệ.');
    const key = code.slice(6);
    const result = await this.orderRepository.manager.transaction(async manager => {
      const jobs = await manager.find(OutboundOrder, {
        where: [{ orderCode: code }, { orderCode: Like('TRF-EXP-' + key + '-%') }],
        lock: { mode: 'pessimistic_write' }, order: { orderCode: 'ASC' },
      });
      const primary = jobs.find(j => j.orderCode === code);
      if (!primary) throw new NotFoundException('Chưa tìm thấy phiếu xuất của đơn hàng.');
      if (primary.status === 'CANCELLED') return { picked: primary.notes?.includes('[PUTAWAY]'), jobs };
      if (primary.holdCommand) throw new ConflictException('Đang cập nhật số lượng.');
      const packedReady = ['PACKED', 'CONFIRMED', 'READY_FOR_DELIVERY'].includes(primary.status);
      const picked = ['PACKING','PICKED'].includes(primary.status) ||
        (allowPackedCancel && packedReady) ||
        (primary.status === 'PICKING' && (await manager.findBy(OutboundOrderItem,{outboundOrderId:primary.id})).some(i => i.pickedQuantity > 0));
      if (returned) {
        primary.items = await manager.findBy(OutboundOrderItem, { outboundOrderId: primary.id });
        if (!await this.createReturnInboundOrder(primary, true)) throw new ConflictException('Không tạo được phiếu hàng hoàn.');
      } else {
        if (!picked && !['PENDING', 'PROCESSING', 'WAITING_TRANSFER'].includes(primary.status))
          throw new ConflictException('Phiếu xuất đã đóng gói hoặc bàn giao.');
        const transfers = jobs.filter(j => j !== primary);
        if (transfers.some(j => !['PENDING','PROCESSING','CANCELLED'].includes(j.status)))
          throw new ConflictException('Kho nguồn đã bắt đầu điều chuyển.');
        if (transfers.length) {
          const response = await fetch('http://localhost:3006/inbound-orders/stop-transfer/' + key,
            { method: 'POST', headers: { 'x-warehouse-key': process.env.WAREHOUSE_INTERNAL_KEY || 'local-service' }, signal: AbortSignal.timeout(5000) });
          if (!response.ok) throw new ConflictException('Cần đối chiếu nhập điều chuyển.');
        }
      }
      for (const job of jobs) {
        if (returned && job !== primary) continue;
        if (picked && !returned && job === primary) job.notes = '[PUTAWAY] ' + (job.notes || '');
        job.status = 'CANCELLED';
        await manager.save(OutboundOrder, job);
      }
      return { picked, jobs };
    });
    for (const order of result.jobs.filter(j => j.status === 'CANCELLED'))
      this.broadcastOrderEvent('order_status_updated', { orderId: order.id, status: 'CANCELLED', order });
    return { picked: Boolean(result.picked) };
  }

  async assignDriver(id: string, body: { 
    driverId?: string; 
    assignedDriverId?: string; 
    driverName?: string; 
    assignedDriverName?: string; 
    driverPhone?: string; 
    assignedDriverPhone?: string; 
    driverPlate?: string; 
    assignedDriverPlate?: string; 
    deliverySequence?: number;
    routeId?: string;
    status?: string 
  }): Promise<OutboundOrder> {
    const order = await this.findOne(id);
    const curStatus = (order.status || '').toUpperCase();
    if (['DELIVERING', 'SHIPPED', 'IN_TRANSIT', 'COMPLETED', 'DELIVERED'].includes(curStatus)) {
      throw new BadRequestException(
        `Đơn hàng xuất kho #${order.orderCode || order.id} đang ở trạng thái ${curStatus} (đang trên đường giao hoặc đã hoàn tất), đã khóa không thể thay đổi tài xế!`,
      );
    }
    const dId = body.assignedDriverId || body.driverId;
    const dName = body.assignedDriverName || body.driverName;
    const dPhone = body.assignedDriverPhone || body.driverPhone;
    const dPlate = body.assignedDriverPlate || body.driverPlate;

    if (dId !== undefined) order.assignedDriverId = dId;
    if (dName !== undefined) order.assignedDriverName = dName;
    if (dPhone !== undefined) order.assignedDriverPhone = dPhone;
    if (dPlate !== undefined) order.assignedDriverPlate = dPlate;
    if (body.deliverySequence !== undefined) order.deliverySequence = Number(body.deliverySequence);
    if (body.routeId !== undefined) order.routeId = body.routeId;
    if (body.status !== undefined) order.status = body.status;

    const saved = await this.saveActive(order);

    // Broadcast live event to Redis/RabbitMQ/Notification
    this.broadcastOrderEvent('order_status_updated', saved);

    // Broadcast live event to Order Gateway Socket on port 3004
    fetch(`http://localhost:3004/orders/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'order_status_updated',
        payload: {
          id: saved.id,
          orderCode: saved.orderCode,
          status: saved.status,
          assignedDriverId: saved.assignedDriverId,
          assignedDriverName: saved.assignedDriverName,
          assignedDriverPhone: saved.assignedDriverPhone,
          assignedDriverPlate: saved.assignedDriverPlate,
        },
      }),
    }).catch(() => {});

    return saved;
  }

  // Bước 2-3: Nhân viên kho kiểm tra và hệ thống gợi ý FEFO
  // Gọi Core Service / ML Service để lấy FEFO suggestions
  async applyFefoSuggestions(orderId: string, repick = false): Promise<OutboundOrder> {
    const order = await this.findOne(orderId);
    const recover = repick && ['PICKING','PICKED','PACKING','PACKED'].includes(order.status) &&
      order.items.some(i => !i.lotId && !i.lotCode);
    if ((!recover && !['PENDING','WAITING_TRANSFER'].includes(order.status)) || !order.warehouseCode ||
        order.confirmedAt || !order.items.length || (!repick && order.items.some(i => i.pickedQuantity > 0)) ||
        /^(ECOMM-|TRF-EXP-|RTV-|DISP-)/.test(order.orderCode) || /^\[XUẤT TIÊU HỦY/.test(order.notes || ''))
      throw new ConflictException('Phiếu này không cho phép phân bổ lại lô.');
    if (!this.isSale(order)) throw new ConflictException('Không thể phân bổ lại phiếu này.');
    return this.queueHold(order,'PICKING');
  }

  // Quản lý kho tiếp nhận & duyệt đơn hàng giao việc cho nhân viên kho lấy hàng
  async approve(orderId: string): Promise<OutboundOrder> {
    const order = await this.findOne(orderId);

    if (order.status !== 'PENDING') throw new ConflictException('Phiếu không còn chờ duyệt.');
    if (this.isSale(order) && !order.reservationId) return this.queueHold(order,'PICKING');
    await this.verifyHold(order);
    // Đơn hàng xuất hủy QC hoặc xuất trả nhà cung cấp RTV không bao giờ là đơn chờ điều chuyển
    const isSpecialOutbound = order.orderCode?.startsWith('DISP') ||
      order.orderCode?.startsWith('RTV') ||
      order.requestedBy === 'QC_DEPARTMENT' ||
      order.requestedBy === 'VENDOR_RETURN';

    // Kiểm tra nếu đơn hàng có sản phẩm đang chờ điều chuyển từ kho khác về
    const hasTransferPending = !isSpecialOutbound && (
      (order.notes || '').includes('[CHỜ HÀNG ĐIỀU CHUYỂN]') ||
      order.items?.some(it => it.slotId === 'TRANSFER_DOCK' || (!it.lotCode && !it.lotId))
    );

    if (hasTransferPending) {
      order.status = 'WAITING_TRANSFER';
      const saved = await this.saveActive(order);
      await this.syncStatusToOrderService(order, 'WAITING_TRANSFER');
      this.broadcastOrderEvent('order_status_updated', { orderId: order.id, status: 'WAITING_TRANSFER', order: saved });

      fetch(`http://localhost:3004/orders/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'order_status_updated',
          payload: {
            id: saved.id,
            orderCode: saved.orderCode,
            status: 'WAITING_TRANSFER',
          },
        }),
      }).catch(() => {});

      return saved;
    }

    order.status = 'PICKING';

    for (const item of order.items) {
      if (item.status === 'PENDING' || !item.status) {
        item.status = 'SUGGESTED';
      }
    }

    const saved = await this.saveActive(order,true);
    await this.syncStatusToOrderService(order, 'PICKING');
    this.broadcastOrderEvent('order_status_updated', { orderId: order.id, status: 'PICKING', order: saved });

    // Live broadcast to Order Gateway Socket on port 3004 so Web Dashboard & Staff App update instantly
    fetch(`http://localhost:3004/orders/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'order_status_updated',
        payload: {
          id: saved.id,
          orderCode: saved.orderCode,
          status: 'PICKING',
        },
      }),
    }).catch(() => {});

    return saved;
  }

  // Bước 4: Nhân viên xác nhận đã lấy hàng -> Chuyển sang Đang Đóng Gói (PACKING)
  async confirmPicking(orderId: string): Promise<OutboundOrder> {
    const order = await this.findOne(orderId);
    if (order.status === 'PACKING' || order.status === 'PACKED' || order.status === 'CONFIRMED' || order.status === 'SHIPPED' || order.status === 'DELIVERED') {
      return order;
    }

    if (order.status === 'CANCELLED') throw new ConflictException('Đơn đã hủy.');
    if (order.status !== 'PICKING' || order.items.some(i => i.pickedQuantity > 0 && i.pickedQuantity !== i.requestedQuantity))
      throw new ConflictException('Kiểm tra lại trạng thái và số lượng đã lấy.');
    if (!this.isQuarantine(order) && order.items.some(i => !i.lotId && !i.lotCode))
      throw new ConflictException('Chưa có lô. Phân bổ FEFO trước khi soạn.');
    await this.verifyHold(order);
    // Explicit bulk confirmation by the operator.
    for (const item of order.items) {
      item.status = 'PICKED';
      if (!item.pickedQuantity || item.pickedQuantity === 0) {
        item.pickedQuantity = item.requestedQuantity || 1;
      }
    }

    order.status = 'PACKING';
    const savedOrder = await this.saveActive(order,true);

    // Call Webhook to sync status with order-service (CustomerOrder) & broadcast WebSocket
    await this.syncStatusToOrderService(savedOrder, 'PACKING');
    this.broadcastOrderEvent('order_status_updated', { orderId: savedOrder.id, status: 'PACKING', order: savedOrder });

    // Live broadcast to Order Gateway Socket on port 3004 so Web Dashboard updates instantly
    fetch(`http://localhost:3004/orders/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'order_status_updated',
        payload: {
          id: savedOrder.id,
          orderCode: savedOrder.orderCode,
          status: 'PACKING',
        },
      }),
    }).catch(() => {});

    return savedOrder;
  }

  // Bước 5: Xác nhận xuất kho
  async confirm(orderId: string, confirmedBy: string, inventoryAuth?: string): Promise<OutboundOrder> {
    const order = await this.findOne(orderId);
    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }

    if (order.status === 'CANCELLED') throw new ConflictException('Đơn đã hủy.');
    if (order.confirmedAt) return order;
    const confirmed = await this.orderRepository.manager.transaction(async manager => {
      const current = await manager.findOne(OutboundOrder, {
        where: {id:order.id}, lock:{mode:'pessimistic_write'},
      });
      if (current?.holdCommand) throw new ConflictException('Đang cập nhật giữ hàng.');
      if (current?.confirmedAt) throw new ConflictException('Phiếu đã xác nhận.');
      if (current?.status !== 'PACKED') throw new ConflictException('Hoàn tất đóng gói trước khi xuất.');
      current.items = await manager.find(OutboundOrderItem, {
        where:{outboundOrderId:order.id}, lock:{mode:'pessimistic_write'},
      });
      if (!current.items.length || current.items.some(i => !(i.requestedQuantity > 0) ||
          Number(i.pickedQuantity) !== Number(i.requestedQuantity)))
        throw new ConflictException('Chưa lấy đủ hàng. Kiểm tra số lượng từng lô.');
      current.confirmedBy = confirmedBy;
      await this.processOrderInventoryDeduction(current);
      current.status = 'CONFIRMED';
      current.confirmedAt = new Date();
      for (const item of current.items) item.status = 'CONFIRMED';
      await manager.save(OutboundOrderItem, current.items);
      return manager.save(OutboundOrder, current);
    });

    // Publish outbound.confirmed event to RabbitMQ
    try {
      const eventPayload = {
        orderId: confirmed.id,
        orderCode: confirmed.orderCode,
        confirmedBy: confirmed.confirmedBy,
        confirmedAt: confirmed.confirmedAt.toISOString(),
        destination: confirmed.destination,
        items: confirmed.items.map(i => ({
          sku: i.sku,
          lotId: i.lotId,
          lotCode: i.lotCode,
          quantity: i.pickedQuantity,
          slotId: i.slotId,
        })),
      };
      await this.rmqChannel.publish('outbound.events', 'outbound.confirmed', eventPayload);
      console.log(`[OUTBOUND] Event outbound.confirmed published to RabbitMQ`);
    } catch (err) {
      console.error('[OUTBOUND SERVICE] Failed to publish RabbitMQ event:', err.message);
    }

    // Call Webhook to sync status with order-service (CustomerOrder) -> READY_FOR_DELIVERY (Chờ nhận chuyến)
    await this.syncStatusToOrderService(order, 'READY_FOR_DELIVERY');
    this.broadcastOrderEvent('outbound_confirmed', { orderId: confirmed.id, status: 'CONFIRMED', order: confirmed });
    this.broadcastOrderEvent('order_status_updated', { orderId: confirmed.id, status: 'CONFIRMED', order: confirmed });

    // Live broadcast to Order Gateway Socket on port 3004 so Web Dashboard updates instantly
    fetch(`http://localhost:3004/orders/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'order_status_updated',
        payload: {
          id: confirmed.id,
          orderCode: confirmed.orderCode,
          status: 'READY_FOR_DELIVERY',
        },
      }),
    }).catch(() => {});

    return confirmed;
  }

  private isQuarantine(order: OutboundOrder) {
    return /^(RTV-|DISP-)/.test(order.orderCode) &&
      ['QC_DEPARTMENT','VENDOR_RETURN'].includes(order.requestedBy) &&
      order.items.every(i => ['shelf-Q1','QUARANTINE_SHELF'].includes(i.slotId));
  }

  private async processOrderInventoryDeduction(order: OutboundOrder) {
    if (order.reservationId) {
      // Source transfer and destination share one hold. Only the destination posts it.
      await this.verifyHold(order, order.orderCode.startsWith('TRF-EXP-') ? 'check' : 'post');
      return;
    }
    // OMS already reserves its own allocations. Rejected receipts never entered available stock.
    if (/^(ECOMM-|TRF-EXP-)/.test(order.orderCode) || this.isQuarantine(order)) return;
    const base = process.env.INVENTORY_SERVICE_URL || 'http://localhost:3011';
    const res = await fetch(base + '/internal/inventory/post-outbound', {
      method:'POST', signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json','x-warehouse-key':process.env.WAREHOUSE_INTERNAL_KEY || 'local-service'},
      body:JSON.stringify({
        id:order.id, orderCode:order.orderCode, warehouseCode:order.warehouseCode, actor:order.confirmedBy,
        disposal: /^(DISP-|HUY-)/.test(order.orderCode) || /^\[XUẤT TIÊU HỦY/.test(order.notes || ''),
        lines:order.items.map(i => ({sku:i.sku, lotId:i.lotId, lotCode:i.lotCode, quantity:Number(i.pickedQuantity)})),
      }),
    }).catch(() => null);
    const result = await res?.json().catch(() => null);
    if (!res?.ok || result?.posted !== true)
      throw new ConflictException(result?.message || 'Chưa xác minh được giao dịch tồn kho. Thử lại trên cùng phiếu.');
  }

  private async syncStatusToOrderService(order: any, orderStatus: string, extraSync?: Record<string, any>) {
    if (!order || (order.reservationId && !order.orderCode.startsWith('ECOMM-'))) return;
    const orderCode = typeof order === 'string' ? order : order.orderCode;
    const destination = typeof order === 'object' ? order.destination : undefined;
    const requesterName = typeof order === 'object' ? order.requesterName : undefined;

    try {
      let targetId = orderCode || '';
      if (typeof order === 'object' && order.notes) {
        const match = order.notes.match(/\[(?:ORDER_)?ID:([^\]]+)\]/i);
        if (match) targetId = match[1];
      }
      const baseOrderId = targetId.split('-WH')[0].split('-BACKORDER')[0];
      const cleanOrderId = baseOrderId.replace(/^ECOMM-/, '').replace(/^OB-/, '');

      const syncPayload = JSON.stringify({ 
        status: orderStatus,
        destination,
        customerName: requesterName,
        ...(extraSync || {}),
      });

      await fetch(`http://localhost:3004/orders/sync-status/${baseOrderId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: syncPayload,
      }).catch(() => {});

      if (cleanOrderId && cleanOrderId !== baseOrderId) {
        await fetch(`http://localhost:3004/orders/sync-status/${cleanOrderId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: syncPayload,
        }).catch(() => {});
      }

      console.log(`[OUTBOUND] Synced status ${orderStatus} to order-service for ${baseOrderId} (dest: ${destination})`);
    } catch (e) {
      console.error('[OUTBOUND] Failed to sync status with order-service', e.message);
    }
  }

  async ship(orderId: string): Promise<OutboundOrder> {
    const order = await this.findOne(orderId);
    if (!order.confirmedAt || !['CONFIRMED','READY_FOR_DELIVERY'].includes(order.status))
      throw new ConflictException('Cần phiếu đã xác nhận xuất để bàn giao.');
    order.status = 'SHIPPED';
    const saved = await this.saveActive(order);
    await this.syncStatusToOrderService(order, 'DELIVERING');
    this.broadcastOrderEvent('order_status_updated', { orderId: order.id, status: 'SHIPPED', order: saved });
    return saved;
  }

  async updateStatus(orderId: string, status: string, extraBody?: any): Promise<OutboundOrder> {
    const order = await this.findOne(orderId);
    if (status === 'CANCELLED') return this.cancel(orderId);
    if (status === 'PACKING' && order.status === 'WAITING_TRANSFER' && extraBody?.packageCondition) {
      status = 'PICKING';
    }
    if (status === 'PICKING' && order.status === 'PENDING') return this.approve(order.id);
    if (['PACKING','PICKED'].includes(status) && order.status !== 'PACKING' &&
        (order.status !== 'PICKING' || !order.items.length || order.items.some(i => i.pickedQuantity !== i.requestedQuantity)))
      throw new ConflictException('Cần lấy đủ từng lô trước khi đóng gói.');
    const isRedispatchFromReturn =
      status === 'PACKED' &&
      ['FAILED_DELIVERY', 'RETURN_TO_WAREHOUSE'].includes(order.status) &&
      extraBody?.redispatch === true;
    if (status === 'PACKED' && !isRedispatchFromReturn && (order.status !== 'PACKING' || !order.items.length ||
        order.items.some(i => Number(i.pickedQuantity) !== Number(i.requestedQuantity))))
      throw new ConflictException('Cần lấy đủ hàng trước khi đóng gói.');
    if (status === 'PICKED') status = 'PACKING';
    if (status === 'CONFIRMED' && !order.confirmedAt)
      throw new ConflictException('Dùng thao tác xác nhận xuất kho.');
    const shouldAutoPostOnDeliver = status === 'DELIVERED' && Boolean(order.reservationId) && !order.confirmedAt;
    if (shouldAutoPostOnDeliver) {
      await this.processOrderInventoryDeduction(order).catch(() => {});
    }
    if (status) order.status = status;

    if (extraBody) {
      if (extraBody.clearDriver === true) {
        order.assignedDriverId = null as any;
        order.assignedDriverName = null as any;
        order.assignedDriverPhone = null as any;
        order.assignedDriverPlate = null as any;
        order.failureReason = null as any;
        order.failurePhotoUrl = null as any;
      }
      if (extraBody.podPhotoUrl || extraBody.pod_photo_url) {
        order.podPhotoUrl = extraBody.podPhotoUrl || extraBody.pod_photo_url;
      }
      if (extraBody.failureReason === null) {
        order.failureReason = null as any;
      } else if (extraBody.failureReason || extraBody.failure_reason) {
        order.failureReason = extraBody.failureReason || extraBody.failure_reason;
      }
      if (extraBody.failurePhotoUrl === null) {
        order.failurePhotoUrl = null as any;
      } else if (extraBody.failurePhotoUrl || extraBody.failure_photo_url) {
        order.failurePhotoUrl = extraBody.failurePhotoUrl || extraBody.failure_photo_url;
      }
      const dId = extraBody.assignedDriverId || extraBody.driverId;
      if (dId) order.assignedDriverId = dId;
      const dName = extraBody.assignedDriverName || extraBody.driverName;
      if (dName) order.assignedDriverName = dName;
      const dPhone = extraBody.assignedDriverPhone || extraBody.driverPhone;
      if (dPhone) order.assignedDriverPhone = dPhone;
      const dPlate = extraBody.assignedDriverPlate || extraBody.driverPlate;
      if (dPlate) order.assignedDriverPlate = dPlate;
    }

    const saved = await this.saveActive(order);
    if (shouldAutoPostOnDeliver) {
      const confirmedAt = new Date();
      await this.orderRepository.update(saved.id, { confirmedAt }).catch(() => {});
      saved.confirmedAt = confirmedAt;
    }
    
    // Map outbound status to customer order status
    const mapped = 
      status === 'DELIVERED' ? 'COMPLETED' :
      status === 'SHIPPED' ? 'DELIVERING' :
      status === 'CONFIRMED' || status === 'READY_FOR_DELIVERY' ? 'READY_FOR_DELIVERY' :
      status === 'PACKED' ? 'PACKED' :
      (status === 'PACKING' || status === 'PICKED') ? 'PACKING' :
      status === 'WAITING_TRANSFER' ? 'WAITING_TRANSFER' :
      status === 'PICKING' ? 'PICKING' :
      status === 'CANCELLED' ? 'CANCELLED' : status;

    await this.syncStatusToOrderService(
      order,
      mapped,
      extraBody?.clearDriver === true ? { clearDriver: true, failureReason: null, failurePhotoUrl: null } : undefined,
    );
    this.broadcastOrderEvent('order_status_updated', { orderId: order.id, status, order: saved });

    // Live broadcast to Order Gateway Socket on port 3004 so Web Dashboard updates instantly
    fetch(`http://localhost:3004/orders/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'order_status_updated',
        payload: {
          id: saved.id,
          orderCode: saved.orderCode,
          status: mapped,
          assignedDriverId: saved.assignedDriverId,
          assignedDriverName: saved.assignedDriverName,
          assignedDriverPhone: saved.assignedDriverPhone,
          assignedDriverPlate: saved.assignedDriverPlate,
          podPhotoUrl: saved.podPhotoUrl,
          failureReason: saved.failureReason,
          failurePhotoUrl: saved.failurePhotoUrl,
        },
      }),
    }).catch(() => {});

    if (status === 'RETURN_TO_WAREHOUSE' || status === 'FAILED_DELIVERY') {
      fetch(`http://localhost:3004/orders/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'order_exception',
          payload: {
            orderId: saved.id,
            orderCode: saved.orderCode,
            status: 'RETURN_TO_WAREHOUSE',
            reason: saved.failureReason || 'Khách hàng hẹn lại / Giao không thành công',
            photoUrl: saved.failurePhotoUrl,
            timestamp: new Date().toISOString(),
          },
        }),
      }).catch(() => {});

    }

    return saved;
  }

  async createReturnInboundOrder(order: OutboundOrder, inTransaction = false): Promise<any> {
    try {
      const returnOrderCode = `RET-${order.orderCode.replace(/^RET-/, '')}`;
      const payload = {
        orderCode: returnOrderCode,
        supplierId: 'CUSTOMER_RETURN',
        supplierName: `Khách hàng trả lại (${order.requesterName || order.requestedBy || 'Khách hàng'})`,
        invoiceNumber: order.orderCode,
        delivererName: order.assignedDriverName || 'Tài xế giao hàng',
        warehouseCode: order.warehouseCode || 'WH-006',
        status: 'PENDING',
        packingNote: `[HÀNG HOÀN] Lô xuất: ${order.items.map(i => i.lotCode).filter(Boolean).join(', ')} · Lý do: ${order.failureReason || 'Khách hàng không nhận - Nhập lại kho lạnh'}`,
        destinationStation: 'STORAGE_SHELF',
        items: (order.items || []).map(item => ({
          sku: item.sku,
          productName: item.productName || item.sku,
          expectedQuantity: Number(item.pickedQuantity || item.requestedQuantity),
          unit: item.unit,
          batchNumber: item.lotCode || undefined,
          lotCode: item.lotCode || undefined,
          expiryDate: item.expiryDate ? new Date(item.expiryDate).toISOString().slice(0, 10) : undefined,
          unitPrice: 0,
        })),
      };

      const res = await fetch(`http://localhost:3006/inbound-orders`, {
        method: 'POST',
        headers: { 'x-warehouse-key': process.env.WAREHOUSE_INTERNAL_KEY || 'local-service', 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const createdInbound = await res.json();
        if (order.reservationId && !order.confirmedAt) {
          await this.processOrderInventoryDeduction(order).catch(() => {});
          order.confirmedAt = new Date();
          if (!inTransaction) {
            await this.orderRepository.update(order.id, { confirmedAt: order.confirmedAt }).catch(() => {});
          }
        }
        console.log(`[ReverseLogistics] Created return inbound order ${returnOrderCode} successfully:`, createdInbound.id);
        return createdInbound;
      } else {
        const errText = await res.text();
        console.warn(`[ReverseLogistics] Failed to create return inbound order ${returnOrderCode}:`, errText);
      }
    } catch (err) {
      console.warn(`[ReverseLogistics] Error calling inbound-service:`, err);
    }
    return null;
  }

  async createDisposalFromRejectedInbound(body: any): Promise<OutboundOrder> {
    return this.createQuarantineOrder(body, true);
  }

  async createRtvFromRejectedInbound(body: any): Promise<OutboundOrder> {
    return this.createQuarantineOrder(body, false);
  }

  // Hàng bị QC loại chưa vào tồn bán được. Chỉ lập lệnh cho phần thực sự cách ly.
  private async createQuarantineOrder(body: any, disposal: boolean): Promise<OutboundOrder> {
    if (!body?.orderCode || !body.warehouseCode || !Array.isArray(body.items) || !body.items.length ||
        body.items.some((i:any) => !i?.sku || !Number.isFinite(i.requestedQuantity) ||
          i.requestedQuantity <= 0 || +i.requestedQuantity.toFixed(3) !== i.requestedQuantity)) {
      throw new BadRequestException('Kiểm tra phiếu nhập và số lượng hàng cách ly.');
    }
    const reference = body.orderCode.replace(/^RET-/, '').replace(/^ECOMM-/, '').replace(/^OB-/, '');
    const orderCode = disposal ? 'DISP-' + reference : 'RTV-' + reference.replace(/^INB-/, '');
    const supplier = body.supplierName || 'đơn vị giao';
    let created = false;
    const saved = await this.orderRepository.manager.transaction(async manager => {
      const orders = manager.getRepository(OutboundOrder);
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [orderCode]);
      const existing = await orders.findOne({ where: { orderCode }, relations:['items'] });
      if (existing) return existing;
      const order = await orders.save(orders.create({
        orderCode, warehouseCode:body.warehouseCode, status:'PENDING',
        requestedBy: disposal ? 'QC_DEPARTMENT' : 'VENDOR_RETURN',
        requesterName: 'Bộ phận kiểm định chất lượng kho',
        destination: disposal ? 'Chờ chỉ định đơn vị xử lý' : 'Trả tại cửa kho cho ' + supplier,
        notes: `[${disposal ? 'HỦY' : 'TRẢ HÀNG'}] Phiếu ${body.orderCode} · ${supplier} · ${body.rejectionReason || 'Không đạt QC'}`,
        totalItems: body.items.length,
        totalQuantity: +body.items.reduce((sum:number,i:any) => sum+i.requestedQuantity,0).toFixed(3),
      }));
      const lines = manager.getRepository(OutboundOrderItem);
      order.items = await lines.save(body.items.map((i:any) => lines.create({
        outboundOrderId: order.id, sku:i.sku, productName:i.productName || i.sku,
        requestedQuantity:i.requestedQuantity, slotId:'QUARANTINE_SHELF', status:'PENDING',
        lotCode:i.batchNumber || null, unit: i.unit || null,
      })));
      created = true;
      return order;
    });
    if (created) this.broadcastOrderEvent('order_created', { orderId:saved.id, order:saved });
    return saved;
  }

  async cancel(orderId: string, authorization?: string, returnedToShelf = false): Promise<OutboundOrder> {
    const order = await this.findOne(orderId);
    if (order.status === 'CANCELLED') return order;
    if (order.orderCode.startsWith('TRF-EXP-')) throw new ConflictException('Hãy hủy từ đơn bán gốc.');
    if (order.orderCode.startsWith('ECOMM-')) {
      const res = await fetch('http://localhost:3004/orders/' + order.orderCode + '/cancel', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: authorization || '' },
        body: JSON.stringify({ status: 'CANCELLED', cancelledBy: 'STAFF' }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new ConflictException(result.message || 'Chưa thể hủy đơn bán.');
      return Object.assign(await this.findOne(order.id),{restockStatus:result.restockStatus});
    }
    if (order.confirmedAt && !['RETURN_TO_WAREHOUSE','FAILED_DELIVERY'].includes(order.status)) {
      throw new BadRequestException(`Cannot cancel a confirmed order`);
    }
    if (['RETURN_TO_WAREHOUSE', 'FAILED_DELIVERY'].includes(order.status)) {
      if (!await this.createReturnInboundOrder(order))
        throw new ConflictException('Chưa tạo được phiếu nhập hàng hoàn.');
      const shouldPostOnReturn = Boolean(order.reservationId) && !order.confirmedAt;
      if (shouldPostOnReturn) {
        await this.processOrderInventoryDeduction(order).catch(() => {});
      }
      order.status = 'CANCELLED';
      const saved = await this.saveActive(order);
      if (shouldPostOnReturn) {
        const confirmedAt = new Date();
        await this.orderRepository.update(saved.id, { confirmedAt }).catch(() => {});
        saved.confirmedAt = confirmedAt;
      }
      this.broadcastOrderEvent('order_status_updated', { orderId: order.id, status: 'CANCELLED', order: saved });
      return saved;
    }
    if (order.reservationId && !order.confirmedAt) {
      const hasPicked = order.items.some(item => item.pickedQuantity > 0);
      if (hasPicked && !returnedToShelf) {
        if (!['PICKING', 'PACKING', 'PACKED', 'READY_FOR_DELIVERY'].includes(order.status)) {
          throw new ConflictException('Đã đóng gói. Cần đối chiếu trước khi trả hàng.');
        }
        // Giữ nguyên reservationId và pickedQuantity để nhân viên soạn hàng trả lại đúng kệ rồi mới hoàn giữ hàng
        if (!String(order.notes || '').includes('[PUTAWAY]')) {
          order.notes = `[PUTAWAY] ${order.notes || ''}`.trim();
        }
        order.status = 'CANCELLED';
        const saved = await this.saveActive(order);
        this.broadcastOrderEvent('order_status_updated', { orderId: order.id, status: 'CANCELLED', order: saved });
        return saved;
      }
      if (returnedToShelf) {
        await this.orderRepository.manager.update(OutboundOrderItem, { outboundOrderId: order.id }, {
          pickedQuantity: 0,
          status: 'CANCELLED',
        });
      }
      return this.queueHold(order,'CANCELLED');
    }
    order.status = 'CANCELLED';
    const saved = await this.saveActive(order);
    this.broadcastOrderEvent('order_status_updated', { orderId: order.id, status: 'CANCELLED', order: saved });
    return saved;
  }

  async confirmPutaway(orderId: string, authorization?: string): Promise<OutboundOrder> {
    const order = await this.findOne(orderId);
    const hasPutawayTag = String(order.notes || '').includes('[PUTAWAY]');
    if (order.status !== 'CANCELLED') {
      throw new ConflictException('Chỉ xác nhận trả kệ cho đơn đã hủy.');
    }
    if (!hasPutawayTag && !order.items.some(i => Number(i.pickedQuantity || 0) > 0)) {
      return order;
    }

    if (order.orderCode.startsWith('ECOMM-')) {
      const targetOrderId = order.reservationId || order.orderCode;
      const res = await fetch(`http://localhost:3004/orders/${encodeURIComponent(targetOrderId)}/confirm-restock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authorization || '',
        },
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new ConflictException(result?.message || 'Chưa hoàn tất trả kệ & giải phóng tạm giữ ở đơn bán.');
      }
    }

    const cleanedNotes = String(order.notes || '').replace(/\[PUTAWAY\]\s*/g, '').trim();
    order.notes = cleanedNotes ? `[PUTAWAY_DONE] ${cleanedNotes}` : '[PUTAWAY_DONE]';

    await this.orderRepository.manager.update(OutboundOrderItem, { outboundOrderId: order.id }, {
      pickedQuantity: 0,
      status: 'CANCELLED',
    });
    if (Array.isArray(order.items)) {
      order.items.forEach((it) => {
        it.pickedQuantity = 0;
        it.status = 'CANCELLED';
      });
    }

    const saved = await this.saveActive(order);

    if (!order.orderCode.startsWith('ECOMM-') && saved.reservationId && !saved.confirmedAt) {
      const fresh = await this.findOne(saved.id);
      const released = await this.queueHold(fresh, 'CANCELLED');
      this.broadcastOrderEvent('order_status_updated', { orderId: released.id, status: 'CANCELLED', order: released });
      return released;
    }

    const fresh = await this.findOne(saved.id);
    this.broadcastOrderEvent('order_status_updated', { orderId: fresh.id, status: 'CANCELLED', order: fresh });
    return fresh;
  }

  async getStats(): Promise<any> {
    const total = await this.orderRepository.count();
    const pending = await this.orderRepository.countBy({ status: 'PENDING' });
    const picking = await this.orderRepository.countBy({ status: 'PICKING' });
    const packed = await this.orderRepository.countBy({ status: 'PACKED' });
    const confirmed = await this.orderRepository.countBy({ status: 'CONFIRMED' });
    const cancelled = await this.orderRepository.countBy({ status: 'CANCELLED' });

    return { total, pending, picking, packed, confirmed, cancelled };
  }

  async updateOrder(id: string, updateDto: any): Promise<OutboundOrder> {
    const order = await this.findOne(id);
    if (!order) throw new NotFoundException(`OutboundOrder ${id} not found`);

    if (order.confirmedAt || order.status === 'CANCELLED') throw new ConflictException('Phiếu đã khóa.');
    if (updateDto.status === 'CANCELLED') throw new ConflictException('Dùng thao tác hủy phiếu.');
    const rows = updateDto.items || [];
    if (!Array.isArray(rows)) throw new BadRequestException('Danh sách mặt hàng không hợp lệ.');
    const warehouse = updateDto.warehouseCode || order.warehouseCode;
    const edit = rows.some(r => r.requestedQuantity !== undefined) || warehouse !== order.warehouseCode;
    const linked = order.orderCode.startsWith('ECOMM-');
    if (edit) {
      if (order.status !== 'PENDING' || order.items.some(i => i.pickedQuantity > 0 || i.slotId === 'TRANSFER_DOCK') ||
          (!this.isSale(order) && !(linked && order.reservationId && warehouse === order.warehouseCode)))
        throw new ConflictException('Phiếu này không cho phép sửa số lượng.');
      const lines = order.items.map(i => ({...i}));
      for (const row of rows) {
        const item = lines.find(i => i.id === row.id);
        if (!item || item.sku !== row.sku && row.sku !== undefined)
          throw new ConflictException('Lô vừa thay đổi. Hãy tải lại.');
        item.requestedQuantity = Number(row.requestedQuantity);
        if (!Number.isFinite(item.requestedQuantity) || item.requestedQuantity < 0)
          throw new BadRequestException('Số lượng không hợp lệ.');
      }
      if (updateDto.bySku) {
        if (rows.length !== new Set(lines.map(i => i.sku)).size ||
            rows.some(r => !(Number(r.requestedQuantity) > 0)) ||
            new Set(rows.map(r => r.sku)).size !== rows.length)
          throw new BadRequestException('Nhập tổng số lượng dương cho từng SKU.');
        for (const item of lines) if (!rows.some(r => r.id === item.id)) item.requestedQuantity = 0;
      }
      const selected = lines.filter(i => i.requestedQuantity > 0);
      if (!selected.length || linked && selected.some(i => !Number.isInteger(i.requestedQuantity)))
        throw new BadRequestException('Kiểm tra lại số lượng cần giữ.');
      return this.queueHold(order,'PENDING',selected,warehouse,linked ? {} : {
        requesterName:updateDto.requesterName, destination:updateDto.destination, notes:updateDto.notes,
      });
    }
    if (rows.length) {
      if (order.status !== 'PICKING' || order.holdCommand)
        throw new ConflictException('Hãy duyệt phiếu trước khi lấy hàng.');
      await this.verifyHold(order);
      for (const row of rows) {
        const item = order.items.find(i => i.id === row.id || String(row.id).includes(i.id));
        const qty = Number(row.pickedQuantity);
        if (!item || (row.lotCode && item.lotCode !== row.lotCode) || !Number.isFinite(qty) || qty < 0 || qty > item.requestedQuantity || +qty.toFixed(3) !== qty)
          throw new BadRequestException('Sai dòng hàng hoặc số lượng lấy.');
        item.pickedQuantity = qty;
        item.status = qty === item.requestedQuantity ? 'PICKED' : 'SUGGESTED';
      }
    }
    if (updateDto.status && updateDto.status !== order.status) {
      if (updateDto.status !== 'PACKING' || order.status !== 'PICKING' ||
          !order.items.every(i => i.pickedQuantity === i.requestedQuantity))
        throw new ConflictException('Chưa đủ điều kiện chuyển công đoạn.');
      order.status = 'PACKING';
    }
    if (!linked) {
      order.requesterName = updateDto.requesterName ?? order.requesterName;
      order.destination = updateDto.destination ?? order.destination;
      order.notes = updateDto.notes ?? order.notes;
    }
    await this.saveActive(order,rows.length > 0);
    if (order.status === 'PACKING') await this.syncStatusToOrderService(order,'PACKING');
    const updated = await this.findOne(order.id);
    this.broadcastOrderEvent('outbound_order_updated', updated || order);
    return updated || order;
  }

  // =========================================================================
  // CONCURRENCY MUTEX LOCK (DISTRIBUTED REDIS LOCK)
  // Prevents Web Manager and Mobile Staff from operating on the same order
  // =========================================================================
  private orderLocks = new Map<string, {
    userId: string;
    userName: string;
    role: string;
    lockedAt: string;
    expiresAt: number;
  }>();

  async lockOrder(orderId: string, user: { userId: string; userName: string; role?: string }): Promise<any> {
    const lockKey = `sfwms:lock:order:${orderId}`;
    const now = Date.now();
    const ttlSeconds = 300; // 5 minutes TTL

    const lockData = {
      userId: user.userId || 'usr-staff',
      userName: user.userName || 'Nhân viên kho',
      role: user.role || 'STAFF',
      lockedAt: new Date().toISOString(),
      expiresAt: now + ttlSeconds * 1000,
    };

    // 1. Try Redis Distributed Lock
    if (this.redisClient && this.redisClient.status === 'ready') {
      try {
        const rawExisting = await this.redisClient.get(lockKey);
        if (rawExisting) {
          const existing = JSON.parse(rawExisting);
          if (existing.userId !== user.userId && existing.expiresAt > now) {
            throw new ConflictException({
              statusCode: 409,
              error: 'ORDER_LOCKED',
              message: `Đơn hàng đang được thao tác bởi ${existing.userName} (${existing.role || 'Nhân viên'}). Vui lòng chờ hoàn tất!`,
              lockedBy: existing,
            });
          }
        }
        await this.redisClient.set(lockKey, JSON.stringify(lockData), 'EX', ttlSeconds);
      } catch (err) {
        if (err instanceof ConflictException) throw err;
        console.warn('[OUTBOUND] Redis lock fallback to in-memory:', err.message);
      }
    } else {
      // In-memory fallback
      const existing = this.orderLocks.get(orderId);
      if (existing && existing.expiresAt > now && existing.userId !== user.userId) {
        throw new ConflictException({
          statusCode: 409,
          error: 'ORDER_LOCKED',
          message: `Đơn hàng đang được thao tác bởi ${existing.userName} (${existing.role || 'Nhân viên'}). Vui lòng chờ hoàn tất!`,
          lockedBy: existing,
        });
      }
    }

    this.orderLocks.set(orderId, lockData);

    // Broadcast to Notification/WebSocket Gateway & Redis PubSub
    this.broadcastOrderEvent('order_locked', { orderId, lock: lockData });

    return { success: true, orderId, lock: lockData };
  }

  async unlockOrder(orderId: string, userId?: string): Promise<any> {
    const lockKey = `sfwms:lock:order:${orderId}`;

    if (this.redisClient && this.redisClient.status === 'ready') {
      try {
        const rawExisting = await this.redisClient.get(lockKey);
        if (rawExisting) {
          const existing = JSON.parse(rawExisting);
          if (!userId || existing.userId === userId) {
            await this.redisClient.del(lockKey);
          }
        } else {
          await this.redisClient.del(lockKey);
        }
      } catch (e) {
        console.warn('[OUTBOUND] Redis unlock warning:', e.message);
      }
    }

    const existing = this.orderLocks.get(orderId);
    if (existing) {
      if (!userId || existing.userId === userId || existing.expiresAt <= Date.now()) {
        this.orderLocks.delete(orderId);
      }
    }

    this.broadcastOrderEvent('order_unlocked', { orderId, unlockedBy: userId });
    return { success: true, orderId };
  }

  async getActiveLocks(): Promise<Record<string, any>> {
    const now = Date.now();
    const active: Record<string, any> = {};

    if (this.redisClient && this.redisClient.status === 'ready') {
      try {
        const keys = await this.redisClient.keys('sfwms:lock:order:*');
        if (keys && keys.length > 0) {
          const values = await this.redisClient.mget(...keys);
          keys.forEach((k, idx) => {
            const orderId = k.replace('sfwms:lock:order:', '');
            const raw = values[idx];
            if (raw) {
              try {
                const parsed = JSON.parse(raw);
                if (parsed.expiresAt > now) {
                  active[orderId] = parsed;
                }
              } catch (e) {}
            }
          });
          return active;
        }
      } catch (e) {
        console.warn('[OUTBOUND] Redis getActiveLocks warning:', e.message);
      }
    }

    for (const [orderId, lock] of this.orderLocks.entries()) {
      if (lock.expiresAt > now) {
        active[orderId] = lock;
      } else {
        this.orderLocks.delete(orderId);
      }
    }
    return active;
  }

  private async findMatchingLotForSku(sku: string, warehouseCode?: string): Promise<any | null> {
    try {
      const cleanSku = (sku || '').replace(/^LOT-/, '').trim();

      // 1. Try smart FEFO endpoint first
      if (cleanSku) {
        const fefoUrl = `http://localhost:3011/inventory/fefo?sku=${encodeURIComponent(cleanSku)}&quantity=1${warehouseCode ? `&warehouseId=${encodeURIComponent(warehouseCode)}` : ''}`;
        const fefoRes = await fetch(fefoUrl);
        if (fefoRes.ok) {
          const fefoData = await fefoRes.json();
          if (fefoData?.suggestions && fefoData.suggestions.length > 0) {
            const top = fefoData.suggestions[0];
            return {
              lotId: top.lotId,
              lotCode: top.lotCode,
              slotId: top.location,
              expiryDate: top.expiryDate ? new Date(top.expiryDate) : undefined,
              riskScore: top.riskScore || 0,
              priorityScore: top.priorityScore || 0,
            };
          }
        }
      }

    } catch (e) {
      console.warn(`[OUTBOUND] Error fetching matching lot for SKU ${sku}:`, e.message);
    }
    // Không tìm thấy lô trong kho này -> Đánh dấu vị trí chờ xe trung chuyển
    return {
      lotId: null,
      lotCode: null,
      slotId: 'TRANSFER_DOCK',
      expiryDate: undefined,
      riskScore: 0,
      priorityScore: 0,
    };
  }

  async syncLotLocationsForAllPendingOrders(): Promise<{ updatedOrders: number; updatedItems: number }> {
    try {
      const orders = await this.orderRepository.find({
        relations: ['items'],
      });

      let updatedOrdersCount = 0;
      let updatedItemsCount = 0;

      for (const order of orders) {
        if (order.reservationId || order.holdCommand || order.status !== 'PENDING' || order.confirmedAt || !order.warehouseCode ||
            !order.items?.length || this.isQuarantine(order) || /^(ECOMM-|TRF-EXP-)/.test(order.orderCode)) continue;
        let orderModified = false;
        for (const item of order.items) {
          if (item.lotCode || item.lotId || item.pickedQuantity) continue;
          const lot = await this.findMatchingLotForSku(item.sku, order.warehouseCode);
          if (!lot?.lotId) continue;
          Object.assign(item, lot);
          await this.itemRepository.save(item);
          updatedItemsCount++;
          orderModified = true;
        }

        if (orderModified) {
          updatedOrdersCount++;
        }
      }

      console.log(`[OUTBOUND SYNC] Successfully synced ${updatedItemsCount} items across ${updatedOrdersCount} orders.`);
      return { updatedOrders: updatedOrdersCount, updatedItems: updatedItemsCount };
    } catch (err) {
      console.error('[OUTBOUND SYNC] Error syncing lot locations:', err.message);
      return { updatedOrders: 0, updatedItems: 0 };
    }
  }

  async executeSaga(orderId: string) {
    return this.approve(orderId);
  }

  async getOutboxStats() {
    return this.outboxService.getOutboxStats();
  }

  private async broadcastOrderEvent(event: string, payload: any) {
    try {
      // 1. Publish event via Redis Pub/Sub for real-time instant broadcast
      if (this.redisClient && this.redisClient.status === 'ready') {
        await this.redisClient.publish(event, JSON.stringify(payload));
      }
      // 2. Publish event via RabbitMQ
      if (this.rmqChannel) {
        await this.rmqChannel.publish('outbound.events', event, payload);
      }
      // 3. Call Notification Gateway and Order Gateway on port 3004
      const body = JSON.stringify({ event, payload });
      fetch('http://localhost:3004/notifications/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }).catch(() => {});
      fetch('http://localhost:3004/orders/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }).catch(() => {});
    } catch (e) {
      // Silent pass
    }
  }

  private iotMqttClient: any = null;
  private readonly IOT_GATEWAY_URL = process.env.IOT_SERVICE_URL || 'http://localhost:3002';

  private async callIotGateway(path: string, payload: any, authHeader?: string): Promise<any> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authHeader) {
        headers['Authorization'] = authHeader;
      }
      const res = await fetch(`${this.IOT_GATEWAY_URL}${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (e: any) {
      console.warn(`[OutboundService -> IoT Gateway] HTTP call to ${path} failed (${e.message}), falling back to direct MQTT`);
    }
    return null;
  }

  private async publishToMqtt(topic: string, payload: any) {
    try {
      if (!this.iotMqttClient) {
        const mqtt = require('mqtt');
        this.iotMqttClient = mqtt.connect('mqtt://broker.emqx.io:1883');
      }
      this.iotMqttClient.publish(topic, JSON.stringify(payload));
      console.log(`[OutboundService IoT] Published to ${topic}:`, JSON.stringify(payload));
    } catch (e) {
      console.warn('[OutboundService IoT] MQTT Publish failed:', e.message);
    }
  }

  private normalizeShelfCode(input: string): string | null {
    if (!input) return null;
    const clean = input.toUpperCase().trim();
    if (clean === '1' || clean === 'A1' || clean === 'A' || clean === 'A-T1' || clean === 'A-T2') return 'A1';
    if (clean === '2' || clean === 'A2' || clean === 'B' || clean === 'B1' || clean === 'B2' || clean === 'B-T1' || clean === 'B-T2') return 'A2';
    if (clean === '3' || clean === 'A3' || clean === 'C' || clean === 'C1' || clean === 'C2' || clean === 'C-T1' || clean === 'C-T2') return 'A3';

    if (/(?:^|[^A-Z0-9])B[-_ ]*T?[12](?:$|[^0-9])/.test(clean) || /(?:KỆ|KE)[-_ ]*B/.test(clean)) return 'A2';
    if (/(?:^|[^A-Z0-9])C[-_ ]*T?[12](?:$|[^0-9])/.test(clean) || /(?:KỆ|KE)[-_ ]*C/.test(clean)) return 'A3';

    const directA = clean.match(/(?:^|[^A-Z0-9])A([123])(?:$|[^0-9])/);
    if (directA) return `A${directA[1]}`;

    const match = clean.match(/(?:RACK[-_ ]*COOL|COLD[-_ ]*SHELF|COOL|(?:KỆ|KE)[-_ ]*A)[-_ ]*0?([123])(?:$|[^0-9])/);
    if (match) return `A${match[1]}`;

    return null;
  }

  // IoT Pick-to-Light: Locate Shelf (Blink & Beep)
  async triggerIotLocateShelf(
    dto: { warehouseCode?: string; shelfCode: string; slotCode?: string; productName?: string; qty?: number; step?: number; totalSteps?: number; orderId?: string },
    authHeader?: string,
  ) {
    const warehouseCode = dto.warehouseCode || 'WH-006';
    const normShelf = this.normalizeShelfCode(dto.shelfCode);
    if (!normShelf) {
      return { success: false, message: `Kệ ${dto.shelfCode} không thuộc hệ thống Pick-to-Light IoT (chỉ hỗ trợ A1, A2, A3).` };
    }
    const payload = {
      action: 'LOCATE',
      warehouseCode,
      shelfCode: normShelf,
      slotCode: dto.slotCode,
      orderId: dto.orderId,
      productName: dto.productName || 'Sản phẩm xuất kho',
      qty: dto.qty || 1,
      step: dto.step || 1,
      totalSteps: dto.totalSteps,
      timestamp: Date.now(),
    };

    // Forward to centralized IoT Gateway (iot-service)
    const gatewayRes = await this.callIotGateway('/api/iot/shelf/locate', payload, authHeader);
    if (gatewayRes) {
      return gatewayRes;
    }

    // Fallback: publish to both WH-006 and GV topics directly
    await this.publishToMqtt(`citymart/warehouse/WH-006/picking/command`, payload);
    await this.publishToMqtt(`citymart/warehouse/GV/picking/command`, payload);
    await this.publishToMqtt(`citymart/wh006/shelf/command`, payload);

    return { success: true, message: `Đã phát lệnh nháy đèn tìm kệ ${normShelf}`, payload };
  }

  // IoT Pick-to-Light: Smartkey Horn Chirp (Bóp còi tìm kệ như Smartkey ô tô / xe máy)
  async triggerIotChirpShelf(dto: { warehouseCode?: string; shelfCode: string }, authHeader?: string) {
    const warehouseCode = dto.warehouseCode || 'WH-006';
    const normShelf = this.normalizeShelfCode(dto.shelfCode);
    if (!normShelf) {
      return { success: false, message: `Kệ ${dto.shelfCode} không thuộc hệ thống Pick-to-Light IoT (chỉ hỗ trợ A1, A2, A3).` };
    }
    const payload = {
      action: 'SMARTKEY_CHIRP',
      warehouseCode,
      shelfCode: normShelf,
      timestamp: Date.now(),
    };

    const gatewayRes = await this.callIotGateway('/api/iot/shelf/chirp', payload, authHeader);
    if (gatewayRes) {
      return gatewayRes;
    }

    await this.publishToMqtt(`citymart/warehouse/WH-006/picking/command`, payload);
    await this.publishToMqtt(`citymart/warehouse/GV/picking/command`, payload);
    await this.publishToMqtt(`citymart/wh006/shelf/command`, payload);

    return { success: true, message: `Đã bóp còi Smartkey tìm kệ ${normShelf}`, payload };
  }

  // IoT Pick-to-Light: Complete Shelf (Auto turn off LED and mark picked)
  async triggerIotCompleteShelf(dto: { warehouseCode?: string; shelfCode: string; orderId?: string }, authHeader?: string) {
    const warehouseCode = dto.warehouseCode || 'WH-006';
    const normShelf = this.normalizeShelfCode(dto.shelfCode);
    if (!normShelf) {
      return { success: false, message: `Kệ ${dto.shelfCode} không thuộc hệ thống Pick-to-Light IoT (chỉ hỗ trợ A1, A2, A3).` };
    }
    const payload = {
      action: 'SCAN_COMPLETED',
      warehouseCode,
      shelfCode: normShelf,
      orderId: dto.orderId,
      timestamp: Date.now(),
    };

    // Forward to centralized IoT Gateway
    await this.callIotGateway('/api/iot/shelf/complete', payload, authHeader);

    // Fallback publish to both WH-006 and GV topics
    await this.publishToMqtt(`citymart/warehouse/WH-006/picking/command`, payload);
    await this.publishToMqtt(`citymart/warehouse/GV/picking/command`, payload);
    await this.publishToMqtt(`citymart/wh006/shelf/command`, payload);

    // A shelf can hold lines for several orders. Only an explicit line scan records quantity.
    return { success: true, message: `Đã hoàn tất. Tắt đèn kệ ${normShelf}`, payload };
  }

  // IoT Pick-to-Light: Stop Shelf (Turn off LED and Buzzer)
  async triggerIotStopShelf(dto: { warehouseCode?: string; shelfCode: string }, authHeader?: string) {
    const warehouseCode = dto.warehouseCode || 'WH-006';
    const isAll = !dto.shelfCode || dto.shelfCode.toUpperCase().includes('ALL');
    const normShelf = isAll ? 'ALL' : this.normalizeShelfCode(dto.shelfCode);
    if (!normShelf) {
      return { success: false, message: `Kệ ${dto.shelfCode} không thuộc hệ thống Pick-to-Light IoT (chỉ hỗ trợ A1, A2, A3).` };
    }
    const payload = {
      action: isAll ? 'RESET' : 'OFF',
      warehouseCode,
      shelfCode: normShelf,
      timestamp: Date.now(),
    };

    // 1. Forward to centralized IoT Gateway (iot-service)
    const gatewayRes = await this.callIotGateway('/api/iot/shelf/stop', payload, authHeader);
    if (gatewayRes) {
      return gatewayRes;
    }

    // 2. Fallback: publish to both WH-006 and GV topics directly
    await this.publishToMqtt(`citymart/warehouse/WH-006/picking/command`, payload);
    await this.publishToMqtt(`citymart/warehouse/GV/picking/command`, payload);
    await this.publishToMqtt(`citymart/wh006/shelf/command`, payload);

    // Also publish SCAN_COMPLETED so ESP32 firmware running currently turns off
    const scanCompletedPayload = {
      action: 'SCAN_COMPLETED',
      warehouseCode,
      shelfCode: normShelf,
      timestamp: Date.now(),
    };
    await this.publishToMqtt(`citymart/warehouse/WH-006/picking/command`, scanCompletedPayload);
    await this.publishToMqtt(`citymart/warehouse/GV/picking/command`, scanCompletedPayload);
    await this.publishToMqtt(`citymart/wh006/shelf/command`, scanCompletedPayload);

    return { success: true, message: `Đã tắt đèn và còi kệ ${normShelf}`, payload };
  }

  async updatePaymentStatus(
    id: string,
    body: { paymentStatus: 'PAID' | 'UNPAID'; paymentMethod?: string },
  ): Promise<OutboundOrder> {
    const order = await this.findOne(id);
    const nextStatus = body?.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID';
    const nextMethod =
      nextStatus === 'PAID'
        ? body?.paymentMethod || 'BANK_TRANSFER'
        : 'COD';
    const paidAt = nextStatus === 'PAID' ? new Date() : null;

    await this.orderRepository.update(order.id, {
      paymentStatus: nextStatus,
      paymentMethod: nextMethod,
      paidAt,
    });
    const updated = await this.findOne(order.id);
    this.broadcastOrderEvent('outbound_order_updated', updated);
    return updated;
  }

  async handleSubstitution(
    id: string,
    body: {
      itemId: string;
      replacementSku: string;
      replacementName?: string;
      replacementUnit?: string;
      replacementPriceDiff?: number;
      preferredLotId?: string;
      reason?: string;
      action?: 'REQUEST' | 'APPROVE' | 'REJECT';
    },
    actor: { name?: string; role?: string },
  ) {
    const order = await this.findOne(id);
    if (!['PENDING', 'PICKING'].includes(order.status) || order.confirmedAt) {
      throw new ConflictException('Chỉ xử lý thay thế khi đơn đang chờ duyệt hoặc đang soạn.');
    }
    const target = order.items?.find((i) => i.id === body.itemId);
    if (!target) throw new NotFoundException('Không tìm thấy dòng hàng cần thay thế trong đơn.');
    if (!body.replacementSku?.trim() && body.action !== 'REJECT') {
      throw new BadRequestException('Thiếu mã SKU thay thế.');
    }

    const isManager = ['ADMIN', 'WAREHOUSE_MANAGER'].includes((actor?.role || '').toUpperCase());
    if (body.action === 'APPROVE' && !isManager) {
      throw new ForbiddenException('Chỉ Quản lý kho mới có quyền duyệt đổi món.');
    }
    const requests = Array.isArray(order.substitutionRequests) ? [...order.substitutionRequests] : [];

    if (body.action === 'REJECT') {
      if (!isManager) throw new ForbiddenException('Chỉ Quản lý kho mới có quyền từ chối đề xuất đổi món.');
      const nextReqs = requests.map((r) =>
        r.itemId === target.id && r.status === 'PENDING_MANAGER' ? { ...r, status: 'REJECTED' as const } : r,
      );
      await this.orderRepository.update(order.id, { substitutionRequests: nextReqs });
      // Always keep order in PICKING until staff confirms returning items to shelf on Staff App
      const updated = await this.findOne(order.id);
      this.broadcastOrderEvent('outbound_order_updated', updated);
      return updated;
    }

    const sameSku = body.replacementSku.trim().toUpperCase() === target.sku.trim().toUpperCase();
    if (!sameSku && (!isManager || body.action === 'REQUEST')) {
      const filtered = requests.filter((r) => r.itemId !== target.id || r.status !== 'PENDING_MANAGER');
      filtered.push({
        itemId: target.id,
        sourceSku: target.sku,
        sourceName: target.productName || target.sku,
        sourceLotCode: target.lotCode,
        requestedQuantity: Number(target.requestedQuantity),
        proposedSku: body.replacementSku.trim(),
        proposedName: body.replacementName || body.replacementSku.trim(),
        proposedUnit: body.replacementUnit || target.unit,
        proposedPriceDiff: body.replacementPriceDiff ?? 0,
        reason: body.reason || 'Thiếu hàng tại kệ',
        requestedBy: actor?.name || 'Nhân viên kho',
        requestedAt: new Date().toISOString(),
        status: 'PENDING_MANAGER',
      });
      await this.orderRepository.update(order.id, { substitutionRequests: filtered });
      const updated = await this.findOne(order.id);
      this.broadcastOrderEvent('outbound_order_updated', updated);
      return updated;
    }

    // Either same-SKU lot switch (Staff/Manager) OR Manager-approved SKU substitution
    const grouped = new Map<string, HoldCommand['lines'][number]>();
    const addLine = (line: HoldCommand['lines'][number]) => {
      const prev = grouped.get(line.sku);
      if (prev) {
        prev.requestedQuantity = +(prev.requestedQuantity + line.requestedQuantity).toFixed(3);
        prev.preservedPicked = +((prev.preservedPicked || 0) + (line.preservedPicked || 0)).toFixed(3);
        if (line.preferredLotId) prev.preferredLotId = line.preferredLotId;
        if (line.excludeLotCodes?.length) {
          prev.excludeLotCodes = [...(prev.excludeLotCodes || []), ...line.excludeLotCodes];
        }
      } else {
        grouped.set(line.sku, { ...line });
      }
    };

    for (const item of order.items) {
      const isTarget = item.id === target.id;
      const itemReq = Number(item.requestedQuantity || 0);
      const itemPicked = Number(item.pickedQuantity || 0);

      if (isTarget && !sameSku && itemPicked > 0 && itemPicked < itemReq) {
        // Keep the already-picked portion on the original SKU, and substitute only the remaining missing quantity
        addLine({
          sku: item.sku,
          productName: item.productName || item.sku,
          unit: item.unit,
          requestedQuantity: itemPicked,
          preferredLotId: item.lotId,
          preservedPicked: itemPicked,
        });
        addLine({
          sku: body.replacementSku.trim(),
          productName: body.replacementName || body.replacementSku.trim(),
          unit: body.replacementUnit || item.unit,
          requestedQuantity: +(itemReq - itemPicked).toFixed(3),
          preferredLotId: body.preferredLotId,
          preservedPicked: 0,
        });
      } else {
        const sku = isTarget ? body.replacementSku.trim() : item.sku;
        addLine({
          sku,
          productName: isTarget ? body.replacementName || item.productName || sku : item.productName || sku,
          unit: isTarget ? body.replacementUnit || item.unit : item.unit,
          requestedQuantity: itemReq,
          preferredLotId: isTarget ? body.preferredLotId : undefined,
          excludeLotCodes: isTarget && sameSku && item.lotCode ? [item.lotCode] : undefined,
          preservedPicked: isTarget ? 0 : itemPicked,
        });
      }
    }

    const nextReqs = requests.map((r) =>
      r.itemId === target.id && r.status === 'PENDING_MANAGER'
        ? { ...r, proposedSku: body.replacementSku.trim(), status: 'APPROVED' as const }
        : r,
    );
    await this.orderRepository.update(order.id, { substitutionRequests: nextReqs });
    const fresh = await this.findOne(order.id);
    if (fresh.reservationId) {
      return this.queueHold(fresh, fresh.status, [...grouped.values()]);
    }
    return fresh;
  }
}


