import { CheckoutJob } from './entities/checkout-job.entity';
import { LessThan } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order, OrderStatus } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { CodSettlement } from './entities/cod-settlement.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderGateway } from './order.gateway';
import { SmartRoutingService } from '../dispatch/smart-routing.service';
import { VrpBatchingService, VrpBatchRoute, VrpOrderCandidate } from '../dispatch/vrp-batching.service';
import { ColdChainMonitorService, ColdChainTelemetry } from '../dispatch/cold-chain-monitor.service';
import { ThirdPartyDispatcherService } from '../dispatch/third-party-dispatcher.service';
import { S3StorageService } from '../storage/s3-storage.service';
import * as fs from 'fs';
import * as path from 'path';
import { Response } from 'express';

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);
  private readonly inventoryApi = 'http://localhost:3011/internal/inventory/reserve';
  private readonly productApi = process.env.PRODUCT_SERVICE_URL || 'http://localhost:3010';

  constructor(
    @InjectRepository(Order)
    private orderRepository: Repository<Order>,
    @InjectRepository(CodSettlement)
    private codSettlementRepository: Repository<CodSettlement>,
    private readonly orderGateway: OrderGateway,
    private readonly smartRoutingService: SmartRoutingService,
    private readonly vrpBatchingService: VrpBatchingService,
    private readonly coldChainMonitorService: ColdChainMonitorService,
    private readonly thirdPartyDispatcherService: ThirdPartyDispatcherService,
    private readonly s3StorageService: S3StorageService,
  ) {}

  private recoveryTimer: NodeJS.Timeout;
  private recovering = false;

  onModuleInit() {
    this.recoveryTimer = setInterval(() => this.recoverStock().catch(e => this.logger.error(e.message)), 20000);
  }

  onModuleDestroy() { clearInterval(this.recoveryTimer); }

  private async recoverStock() {
    if (this.recovering) return;
    this.recovering = true;
    try {
      const jobs = await this.orderRepository.manager.findBy(CheckoutJob,{updatedAt:LessThan(new Date(Date.now()-30000))});
      for (const job of jobs) await this.sendCheckout(job.id).catch(e => this.logger.warn(e.message));
      const cancelling = await this.orderRepository.find({where:{restockStatus:'CANCELLING'},loadEagerRelations:false});
      for (const order of cancelling) await this.cancelOrder(order.id,{cancelledBy:order.cancelledBy,reason:order.cancelReason})
        .catch(e => this.logger.warn(e.message));
      const cancelled = await this.orderRepository.find({where:{status:OrderStatus.CANCELLED,restockStatus:'PENDING_RELEASE'},loadEagerRelations:false});
      for (const order of cancelled) await this.finishRestock(order.id,'ORDER_CANCEL').catch(e => this.logger.warn(e.message));
    } finally {
      this.recovering = false;
    }
  }

  private async sendCheckout(id: string) {
    await this.orderRepository.manager.transaction(async manager => {
      const job = await manager.findOne(CheckoutJob,{where:{id},lock:{mode:'pessimistic_write'}});
      if (!job) return;
      if (!job.requests.length) await this.releaseReservation(id,'CHECKOUT_ROLLBACK');
      for (const request of job.requests) {
        const response = await fetch(request.url,{
          method:'POST', headers:{'Content-Type':'application/json','x-warehouse-key':process.env.WAREHOUSE_INTERNAL_KEY || 'local-service'},
          signal:AbortSignal.timeout(12000),body:JSON.stringify(request.body),
        });
        if (!response.ok) throw new ServiceUnavailableException('Chờ đồng bộ phiếu kho cho ' + id);
      }
      await manager.delete(CheckoutJob,id);
    });
  }

  private readonly generating = new Map<string, Promise<Order>>();

  generateOrder(actor: string, code?: string, requestId?: string): Promise<Order> {
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-zA-Z0-9-]{8,64}$/.test(requestId)))
      throw new BadRequestException('Mã yêu cầu không hợp lệ.');
    if (code !== undefined && (typeof code !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(code)))
      throw new BadRequestException('Mã kho không hợp lệ.');
    const key = `demo:${actor}:${code || "all"}:${requestId || randomUUID()}`;
    const pending = this.generating.get(key);
    if (pending) return pending;
    const task = this.buildDemoOrder(actor, key, code).finally(() => this.generating.delete(key));
    this.generating.set(key, task);
    return task;
  }

  private async buildDemoOrder(actor: string, key: string, code?: string): Promise<Order> {
    const previous = await this.orderRepository.findOne({ where: { idempotencyKey: key } });
    if (previous) return previous;
    const load = async (url: string) => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (response.ok) return await response.json();
      } catch (error) {
        this.logger.warn(String(error));
      }
      throw new ServiceUnavailableException('Không tải được danh mục hoặc tồn kho. Vui lòng thử lại.');
    };
    const [catalog, warehouses] = await Promise.all([
      load(`${this.productApi}/products?limit=500`),
      load('http://localhost:3005/warehouses'),
    ]);
    type Product = { sku: string; id: string; name: string; price: number; isActive?: boolean };
    const products: Product[] = catalog.items.filter((p: Product) =>
      p.isActive !== false && p.sku && p.id && p.name && Number(p.price) > 0);
    if (!products.length) throw new BadRequestException('Chưa có sản phẩm có giá bán.');
    const skus = encodeURIComponent(products.map(p => p.sku).join(','));
    const stock = await load(`http://localhost:3011/internal/inventory/warehouse-stock?skus=${skus}`);
    const warehouse = warehouses.find((w: { code: string; isActive: boolean }) =>
      w.isActive && (!code || w.code === code) && products.some(p => stock[w.code]?.[p.sku] >= 1));
    if (!warehouse) throw new BadRequestException('Kho chưa có hàng khả dụng để tạo đơn mẫu.');
    const available = products.filter(p => stock[warehouse.code][p.sku] >= 1);
    const items: CreateOrderDto['items'] = [];
    const count = Math.min(available.length, 1 + Math.floor(Math.random() * 3));
    while (items.length < count) {
      const [product] = available.splice(Math.floor(Math.random() * available.length), 1);
      const limit = Math.min(3, Math.floor(stock[warehouse.code][product.sku]));
      items.push({ productId: product.id, sku: product.sku, productName: product.name,
        price: Number(product.price), quantity: 1 + Math.floor(Math.random() * limit) });
    }
    const stops = ['12 Nguyễn Oanh, Gò Vấp, TP.HCM', '35 Phan Văn Trị, Bình Thạnh, TP.HCM',
      '82 Hoàng Văn Thụ, Phú Nhuận, TP.HCM', '18 Quang Trung, Gò Vấp, TP.HCM'];
    const stop = Math.floor(Math.random() * stops.length);
    return this.create({
      customerName: ['Nguyễn', 'Trần', 'Phạm', 'Lâm', 'Võ'][Math.floor(Math.random()*5)] + ' ' + ['Minh Anh', 'Thanh Tâm', 'Quốc Bảo', 'Ngọc Hà', 'Tuấn Kiệt', 'Khánh Linh'][Math.floor(Math.random()*6)], customerPhone: `000000000${stop + 1}`,
      customerAddress: stops[stop], note: '[DEMO] Đơn mẫu từ API · Không giao thực tế',
      deliveryMethod: 'delivery', paymentMethod: 'cod', idempotencyKey: key,
      assignedWarehouseCode: warehouse.code, assignedWarehouseId: warehouse.id,
      assignedWarehouseName: warehouse.name, items,
    }, actor);
  }

  async importCsvOrder(body: { source: string; reference: string; name: string; phone: string;
    address: string; warehouseCode: string; cod: number; items: { sku: string; quantity: number }[] },
    actor: string, preview: boolean) {
    if (!body || typeof body !== 'object' ||
      ![body.source, body.reference, body.warehouseCode].every(value =>
      typeof value === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(value)) ||
      ![body.name, body.address].every(value => typeof value === 'string' && value.trim() && value.length <= 250) ||
      typeof body.phone !== 'string' || !/^0[0-9]{9}$/.test(body.phone) ||
      !Number.isSafeInteger(body.cod) || body.cod < 0 || body.cod > 999999999 ||
      !Array.isArray(body.items) || !body.items.length || body.items.length > 100 ||
      body.items.some(item => !item || typeof item.sku !== 'string' || !item.sku.trim() || item.sku.length > 100 ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 1) ||
      new Set(body.items.map(item => item.sku)).size !== body.items.length)
      throw new BadRequestException('Kiểm tra thông tin giao hàng, COD và số lượng theo SKU.');
    const key = 'csv:' + body.source.toUpperCase() + ':' + body.reference.toUpperCase();
    const existing = () => this.orderRepository.findOneBy({ idempotencyKey: key });
    if (await existing()) return { status: 'duplicate' };
    const load = async (url: string) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new BadRequestException('Không tra được dữ liệu: ' + decodeURIComponent(url.split('/').pop() || ''));
      return res.json();
    };
    const warehouse = (await load('http://localhost:3005/warehouses')).find(
      (w: { code: string; isActive: boolean }) => w.code === body.warehouseCode && w.isActive);
    if (!warehouse) throw new BadRequestException('Kho không hoạt động hoặc sai mã kho.');
    const stock = await load('http://localhost:3011/internal/inventory/warehouse-stock?skus=' +
      encodeURIComponent(body.items.map(i => i.sku).join(',')));
    const items = await Promise.all(body.items.map(async item => {
      const product = await load(this.productApi + '/products/' + encodeURIComponent(item.sku));
      if (product.sku !== item.sku || !product.id) throw new BadRequestException('SKU không hợp lệ: ' + item.sku);
      const available = Number(stock[warehouse.code]?.[item.sku] || 0);
      if (available < item.quantity) throw new BadRequestException(item.sku + ': còn ' + available + ', cần ' + item.quantity);
      return { ...item, productId: product.id, productName: product.name, price: Number(product.price) };
    }));
    if (preview) return { status: 'ready' };
    return this.orderRepository.manager.transaction(async manager => {
      const [lock] = await manager.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS acquired', [key]);
      if (!lock.acquired) throw new ConflictException('Đơn đang được nhập. Hãy xem trước lại.');
      if (await existing()) return { status: 'duplicate' };
      const order = await this.create({ customerName: body.name, customerPhone: body.phone, customerAddress: body.address,
        note: body.source + ' · ' + body.reference, paymentMethod: body.cod ? 'cod' : 'source_prepaid',
        deliveryMethod: 'delivery', assignedWarehouseCode: warehouse.code, assignedWarehouseId: warehouse.id,
        assignedWarehouseName: warehouse.name, idempotencyKey: key, items }, actor, body.cod);
      return { status: 'created', id: order.id };
    });
  }

  async create(createOrderDto: CreateOrderDto, demoActor?: string, sourceCod?: number): Promise<Order> {
    if (createOrderDto.idempotencyKey?.startsWith('csv:') && sourceCod === undefined)
      throw new BadRequestException('Mã nhập CSV dành riêng cho chức năng nhận đơn.');
    const { items, ...orderData } = createOrderDto;

    // 0. IDEMPOTENCY KEY CHECK (CHỐNG TẠO ĐƠN TRÙNG LẶP DO DOUBLE-CLICK HOẶC RETRY MẠNG)
    if (createOrderDto.idempotencyKey) {
      const existing = await this.orderRepository.findOne({
        where: { idempotencyKey: createOrderDto.idempotencyKey },
      });
      if (existing) {
        this.logger.log(`[Idempotent Order] Trả về đơn hàng có sẵn ${existing.id} cho key: ${createOrderDto.idempotencyKey}`);
        return existing;
      }
    }

    // 1. SMART ORDER ROUTING (Haversine Geospatial Analysis)
    let assignedWarehouseId = (orderData as any).assignedWarehouseId;
    let assignedWarehouseCode = (orderData as any).assignedWarehouseCode;
    let assignedWarehouseName = (orderData as any).assignedWarehouseName;
    let shippingLat = (orderData as any).shippingLat;
    let shippingLng = (orderData as any).shippingLng;

    if (orderData.customerAddress) {
      const routingResult = this.smartRoutingService.findOptimalWarehouse(
        orderData.customerAddress,
        shippingLat,
        shippingLng,
      );
      assignedWarehouseId = assignedWarehouseId || routingResult.warehouse.id;
      assignedWarehouseCode = assignedWarehouseCode || routingResult.warehouse.code;
      assignedWarehouseName = assignedWarehouseName || routingResult.warehouse.name;

      if (!shippingLat || !shippingLng) {
        const coords = this.smartRoutingService.geocodeAddress(orderData.customerAddress);
        shippingLat = coords.lat;
        shippingLng = coords.lng;
      }
    }

    // 2. KHÓA GIỮ TỒN KHO & CHỐNG BÁN QUÁ SỐ LƯỢNG (RACE CONDITION / CONCURRENCY CONTROL BẰNG PESSIMISTIC LOCK)
    // Hỗ trợ tự động phân bổ đa kho (Split Order) khi sản phẩm phân tán tại nhiều kho
    const allSkus = Array.from(new Set(items.map((i) => (i.sku || i.productId).trim()))).join(',');
    let warehouseStockMap: Record<string, Record<string, number>> = {};
    try {
      const stockRes = await fetch(`http://localhost:3011/internal/inventory/warehouse-stock?skus=${encodeURIComponent(allSkus)}`);
      if (stockRes.ok) {
        warehouseStockMap = await stockRes.json();
      }
    } catch (e: any) {
      this.logger.warn(`Could not fetch warehouse stock: ${e.message}`);
    }

    const primaryWarehouse = assignedWarehouseCode || assignedWarehouseId || 'WH-006';
    const warehouseAllocations = new Map<string, Array<{ sku: string; quantity: number; itemDto: any }>>();

    // Kiểm tra khả năng cung ứng toàn hệ thống & phân bổ kho
    for (const itemDto of items) {
      const sku = itemDto.sku || itemDto.productId;
      const rawQty = Number(itemDto.quantity);
      if (!Number.isSafeInteger(rawQty) || rawQty < 1) {
        throw new BadRequestException('Số lượng đặt hàng phải lớn hơn hoặc bằng 1');
      }
      const requestedQty = rawQty;

      let totalAvailable = 0;
      for (const whCode of Object.keys(warehouseStockMap)) {
        totalAvailable += (warehouseStockMap[whCode]?.[sku] || 0);
      }

      if (Object.keys(warehouseStockMap).length > 0 && totalAvailable < requestedQty) {
        const prodName = itemDto.productName || sku;
        throw new BadRequestException(
          `Sản phẩm "${prodName}" hiện không đủ số lượng trong kho hoặc vừa có khách hàng khác đặt mua trước đó. Quý khách vui lòng điều chỉnh lại số lượng giỏ hàng!`,
        );
      }

      let remainingToAllocate = requestedQty;

      // 1. Ưu tiên kho gần nhất / kho mặc định
      const primaryStock = warehouseStockMap[primaryWarehouse]?.[sku] || 0;
      if (primaryStock > 0) {
        const takeQty = Math.min(primaryStock, remainingToAllocate);
        if (!warehouseAllocations.has(primaryWarehouse)) {
          warehouseAllocations.set(primaryWarehouse, []);
        }
        warehouseAllocations.get(primaryWarehouse)!.push({ sku, quantity: takeQty, itemDto });
        warehouseStockMap[primaryWarehouse][sku] -= takeQty;
        remainingToAllocate -= takeQty;
      }

      if (demoActor && remainingToAllocate > 0)
        throw new BadRequestException('Tồn kho vừa thay đổi. Vui lòng nhận lại đơn mẫu.');

      // 2. Nếu kho chính thiếu hàng, tự động lấy thêm từ các kho khác còn hàng
      if (remainingToAllocate > 0) {
        for (const [whCode, whStocks] of Object.entries(warehouseStockMap)) {
          if (whCode === primaryWarehouse) continue;
          const whStock = whStocks[sku] || 0;
          if (whStock > 0) {
            const takeQty = Math.min(whStock, remainingToAllocate);
            if (!warehouseAllocations.has(whCode)) {
              warehouseAllocations.set(whCode, []);
            }
            warehouseAllocations.get(whCode)!.push({ sku, quantity: takeQty, itemDto });
            whStocks[sku] -= takeQty;
            remainingToAllocate -= takeQty;
            if (remainingToAllocate <= 0) break;
          }
        }
      }

      // Dự phòng nếu không có thông tin tồn kho
      if (remainingToAllocate > 0) {
        if (!warehouseAllocations.has(primaryWarehouse)) {
          warehouseAllocations.set(primaryWarehouse, []);
        }
        warehouseAllocations.get(primaryWarehouse)!.push({ sku, quantity: remainingToAllocate, itemDto });
      }
    }

    // 3. XÁC THỰC GIÁ TỪ MÁY CHỦ & TÍNH TOÁN DANH SÁCH ORDER ITEM (CHỐNG SỬA GIÁ TỪ CLIENT / PRICE TAMPERING)
    const orderItems: OrderItem[] = [];
    let calculatedSubtotal = 0;

    for (const itemDto of items) {
      const skuOrId = itemDto.sku || itemDto.productId;
      let authoritativePrice = Number(itemDto.price);

      // Tra cứu giá niêm yết/flash sale chính thức từ product-service
      try {
        const prodRes = await fetch(`${this.productApi}/products/${encodeURIComponent(skuOrId)}`);
        if (prodRes.ok) {
          const prodData = await prodRes.json();
          if (prodData && prodData.price !== undefined) {
            const canonicalPrice = Number(prodData.price);
            if (canonicalPrice > 0) {
              authoritativePrice = canonicalPrice;
            }
          }
        }
      } catch (err: any) {
        this.logger.warn(`Could not verify product price from product-service for ${skuOrId}: ${err.message}`);
      }

      const itemQty = Math.max(1, Math.floor(Number(itemDto.quantity || 1)));
      calculatedSubtotal += authoritativePrice * itemQty;

      const orderItem = new OrderItem();
      orderItem.productId = itemDto.productId;
      orderItem.sku = itemDto.sku;
      orderItem.productName = itemDto.productName;
      orderItem.quantity = itemQty;
      orderItem.price = authoritativePrice;
      orderItems.push(orderItem);
    }

    // 4. XÁC THỰC MÃ GIẢM GIÁ TỪ PRODUCT-SERVICE (CHỐNG BƠM CHIẾT KHẤU ẢO / VOUCHER TAMPERING)
    let verifiedDiscount = 0;
    const rawVoucherCode = (orderData.voucherCode || '').trim().toUpperCase();

    if (rawVoucherCode) {
      try {
        const voucherRes = await fetch(`${this.productApi}/vouchers/validate/${encodeURIComponent(rawVoucherCode)}`);
        if (voucherRes.ok) {
          const voucher = await voucherRes.json();
          if (voucher && voucher.isActive) {
            const now = new Date();
            const start = voucher.startDate ? new Date(voucher.startDate) : null;
            const end = voucher.endDate ? new Date(voucher.endDate) : null;
            const isValidTime = (!start || now >= start) && (!end || now <= end);
            const minSpend = Number(voucher.minOrderAmount || 0);

            if (isValidTime && calculatedSubtotal >= minSpend) {
              if (voucher.discountType === 'PERCENTAGE') {
                const pct = Number(voucher.discountValue || 0);
                let disc = Math.round((calculatedSubtotal * pct) / 100);
                if (voucher.maxDiscountAmount && Number(voucher.maxDiscountAmount) > 0) {
                  disc = Math.min(disc, Number(voucher.maxDiscountAmount));
                }
                verifiedDiscount = disc;
              } else {
                verifiedDiscount = Number(voucher.discountValue || 0);
              }
            }
          }
        }
      } catch (err: any) {
        this.logger.warn(`Could not validate voucher ${rawVoucherCode}: ${err.message}`);
      }
    }

    // 5. TÍNH TOÁN TỔNG TIỀN & XÁC THỰC TRẠNG THÁI THANH TOÁN AN TOÀN
    const fee = Number(orderData.shippingFee || 0);
    const finalTotalAmount = sourceCod || Math.max(0, calculatedSubtotal + fee - verifiedDiscount);

    const paymentMethodLower = (orderData.paymentMethod || 'cod').toLowerCase();
    const isOnlineMethod = ['vnpay', 'momo', 'card', 'bank_transfer', 'zalopay'].includes(paymentMethodLower);

    // Giao dịch Online chỉ xem là đã trả tiền khi có mã giao dịch hợp lệ
    const hasTransaction = Boolean(createOrderDto.transactionId || (orderData as any).transactionId);
    const isPaid = sourceCod === 0 || (isOnlineMethod && hasTransaction);

    const primaryAllocWh = assignedWarehouseCode || assignedWarehouseId || 'WH-006';
    const otherWarehousesInvolved = Array.from(warehouseAllocations.keys()).filter(k => k !== primaryAllocWh);
    const isTransferRequired = otherWarehousesInvolved.length > 0;

    let finalNote = orderData.note || '';
    if (isTransferRequired) {
      const whList = otherWarehousesInvolved.join(', ');
      const transferNotice = `[ĐIỀU CHUYỂN KHO: ${whList} ➔ ${primaryAllocWh}] (Dự kiến giao sau 24-48 giờ)`;
      finalNote = finalNote ? `${transferNotice} - ${finalNote}` : transferNotice;
    }

    const reservationId = randomUUID();
    const order = this.orderRepository.create({
      ...orderData,
      id: reservationId,
      reservationId,
      refundStatus: null,
      restockStatus: null,
      refundAmount: null,
      refundReference: null,
      refundedAt: null,
      note: finalNote,
      idempotencyKey: createOrderDto.idempotencyKey || null,
      transactionId: createOrderDto.transactionId || null,
      paidAt: isPaid ? new Date() : null,
      totalAmount: finalTotalAmount,
      shippingFee: fee,
      discount: verifiedDiscount,
      voucherCode: verifiedDiscount > 0 ? rawVoucherCode : null,
      status: OrderStatus.PENDING,
      isPaid,
      codCollectedAmount: 0,
      codSettledStatus: isPaid ? 'SETTLED' : 'UNSETTLED',
      assignedWarehouseId: assignedWarehouseId || 'WH-006',
      assignedWarehouseCode: assignedWarehouseCode || 'WH-006',
      assignedWarehouseName: assignedWarehouseName || 'Kho Gò Vấp',
      shippingLat,
      shippingLng,
      items: orderItems,
    });

    let savedOrder: Order;
    const heldLots = new Map<string, {sku:string; lotId:string; lotCode:string; slotId:string;
      expiryDate:string; requestedQuantity:number; productName:string}[]>();
    const jobs = this.orderRepository.manager.getRepository(CheckoutJob);
    await jobs.insert({id:reservationId,requests:[]});
    try {
      await this.orderRepository.manager.transaction(async manager => {
        const job = await manager.findOne(CheckoutJob,{where:{id:reservationId}, lock:{mode:'pessimistic_write'}});
        if (!job) throw new ConflictException('Yêu cầu đã hết hiệu lực.');
        const requested = [...warehouseAllocations].flatMap(([warehouseId,lines]) =>
          lines.map(({sku,quantity}) => ({warehouseId,sku,quantity:+quantity.toFixed(3)})));
        const res = await fetch(this.inventoryApi,{
          method:'POST',signal:AbortSignal.timeout(15000),
          headers:{'Content-Type':'application/json','x-warehouse-key':process.env.WAREHOUSE_INTERNAL_KEY || 'local-service'},
          body:JSON.stringify({reservationId,revision:reservationId,action:'hold',items:requested}),
        });
        const data = await res.json();
        if (!res.ok || data.state !== 'HELD' || !data.allocations?.length)
          throw new BadRequestException(data.message || 'Chưa giữ được hàng theo lô.');
        for (const lot of data.allocations) {
          const name = warehouseAllocations.get(lot.warehouseId)?.find(line => line.sku === lot.sku)?.itemDto.productName;
          if (!heldLots.has(lot.warehouseId)) heldLots.set(lot.warehouseId,[]);
          heldLots.get(lot.warehouseId).push({...lot,productName:name || lot.sku});
        }
        savedOrder = await manager.save(Order,order);
        const cleanId = savedOrder.id.slice(0, 8).toUpperCase();

        // 1. Luôn tạo đơn xuất kho chính tại kho phục vụ đích (WH-006)
        const outboundPayload = {
          reservationId,
          orderCode: `ECOMM-${cleanId}`,
          requestedBy: demoActor || savedOrder.customerId || 'order-service',
          requesterName: savedOrder.customerName || 'Khách hàng',
          customerPhone: savedOrder.customerPhone || '0909000111',
          destination: savedOrder.customerAddress || 'TP.HCM',
          latitude: savedOrder.shippingLat ? Number(savedOrder.shippingLat) : undefined,
          longitude: savedOrder.shippingLng ? Number(savedOrder.shippingLng) : undefined,
          warehouseCode: primaryAllocWh,
          warehouseId: primaryAllocWh,
          status: isTransferRequired ? 'PROCESSING' : 'PENDING',
          notes: `[ORDER_ID:${savedOrder.id}] ${isTransferRequired ? '[CHỜ HÀNG ĐIỀU CHUYỂN TỪ ' + otherWarehousesInvolved.join(', ') + '] ' : ''}Đơn giao hàng #${cleanId}${savedOrder.note ? ' - ' + savedOrder.note : ''}`,
          totalAmount: Number(savedOrder.totalAmount || 0),
          items: [...heldLots].flatMap(([warehouse, lots]) => warehouse === primaryAllocWh ? lots :
            lots.map(lot => ({...lot, slotId:'TRANSFER_DOCK'}))),
        };

        job.requests.push({url:'http://localhost:3007/outbound-orders',body:outboundPayload});

        // 2. Nếu cần điều chuyển liên kho: Tự động sinh Lệnh Xuất Điều Chuyển ở Kho Nguồn và Phiếu Nhập Điều Chuyển ở Kho Đích
        if (isTransferRequired) {
          for (const sourceWh of otherWarehousesInvolved) {
            const transferItems = warehouseAllocations.get(sourceWh) || [];
            if (transferItems.length === 0) continue;

            // A. Lệnh Xuất Điều Chuyển tại Kho Nguồn (sourceWh)
            const trfOutboundPayload = {
              reservationId,
              orderCode: `TRF-EXP-${cleanId}-${sourceWh}`,
              requestedBy: 'system-transfer',
              requesterName: `Điều chuyển phục vụ đơn #${cleanId}`,
              customerPhone: '0909000111',
              destination: `Kho Phân Phối ${primaryAllocWh} - Trạm Đóng Gói TMĐT`,
              warehouseCode: sourceWh,
              warehouseId: sourceWh,
              status: 'PROCESSING',
              notes: `[LỆNH XUẤT ĐIỀU CHUYỂN] Chuyển hàng sang kho ${primaryAllocWh} phục vụ đơn TMĐT #${cleanId}`,
              totalAmount: transferItems.reduce((sum, i) => sum + (Number(i.itemDto.price || 0) * i.quantity), 0),
              items: heldLots.get(sourceWh),
            };

            job.requests.push({url:'http://localhost:3007/outbound-orders',body:trfOutboundPayload});

            // B. Phiếu Nhập Điều Chuyển tại Kho Đích (primaryAllocWh)
            const trfInboundPayload = {
              orderCode: `TRF-IMP-${cleanId}-${sourceWh}`,
              warehouseCode: primaryAllocWh,
              warehouseId: primaryAllocWh,
              supplierId: sourceWh,
              supplierName: `Kho Tổng C.T Mart (${sourceWh})`,
              delivererName: `Xe Trung Chuyển Tuyến ${sourceWh} ➔ ${primaryAllocWh}`,
              invoiceNumber: `TRF-EXP-${cleanId}-${sourceWh}`,
              status: 'PENDING',
              notes: `[ĐIỀU CHUYỂN LIÊN KHO] Nhập hàng về trạm đệm/đóng gói phục vụ đơn hàng #${cleanId}`,
              expectedDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
              items: transferItems.map((i) => ({
                sku: i.sku,
                productName: i.itemDto.productName,
                expectedQuantity: i.quantity,
                unit: 'Cái',
                unitPrice: Number(i.itemDto.price || 0),
              })),
            };

            job.requests.push({url:'http://localhost:3006/inbound-orders',body:trfInboundPayload});
          }
        }
        await manager.save(job);
      });
    } catch (error) {
      await this.sendCheckout(reservationId).catch(e => this.logger.warn(e.message));
      throw error;
    }
    await this.sendCheckout(reservationId).catch(e => this.logger.warn(e.message));
    this.orderGateway.emitNewOrder(savedOrder);

    this.logger.log(
      `[OrderService] Tạo đơn mới #${savedOrder.id.slice(0, 8)} -> Định tuyến về: ${savedOrder.assignedWarehouseName}`,
    );

    return savedOrder;
  }

  async findAll(warehouseCode?: string): Promise<Order[]> {
    const [orders, rawRows] = await Promise.all([
      this.orderRepository.find({
        relations: ['items'],
        order: { createdAt: 'DESC' },
      }),
      this.orderRepository.query('SELECT * FROM orders').catch(() => []),
    ]);

    const rawMap = new Map<string, any>();
    if (Array.isArray(rawRows)) {
      rawRows.forEach((r: any) => rawMap.set(r.id, r));
    }

    orders.forEach(o => {
      const raw = rawMap.get(o.id);
      if (raw) {
        o.assignedDriverId = o.assignedDriverId || raw.assignedDriverId;
        o.assignedDriverName = o.assignedDriverName || raw.assignedDriverName;
        o.assignedDriverPhone = o.assignedDriverPhone || raw.assignedDriverPhone;
        o.assignedDriverPlate = o.assignedDriverPlate || raw.assignedDriverPlate;
        o.assignedWarehouseId = o.assignedWarehouseId || raw.assignedWarehouseId;
        o.assignedWarehouseCode = o.assignedWarehouseCode || raw.assignedWarehouseCode;
        o.assignedWarehouseName = o.assignedWarehouseName || raw.assignedWarehouseName;
        o.failureReason = o.failureReason || raw.failureReason;
        o.failurePhotoUrl = o.failurePhotoUrl || raw.failurePhotoUrl;
        o.podPhotoUrl = o.podPhotoUrl || raw.podPhotoUrl;
        o.podSignature = o.podSignature || raw.podSignature;
        o.currentTemperature = o.currentTemperature || raw.currentTemperature;
        o.trafficCongestionLevel = o.trafficCongestionLevel || raw.trafficCongestionLevel;
      }
    });

    const statusPriority: Record<string, number> = {
      PENDING: 1,
      PROCESSING: 2,
      PICKING: 3,
      PACKED: 4,
      CONFIRMED: 5,
      READY_FOR_DELIVERY: 6,
      SHIPPED: 7,
      DELIVERING: 8,
      COMPLETED: 9,
      DELIVERED: 10,
      CANCELLED: 11,
      FAILED_DELIVERY: 12,
    };
    orders.sort((a, b) => {
      const pA = statusPriority[a.status] || 99;
      const pB = statusPriority[b.status] || 99;
      if (pA !== pB) return pA - pB;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    if (warehouseCode && warehouseCode !== 'ALL') {
      const code = warehouseCode.toUpperCase();
      return orders.filter(o => {
        const matchesId = (o.assignedWarehouseId || '').toUpperCase() === code;
        const matchesCode = (o.assignedWarehouseCode || '').toUpperCase() === code;
        const matchesName =
          (o.assignedWarehouseName || '').toUpperCase().includes(code) ||
          (code === 'WH-006' && (o.assignedWarehouseName || '').toUpperCase().includes('GÒ VẤP'));
        return matchesId || matchesCode || matchesName;
      });
    }

    return orders;
  }

  async findCustomerOrders(customerId?: string, customerPhone?: string): Promise<Order[]> {
    if (!customerId && !customerPhone) {
      return [];
    }

    const qb = this.orderRepository.createQueryBuilder('order')
      .leftJoinAndSelect('order.items', 'items');

    const cleanPhone = (customerPhone || '').trim();
    const cleanId = (customerId || '').trim();

    if (cleanId && cleanPhone) {
      qb.where('(order.customerId = :cleanId OR order.customerPhone = :cleanPhone)', { cleanId, cleanPhone });
    } else if (cleanId) {
      qb.where('order.customerId = :cleanId', { cleanId });
    } else {
      qb.where('order.customerPhone = :cleanPhone', { cleanPhone });
    }

    return qb.orderBy('order.createdAt', 'DESC').getMany();
  }

  async findOne(id: string): Promise<Order> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    let order: Order | null = null;
    if (isUuid) {
      order = await this.orderRepository.findOne({ where: { id }, relations: ['items'] }).catch(() => null);
    }
    if (!order) {
      const clean = (id || '').toLowerCase().replace(/^ecomm-/, '').replace(/^out-/, '').replace(/^ob-/, '');
      const orders = await this.orderRepository.find({ relations: ['items'] }).catch(() => []);
      const matches = orders.filter(o => o.id.toLowerCase().startsWith(clean));
      if (/^[0-9a-f]{8}$/.test(clean) && matches.length > 1)
        throw new ConflictException('Mã đơn bị trùng. Dùng ID đầy đủ.');
      order = matches[0] || orders.find(o => {
        const oId = (o.id || '').toLowerCase();
        const oNote = (o.note || '').toLowerCase();
        return (
          oId === clean ||
          (clean && clean.length >= 4 && (oId.startsWith(clean) || clean.startsWith(oId))) ||
          (oNote && (oNote.includes(clean) || oNote.includes(id.toLowerCase())))
        );
      }) || null;
    }

    if (!order) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }
    const raw = await this.orderRepository.query('SELECT * FROM orders WHERE id = $1', [order.id]).catch(() => []);
    if (raw && raw[0]) {
      Object.assign(order, raw[0]);
    }
    return order;
  }

  private async releaseReservation(reservationId: string, actor: string) {
    const response = await fetch('http://localhost:3011/internal/inventory/release-reservation', {
      method: 'POST', headers: { 'x-warehouse-key': process.env.WAREHOUSE_INTERNAL_KEY || 'local-service', 'Content-Type': 'application/json' },
      body: JSON.stringify({ reservationId, actor }), signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new ConflictException('Cần đối chiếu với lô gốc trước khi hoàn kho.');
  }

  async resizeHold(id:string, input:{previous:string; revision:string; items:{sku:string; quantity:number; warehouseId:string}[]}) {
    return this.orderRepository.manager.transaction(async manager => {
      const order = await manager.findOne(Order,{where:{id},lock:{mode:'pessimistic_write'},loadEagerRelations:false});
      if (!order || order.reservationId !== id || order.status !== OrderStatus.PENDING || order.isPaid ||
          order.voucherCode || order.idempotencyKey?.startsWith('csv:') || order.note?.includes('[ĐIỀU CHUYỂN KHO:'))
        throw new ConflictException('Chỉ sửa đơn chưa thanh toán, chưa soạn, không dùng voucher, không nhập CSV hoặc điều chuyển.');
      const rows = await manager.find(OrderItem,{where:{order:{id}}});
      const quantities = new Map<string,number>();
      for (const line of input.items) {
        if (line.warehouseId !== order.assignedWarehouseCode || !Number.isSafeInteger(line.quantity) || line.quantity <= 0)
          throw new BadRequestException('Cần số lượng nguyên dương tại kho ban đầu.');
        quantities.set(line.sku,(quantities.get(line.sku) || 0) + line.quantity);
      }
      if (!rows.length || rows.length !== quantities.size || new Set(rows.map(r => r.sku || r.productId)).size !== rows.length)
        throw new BadRequestException('Kiểm tra lại số dòng và SKU trên đơn bán.');
      let total = Number(order.shippingFee);
      for (const row of rows) {
        row.quantity = quantities.get(row.sku || row.productId);
        if (!row.quantity || row.quantity > 2147483647) throw new BadRequestException('Số lượng không hợp lệ.');
        total += Number(row.price) * row.quantity;
      }
      if (!Number.isFinite(total) || total >= 1e10) throw new BadRequestException('Tổng tiền vượt giới hạn.');
      const res = await fetch(this.inventoryApi,{method:'POST',signal:AbortSignal.timeout(12000),
        headers:{'Content-Type':'application/json','x-warehouse-key':process.env.WAREHOUSE_INTERNAL_KEY || 'local-service'},
        body:JSON.stringify({...input,reservationId:id,action:'hold'})});
      const hold = await res.json();
      if (res.status >= 500) throw new ServiceUnavailableException();
      if (!res.ok) throw new ConflictException(hold.message);
      await manager.save(OrderItem,rows);
      await manager.update(Order,id,{totalAmount:total});
      return hold;
    });
  }

  async finishRestock(id: string, actor: string, warehouse?: string) {
    const order = await this.findOne(id);
    if (warehouse && warehouse !== order.assignedWarehouseCode)
      throw new BadRequestException('Đơn không thuộc kho được phân công.');
    if (order.restockStatus === 'RESTORED') return order;
    if (order.status !== OrderStatus.CANCELLED || !order.reservationId ||
        !['PENDING_RELEASE', 'WAITING_PUTAWAY'].includes(order.restockStatus))
      throw new BadRequestException('Cần đối chiếu phân bổ của đơn trước khi hoàn kho.');
    await this.releaseReservation(order.reservationId, actor);
    await this.orderRepository.update(order.id, { restockStatus: 'RESTORED' });
    return this.findOne(order.id);
  }

  async cancelOrder(id: string, body?: { reason?: string; cancelledBy?: string }): Promise<Order> {
    const target = await this.findOne(id);
    let cancelledBy = body?.cancelledBy && body.cancelledBy.toUpperCase() !== 'CUSTOMER' ? 'STAFF' : 'CUSTOMER';
    const previousStatus = target.status;
    await this.orderRepository.manager.transaction(async manager => {
      const order = await manager.findOne(Order, {
        where: { id: target.id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false,
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
      if (order.status === OrderStatus.CANCELLED) return order;
      const returned = [OrderStatus.FAILED_DELIVERY, OrderStatus.RETURN_TO_WAREHOUSE].includes(order.status);
      if (returned && cancelledBy !== 'STAFF')
        throw new BadRequestException('Đơn đang xử lý hàng hoàn tại kho.');
      const allowedStatuses = cancelledBy === 'STAFF'
        ? ['PENDING', 'PROCESSING', 'WAITING_TRANSFER', 'PICKING', 'PACKING', 'PACKED', 'CONFIRMED', 'READY_FOR_DELIVERY']
        : ['PENDING', 'PROCESSING', 'WAITING_TRANSFER', 'PICKING', 'PACKING'];
      if (!returned && !allowedStatuses.includes(order.status))
        throw new BadRequestException('Đơn đã đóng gói hoặc đã bàn giao. Vui lòng liên hệ bộ phận hỗ trợ.');
      if (await manager.findOneBy(CheckoutJob,{id:order.id}))
        throw new ConflictException('Đang đồng bộ phiếu kho. Vui lòng thử lại sau.');
      if (order.restockStatus !== 'CANCELLING') {
        order.restockStatus = 'CANCELLING';
        order.cancelReason = body?.reason?.trim() || 'Hủy đơn hàng';
        order.cancelledBy = cancelledBy;
        await manager.save(order);
      }
    });
    let saved = await this.orderRepository.manager.transaction(async manager => {
      const order = await manager.findOne(Order, {
        where:{id:target.id},lock:{mode:'pessimistic_write'},loadEagerRelations:false,
      });
      if (order.status === OrderStatus.CANCELLED) return order;
      if (order.restockStatus !== 'CANCELLING') throw new ConflictException('Kho đã từ chối hủy.');
      cancelledBy = order.cancelledBy;
      const returned = [OrderStatus.FAILED_DELIVERY,OrderStatus.RETURN_TO_WAREHOUSE].includes(order.status);
      const code = 'ECOMM-' + order.id.slice(0, 8).toUpperCase();
      const stop = await fetch(`http://localhost:3007/outbound-orders/${code}/stop-fulfillment`, {
        method: 'POST', headers: { 'x-warehouse-key': process.env.WAREHOUSE_INTERNAL_KEY || 'local-service', 'Content-Type': 'application/json' },
        body: JSON.stringify({ returned, allowPackedCancel: cancelledBy === 'STAFF' }), signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      if (!stop?.ok) {
        if (stop?.status === 409) {
          await manager.update(Order,order.id,{restockStatus:null,cancelReason:null,cancelledBy:null});
          return null;
        }
        throw new ServiceUnavailableException('Chưa xác nhận được việc dừng xuất kho. Hãy thử lại.');
      }
      const { picked } = await stop.json();
      const needsPutaway = picked || ['PACKING', 'PACKED', 'CONFIRMED', 'READY_FOR_DELIVERY'].includes(order.status);
      order.restockStatus = returned ? 'RETURN_QC' : !order.reservationId ? 'REVIEW' :
        needsPutaway ? 'WAITING_PUTAWAY' : 'PENDING_RELEASE';
      order.cancelledAt = new Date();
      order.cancelledBy = cancelledBy;
      order.status = OrderStatus.CANCELLED;
      if (order.isPaid && Number(order.totalAmount) > 0 && order.paymentMethod?.toLowerCase() !== 'cod') {
        const simulated = /^TXN\d{8}$/.test(order.transactionId || '');
        order.refundAmount = order.totalAmount;
        order.refundReference = 'REF-' + order.id;
        order.refundStatus = simulated ? 'SIMULATED_REFUNDED' : 'PENDING';
        if (simulated) order.refundedAt = new Date();
      }
      return manager.save(Order, order);
    });
    if (!saved) throw new ConflictException('Kho đã đóng gói, đang cập nhật hoặc điều chuyển. Cần liên hệ kho.');
    if (saved.restockStatus === 'PENDING_RELEASE') {
      try {
        await this.finishRestock(saved.id, 'ORDER_CANCEL');
      } catch (error) {
        this.logger.warn(`Đơn ${saved.id} chờ hoàn giữ hàng: ${error.message}`);
      }
    }
    saved = await this.findOne(saved.id);
    if (previousStatus === OrderStatus.CANCELLED) return saved;
    const cancelReason = saved.cancelReason;
    // 4. Phát sóng WebSocket đồng bộ thời gian thực cho Kho & Khách hàng
    try {
      this.orderGateway.emitOrderStatusUpdated(saved);
      this.orderGateway.broadcastEvent('order_cancelled', {
        orderId: saved.id,
        orderCode: `ECOMM-${saved.id.slice(0, 8).toUpperCase()}`,
        status: OrderStatus.CANCELLED,
        previousStatus,
        cancelReason,
        cancelledBy,
        cancelledAt: saved.cancelledAt,
        restockStatus: saved.restockStatus,
        refundStatus: saved.refundStatus,
        refundAmount: saved.refundAmount,
        warehouseCode: saved.assignedWarehouseCode || 'WH-006',
      });
      this.orderGateway.broadcastEvent('all_alerts', {
        channel: 'order_cancelled',
        message: `Đơn hàng ECOMM-${saved.id.slice(0, 8).toUpperCase()} đã bị hủy (${cancelReason}). Đã dừng xử lý xuất kho.`,
        data: saved,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {}

    return saved;
  }

  async updateStatus(id: string, status: OrderStatus, body?: any): Promise<Order> {
    const orders = await this.orderRepository.find({ order: { createdAt: 'DESC' } });
    const clean = (id || '').toLowerCase().replace(/^ecomm-/, '').replace(/^out-/, '').replace(/^ob-/, '');
    const rawTarget = (id || '').toLowerCase();

    let order = orders.find(
      o => {
        const oId = (o.id || '').toLowerCase();
        const oNote = (o.note || '').toLowerCase();
        return (
          oId === clean ||
          oId === rawTarget ||
          (clean && clean.length >= 4 && (oId.startsWith(clean) || clean.startsWith(oId))) ||
          (clean && clean.length >= 4 && (oId.includes(clean) || clean.includes(oId))) ||
          (oNote && (oNote.includes(clean) || oNote.includes(rawTarget)))
        );
      }
    );

    if (!order && body?.destination) {
      const dest = body.destination.toLowerCase().trim();
      order = orders.find(
        o => o.customerAddress && (o.customerAddress.toLowerCase().includes(dest) || dest.includes(o.customerAddress.toLowerCase())),
      );
    }

    if (!order && body?.orderCode) {
      const codeClean = String(body.orderCode).toLowerCase().replace(/^ecomm-/, '').replace(/^ob-/, '');
      order = orders.find(
        o => o.id.toLowerCase() === codeClean || (o.note && o.note.toLowerCase().includes(codeClean)),
      );
    }

    if (!order) {
      this.logger.warn(`[ORDER] Order ID ${id} not found in order-service repository.`);
      return null;
    }

    if (order) {
      if (status === OrderStatus.CANCELLED) {
        return this.cancelOrder(order.id, {
          reason: body?.reason || body?.failureReason || 'Hủy đơn hàng',
          cancelledBy: body?.cancelledBy || 'STAFF',
        });
      }

      if (order.status === OrderStatus.CANCELLED) throw new ConflictException("Đơn đã hủy, không thể tiếp tục xử lý.");
      // Tiếp nhận đơn hàng điều chuyển liên kho: Giữ ở trạng thái WAITING_TRANSFER (Chờ nhập điều chuyển)
      if (status === OrderStatus.PROCESSING || status === OrderStatus.PICKING) {
        const isTransferOrder = (order.note || '').includes('[CHỜ HÀNG ĐIỀU CHUYỂN]');
        if (isTransferOrder && body?.forcePicking !== true) {
          status = OrderStatus.WAITING_TRANSFER;
          const cleanId = order.id.slice(0, 8).toUpperCase();
          fetch(`http://localhost:3007/outbound-orders/ECOMM-${cleanId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'WAITING_TRANSFER' }),
          }).catch(() => {});
        }
      }

      // Khóa đổi tài xế nếu đơn hàng đang giao hoặc đã hoàn tất
      if (body?.driverId && order.assignedDriverId && body.driverId !== order.assignedDriverId) {
        const curStatus = (order.status || '').toUpperCase();
        if (['DELIVERING', 'SHIPPED', 'IN_TRANSIT', 'COMPLETED', 'DELIVERED'].includes(curStatus)) {
          throw new BadRequestException(
            `Đơn hàng #${order.id.slice(0, 8).toUpperCase()} đang ở trạng thái ${curStatus} (đang trên đường giao hoặc đã hoàn tất), đã khóa không thể thay đổi tài xế!`,
          );
        }
      }

      if (status) order.status = status;
      if (body?.clearDriver === true) {
        order.assignedDriverId = null as any;
        order.assignedDriverName = null as any;
        order.assignedDriverPhone = null as any;
        order.assignedDriverPlate = null as any;
        order.routeId = null as any;
        order.deliverySequence = null as any;
        order.failureReason = null as any;
        order.failurePhotoUrl = null as any;
      }
      if (body?.driverId) order.assignedDriverId = body.driverId;
      if (body?.driverName) order.assignedDriverName = body.driverName;
      if (body?.driverPhone) order.assignedDriverPhone = body.driverPhone;
      if (body?.driverPlate) order.assignedDriverPlate = body.driverPlate;
      if (body?.deliverySequence !== undefined) order.deliverySequence = Number(body.deliverySequence);
      if (body?.routeId !== undefined) order.routeId = body.routeId;
      if (body?.failureReason !== undefined) {
        order.failureReason = body.failureReason;
      } else if (status === OrderStatus.PACKED || status === OrderStatus.READY_FOR_DELIVERY || status === OrderStatus.DELIVERING) {
        order.failureReason = null as any;
      }

      if (body?.failurePhotoUrl !== undefined) {
        order.failurePhotoUrl = body.failurePhotoUrl;
      } else if (status === OrderStatus.PACKED || status === OrderStatus.READY_FOR_DELIVERY || status === OrderStatus.DELIVERING) {
        order.failurePhotoUrl = null as any;
      }
      if (body?.podPhotoUrl) order.podPhotoUrl = body.podPhotoUrl;
      if (body?.podSignature) order.podSignature = body.podSignature;
      if (body?.temperature) order.currentTemperature = body.temperature;
      if (status === OrderStatus.COMPLETED) {
        order.isPaid = true;
        order.codCollectedAmount = order.paymentMethod === 'source_prepaid' ? 0 : Number(order.totalAmount || 0);
        if (!order.codSettledStatus) {
          order.codSettledStatus = 'UNSETTLED';
        }
      }

      const saved = await this.orderRepository.manager.transaction(async manager => {
        const current = await manager.findOne(Order, {
          where: { id: order.id }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false,
        });
        if (!current || current.status === OrderStatus.CANCELLED) throw new ConflictException('Đơn đã hủy.');
        if (current.restockStatus === 'CANCELLING') throw new ConflictException('Đơn đang hủy.');
        // Status synchronization must not overwrite an edit with a stale eager item snapshot.
        delete order.items;
        order.totalAmount = current.totalAmount;
        return manager.save(Order, order);
      });
      try {
        this.orderGateway.emitOrderStatusUpdated(saved);
      } catch (e) {}
      return saved;
    }

    return order;
  }

  async assignDriver(
    id: string,
    dto: { driverId?: string; driverName?: string; driverPhone?: string; driverPlate?: string; status?: OrderStatus },
  ): Promise<Order> {
    const existing = await this.findOne(id).catch(() => null);
    if (existing) {
      const curStatus = (existing.status || '').toUpperCase();
      if (['DELIVERING', 'SHIPPED', 'IN_TRANSIT', 'COMPLETED', 'DELIVERED'].includes(curStatus)) {
        throw new BadRequestException(
          `Đơn hàng #${existing.id.slice(0, 8).toUpperCase()} đang ở trạng thái ${curStatus} (đang trên đường giao hoặc đã hoàn tất), đã khóa không thể thay đổi tài xế!`,
        );
      }
    }
    return this.updateStatus(id, dto.status || OrderStatus.DELIVERING, dto);
  }

  /**
   * TỰ ĐỘNG GOM ĐƠN & ĐIỀU PHỐI VRP (AI BATCH DISPATCH)
   */
  async autoDispatchVrp(warehouseCode = 'WH-006'): Promise<{
    message: string;
    totalOrdersProcessed: number;
    routes: VrpBatchRoute[];
  }> {
    const orders = await this.findAll(warehouseCode);
    const readyOrders = orders.filter(
      o => o.status === OrderStatus.CONFIRMED || o.status === OrderStatus.READY_FOR_DELIVERY,
    );

    if (readyOrders.length === 0) {
      return {
        message: 'Không có đơn hàng nào ĐÃ XUẤT KHO (CONFIRMED / SHIPPED / READY_FOR_DELIVERY) cần điều phối tại kho này. Đơn mới chỉ Đóng gói (PACKED) cần xác nhận xuất kho trước.',
        totalOrdersProcessed: 0,
        routes: [],
      };
    }

    const candidates: VrpOrderCandidate[] = readyOrders.map(o => ({
      id: o.id,
      orderCode: `ECOMM-${o.id.slice(0, 8).toUpperCase()}`,
      customerName: o.customerName || 'Khách Hàng C.T Mart',
      customerPhone: o.customerPhone || '0901234567',
      customerAddress: o.customerAddress || 'Gò Vấp, TP.HCM',
      latitude: o.shippingLat || 10.8385,
      longitude: o.shippingLng || 106.665,
      totalWeightKg: 2.5,
      totalAmount: Number(o.totalAmount || 0),
      storageType: 'COLD',
    }));

    const routes = this.vrpBatchingService.optimizeBatchRoutes(candidates, 10.8354, 106.6668, warehouseCode);

    // Cập nhật trạng thái sang READY_FOR_DELIVERY (Chờ giao hàng) và gán tài xế vào database PostgreSQL
    for (const route of routes) {
      for (const stop of route.stops) {
        await this.updateStatus(stop.orderId, OrderStatus.READY_FOR_DELIVERY, {
          driverId: route.assignedDriverId,
          driverName: route.assignedDriverName,
          driverPhone: route.assignedDriverPhone,
          driverPlate: route.assignedDriverPlate,
        });
      }
    }

    return {
      message: `Đã tự động gom ${candidates.length} đơn hàng thành ${routes.length} chuyến giao tối ưu VRP!`,
      totalOrdersProcessed: candidates.length,
      routes,
    };
  }

  /**
   * Lấy danh sách lộ trình VRP được tính toán tối ưu
   */
  async getBatchVrpRoutes(warehouseCode = 'WH-006'): Promise<VrpBatchRoute[]> {
    const orders = await this.findAll(warehouseCode);
    const activeOrders = orders.filter(o => o.status !== OrderStatus.COMPLETED && o.status !== OrderStatus.CANCELLED);

    const candidates: VrpOrderCandidate[] = activeOrders.map(o => ({
      id: o.id,
      orderCode: `ECOMM-${o.id.slice(0, 8).toUpperCase()}`,
      customerName: o.customerName || 'Khách Hàng C.T Mart',
      customerPhone: o.customerPhone || '0901234567',
      customerAddress: o.customerAddress || 'Gò Vấp, TP.HCM',
      latitude: o.shippingLat || 10.8385,
      longitude: o.shippingLng || 106.665,
      totalWeightKg: 2.5,
      totalAmount: Number(o.totalAmount || 0),
      storageType: 'COLD',
    }));

    return this.vrpBatchingService.optimizeBatchRoutes(candidates, 10.8354, 106.6668, warehouseCode);
  }

  /**
   * REVERSE LOGISTICS: Báo cáo giao hàng thất bại & xử lý hàng hoàn
   */
  async reportFailure(
    id: string,
    dto: { reason: string; photoUrl?: string; returnToWarehouse?: boolean },
  ): Promise<Order> {
    const targetStatus = dto.returnToWarehouse ? OrderStatus.RETURN_TO_WAREHOUSE : OrderStatus.FAILED_DELIVERY;

    const updated = await this.updateStatus(id, targetStatus, {
      failureReason: dto.reason,
      failurePhotoUrl: dto.photoUrl,
    });

    if (!updated) {
      this.logger.warn(`[ReverseLogistics] Không tìm thấy đơn #${id} trong order-service, chuyển tiếp cập nhật sang outbound-service.`);
      try {
        await fetch(`http://localhost:3007/outbound-orders/${id}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: targetStatus,
            failureReason: dto.reason,
            failurePhotoUrl: dto.photoUrl,
          }),
        });
      } catch (e) {}

      // Vẫn broadcast order_exception tới Control Tower
      try {
        this.orderGateway.server.emit('order_exception', {
          orderId: id,
          status: targetStatus,
          reason: dto.reason,
          photoUrl: dto.photoUrl,
          timestamp: new Date().toISOString(),
        });
      } catch (e) {}
      return { id, status: targetStatus } as any;
    }

    this.logger.warn(
      `[ReverseLogistics] Đơn #${updated.id.slice(0, 8)} giao thất bại: "${dto.reason}". Đã chuyển sang ${targetStatus}.`,
    );

    // Đồng bộ sang outbound-service (:3007)
    fetch(`http://localhost:3007/outbound-orders/ECOMM-${updated.id.slice(0, 8).toUpperCase()}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: targetStatus,
        failureReason: dto.reason,
        failurePhotoUrl: dto.photoUrl,
      }),
    }).catch(() => {});

    // Kích hoạt thông báo tới Control Tower Dashboard
    try {
      this.orderGateway.server.emit('order_exception', {
        orderId: updated.id,
        status: targetStatus,
        reason: dto.reason,
        photoUrl: dto.photoUrl,
        customerName: updated.customerName,
        customerAddress: updated.customerAddress,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {}

    return updated;
  }

  /**
   * IOT COLD-CHAIN TELEMETRY
   */
  processTelemetry(data: ColdChainTelemetry) {
    return this.coldChainMonitorService.processTelemetry(data);
  }

  getLiveDrivers() {
    return this.coldChainMonitorService.getAllLiveDrivers();
  }

  uploadPodImage(imageBase64: string, orderId: string, type: 'POD' | 'RETURN' = 'POD') {
    return this.s3StorageService.uploadImage(imageBase64, orderId, type);
  }

  /**
   * ĐỐI SOÁT & COD THEO SESSION TÀI XẾ TRONG NGÀY
   */
  async getDriverCodSummary(
    driverId: string,
    dateStr?: string,
    startDateStr?: string,
    endDateStr?: string,
  ) {
    const cleanDriverId = (driverId || '').trim();
    const toVnDateStr = (d: Date | string) =>
      new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10);
    const todayVn = toVnDateStr(new Date());
    const rangeStart = startDateStr || dateStr || todayVn;
    const rangeEnd = endDateStr || dateStr || todayVn;
    const targetDate = rangeEnd;

    const allOrders = await this.orderRepository.find({
      order: { createdAt: 'DESC' },
    });

    // Đồng bộ thêm các đơn được gán tài xế ở outbound-service (:3007) nhưng chưa kịp cập nhật assignedDriverId ở order-service
    const targetClean = cleanDriverId.replace(/\s+/g, '');
    const isSameDriver = (dId?: string | null, dPhone?: string | null, dName?: string | null) => {
      const assigned = (dId || '').trim();
      const phone = (dPhone || '').replace(/\s+/g, '');
      return (
        (assigned && assigned.toUpperCase() === cleanDriverId.toUpperCase()) ||
        (phone && phone === targetClean) ||
        (dName && dName.includes(cleanDriverId))
      );
    };

    const obMatchedIds = new Set<string>();
    try {
      const obUrl = (process.env.OUTBOUND_SERVICE_URL || 'http://localhost:3007') + '/outbound-orders?limit=500';
      const obRes = await fetch(obUrl, { signal: AbortSignal.timeout(4000) });
      if (obRes.ok) {
        const obData: any = await obRes.json();
        const obList: any[] = Array.isArray(obData) ? obData : (obData?.items || obData?.data || []);
        for (const ob of obList) {
          if (!isSameDriver(ob.assignedDriverId, ob.assignedDriverPhone, ob.assignedDriverName)) continue;
          const noteMatch = String(ob.notes || '').match(/\[(?:ORDER_)?ID:([^\]]+)\]/i);
          if (noteMatch?.[1]) obMatchedIds.add(noteMatch[1].toLowerCase().trim());
          const codeMatch = String(ob.orderCode || '').toUpperCase().match(/^ECOMM-([0-9A-F]{8})/);
          if (codeMatch?.[1]) obMatchedIds.add(codeMatch[1].toLowerCase());
        }
      }
    } catch {
      // Fallback silently to order-service DB
    }

    const driverOrders = allOrders.filter(o => {
      if (isSameDriver(o.assignedDriverId, o.assignedDriverPhone, o.assignedDriverName)) return true;
      const oid = o.id.toLowerCase();
      return obMatchedIds.has(oid) || obMatchedIds.has(oid.slice(0, 8));
    });

    const shiftOrders = driverOrders.filter(o => {
      const effectiveDate = toVnDateStr(o.updatedAt || o.createdAt);
      const createDate = toVnDateStr(o.createdAt);
      const inRange = (d: string) => d >= rangeStart && d <= rangeEnd;
      // Đơn đã hoàn tất / thất bại xét theo ngày cập nhật hoàn tất; đơn khác xét theo ngày tạo hoặc cập nhật
      if (
        o.status === OrderStatus.COMPLETED ||
        o.status === OrderStatus.FAILED_DELIVERY ||
        o.status === OrderStatus.RETURN_TO_WAREHOUSE
      ) {
        return inRange(effectiveDate);
      }
      return inRange(effectiveDate) || inRange(createDate);
    });

    const completedOrders = shiftOrders.filter(o => o.status === OrderStatus.COMPLETED);
    const failedOrders = shiftOrders.filter(
      o => o.status === OrderStatus.FAILED_DELIVERY || o.status === OrderStatus.RETURN_TO_WAREHOUSE,
    );
    const deliveringOrders = shiftOrders.filter(
      o => o.status === OrderStatus.DELIVERING || o.status === OrderStatus.READY_FOR_DELIVERY,
    );

    const totalCodCollected = completedOrders.reduce((sum, o) => {
      const isCod = String(o.paymentMethod || 'cod').toLowerCase() === 'cod';
      if (!isCod) return sum;
      const amt = Number(o.codCollectedAmount || o.totalAmount || 0);
      return sum + amt;
    }, 0);

    const allSettlements = await this.codSettlementRepository.find({
      where: { driverId: cleanDriverId },
      order: { createdAt: 'DESC' },
    }).catch(() => [] as CodSettlement[]);

    const settlements = allSettlements.filter(
      (s) => s.shiftDate >= rangeStart && s.shiftDate <= rangeEnd,
    );
    const totalSettled = settlements
      .filter((s) => s.status !== 'PENDING_CASHIER')
      .reduce((sum, s) => sum + Number(s.settledAmount || 0), 0);
    const remainingCod = Math.max(0, totalCodCollected - totalSettled);

    const mapOrderDto = (o: typeof allOrders[number]) => ({
      id: o.id,
      orderCode: `ECOMM-${o.id.slice(0, 8).toUpperCase()}`,
      customerName: o.customerName || 'Khách Hàng',
      customerPhone: o.customerPhone || '',
      customerAddress: o.customerAddress || '',
      totalAmount: Number(o.totalAmount || 0),
      codCollectedAmount: Number(o.codCollectedAmount || 0),
      paymentMethod: o.paymentMethod || 'COD',
      status: o.status,
      isPaid: Boolean(o.isPaid),
      codSettledStatus: o.codSettledStatus || (o.isPaid ? 'UNSETTLED' : 'PENDING'),
      podPhotoUrl: o.podPhotoUrl || null,
      failureReason: (o as any).failureReason || (o as any).notes || '',
      completedAt: o.updatedAt || o.createdAt,
    });

    return {
      driverId: cleanDriverId,
      shiftDate: targetDate,
      startDate: rangeStart,
      endDate: rangeEnd,
      totalAssignedOrders: shiftOrders.length,
      completedOrdersCount: completedOrders.length,
      failedOrdersCount: failedOrders.length,
      deliveringOrdersCount: deliveringOrders.length,
      totalCodCollected,
      totalSettled,
      remainingCod,
      settlements,
      orders: completedOrders.map(mapOrderDto),
      failedOrders: failedOrders.map(mapOrderDto),
    };
  }

  async settleDriverCod(dto: {
    driverId: string;
    driverName?: string;
    warehouseCode?: string;
    shiftDate?: string;
    amount: number;
    paymentMethod?: string;
    status?: string;
    notes?: string;
  }) {
    const settleAmount = Number(dto.amount);
    if (!Number.isFinite(settleAmount) || settleAmount <= 0) {
      throw new BadRequestException('Số tiền nộp COD phải lớn hơn 0');
    }
    const shiftDate = dto.shiftDate || new Date().toISOString().slice(0, 10);
    const targetStatus = dto.status === 'PENDING_CASHIER' ? 'PENDING_CASHIER' : 'CONFIRMED';

    // If cashier is confirming, promote any existing PENDING_CASHIER handover for this driver
    if (targetStatus === 'CONFIRMED') {
      const existingPending = await this.codSettlementRepository.findOne({
        where: { driverId: dto.driverId, status: 'PENDING_CASHIER' },
        order: { createdAt: 'DESC' },
      }).catch(() => null);

      if (existingPending) {
        existingPending.settledAmount = settleAmount;
        existingPending.totalCodAmount = settleAmount;
        existingPending.paymentMethod = dto.paymentMethod || existingPending.paymentMethod;
        existingPending.status = 'CONFIRMED';
        existingPending.notes = dto.notes || existingPending.notes;
        const confirmed = await this.codSettlementRepository.save(existingPending);
        try {
          const summaryForMark = await this.getDriverCodSummary(dto.driverId, shiftDate);
          const matchedIds = new Set((summaryForMark.orders || []).map((o: any) => o.id));
          const allOrders = await this.orderRepository.find();
          for (const order of allOrders) {
            if (
              (order.assignedDriverId === dto.driverId || matchedIds.has(order.id)) &&
              order.status === OrderStatus.COMPLETED &&
              order.codSettledStatus !== 'SETTLED'
            ) {
              order.codSettledStatus = 'SETTLED';
              order.codSettledAt = new Date();
              await this.orderRepository.save(order);
            }
          }
        } catch (e) {}
        this.orderGateway.broadcastEvent('cod_settled', {
          driverId: dto.driverId,
          shiftDate,
          status: 'CONFIRMED',
          settledAmount: settleAmount,
          settlementCode: confirmed.settlementCode,
        });
        return { success: true, settlement: confirmed };
      }
    }

    const summary = await this.getDriverCodSummary(dto.driverId, shiftDate);
    if (summary.remainingCod > 0 && settleAmount > summary.remainingCod) {
      throw new BadRequestException(
        `Số tiền nộp (${settleAmount.toLocaleString('vi-VN')}đ) vượt quá công nợ COD còn lại (${summary.remainingCod.toLocaleString('vi-VN')}đ)`,
      );
    }
    const settlementCode = `SETTLE-${shiftDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

    const settlement = this.codSettlementRepository.create({
      settlementCode,
      driverId: dto.driverId,
      driverName: dto.driverName || 'Tài xế C.T Mart',
      warehouseCode: dto.warehouseCode || 'WH-006',
      shiftDate,
      settledAmount: Number(dto.amount || 0),
      totalCodAmount: Number(dto.amount || 0),
      paymentMethod: dto.paymentMethod || 'VIETQR_TRANSFER',
      status: targetStatus,
      notes: dto.notes || 'Bàn giao tiền COD ca làm việc',
    });

    const saved = await this.codSettlementRepository.save(settlement);

    // Only mark orders settled once cashier confirms
    if (targetStatus === 'CONFIRMED') {
      try {
        const matchedIds = new Set((summary.orders || []).map((o: any) => o.id));
        const allOrders = await this.orderRepository.find();
        for (const order of allOrders) {
          if (
            (order.assignedDriverId === dto.driverId || matchedIds.has(order.id)) &&
            order.status === OrderStatus.COMPLETED &&
            order.codSettledStatus !== 'SETTLED'
          ) {
            order.codSettledStatus = 'SETTLED';
            order.codSettledAt = new Date();
            await this.orderRepository.save(order);
          }
        }
      } catch (e) {}
    }

    this.orderGateway.broadcastEvent('cod_settled', {
      driverId: dto.driverId,
      shiftDate,
      status: targetStatus,
      settledAmount: settleAmount,
      settlementCode: saved.settlementCode,
    });

    return saved;
  }

  /**
   * BÁO CÁO ĐỐI SOÁT COD TOÀN DIỆN CHO KẾ TOÁN & NHÂN VIÊN ĐIỀU PHỐI KHO
   */
  async getCodReconciliationReport(filter: {
    startDate?: string;
    endDate?: string;
    warehouseCode?: string;
    driverId?: string;
    status?: string;
  }) {
    const allOrders = await this.orderRepository.find({
      relations: ['items'],
      order: { updatedAt: 'DESC' },
    });

    const allSettlements = await this.codSettlementRepository.find({
      order: { createdAt: 'DESC' },
    }).catch(() => [] as CodSettlement[]);

    const start = filter.startDate ? new Date(filter.startDate + 'T00:00:00.000+07:00') : null;
    const end = filter.endDate ? new Date(filter.endDate + 'T23:59:59.999+07:00') : null;

    // Filter orders
    const filteredOrders = allOrders.filter(o => {
      const orderTime = new Date(o.updatedAt || o.createdAt);
      if (start && orderTime < start) return false;
      if (end && orderTime > end) return false;

      if (filter.warehouseCode && filter.warehouseCode !== 'ALL') {
        const wh = filter.warehouseCode.toUpperCase();
        const oWh = (o.assignedWarehouseCode || o.assignedWarehouseId || '').toUpperCase();
        const oName = (o.assignedWarehouseName || '').toUpperCase();
        if (oWh !== wh && !oName.includes(wh)) return false;
      }

      if (filter.driverId && filter.driverId !== 'ALL') {
        const dId = filter.driverId.toUpperCase();
        const oDriverId = (o.assignedDriverId || '').toUpperCase();
        const oDriverPhone = (o.assignedDriverPhone || '').replace(/\D/g, '');
        const oDriverName = (o.assignedDriverName || '').toLowerCase();
        const matches = oDriverId === dId || oDriverPhone.includes(dId) || oDriverName.includes(filter.driverId.toLowerCase());
        if (!matches) return false;
      }

      if (filter.status && filter.status !== 'ALL') {
        const isSettled = o.codSettledStatus === 'SETTLED';
        if (filter.status === 'SETTLED' && !isSettled) return false;
        if (filter.status === 'UNSETTLED' && isSettled) return false;
      }

      return true;
    });

    // Settlements within filter
    const filteredSettlements = allSettlements.filter(s => {
      const sTime = new Date(s.createdAt);
      if (start && sTime < start) return false;
      if (end && sTime > end) return false;

      if (filter.warehouseCode && filter.warehouseCode !== 'ALL') {
        if (s.warehouseCode && s.warehouseCode !== filter.warehouseCode) return false;
      }
      if (filter.driverId && filter.driverId !== 'ALL') {
        if (s.driverId && s.driverId !== filter.driverId) return false;
      }
      return true;
    });

    // Standard Driver Roster
    const driverFleet: Record<string, {
      id: string;
      name: string;
      phone: string;
      plate: string;
      vehicleType: string;
      warehouseCode: string;
      warehouseName: string;
    }> = {
      'NV-GV05': { id: 'NV-GV05', name: 'Võ Minh Trí', phone: '0977 112 233', plate: '59-V1 888.99', vehicleType: 'Xe Máy Thùng Lạnh', warehouseCode: 'WH-006', warehouseName: 'Kho Gò Vấp' },
      'NV-TK01': { id: 'NV-TK01', name: 'Đặng Hoàng Phúc', phone: '0944 778 899', plate: '51D-892.45', vehicleType: 'Xe Tải Lạnh 2.5 Tấn', warehouseCode: 'WH-006', warehouseName: 'Kho Gò Vấp' },
      'NV-VAN01': { id: 'NV-VAN01', name: 'Phan Hữu Nam', phone: '0918 776 655', plate: '51C-734.12', vehicleType: 'Xe Bán Tải 1.5 Tấn', warehouseCode: 'WH-006', warehouseName: 'Kho Gò Vấp' },
      'NV-GV06': { id: 'NV-GV06', name: 'Nguyễn Văn Hùng', phone: '0909 888 111', plate: '59-G2 688.39', vehicleType: 'Xe Máy Siêu Tốc', warehouseCode: 'WH-006', warehouseName: 'Kho Gò Vấp' },
      'NV-BT01': { id: 'NV-BT01', name: 'Bùi Hoàng Long', phone: '0988 112 244', plate: '59-S2 555.66', vehicleType: 'Xe Máy Thùng Lạnh', warehouseCode: 'WH-002', warehouseName: 'Kho Bình Thạnh' },
      'NV-TB01': { id: 'NV-TB01', name: 'Trương Gia Huy', phone: '0977 223 344', plate: '59-H1 333.22', vehicleType: 'Xe Máy Thùng Lạnh', warehouseCode: 'WH-003', warehouseName: 'Kho Tân Bình' },
    };

    // Aggregate statistics per driver
    const driverStatsMap: Record<string, any> = {};

    Object.values(driverFleet).forEach(d => {
      if (filter.warehouseCode && filter.warehouseCode !== 'ALL' && d.warehouseCode !== filter.warehouseCode) {
        return;
      }
      if (filter.driverId && filter.driverId !== 'ALL' && d.id !== filter.driverId) {
        return;
      }
      driverStatsMap[d.id] = {
        ...d,
        totalOrdersCount: 0,
        completedOrdersCount: 0,
        failedOrdersCount: 0,
        codCollected: 0,
        codSettled: 0,
        remainingCod: 0,
        status: 'SETTLED',
        lastSettlementDate: null,
      };
    });

    // Populate with actual orders
    filteredOrders.forEach(o => {
      const dId = o.assignedDriverId || 'NV-GV05';
      if (!driverStatsMap[dId]) {
        driverStatsMap[dId] = {
          id: dId,
          name: o.assignedDriverName || 'Tài xế giao hàng',
          phone: o.assignedDriverPhone || '0901234567',
          plate: '59-X1 999.99',
          vehicleType: 'Xe Máy Thùng Lạnh',
          warehouseCode: o.assignedWarehouseCode || 'WH-006',
          warehouseName: o.assignedWarehouseName || 'Kho Gò Vấp',
          totalOrdersCount: 0,
          completedOrdersCount: 0,
          failedOrdersCount: 0,
          codCollected: 0,
          codSettled: 0,
          remainingCod: 0,
          status: 'SETTLED',
          lastSettlementDate: null,
        };
      }

      const d = driverStatsMap[dId];
      d.totalOrdersCount++;
      const isCodOrder =
        ((o.paymentMethod || '').toLowerCase() === 'cod' || Number(o.codCollectedAmount || 0) > 0 || !o.isPaid) &&
        (o.paymentMethod || '').toLowerCase() !== 'source_prepaid';
      if (o.status === OrderStatus.COMPLETED) {
        d.completedOrdersCount++;
        const amt = Number(o.codCollectedAmount || o.totalAmount || 0);
        if (isCodOrder && amt > 0) {
          d.codCollected += amt;
        }
      } else if (o.status === OrderStatus.FAILED_DELIVERY || o.status === OrderStatus.RETURN_TO_WAREHOUSE) {
        d.failedOrdersCount++;
      }
    });

    // Populate settled amounts from confirmed settlements only
    filteredSettlements.forEach(s => {
      if (s.status === 'PENDING_CASHIER') return;
      const d = driverStatsMap[s.driverId];
      if (d) {
        d.codSettled += Number(s.settledAmount || 0);
        d.lastSettlementDate = s.shiftDate || s.createdAt;
      }
    });

    // Compute remaining COD & status for each driver
    Object.values(driverStatsMap).forEach((d: any) => {
      d.remainingCod = Math.max(0, d.codCollected - d.codSettled);
      d.status = d.remainingCod <= 0 ? 'SETTLED' : 'PENDING';
    });

    const driversReport = Object.values(driverStatsMap);

    // Compute Grand Totals
    const totalCodCollected = driversReport.reduce((acc, d) => acc + d.codCollected, 0);
    const totalSettled = driversReport.reduce((acc, d) => acc + d.codSettled, 0);
    const totalRemaining = driversReport.reduce((acc, d) => acc + d.remainingCod, 0);
    const totalCodOrders = filteredOrders.filter(o => {
      const isCod =
        ((o.paymentMethod || '').toLowerCase() === 'cod' || Number(o.codCollectedAmount || 0) > 0 || !o.isPaid) &&
        (o.paymentMethod || '').toLowerCase() !== 'source_prepaid';
      return isCod && Number(o.codCollectedAmount || o.totalAmount || 0) > 0;
    }).length;
    const settledOrdersCount = filteredOrders.filter(o => o.codSettledStatus === 'SETTLED').length;
    const pendingOrdersCount = Math.max(0, totalCodOrders - settledOrdersCount);

    const settlementRate = totalCodCollected > 0 
      ? Number(((totalSettled / totalCodCollected) * 100).toFixed(1))
      : 100;

    // Formatted detailed order items
    const ordersList = filteredOrders.map(o => {
      const isCod =
        ((o.paymentMethod || '').toLowerCase() === 'cod' || Number(o.codCollectedAmount || 0) > 0 || !o.isPaid) &&
        (o.paymentMethod || '').toLowerCase() !== 'source_prepaid';
      const codVal = isCod ? Number(o.codCollectedAmount || o.totalAmount || 0) : 0;
      return {
        id: o.id,
        orderCode: `ECOMM-${o.id.slice(0, 8).toUpperCase()}`,
        customerName: o.customerName || 'Khách Hàng C.T Mart',
        customerPhone: o.customerPhone || '0901234567',
        customerAddress: o.customerAddress || 'Gò Vấp, TP.HCM',
        assignedDriverId: o.assignedDriverId || 'NV-GV05',
        assignedDriverName: o.assignedDriverName || 'Võ Minh Trí',
        assignedDriverPhone: o.assignedDriverPhone || '0977 112 233',
        assignedWarehouseCode: o.assignedWarehouseCode || 'WH-006',
        totalAmount: Number(o.totalAmount || 0),
        codAmount: codVal,
        paymentMethod: codVal > 0 ? 'cod' : (o.paymentMethod || 'cod'),
        orderStatus: o.status,
        codSettledStatus: o.codSettledStatus || (codVal > 0 ? 'UNSETTLED' : 'SETTLED'),
        codSettledAt: o.codSettledAt,
        podPhotoUrl: o.podPhotoUrl,
        completedAt: o.updatedAt || o.createdAt,
        createdAt: o.createdAt,
      };
    });

    return {
      summary: {
        totalCodCollected,
        totalSettled,
        totalRemaining,
        totalCodOrders,
        settledOrdersCount,
        pendingOrdersCount,
        settlementRate: Math.min(100, settlementRate),
        filter: {
          startDate: filter.startDate || 'Tất cả',
          endDate: filter.endDate || 'Tất cả',
          warehouseCode: filter.warehouseCode || 'ALL',
          driverId: filter.driverId || 'ALL',
          status: filter.status || 'ALL',
        },
      },
      drivers: driversReport,
      orders: ordersList,
      settlements: filteredSettlements,
    };
  }

  /**
   * Stream / Proxy ảnh chụp giao hàng POD an toàn cho Web & Mobile
   */
  async streamPodPhoto(filename: string, res: Response) {
    const cleanName = decodeURIComponent(filename || '').replace(/^(\/|\\)+/, '');
    const localCandidates = [
      path.join(process.cwd(), 'uploads', cleanName),
      path.join(process.cwd(), 'uploads', 'proof-of-delivery', path.basename(cleanName)),
      path.join(process.cwd(), 'uploads', 'return-exceptions', path.basename(cleanName)),
    ];

    for (const p of localCandidates) {
      if (fs.existsSync(p)) {
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return fs.createReadStream(p).pipe(res);
      }
    }

    if (this.s3StorageService.hasS3Client()) {
      try {
        const stream = await this.s3StorageService.getObjectStream(cleanName);
        if (stream) {
          res.setHeader('Content-Type', 'image/jpeg');
          res.setHeader('Cache-Control', 'public, max-age=86400');
          return (stream as any).pipe(res);
        }
      } catch (e) {}
    }

    // Fallback ảnh xác nhận bàn giao thực phẩm sạch chuẩn
    return res.redirect('https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=800&q=80');
  }
}
