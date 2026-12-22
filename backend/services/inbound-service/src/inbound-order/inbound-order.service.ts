import { Like } from 'typeorm';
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
  quarantineStatus,
  quantity,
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
    const orders = await this.orderRepo.find({ where: whereCondition, order: { createdAt: 'DESC' } });
    for (const po of orders.filter(o => o.status === 'PURCHASE_OPEN')) {
      const deliveries = orders.filter(o => o.purchaseOrderId === po.id);
      const balance = this.balance(po, deliveries);
      Object.assign(po, {balance, deliveries: deliveries.map(o => ({code:o.orderCode, status:o.status}))});
      if (balance.every(i => !i.remaining && !i.pending)) po.status = 'PURCHASE_CLOSED';
    }
    return orders;
  }

  async findOne(id: string): Promise<InboundOrder> {
    return this.orderRepo.findOne({ where: { id } });
  }

  async authorizedWarehouse(auth: string, requested?: string) {
    const actor = await this.operator(auth);
    if (actor.warehouse && requested && requested !== 'ALL' && requested !== actor.warehouse)
      throw new ForbiddenException('Không thể xem phiếu của kho khác.');
    return actor.warehouse || (requested === 'ALL' ? undefined : requested);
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
    if (user.role !== 'ADMIN' && !user.warehouseCode) throw new ForbiddenException('Tài khoản chưa được phân kho.');
    return { id: user.id || user.sub || user.email, role: user.role, name: user.name || user.email, warehouse: user.role === 'ADMIN' ? null : user.warehouseCode };
  }

  private event(actor: {id:string; name:string; role:string} | null, action:string, detail = '') {
    return {at: new Date().toISOString(), actor: actor?.name || 'Hệ thống', actorId: actor?.id || 'SYSTEM',
      role: actor?.role || 'SYSTEM', action, detail};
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
    const purchase = dto.purchaseOnly === true;
    if (purchase && (automated || dto.transactionType !== 'NHAP_MUA_NCC' ||
        !['ADMIN','WAREHOUSE_MANAGER'].includes(actor?.role)))
      throw new ForbiddenException('Chỉ quản lý được lập đơn đặt mua.');
    const transactionType = validateHeader(purchase ? { ...dto, delivererName: 'PO', invoiceNumber: orderCode,
      invoiceDate: new Date().toISOString().slice(0,10) } : dto);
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
          || !Number.isFinite(expectedQuantity) || expectedQuantity <= 0 || expectedQuantity > 999999999999
        )
          throw new BadRequestException(`Kiểm tra đơn vị và số lượng của ${sku} (${p.unit}).`);
        return this.itemRepo.create({
          sku: p.sku,
          productName: p.name,
          unit: p.unit,
          storageType: p.storageType,
          minTemp: p.minTemp ?? null,
          maxTemp: p.maxTemp ?? null,
          minShelfLifeDays: Math.max(1, p.minShelfLifeDays || 1),
          manufacturedDate: row.manufacturedDate ? day(row.manufacturedDate) : null,
          expectedQuantity,
          receivedQuantity: null,
          acceptedQuantity: null,
          unitPrice: quantity(row.unitPrice ?? 0, 'VND', `${sku} đơn giá`),
          status: 'PENDING',
          batchNumber: textValue(row.batchNumber) || null,
          expiryDate: !automated && row.expiryDate ? new Date(day(row.expiryDate)) : null,
        });
      }),
    );
    if (purchase && new Set(items.map(i => i.sku)).size !== items.length)
      throw new BadRequestException('Gộp mỗi SKU thành một dòng trên đơn mua. Tách lô khi nhận từng đợt.');
    const deliveryNote = transactionType === 'NHAP_MUA_NCC' ? textValue(dto.deliveryNote) : '';
    let returnKey: string | null = null;
    if (transactionType === 'HANG_TRA_LAI' && !automated) {
      const ref = textValue(dto.invoiceNumber).replace(/^(#|ECOMM-)/i, '').toLowerCase();
      if (!/^[a-f0-9]{8}(-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?$/.test(ref))
        throw new BadRequestException('Nhập mã đơn bán gốc, ví dụ ECOMM-1234ABCD.');
      const sale = await this.readCatalog((process.env.ORDER_SERVICE_URL || 'http://localhost:3004') + '/orders/' + ref);
      if (!sale?.id?.startsWith(ref) || sale.status !== 'COMPLETED' || sale.assignedWarehouseCode !== warehouseCode)
        throw new BadRequestException('Cần đơn đã giao thành công thuộc kho nhận. Hàng giao thất bại xử lý ở Điều phối.');
      const remaining = new Map<string, number>();
      const prices = new Map<string, number>();
      for (const line of sale.items) {
        const sku = line.sku || line.productId;
        remaining.set(sku, (remaining.get(sku) || 0) + Number(line.quantity));
        const price = Number(line.price);
        if (prices.has(sku) && prices.get(sku) !== price) throw new BadRequestException('SKU có nhiều đơn giá, cần đối chiếu đơn gốc.');
        prices.set(sku, price);
      }
      for (const item of items) {
        const left = (remaining.get(item.sku) || 0) - item.expectedQuantity;
        if (left < -0.00001) throw new BadRequestException(item.sku + ': số lượng trả vượt đơn gốc hoặc sai SKU.');
        remaining.set(item.sku, left);
        item.unitPrice = prices.get(item.sku);
      }
      supplierName = sale.customerName || supplierName;
      supplierId = sale.customerId || sale.id;
      returnKey = createHash('sha256').update('RETURN:' + sale.id).digest('hex');
    }
    if (transactionType === 'KIEM_KE_THUA')
      returnKey = createHash('sha256').update(JSON.stringify([transactionType,warehouseCode,textValue(dto.invoiceNumber).toUpperCase()])).digest('hex');
    if (transactionType === 'DIEU_CHUYEN' && !automated) {
      const code = textValue(dto.invoiceNumber);
      const source = await this.readCatalog((process.env.OUTBOUND_SERVICE_URL || 'http://localhost:3007') +
        '/outbound-orders/' + encodeURIComponent(code));
      if (source?.orderCode !== code || /^(ECOMM-|TRF-EXP-|DISP-|RTV-)/i.test(code) ||
          source.warehouseCode !== supplierId || !['CONFIRMED','SHIPPED','DELIVERED','COMPLETED'].includes(source.status))
        throw new BadRequestException('Cần phiếu đã xuất từ kho nguồn. Đơn điều chuyển tự động có phiếu nhận riêng.');
      const destination = String(source.destination || '').match(/WH-\d+/i)?.[0];
      if (destination && destination.toUpperCase() !== warehouseCode) throw new BadRequestException('Sai kho đích.');
      const quantities = new Map<string,number>();
      for (const line of source.items) quantities.set(line.sku,(quantities.get(line.sku)||0)+Number(line.pickedQuantity || line.requestedQuantity));
      for (const item of items) quantities.set(item.sku,(quantities.get(item.sku)||0)-item.expectedQuantity);
      if ([...quantities.values()].some(n=>!Number.isFinite(n)||Math.abs(n)>0.00001))
        throw new BadRequestException('Phải khớp SKU và số lượng trên phiếu xuất. Ghi nhận thiếu khi kiểm đếm.');
      returnKey = createHash('sha256').update('TRANSFER:' + source.id).digest('hex');
    }
    const invoiceNumClean = textValue(dto.invoiceNumber);
    if (!purchase && transactionType === 'NHAP_MUA_NCC' && invoiceNumClean) {
      await this.ensureUniqueSupplierInvoice(this.orderRepo, supplierId, invoiceNumClean);
    }
    const documentKey =
      !purchase && transactionType === 'NHAP_MUA_NCC' && invoiceNumClean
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
        : returnKey;
    const receiveNow = !purchase && !automated && dto.receiveNow === true;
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
      history: [this.event(actor, purchase ? 'Lập đơn đặt mua' : receiveNow ? 'Nhận hàng tại kho' : 'Tạo phiếu')],
      status: purchase ? 'PURCHASE_OPEN' : receiveNow ? 'RECEIVING' : 'PENDING',
      arrivedAt: receiveNow ? new Date() : null,
      invoiceNumber: purchase ? null : textValue(dto.invoiceNumber),
      invoiceDate: dto.invoiceDate ? day(dto.invoiceDate) : null,
      delivererName: textValue(dto.delivererName),
      requestedBy: actor?.name || 'Hệ thống',
      notes: textValue(dto.notes),
      expectedDate: null,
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
        if (duplicate && returnKey) throw new ConflictException(`Chứng từ đã có phiếu nhập ${duplicate.orderCode}.`);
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

  // Open receipts reserve their expected amounts. A short delivery releases only the quantity still owed.
  private balance(po: InboundOrder, deliveries: InboundOrder[]) {
    return po.items.map(line => {
      let accepted = 0, pending = 0, closedShort = 0;
      for (const delivery of deliveries) {
        for (const row of delivery.items.filter(i => i.sku === line.sku)) {
          if (delivery.status === 'CANCELLED') continue;
          if (!done(delivery.status) && !['REJECTED','QUARANTINED','REJECTION_PENDING'].includes(delivery.status))
            pending += row.expectedQuantity;
          else {
            accepted += Number(row.acceptedQuantity || 0);
            if (row.shortageAction === 'CLOSE_SHORT') closedShort += Math.max(0,row.expectedQuantity - row.receivedQuantity);
          }
        }
      }
      return {sku:line.sku, accepted:+accepted.toFixed(3), pending:+pending.toFixed(3), closedShort:+closedShort.toFixed(3),
        remaining:+(line.expectedQuantity - accepted - pending - closedShort).toFixed(3)};
    });
  }

  private async ensureUniqueSupplierInvoice(
    repo: Repository<InboundOrder>,
    supplierId: string,
    invoiceNumber: string,
  ): Promise<void> {
    const cleanInvoice = invoiceNumber.trim();
    if (!supplierId || !cleanInvoice) return;
    const existing = await repo
      .createQueryBuilder('o')
      .where('o.supplierId = :supplierId', { supplierId })
      .andWhere('o.transactionType = :txType', { txType: 'NHAP_MUA_NCC' })
      .andWhere('LOWER(TRIM(o.invoiceNumber)) = LOWER(:inv)', { inv: cleanInvoice })
      .andWhere('o.status NOT IN (:...ignored)', { ignored: ['CANCELLED', 'REJECTED'] })
      .getOne();
    if (existing) {
      throw new ConflictException(
        `Số hóa đơn "${cleanInvoice}" của nhà cung cấp này đã tồn tại trên phiếu ${existing.orderCode}.`,
      );
    }
  }

  private async delivery(id: string, input: any, actor: Awaited<ReturnType<InboundOrderService['operator']>>) {
    return this.orderRepo.manager.transaction(async manager => {
      const repo = manager.getRepository(InboundOrder);
      const header = await repo.findOne({where:{id}, lock:{mode:'pessimistic_write'},loadEagerRelations:false});
      if (header?.status !== 'PURCHASE_OPEN') throw new ConflictException('Cần chọn đơn đặt mua đang mở.');
      if (actor.warehouse && header.warehouseCode !== actor.warehouse) throw new ForbiddenException('Sai kho nhận.');
      const po = await repo.findOneBy({id});
      const deliveries = await repo.findBy({purchaseOrderId:id});
      const deliveryNote = textValue(input.deliveryNote);
      if (!deliveryNote) throw new BadRequestException('Nhập mã phiếu giao của đợt này.');
      const balance = this.balance(po, deliveries);
      const invoiceNumber = textValue(input.invoiceNumber);
      if (invoiceNumber) {
        await this.ensureUniqueSupplierInvoice(repo, po.supplierId, invoiceNumber);
      }
      const invoiceDate = day(input.invoiceDate);
      const delivererName = textValue(input.delivererName);
      const documentKey = createHash('sha256').update(JSON.stringify([po.warehouseCode, po.supplierId,
        invoiceDate, invoiceNumber.toUpperCase(), deliveryNote.toUpperCase()])).digest('hex');
      const requestHash = createHash('sha256').update(JSON.stringify([id,documentKey,delivererName,input.items])).digest('hex');
      const prior = deliveries.find(d => d.deliveryNote.toUpperCase() === deliveryNote.toUpperCase());
      if (prior?.requestHash === requestHash) return prior;
      if (prior || po.revision !== input.revision) throw new ConflictException('Đợt giao trùng hoặc đơn đã thay đổi.');
      if (!Array.isArray(input.items)) throw new BadRequestException('Cần dòng hàng.');
      const items: InboundOrderItem[] = input.items.map(row => {
        const line = po.items.find(i => i.sku === row.sku);
        if (!line) throw new BadRequestException('SKU ngoài đơn mua.');
        const expectedQuantity = quantity(row.expectedQuantity,line.unit,line.sku);
        const b = balance.find(i => i.sku === line.sku);
        b.remaining = +(b.remaining - expectedQuantity).toFixed(3);
        if (b.remaining < 0) throw new BadRequestException(line.sku + ': vượt số lượng còn phải giao.');
        const {sku,productName,unit,unitPrice,storageType} = line;
        return this.itemRepo.create({sku,productName,unit,unitPrice,storageType,expectedQuantity,status:'PENDING'});
      });
      const {warehouseCode,warehouseId,supplierId,supplierName,supplierTaxCode,transactionType} = po;
      const data = {warehouseCode,warehouseId,supplierId,supplierName,supplierTaxCode,transactionType,
        invoiceNumber,invoiceDate,deliveryNote,delivererName,items};
      validateHeader(data);
      const orderCode = po.orderCode + '-D' + (deliveries.length + 1);
      const receipt = repo.create({...data, orderCode, purchaseOrderId:id, status:input.receiveNow === true ? 'RECEIVING' : 'PENDING', documentKey,requestHash,
        totalItems:items.length, totalQuantity:+items.reduce((sum,i)=>sum+i.expectedQuantity,0).toFixed(3),
        totalAmount:items.reduce((sum,i)=>sum+Math.round(i.expectedQuantity*Number(i.unitPrice)),0),
        requestedBy:actor.name,arrivedAt:input.receiveNow === true ? new Date() : null,history:[this.event(actor,input.receiveNow === true ? 'Nhận hàng tại kho' : 'Tạo đợt nhận',po.orderCode)]});
      po.history.push(this.event(actor,'Tạo đợt nhận',orderCode + ' · ' + deliveryNote));
      po.revision++;
      await repo.save(po);
      return repo.save(receipt);
    }).catch(err => {
      if (err.code === '23505') throw new ConflictException('Đã có phiếu nhận cho chứng từ này.');
      throw err;
    });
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

  async stopTransfer(key: string) {
    if (!/^[0-9A-F]{8}$/.test(key)) throw new BadRequestException('Mã điều chuyển không hợp lệ.');
    return this.orderRepo.manager.transaction(async manager => {
      const transfers = await manager.find(InboundOrder, {
        where: { orderCode: Like('TRF-IMP-' + key + '-%') },
        lock: { mode: 'pessimistic_write' }, loadEagerRelations: false,
      });
      for (const transfer of transfers) {
        if (transfer.status === 'CANCELLED') continue;
        if (transfer.status !== 'PENDING') throw new ConflictException('Kho đích đã nhận điều chuyển.');
        await manager.update(InboundOrder, transfer.id, { status: 'CANCELLED', revision: transfer.revision + 1 });
      }
      return { stopped: true };
    });
  }

  async updateStatus(
    id: string,
    status: string,
    options: any = {},
    authorization?: string,
  ): Promise<InboundOrder> {
    const actor = await this.operator(authorization);
    // Snapshot current SKU limits at count time, including receipts created before QC limits existed.
    const policies = new Map<string, any>();
    if (status === 'RETURN_INSPECTION' || status === 'QUALITY_CHECK' || status === 'STORING' || status === 'COMPLETED') {
      const current = await this.findOne(id);
      if (!current) throw new NotFoundException('Không tìm thấy phiếu nhập.');
      if (current.status === 'RECEIVING' || current.items.some(i => !i.minShelfLifeDays) &&
          ['QUALITY_CHECK', 'STORING'].includes(current.status)) {
        const base = process.env.PRODUCT_SERVICE_URL || 'http://localhost:3010';
        await Promise.all([...new Set(current.items.map(i => i.sku))].map(async sku => {
          policies.set(sku, await this.readCatalog(base + '/products/' + encodeURIComponent(sku)));
        }));
      }
    }
    let changed = false;
    if (status === 'DELIVERY') return this.delivery(id, options, actor);
    const order = await this.locked(id, (o) => {
      if (actor.warehouse && actor.warehouse !== o.warehouseCode)
        throw new ForbiddenException('Phiếu không thuộc kho được phân công.');
      if (o.transactionType === 'KIEM_KE_THUA' && ['COMPLETED','STORED'].includes(status) &&
          !['ADMIN','WAREHOUSE_MANAGER'].includes(actor.role))
        throw new ForbiddenException('Chỉ quản lý được duyệt ghi tồn kiểm kê thừa.');
      if (status === 'APPROVE_DISPOSAL' || status === 'RETURN_INSTEAD') {
        if (!['WAREHOUSE_MANAGER', 'ADMIN'].includes(actor.role)) throw new ForbiddenException('Cần quản lý kho phê duyệt.');
        if (o.status !== 'QUARANTINED' || o.revision !== options.revision)
          throw new ConflictException('Phiếu không còn chờ duyệt.');
        if (!textValue(options.reason)) throw new BadRequestException('Ghi căn cứ ra quyết định.');
        if (status === 'RETURN_INSTEAD') o.rejectionAction = 'QUARANTINE_FOR_RTV';
        else o.disposalApprovedBy = actor.name;
        o.history.push(this.event(actor, status === 'RETURN_INSTEAD' ? 'Chuyển trả NCC' : 'Duyệt tiêu hủy', textValue(options.reason)));
        o.status = 'REJECTION_PENDING';
        o.revision++;
        changed = true;
        return;
      }
      const revision = o.revision;
      const checking = o.status === 'QUALITY_CHECK';
      const counting = o.status === 'RECEIVING';
      const arriving = o.status === 'PENDING';
      for (const item of o.items) {
        const policy = policies.get(item.sku);
        if (policy) {
          item.minTemp = policy.minTemp ?? null;
          item.maxTemp = policy.maxTemp ?? null;
          item.minShelfLifeDays = Math.max(1, policy.minShelfLifeDays || 1);
        }
      }
      advance(o, { ...options, status });
      changed = revision !== o.revision;
      if (changed && arriving && o.status === 'RECEIVING') o.arrivedAt = new Date();
      if (changed) o.history.push(this.event(actor, o.status, o.items.map(i =>
        [i.sku, i.batchNumber, i.receivedQuantity, i.acceptedQuantity, i.measuredTemperature == null ? '' : i.measuredTemperature + '°C',
          i.returnCondition, i.returnReason, i.packageCondition, i.qcReason, i.varianceReason, i.shortageAction, i.scannedSlot].filter(v => v != null && v !== '').join(' · ')
      ).join(' / ')));
      if (changed && o.status === 'RECEIVING') o.checkedBy = o.countedBy = null;
      if (changed && counting) o.countedBy = actor.name;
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
      if (done(o.status) || ['QUARANTINED','REJECTION_PENDING'].includes(o.status)) return;
      if (o.status !== 'POSTING' || order.revision !== o.revision)
        throw new ConflictException('Phiếu đã thay đổi trong khi ghi tồn.');
      for (const item of o.items) {
        if (!item.acceptedQuantity) continue;
        item.lotCode = receipt.lines.find((l) => l.itemId === item.id).lotCode;
        item.status = 'STORED';
      }
      o.status = needsOutbound(o) ? quarantineStatus(o) : 'COMPLETED';
      o.history.push(this.event(null, 'Đã ghi tồn', receipt.lines.map(l => l.lotCode).join(', ')));
      o.receivedDate = new Date();
      o.revision++;
    });
  }

  private async resolveRejectedGoods(order: InboundOrder) {
    if (order.rejectionAction === 'DISPOSAL' && !order.disposalApprovedBy)
      throw new ForbiddenException('Chưa phê duyệt tiêu hủy.');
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
      headers: { 'Content-Type': 'application/json', 'x-warehouse-key': process.env.WAREHOUSE_INTERNAL_KEY || 'local-service' },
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
      o.history.push(this.event(null, 'Tạo phiếu xuất cách ly', result.orderCode));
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
