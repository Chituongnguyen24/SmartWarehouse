import { Reservation, Allocation } from './entities/reservation.entity';
import { createHash } from 'node:crypto';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { PostedReceipt } from './entities/posted-receipt.entity';
import { checkReceipt, verifyInbound, InventoryReceipt, ReceivingSlot } from './receipt';
import { Injectable, OnModuleInit, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Like, MoreThan } from 'typeorm';
import { Lot, LotStatus } from './entities/lot.entity';
import { Supplier, SupplierStatus, SupplierCategory } from './entities/supplier.entity';
import { StockMovement, MovementType } from './entities/stock-movement.entity';
import { ProductService } from '../product/product.service';
import { MLSpoilageService, MLPredictionResult } from './ml-spoilage.service';
import Redis from 'ioredis';

import { InventoryOutboxService } from '../outbox/outbox.service';

@Injectable()
export class InventoryService implements OnModuleInit {
  private redisClient: Redis;

  constructor(
    @InjectRepository(Lot)
    private lotRepository: Repository<Lot>,
    @InjectRepository(Supplier)
    private supplierRepository: Repository<Supplier>,
    @InjectRepository(StockMovement)
    private movementRepository: Repository<StockMovement>,
    private productService: ProductService,
    private mlSpoilageService: MLSpoilageService,
    private outboxService: InventoryOutboxService,
  ) {
    // Connect to Redis for publishing events with safe error handling
    this.redisClient = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT) || 6379,
      maxRetriesPerRequest: null,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 100, 3000),
    });

    this.redisClient.on('error', (err) => {
      console.warn(`[InventoryService] Redis connection warning: ${err.message}`);
    });
  }

  async onModuleInit() {
    console.log('[INVENTORY SERVICE] onModuleInit starting (async non-blocking)...');
    this.initializeData().catch((err) => {
      console.warn('[INVENTORY SERVICE] Background initialization warning:', err.message);
    });
  }

  private async initializeData() {
    // Keep zero-quantity lots for audit and reversals.
    // Seed default suppliers
    const defaultSuppliers = [
      {
        id: '11111111-1111-1111-1111-111111111111',
        code: 'SUP-001',
        name: 'Công ty Cổ phần Nông nghiệp Công nghệ cao Đà Lạt (Dalat Organic Farms)',
        shortName: 'Dalat Farms',
        contact: 'Nguyễn Văn Thịnh (Giám đốc Phân phối)',
        phone: '0901234567',
        email: 'procurement@dalatorganic.vn',
        taxCode: '5801234567',
        address: 'Số 12 Hùng Vương, Phường 10, TP. Đà Lạt, Lâm Đồng',
        category: 'RAU_CU_QUA',
        paymentTerms: 'Công nợ 15 ngày (Net 15)',
        rating: 4.9,
        leadTimeDays: 1,
        certifications: 'VietGAP, GlobalGAP, Organic USDA',
        notes: 'Xe tải thùng lạnh 2-4°C, cam kết giao hàng lúc 04:00 sáng hàng ngày để đảm bảo độ tươi mới.',
        status: SupplierStatus.ACTIVE,
      },
      {
        id: '22222222-2222-2222-2222-222222222222',
        code: 'SUP-002',
        name: 'Công ty Cổ phần Việt Nam Kỹ Nghệ Súc Sản (VISSAN)',
        shortName: 'Vissan Meat',
        contact: 'Trần Quang Khải (Phụ trách Kênh B2B)',
        phone: '0283844438',
        email: 'sales.b2b@vissan.com.vn',
        taxCode: '0300142823',
        address: '420 Nơ Trang Long, Phường 13, Quận Bình Thạnh, TP.HCM',
        category: 'THIT_CA_TUOI',
        paymentTerms: 'Công nợ 30 ngày (Net 30)',
        rating: 4.8,
        leadTimeDays: 1,
        certifications: 'ISO 22000, HACCP, Kiểm dịch Thú Y Cục ATTP',
        notes: 'Cung cấp thịt heo, thịt bò tươi đạt chuẩn làm mát 0-2°C và thịt chế biến đông lạnh.',
        status: SupplierStatus.ACTIVE,
      },
      {
        id: '33333333-3333-3333-3333-333333333333',
        code: 'SUP-003',
        name: 'Công ty Cổ phần Hàng Tiêu Dùng Masan (Masan Consumer)',
        shortName: 'Masan Consumer',
        contact: 'Lê Hoàng Nam (Trưởng nhóm Key Account)',
        phone: '0283827411',
        email: 'supplychain@masangroup.com',
        taxCode: '0302017440',
        address: 'Tòa nhà MPlaza Saigon, 39 Lê Duẩn, Phường Bến Nghé, Quận 1, TP.HCM',
        category: 'KHO_GIA_VI',
        paymentTerms: 'Công nợ 30 ngày (Net 30)',
        rating: 4.7,
        leadTimeDays: 2,
        certifications: 'FSSC 22000, ISO 9001:2015',
        notes: 'Nhà sản xuất nước mắm Nam Ngư, Chinsu, Mì Omachi, Kokomi, Tương ớt Chinsu, Xúc xích Ponnie.',
        status: SupplierStatus.ACTIVE,
      },
    ];

    for (const sup of defaultSuppliers) {
      const exists = await this.supplierRepository.findOneBy({ id: sup.id });
      if (!exists) {
        await this.supplierRepository.save(this.supplierRepository.create(sup));
        console.log(`Seeded supplier: [${sup.code}] ${sup.name}`);
      }
    }

    // Never recreate consumed lots during an ordinary service restart.
    if (process.env.SEED_DEMO_LOTS !== 'true' || await this.lotRepository.count()) return;
    // Seed some mock lots across the 4 HCMC warehouses to show FEFO & nearest warehouse logic working
    const today = new Date();
    
    // Fetch warehouses from warehouse-service to map their codes to database IDs
    const warehouseIdMap = {};
    let warehouses: any[] = [];
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch('http://localhost:3007/warehouses');
          if (res.ok) {
            warehouses = await res.json();
            break;
          }
        } catch (e) {
          // ignore
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      for (const wh of warehouses) {
        warehouseIdMap[wh.code] = wh.id;
      }
    } catch (err) {
      console.warn('[INVENTORY SERVICE] Failed to fetch warehouses from warehouse-service during seed.', err.message);
    }

    const seedWarehouseLots = [
      // WH-001 (HCM North - District 12)
      { warehouseCode: 'WH-001', sku: 'NOODLE-HAOHAO', quantity: 500, lotCode: 'LOT-NOODLE-WH1', zone: 'DRY', location: 'dry-shelf-A1', daysOffset: 60, riskScore: 0, status: LotStatus.NORMAL },
      { warehouseCode: 'WH-001', sku: 'BEEF-STEAK-US', quantity: 50, lotCode: 'LOT-BEEF-WH1', zone: 'FROZEN', location: 'frozen-shelf-A1', daysOffset: 30, riskScore: 0, status: LotStatus.NORMAL },

      // WH-002 (HCM East - Thu Duc)
      { warehouseCode: 'WH-002', sku: 'NOODLE-HAOHAO', quantity: 300, lotCode: 'LOT-NOODLE-WH2', zone: 'DRY', location: 'dry-shelf-A2', daysOffset: 90, riskScore: 0, status: LotStatus.NORMAL },
      { warehouseCode: 'WH-002', sku: 'BEEF-STEAK-US', quantity: 70, lotCode: 'LOT-BEEF-WH2', zone: 'FROZEN', location: 'frozen-shelf-A2', daysOffset: 45, riskScore: 0, status: LotStatus.NORMAL },

      // WH-003 (HCM West - Binh Chanh)
      { warehouseCode: 'WH-003', sku: 'NOODLE-HAOHAO', quantity: 400, lotCode: 'LOT-NOODLE-WH3', zone: 'DRY', location: 'dry-shelf-A1', daysOffset: 45, riskScore: 0, status: LotStatus.NORMAL },
      { warehouseCode: 'WH-003', sku: 'BEEF-STEAK-US', quantity: 30, lotCode: 'LOT-BEEF-WH3', zone: 'FROZEN', location: 'frozen-shelf-A1', daysOffset: 20, riskScore: 0, status: LotStatus.NORMAL },

      // WH-004 (HCM South - District 7)
      { warehouseCode: 'WH-004', sku: 'NOODLE-HAOHAO', quantity: 600, lotCode: 'LOT-NOODLE-WH4', zone: 'DRY', location: 'dry-shelf-A3', daysOffset: 120, riskScore: 0, status: LotStatus.NORMAL },
      { warehouseCode: 'WH-004', sku: 'BEEF-STEAK-US', quantity: 100, lotCode: 'LOT-BEEF-WH4', zone: 'FROZEN', location: 'frozen-shelf-A3', daysOffset: 60, riskScore: 0, status: LotStatus.NORMAL },

      // WH-005 (HCM Center-East - Binh Thạnh)
      { warehouseCode: 'WH-005', sku: 'NOODLE-HAOHAO', quantity: 450, lotCode: 'LOT-NOODLE-WH5', zone: 'DRY', location: 'dry-shelf-A1', daysOffset: 50, riskScore: 0, status: LotStatus.NORMAL },
      { warehouseCode: 'WH-005', sku: 'BEEF-STEAK-US', quantity: 40, lotCode: 'LOT-BEEF-WH5', zone: 'FROZEN', location: 'frozen-shelf-A1', daysOffset: 25, riskScore: 0, status: LotStatus.NORMAL },

      // WH-006 (HCM Northwest - Go Vap)
      { warehouseCode: 'WH-006', sku: 'NOODLE-HAOHAO', quantity: 250, lotCode: 'LOT-NOODLE-WH6', zone: 'DRY', location: 'dry-shelf-A1', daysOffset: 35, riskScore: 0, status: LotStatus.NORMAL },
      { warehouseCode: 'WH-006', sku: 'BEEF-STEAK-US', quantity: 60, lotCode: 'LOT-BEEF-WH6', zone: 'FROZEN', location: 'frozen-shelf-A1', daysOffset: 15, riskScore: 0, status: LotStatus.NORMAL },
    ];

    for (const lotData of seedWarehouseLots) {
      try {
        const exists = await this.lotRepository.findOneBy({ lotCode: lotData.lotCode });
        if (!exists) {
          const product = await this.productService.findOneBySku(lotData.sku);
          if (!product) {
            continue; // Bỏ qua nếu SKU không có trong DB
          }
          const expiry = new Date();
          expiry.setDate(today.getDate() + lotData.daysOffset);

          await this.importLot({
            lotCode: lotData.lotCode,
            sku: lotData.sku,
            supplierId: defaultSuppliers[0].id,
            expiryDate: expiry,
            quantity: lotData.quantity,
            zone: lotData.zone,
            location: lotData.location,
            riskScore: lotData.riskScore,
            status: lotData.status,
            createdBy: 'admin-id',
            warehouseId: warehouseIdMap[lotData.warehouseCode] || null,
            warehouseCode: lotData.warehouseCode,
          });
          console.log(`[INVENTORY SERVICE] Seeded lot ${lotData.lotCode} for warehouse ${lotData.warehouseCode}`);
        }
      } catch (err) {
        // Safe catch to ensure bootstrap never fails
      }
    }
    console.log('[INVENTORY SERVICE] onModuleInit finished successfully!');
  }

  async findMovements(limit = 100): Promise<StockMovement[]> {
    return this.movementRepository.find({
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  async findAllSuppliers(query?: { search?: string; status?: string; category?: string }): Promise<Supplier[]> {
    const qb = this.supplierRepository.createQueryBuilder('sup');

    if (query?.status && query.status !== 'ALL') {
      qb.andWhere('sup.status = :status', { status: query.status });
    }

    if (query?.category && query.category !== 'ALL') {
      qb.andWhere('sup.category = :category', { category: query.category });
    }

    if (query?.search && query.search.trim()) {
      const q = `%${query.search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(sup.name) LIKE :q OR LOWER(sup.shortName) LIKE :q OR LOWER(sup.code) LIKE :q OR LOWER(sup.taxCode) LIKE :q OR LOWER(sup.contact) LIKE :q OR sup.phone LIKE :q)',
        { q },
      );
    }

    qb.orderBy('sup.code', 'ASC').addOrderBy('sup.name', 'ASC');
    return qb.getMany();
  }

  async findSupplierById(id: string): Promise<any> {
    const supplier = await this.supplierRepository.findOneBy({ id });
    if (!supplier) {
      throw new NotFoundException(`Supplier with ID ${id} not found`);
    }

    const activeLotsCount = await this.lotRepository.count({
      where: { supplierId: supplier.id, status: In([LotStatus.NORMAL, LotStatus.AT_RISK]), remainingQty: MoreThan(0) },
    });
    const totalLotsCount = await this.lotRepository.count({
      where: { supplierId: supplier.id },
    });

    const previous = await this.lotRepository.createQueryBuilder('lot')
      .select('DISTINCT lot.productId', 'productId').where('lot.supplierId = :id', { id }).getRawMany();
    const mergedProductIds = Array.from(
      new Set([
        ...(Array.isArray(supplier.productIds) ? supplier.productIds : []),
        ...previous.map(r => r.productId),
      ].filter(Boolean)),
    );
    return {
      ...supplier,
      productIds: mergedProductIds,
      stats: {
        activeLotsCount,
        totalLotsCount,
      },
    };
  }

  private validateSupplierInput(dto: Partial<Supplier>, isCreate: boolean): void {
    if (isCreate || dto.code !== undefined) {
      const code = (dto.code || '').trim().toUpperCase();
      if (!code || !/^[A-Z0-9_-]{3,20}$/.test(code)) {
        throw new BadRequestException('Mã nhà cung cấp phải từ 3–20 ký tự (chữ in hoa, số, "-" hoặc "_").');
      }
      dto.code = code;
    }

    if (isCreate || dto.name !== undefined) {
      const name = (dto.name || '').trim();
      if (name.length < 3 || name.length > 200 || /^\d+$/.test(name)) {
        throw new BadRequestException('Tên nhà cung cấp phải từ 3–200 ký tự và không được chỉ gồm chữ số.');
      }
      dto.name = name;
    }

    if (dto.shortName !== undefined && dto.shortName !== null && dto.shortName.trim() !== '') {
      const shortName = dto.shortName.trim();
      if (shortName.length < 2 || shortName.length > 60) {
        throw new BadRequestException('Tên thương hiệu viết tắt phải từ 2–60 ký tự.');
      }
      dto.shortName = shortName;
    }

    if (isCreate || dto.contact !== undefined) {
      const contact = (dto.contact || '').trim();
      if (contact.length < 2 || contact.length > 100 || /^\d+$/.test(contact)) {
        throw new BadRequestException('Tên người liên hệ phải từ 2–100 ký tự và không được chỉ gồm chữ số.');
      }
      dto.contact = contact;
    }

    if (isCreate || dto.phone !== undefined) {
      const rawPhone = (dto.phone || '').replace(/[\s.-]/g, '');
      if (!rawPhone || !/^(0|\+84)[0-9]{8,10}$/.test(rawPhone)) {
        throw new BadRequestException('Số điện thoại liên hệ không hợp lệ (bắt đầu bằng 0 hoặc +84, 10–11 chữ số).');
      }
      dto.phone = rawPhone;
    }

    if (dto.email !== undefined && dto.email !== null && dto.email.trim() !== '') {
      const email = dto.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        throw new BadRequestException('Email nhà cung cấp không đúng định dạng.');
      }
      dto.email = email;
    }

    if (dto.taxCode !== undefined && dto.taxCode !== null && dto.taxCode.trim() !== '') {
      const taxCode = dto.taxCode.trim();
      if (!/^\d{10}(-\d{3})?$/.test(taxCode)) {
        throw new BadRequestException('Mã số thuế phải gồm 10 chữ số hoặc định dạng 10-3 (VD: 0300588569 hoặc 0300588569-001).');
      }
      dto.taxCode = taxCode;
    }

    if (isCreate || dto.address !== undefined) {
      const address = (dto.address || '').trim();
      if (address.length < 5 || address.length > 255) {
        throw new BadRequestException('Địa chỉ nhà cung cấp phải từ 5–255 ký tự.');
      }
      dto.address = address;
    }

    if (dto.leadTimeDays !== undefined) {
      const days = Number(dto.leadTimeDays);
      if (!Number.isInteger(days) || days < 1 || days > 60) {
        throw new BadRequestException('Thời gian giao hàng phải là số nguyên từ 1 đến 60 ngày.');
      }
      dto.leadTimeDays = days;
    }

    if (dto.rating !== undefined) {
      const rating = Number(dto.rating);
      if (Number.isNaN(rating) || rating < 1 || rating > 5) {
        throw new BadRequestException('Đánh giá chất lượng phải nằm trong khoảng 1.0 đến 5.0.');
      }
      dto.rating = rating;
    }
  }

  async createSupplier(dto: Partial<Supplier>): Promise<Supplier> {
    if (!dto.code || !dto.code.trim()) {
      const count = await this.supplierRepository.count();
      dto.code = `SUP-${String(count + 1).padStart(3, '0')}`;
    }
    this.validateSupplierInput(dto, true);

    const existing = await this.supplierRepository.findOneBy({ code: dto.code });
    if (existing) {
      throw new BadRequestException(`Mã nhà cung cấp "${dto.code}" đã tồn tại trong hệ thống.`);
    }

    if (dto.taxCode) {
      const dupTax = await this.supplierRepository.findOneBy({ taxCode: dto.taxCode });
      if (dupTax) {
        throw new BadRequestException(`Mã số thuế "${dto.taxCode}" đã được đăng ký cho NCC "${dupTax.code}".`);
      }
    }

    const supplier = this.supplierRepository.create({
      ...dto,
      productIds: Array.isArray(dto.productIds) ? Array.from(new Set(dto.productIds.map(String).filter(Boolean))) : [],
      rating: dto.rating ? Number(dto.rating) : 4.8,
      leadTimeDays: dto.leadTimeDays ? Number(dto.leadTimeDays) : 2,
      status: (dto.status as any) || SupplierStatus.ACTIVE,
    });

    return this.supplierRepository.save(supplier);
  }

  async updateSupplier(id: string, dto: Partial<Supplier>): Promise<Supplier> {
    const existing = await this.supplierRepository.findOneBy({ id });
    if (!existing) {
      throw new NotFoundException(`Supplier with ID ${id} not found`);
    }

    this.validateSupplierInput(dto, false);

    if (dto.code && dto.code !== existing.code) {
      const codeCheck = await this.supplierRepository.findOneBy({ code: dto.code });
      if (codeCheck && codeCheck.id !== id) {
        throw new BadRequestException(`Mã nhà cung cấp "${dto.code}" đã được sử dụng.`);
      }
    }

    if (dto.taxCode && dto.taxCode !== existing.taxCode) {
      const taxCheck = await this.supplierRepository.findOneBy({ taxCode: dto.taxCode });
      if (taxCheck && taxCheck.id !== id) {
        throw new BadRequestException(`Mã số thuế "${dto.taxCode}" đã được sử dụng cho NCC "${taxCheck.code}".`);
      }
    }

    await this.supplierRepository.update(id, {
      ...dto,
      productIds: dto.productIds !== undefined
        ? (Array.isArray(dto.productIds) ? Array.from(new Set(dto.productIds.map(String).filter(Boolean))) : [])
        : existing.productIds,
      rating: dto.rating !== undefined ? Number(dto.rating) : existing.rating,
      leadTimeDays: dto.leadTimeDays !== undefined ? Number(dto.leadTimeDays) : existing.leadTimeDays,
    });

    return this.supplierRepository.findOneByOrFail({ id });
  }

  async deleteSupplier(id: string): Promise<{ message: string; action: 'DELETED' | 'DEACTIVATED' }> {
    const lotCount = await this.lotRepository.count({ where: { supplierId: id } });
    if (lotCount > 0) {
      await this.supplierRepository.update(id, { status: SupplierStatus.INACTIVE });
      return {
        message: 'Nhà cung cấp đã có lịch sử lô hàng trong kho nên được chuyển sang trạng thái "Tạm ngưng" để đảm bảo tính toàn vẹn dữ liệu.',
        action: 'DEACTIVATED',
      };
    }
    await this.supplierRepository.delete(id);
    return {
      message: 'Đã xóa nhà cung cấp hoàn toàn khỏi hệ thống.',
      action: 'DELETED',
    };
  }

  private async invalidateLotsCache() {
    try {
      if (this.redisClient && this.redisClient.status === 'ready') {
        const keys = await this.redisClient.keys('cache:lots:*');
        if (keys.length > 0) {
          await this.redisClient.del(...keys);
          console.log(`[INVENTORY REDIS CACHE] 🧹 Invalidated ${keys.length} lots cache keys`);
        }
      }
    } catch (e) {
      console.warn('[INVENTORY REDIS CACHE] Failed to invalidate cache:', e.message);
    }
  }

  async findAllLots(options?: { warehouseCode?: string; zone?: string; limit?: number; search?: string }): Promise<Lot[]> {
    const cacheKey = `cache:lots:${options?.warehouseCode || 'ALL'}:${options?.zone || 'ALL'}:${options?.limit || 5000}:${options?.search || ''}`;

    // 1. Check Redis Cache
    try {
      if (this.redisClient && this.redisClient.status === 'ready') {
        const cached = await this.redisClient.get(cacheKey);
        if (cached) {
          return JSON.parse(cached);
        }
      }
    } catch (e) {
      // Fallback directly to DB
    }

    const query = this.lotRepository.createQueryBuilder('lot')
      .where('(lot.remainingQty > 0 OR lot.reservedQty > 0)');

    if (options?.warehouseCode) {
      query.andWhere('(lot.warehouseCode = :wh OR lot.warehouseId = :wh)', { wh: options.warehouseCode });
    }

    if (options?.zone) {
      query.andWhere('lot.zone = :zone', { zone: options.zone.toUpperCase() });
    }

    if (options?.search) {
      const searchPattern = `%${options.search}%`;
      query.andWhere('(lot.lotCode ILIKE :search OR lot.location ILIKE :search OR lot.productId ILIKE :search)', { search: searchPattern });
    }

    query.orderBy('lot.expiryDate', 'ASC');

    if (options?.limit && options.limit > 0) {
      query.take(options.limit);
    } else if (options?.warehouseCode) {
      query.take(5000);
    } else {
      query.take(5000);
    }

    const results = await query.getMany();

    // 2. Store in Redis with TTL 60 seconds
    try {
      if (this.redisClient && this.redisClient.status === 'ready') {
        await this.redisClient.set(cacheKey, JSON.stringify(results), 'EX', 60);
      }
    } catch (e) {
      // Ignore cache write error
    }

    return results;
  }

  async findLotsByProduct(productId: string): Promise<Lot[]> {
    return this.lotRepository.findBy({ productId });
  }

  async receivingSlots(warehouseCode: string): Promise<ReceivingSlot[]> {
    if (!warehouseCode) throw new BadRequestException('Thiếu mã kho');
    const base = process.env.WAREHOUSE_SERVICE_URL || 'http://localhost:3005';
    const result = await fetch(`${base}/storage-slots?warehouseCode=${encodeURIComponent(warehouseCode)}`,
      { signal: AbortSignal.timeout(6000) }).catch(() => null);
    if (!result?.ok) throw new ServiceUnavailableException('Chưa lấy được danh sách ô kệ từ dịch vụ kho.');
    const slots: ReceivingSlot[] = await result.json();
    const lots = await this.lotRepository.find({
      where: [{ warehouseCode, remainingQty: MoreThan(0) }, { warehouseCode, reservedQty: MoreThan(0) }],
      select: ['location', 'zone', 'remainingQty', 'reservedQty', 'productId'],
    });
    const uniqueProductIds = Array.from(new Set(lots.map(l => l.productId).filter(Boolean)));
    const productMap = new Map<string, { name: string; unit: string }>();
    await Promise.all(
      uniqueProductIds.map(async pid => {
        const p = await this.productService.findOneBySku(pid, true).catch(() => null);
        if (p) productMap.set(pid, { name: p.name || '', unit: p.unit || 'SP' });
      }),
    );

    const occupied = new Set(lots.map(l => l.location));
    const slotUsedKg = new Map<string, number>();
    const slotUsedVol = new Map<string, number>();
    for (const lot of lots) {
      const qty = Number(lot.remainingQty || 0) + Number(lot.reservedQty || 0);
      const pInfo = productMap.get(lot.productId);
      const spec = this.estimateUnitSpec(pInfo?.name || '', pInfo?.unit || '');
      slotUsedKg.set(lot.location, (slotUsedKg.get(lot.location) || 0) + qty * spec.weightKg);
      slotUsedVol.set(lot.location, (slotUsedVol.get(lot.location) || 0) + qty * spec.volumeLiters);
    }

    const emptyZoneCount = new Map<string, number>();
    for (const s of slots) {
      if (s.warehouseCode === warehouseCode && s.availableKg > 0 && !occupied.has(s.code)) {
        const z = (s.zone || 'DRY').toUpperCase();
        emptyZoneCount.set(z, (emptyZoneCount.get(z) || 0) + 1);
      }
    }
    const resolveRack = (rawLoc?: string, zone?: string): string | null => {
      const raw = String(rawLoc || '').toUpperCase().trim();
      if (!raw) return null;
      const bin = /^WH-\d+_(CL|FR|DR)-([A-Z])-\d+$/.exec(raw);
      if (bin) return ({ CL: 'A', FR: 'B', DR: 'C' }[bin[1]] || '') + (bin[2].charCodeAt(0) - 64);
      const coldMatch = raw.match(/(?:COOL|CLD|COLD|KHO\s*MÁT|LẠNH)[-_ ]*SHELF[-_ ]*0?(\d+)/i);
      if (coldMatch) return `A${((parseInt(coldMatch[1], 10) - 1) % 8) + 1}`;
      const frozenMatch = raw.match(/(?:FROZEN|FRZ|ĐÔNG|HẦM)[-_ ]*SHELF[-_ ]*0?(\d+)/i);
      if (frozenMatch) return `B${((parseInt(frozenMatch[1], 10) - 1) % 8) + 1}`;
      const dryMatch = raw.match(/(?:DRY|KHO\s*KHÔ)[-_ ]*SHELF[-_ ]*0?(\d+)/i);
      if (dryMatch) return `C${((parseInt(dryMatch[1], 10) - 1) % 10) + 1}`;
      const direct = raw.match(/(?:^|[^A-Z0-9])(?:KỆ|KE|SHELF)?[-_ ]*([ABC])[-_ ]*0?(\d{1,2})(?=$|[^0-9])/i);
      if (direct) return `${direct[1].toUpperCase()}${parseInt(direct[2], 10)}`;
      const genericShelf = raw.match(/(?:^|[^A-Z0-9])SHELF[-_ ]*0?(\d+)(?=$|[^0-9])/i);
      if (genericShelf) {
        const n = parseInt(genericShelf[1], 10);
        const z = (zone || '').toUpperCase();
        if (z === 'FROZEN') return `B${((n - 1) % 8) + 1}`;
        if (z === 'DRY') return `C${((n - 1) % 10) + 1}`;
        return `A${((n - 1) % 8) + 1}`;
      }
      return null;
    };
    const rackUsed = new Map<string, number>();
    for (const lot of lots) {
      const rack = resolveRack(lot.location, lot.zone);
      if (!rack) continue;
      const qty = Number(lot.remainingQty || 0) + Number(lot.reservedQty || 0);
      rackUsed.set(rack, (rackUsed.get(rack) || 0) + qty);
    }
    return slots
      .filter(s => {
        if (s.warehouseCode !== warehouseCode) return false;
        const z = (s.zone || 'DRY').toUpperCase();
        const maxKg = Number(s.maxWeightKg || (z === 'FROZEN' ? 300 : 500));
        const usedKg = slotUsedKg.get(s.code) || 0;
        const maxVol = z === 'FROZEN' ? 300 : 450;
        const usedVol = slotUsedVol.get(s.code) || 0;
        if (maxKg - usedKg <= 0 || maxVol - usedVol <= 0) return false;
        const hasEmptyInZone = (emptyZoneCount.get(z) || 0) > 0;
        return !occupied.has(s.code) || !hasEmptyInZone;
      })
      .map(s => {
        const rackCode = resolveRack(s.code, s.zone) || undefined;
        const rackMaxCapacity = s.zone === 'COLD' || s.zone === 'COOL' ? 1500 : s.zone === 'FROZEN' ? 1500 : 2000;
        const rackUsedQty = rackCode ? Math.round((rackUsed.get(rackCode) || 0) * 100) / 100 : 0;
        const z = (s.zone || 'DRY').toUpperCase();
        const maxWeightKg = Number(s.maxWeightKg || (z === 'FROZEN' ? 300 : 500));
        const currentWeightKg = +(slotUsedKg.get(s.code) || 0).toFixed(2);
        const availableKg = Math.max(0, +(maxWeightKg - currentWeightKg).toFixed(2));
        const maxVolumeLiters = z === 'FROZEN' ? 300 : 450;
        const currentVolumeLiters = +(slotUsedVol.get(s.code) || 0).toFixed(2);
        const availableVolumeLiters = Math.max(0, +(maxVolumeLiters - currentVolumeLiters).toFixed(2));
        const allowSharedBin = (emptyZoneCount.get(z) || 0) === 0;
        return {
          ...s,
          rackCode,
          rackUsedQty,
          rackMaxCapacity,
          maxWeightKg,
          currentWeightKg,
          availableKg,
          maxVolumeLiters,
          currentVolumeLiters,
          availableVolumeLiters,
          allowSharedBin,
        };
      })
      .sort((a, b) => {
        const aOcc = occupied.has(a.code) ? 1 : 0;
        const bOcc = occupied.has(b.code) ? 1 : 0;
        if (aOcc !== bOcc) return aOcc - bOcc;
        return (a.currentWeightKg ?? 0) - (b.currentWeightKg ?? 0) || a.code.localeCompare(b.code);
      });
  }

  private estimateUnitSpec(productName: string, unit: string): { weightKg: number; volumeLiters: number } {
    const text = `${productName || ''} ${unit || ''}`.toLowerCase();
    const u = (unit || '').toLowerCase();

    if (u === 'kg') return { weightKg: 1.0, volumeLiters: 1.3 };
    if (u === 'g' || u === 'gr') return { weightKg: 0.001, volumeLiters: 0.0015 };
    if (u === 'l' || u === 'lít' || u === 'lit') return { weightKg: 1.0, volumeLiters: 1.1 };
    if (u === 'ml') return { weightKg: 0.001, volumeLiters: 0.0011 };

    const kgMatch = text.match(/(\d+(?:[.,]\d+)?)\s*kg/);
    if (kgMatch) {
      const w = parseFloat(kgMatch[1].replace(',', '.'));
      if (Number.isFinite(w) && w > 0) return { weightKg: w, volumeLiters: +(w * 1.3).toFixed(2) };
    }
    const gMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gram)\b/);
    if (gMatch) {
      const w = parseFloat(gMatch[1].replace(',', '.')) / 1000;
      if (Number.isFinite(w) && w > 0) return { weightKg: +Math.max(0.05, w).toFixed(3), volumeLiters: +Math.max(0.15, w * 1.6).toFixed(3) };
    }
    const lMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:l|lít|lit)\b/);
    if (lMatch) {
      const v = parseFloat(lMatch[1].replace(',', '.'));
      if (Number.isFinite(v) && v > 0) return { weightKg: v, volumeLiters: +(v * 1.15).toFixed(2) };
    }
    const mlMatch = text.match(/(\d+(?:[.,]\d+)?)\s*ml\b/);
    if (mlMatch) {
      const v = parseFloat(mlMatch[1].replace(',', '.')) / 1000;
      if (Number.isFinite(v) && v > 0) return { weightKg: +Math.max(0.1, v).toFixed(3), volumeLiters: +Math.max(0.15, v * 1.2).toFixed(3) };
    }

    if (u.includes('thùng') || u.includes('két')) return { weightKg: 6.0, volumeLiters: 14.0 };
    if (u.includes('bao')) return { weightKg: 10.0, volumeLiters: 14.0 };
    if (u.includes('lốc')) return { weightKg: 1.2, volumeLiters: 2.0 };
    if (u.includes('túi') || u.includes('bịch')) return { weightKg: 0.8, volumeLiters: 1.2 };
    if (u.includes('chai') || u.includes('hộp') || u.includes('vỉ') || u.includes('hũ')) return { weightKg: 0.5, volumeLiters: 0.8 };
    if (u.includes('gói')) return { weightKg: 0.25, volumeLiters: 0.45 };
    return { weightKg: 0.5, volumeLiters: 0.8 };
  }

  async postReceipt(input: InventoryReceipt, operator: string) {
    checkReceipt(input);
    const { id, warehouseCode, supplierId, orderCode, transactionType } = input;
    const items = input.items.slice().sort((a, b) => a.itemId.localeCompare(b.itemId));
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ warehouseCode, supplierId, orderCode, transactionType, items })).digest('hex');
    const replay = (previous: PostedReceipt) => {
      if (previous.fingerprint !== fingerprint) throw new ConflictException('Phiếu đã được ghi sổ với nội dung khác.');
      return previous;
    };
    // A retry must also work when a shelf has since been sold out or reassigned.
    const receipts = this.lotRepository.manager.getRepository(PostedReceipt);
    const existing = await receipts.findOneBy({ id });
    if (existing) return replay(existing);

    const base = process.env.INBOUND_SERVICE_URL || 'http://localhost:3006';
    const source = await fetch(base + '/inbound-orders/' + id, {headers:{'x-warehouse-key': process.env.WAREHOUSE_INTERNAL_KEY || 'local-service'}, signal:AbortSignal.timeout(5000)}).catch(()=>null);
    if (!source?.ok) throw new ServiceUnavailableException('Chưa đối chiếu được phiếu nhập gốc.');
    const order = await source.json();
    if (order.status !== 'POSTING') {
      const committed = await receipts.findOneBy({id});
      if (committed) return replay(committed);
    }
    verifyInbound(input,order);
    const slots = await this.receivingSlots(warehouseCode);
    const products = await Promise.all(items.map(i => this.productService.findOneBySku(i.sku,true)));
    const result = await this.lotRepository.manager.transaction(async manager => {
      // Serialize receipts for this warehouse and recheck occupancy after the lock.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['receipt:' + warehouseCode]);
      const previous = await manager.findOneBy(PostedReceipt, { id });
      if (previous) return replay(previous);
      if (transactionType === 'NHAP_MUA_NCC') {
        const supplier = await manager.findOneBy(Supplier, { id: supplierId, status: SupplierStatus.ACTIVE });
        if (!supplier) throw new BadRequestException('Nhà cung cấp không hợp lệ hoặc đã ngừng hoạt động.');
      }
      const lines: PostedReceipt['lines'] = [];
      for (const [index, line] of items.entries()) {
        const p = products[index];
        if (!p || p.sku !== line.sku || p.unit !== line.unit)
          throw new BadRequestException(`Kiểm tra SKU và đơn vị tính của ${line.sku}.`);
        const slot = slots.find(s => s.code === line.location);
        const unitSpec = this.estimateUnitSpec(p.name, line.unit);
        const weight = +(line.quantity * unitSpec.weightKg).toFixed(3);
        const volume = +(line.quantity * unitSpec.volumeLiters).toFixed(3);
        const rackFull =
          slot?.rackUsedQty != null &&
          slot?.rackMaxCapacity != null &&
          slot.rackUsedQty + line.quantity > slot.rackMaxCapacity;
        const volumeFull =
          slot?.availableVolumeLiters != null && volume > slot.availableVolumeLiters;
        const isReturnReceipt = String(orderCode || '').startsWith('RET-');
        const productKeys = Array.from(new Set([p.id, p.sku].filter(Boolean)));
        const existingOriginalLot = isReturnReceipt && line.batchNumber
          ? await manager.findOne(Lot, {
              where: [
                { warehouseCode, lotCode: line.batchNumber, productId: In(productKeys), location: line.location },
                { warehouseCode, batchNumber: line.batchNumber, productId: In(productKeys), location: line.location },
              ],
              lock: { mode: 'pessimistic_write' },
            })
          : null;

        const occupyingLots = await manager.find(Lot, {
          where: [
            { warehouseCode, location: line.location, remainingQty: MoreThan(0) },
            { warehouseCode, location: line.location, reservedQty: MoreThan(0) },
          ],
        });
        const occupiedByDifferentProduct = occupyingLots.some(
          (l) => l.id !== existingOriginalLot?.id && !productKeys.includes(l.productId),
        );

        const slotInvalid = existingOriginalLot
          ? (slot ? (slot.zone !== p.storageType || weight > slot.availableKg || volumeFull || rackFull) : false)
          : (!slot || slot.zone !== p.storageType || weight > slot.availableKg || volumeFull || rackFull);
        if (slotInvalid || (!existingOriginalLot && occupyingLots.length > 0 && occupiedByDifferentProduct && !(slot as any)?.allowSharedBin))
          throw new BadRequestException(`Ô ${line.location} đã có hàng, sai vùng hoặc vượt sức chứa khối lượng/thể tích.`);
        if (slot) {
          slot.availableKg = Math.max(0, +(slot.availableKg - weight).toFixed(2));
          if (slot.availableVolumeLiters != null) {
            slot.availableVolumeLiters = Math.max(0, +(slot.availableVolumeLiters - volume).toFixed(2));
          }
        }
        if (slot?.rackCode) {
          for (const s of slots) {
            if (s.rackCode === slot.rackCode && s.rackUsedQty != null) s.rackUsedQty += line.quantity;
          }
        }

        const sourceLine = order.items.find(i => i.id === line.itemId);
        const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10);
        const expiry = new Date(line.expiryDate);
        if (!sourceLine?.scannedSlot || sourceLine.scannedSlot.toUpperCase() !== line.location.toUpperCase() ||
            sourceLine.packageCondition !== 'PACKED_OK' || !sourceLine.batchNumber ||
            expiry.getTime() - Date.parse(today) < Math.max(1, p.minShelfLifeDays || 1) * 86400000 ||
            (['COLD','FROZEN'].includes(p.storageType) && (p.minTemp == null || p.maxTemp == null)) ||
            (p.minTemp != null && (sourceLine.measuredTemperature == null || +sourceLine.measuredTemperature < +p.minTemp)) ||
            (p.maxTemp != null && (sourceLine.measuredTemperature == null || +sourceLine.measuredTemperature > +p.maxTemp)))
          throw new BadRequestException(line.sku + ': kiểm tra lại QR, hạn dùng, nhiệt độ hoặc bao bì trước khi ghi tồn.');
        if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now())
          throw new BadRequestException(`Hạn sử dụng không hợp lệ cho ${line.sku}.`);

        let lot: Lot;
        let lotCode: string;
        if (existingOriginalLot) {
          existingOriginalLot.quantity = +(Number(existingOriginalLot.quantity || 0) + Number(line.quantity || 0)).toFixed(3);
          existingOriginalLot.remainingQty = +(Number(existingOriginalLot.remainingQty || 0) + Number(line.quantity || 0)).toFixed(3);
          if (existingOriginalLot.status !== LotStatus.EXPIRED) {
            existingOriginalLot.status = LotStatus.NORMAL;
          }
          lot = await manager.save(Lot, existingOriginalLot);
          lotCode = lot.lotCode;
        } else {
          lotCode = 'LOT-' + line.itemId;
          lot = await manager.save(Lot, manager.create(Lot, {
            lotCode, batchNumber: line.batchNumber, productId: p.id, supplierId, warehouseCode,
            quantity: line.quantity, remainingQty: line.quantity, expiryDate: expiry,
            importDate: new Date(), location: line.location, zone: slot.zone === 'COLD' ? 'COOL' : slot.zone,
            status: LotStatus.NORMAL, riskScore: 0, createdBy: operator,
          }));
        }
        await manager.save(StockMovement, manager.create(StockMovement, {
          lotId: lot.id, movementType: MovementType.IN, quantity: line.quantity,
          reason: `${existingOriginalLot ? 'RETURN' : 'IMPORT'} ${orderCode} / ${line.sku} / ${line.batchNumber} / ${lotCode}`, performedBy: operator,
        }));
        const entry = { itemId: line.itemId, lotCode, lotId: lot.id, quantity: line.quantity };
        await this.outboxService.recordEvent('INVENTORY_LOT', lot.id, 'lot_imported', {
          ...entry, eventId: line.itemId, receiptId: id, sku: p.sku, zone: lot.zone, warehouseCode,
          timestamp: new Date().toISOString(),
        }, manager);
        lines.push(entry);
      }
      return manager.save(PostedReceipt, manager.create(PostedReceipt, { id, fingerprint, lines }));
    });
    await this.invalidateLotsCache();
    for (const sku of new Set(items.map(i => i.sku))) this.syncProductServiceStock(sku).catch(() => {});
    fetch('http://localhost:3004/orders/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'inventory_updated',
        payload: { action: 'import', orderCode, warehouseCode, timestamp: new Date().toISOString() },
      }),
    }).catch(() => {});
    return result;
  }

  async importLot(dto: {
    lotCode: string;
    sku: string;
    supplierId?: string;
    expiryDate?: Date | string;
    quantity: number;
    zone?: string;
    location?: string;
    riskScore?: number;
    status?: LotStatus;
    createdBy?: string;
    warehouseId?: string;
    warehouseCode?: string;
  }): Promise<Lot> {
    let canonicalSku = dto.sku;
    try {
      const product = await this.productService.findOneBySku(dto.sku);
      if (product?.sku) canonicalSku = product.sku;
    } catch (e) {
      // Keep dto.sku if lookup throws
    }

    let supplierId = dto.supplierId || 'SUP-001';
    if (dto.supplierId) {
      try {
        const supplier = await this.supplierRepository.findOneBy({ id: dto.supplierId });
        if (supplier?.id) supplierId = supplier.id;
      } catch (e) {
        // Safe fallback
      }
    }

    if (!dto.lotCode?.trim() || !canonicalSku || !Number.isFinite(dto.quantity) || dto.quantity <= 0)
      throw new BadRequestException('Mã lô, SKU và số lượng dương là bắt buộc.');
    if (await this.lotRepository.findOneBy({ lotCode: dto.lotCode }))
      throw new ConflictException('Mã lô nội bộ đã tồn tại. Hãy lập phiếu nhận bổ sung.');
    const expDate = new Date(dto.expiryDate);
    if (!Number.isFinite(expDate.getTime()) || expDate.getTime() <= Date.now())
      throw new BadRequestException('Hạn sử dụng không hợp lệ.');

    // Create lot record
    const lot = this.lotRepository.create({
      lotCode: dto.lotCode,
      productId: canonicalSku,
      supplierId: supplierId,
      importDate: new Date(),
      expiryDate: expDate,
      quantity: dto.quantity,
      remainingQty: dto.quantity,
      zone: dto.zone || 'DRY',
      location: dto.location || 'shelf-C1',
      riskScore: dto.riskScore || 0,
      status: dto.status || LotStatus.NORMAL,
      createdBy: dto.createdBy || 'system-staff',
      warehouseId: dto.warehouseId,
      warehouseCode: dto.warehouseCode || 'WH-006',
    });

    const savedLot = await this.lotRepository.manager.transaction(async manager => {
      const saved = await manager.save(Lot, lot);
      await manager.save(StockMovement, manager.create(StockMovement, {
        lotId: saved.id, movementType: MovementType.IN, quantity: dto.quantity,
        reason: 'IMPORT', performedBy: saved.createdBy,
      }));
      await this.outboxService.recordEvent('INVENTORY_LOT', saved.id, 'lot_imported', {
        eventId: saved.id, timestamp: new Date().toISOString(), lotId: saved.id,
        sku: canonicalSku, zone: saved.zone, quantity: saved.quantity,
      }, manager);
      return saved;
    });
    await this.invalidateLotsCache();
    this.syncProductServiceStock(canonicalSku).catch(() => {});
    return savedLot;
  }

  async postOutbound(input: {
    id: string; orderCode: string; warehouseCode: string; actor: string; disposal?: boolean;
    lines: { sku: string; lotId?: string; lotCode?: string; quantity: number }[];
  }) {
    if (!/^[a-f0-9-]{36}$/i.test(input?.id) || !input.orderCode || !input.warehouseCode ||
        !input.actor || !Array.isArray(input.lines) || !input.lines.length)
      throw new BadRequestException('Thiếu thông tin phiếu xuất.');
    for (const line of input.lines) {
      if (!line?.sku || !(line.lotId || line.lotCode) || !Number.isFinite(line.quantity) ||
          line.quantity <= 0 || +line.quantity.toFixed(3) !== line.quantity)
        throw new BadRequestException('Cần chọn đúng lô và số lượng cho từng dòng xuất.');
    }
    const lines = [...input.lines].sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const prefix = 'OUT:' + input.id + ':';
    const hash = createHash('sha256').update(JSON.stringify([input.warehouseCode, input.disposal, lines])).digest('hex');
    const reason = prefix + hash + ' ' + input.orderCode;
    const products = new Map<string, string>();
    for (const {sku} of lines) {
      if (!products.has(sku)) products.set(sku, (await this.productService.findOneBySku(sku))?.id);
    }
    const result = await this.lotRepository.manager.transaction(async manager => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [prefix]);
      const previous = await manager.findOneBy(StockMovement, {reason: Like(prefix + '%')});
      if (previous) {
        if (previous.reason !== reason) throw new ConflictException('Phiếu đã ghi tồn với nội dung khác. Cần đối chiếu kho.');
        return { posted: true, replay: true };
      }
      const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10);
      for (const line of lines) {
        const lot = await manager.findOne(Lot, {
          where: line.lotCode ? {lotCode: line.lotCode} : {id: line.lotId},
          lock: {mode:'pessimistic_write'},
        });
        if (!lot || (line.lotId && line.lotId !== lot.id) || lot.warehouseCode !== input.warehouseCode ||
            ![line.sku, products.get(line.sku)].includes(lot.productId))
          throw new ConflictException(line.sku + ': lô không khớp sản phẩm hoặc kho xuất.');
        if (!input.disposal && !this.safeLot(lot, await this.temperatureAlerts()))
          throw new ConflictException(lot.lotCode + ': không đủ hạn sử dụng để xuất.');
        if (lot.remainingQty < line.quantity)
          throw new ConflictException(lot.lotCode + ': còn ' + lot.remainingQty + ', cần ' + line.quantity + '. Kiểm tra lại lô.');
        lot.remainingQty = +(lot.remainingQty - line.quantity).toFixed(3);
        await manager.save(Lot, lot);
        await manager.save(StockMovement, manager.create(StockMovement, {
          lotId: lot.id, movementType: MovementType.OUT, quantity: line.quantity,
          reason, performedBy: input.actor,
        }));
      }
      return { posted: true, replay: false };
    });
    await this.invalidateLotsCache();
    for (const sku of products.keys()) this.syncProductServiceStock(sku).catch(() => {});
    return result;
  }

  async exportStock(dto: {
    lotId?: string;
    lotCode?: string;
    quantity: number;
    reason?: string;
    performedBy?: string;
  }): Promise<Lot | null> {
    let lot: Lot | null = null;
    if (dto.lotId) {
      if (dto.lotId.startsWith('LOT-')) {
        lot = await this.lotRepository.findOneBy({ lotCode: dto.lotId });
      } else {
        lot = await this.lotRepository.findOneBy({ id: dto.lotId });
      }
    }
    if (!lot && dto.lotCode) {
      lot = await this.lotRepository.findOneBy({ lotCode: dto.lotCode });
    }
    if (!lot) {
      throw new NotFoundException(`Lot with ID/Code '${dto.lotId || dto.lotCode}' not found in database`);
    }

    const exportQty = Number(dto.quantity);
    if (!Number.isFinite(exportQty) || exportQty <= 0 || +exportQty.toFixed(3) !== exportQty)
      throw new BadRequestException('Số lượng xuất không hợp lệ.');
    const initialLotId = lot.id;
    const initialLotCode = lot.lotCode;
    const initialProductId = lot.productId;
    const initialLocation = lot.location;
    lot = await this.lotRepository.manager.transaction(async manager => {
      const current = await manager.findOne(Lot,{where:{id:initialLotId},lock:{mode:'pessimistic_write'}});
      if (!current || current.remainingQty < exportQty) throw new ConflictException('Không đủ tồn khả dụng.');
      current.remainingQty = +(current.remainingQty - exportQty).toFixed(3);
      await manager.save(StockMovement,manager.create(StockMovement,{
        lotId:initialLotId,movementType:MovementType.OUT,quantity:exportQty,
        reason:dto.reason || 'EXPORT_OUTBOUND',performedBy:dto.performedBy || 'system-staff',
      }));
      return manager.save(Lot,current);
    });
    const isDeleted = false;

    // Check low stock & publish redis events
    try {
      const product = await this.productService.findOne(initialProductId);
      if (product) {
        const activeLots = await this.lotRepository.findBy({ productId: product.id });
        const totalStock = activeLots.reduce((sum, l) => sum + l.remainingQty, 0);
        
        const minStockThreshold = 50;
        if (this.redisClient && this.redisClient.status === 'ready') {
          if (totalStock === 0) {
            await this.redisClient.publish('stock_depleted', JSON.stringify({ sku: product.sku, timestamp: new Date().toISOString() }));
          } else if (totalStock < minStockThreshold) {
            await this.redisClient.publish('low_stock', JSON.stringify({ sku: product.sku, currentStock: totalStock, timestamp: new Date().toISOString() }));
          }
          const exportPayload = {
            lotId: initialLotId,
            lotCode: initialLotCode,
            quantity: exportQty,
            remainingQty: isDeleted ? 0 : lot.remainingQty,
            isDeleted,
            shelfLocation: initialLocation,
            timestamp: new Date().toISOString()
          };
          await this.redisClient.publish('lot_exported', JSON.stringify(exportPayload));
          await this.outboxService.recordEvent('INVENTORY_LOT', initialLotId, 'lot_exported', exportPayload);
        }
      }
    } catch (e) {
      console.warn('[INVENTORY SERVICE] Failed to publish stock alert event:', e.message);
    }

    this.invalidateLotsCache();
    await this.syncProductServiceStock(initialProductId);

    return {
      success: true,
      deleted: isDeleted,
      remainingQty: isDeleted ? 0 : lot.remainingQty,
      lotCode: initialLotCode,
      location: initialLocation,
      lot: isDeleted ? null : lot,
    } as any;
  }

  async deleteLot(idOrCode: string): Promise<{ success: boolean; message: string }> {
    let lot: Lot | null = null;
    if (idOrCode.startsWith('LOT-')) {
      lot = await this.lotRepository.findOneBy({ lotCode: idOrCode });
    } else {
      lot = await this.lotRepository.findOneBy({ id: idOrCode });
    }
    if (!lot) {
      throw new NotFoundException(`Lot with ID/Code '${idOrCode}' not found`);
    }

    const lotCode = lot.lotCode;
    const location = lot.location;
    const prodId = lot.productId;
    const deleted = await this.lotRepository.delete({id:lot.id, reservedQty:0});
    if (!deleted.affected) throw new ConflictException('Không thể xóa lô đang giữ cho đơn hàng.');
    console.log(`[INVENTORY SERVICE] 🗑️ Manually deleted lot ${lotCode} from location ${location}`);
    this.invalidateLotsCache();
    await this.syncProductServiceStock(prodId);
    return { success: true, message: `Đã xóa lô hàng ${lotCode} và giải phóng vị trí ${location}` };
  }

  async adjustLotQuantity(dto: {
    warehouseCode?: string;
    lotId: string;
    actualQuantity: number;
    reason: string;
    performedBy: string;
  }): Promise<Lot> {
    let lot: Lot | null = null;

    // 1. Tìm theo lotCode trước nếu là mã LOT-
    if (dto.lotId && dto.lotId.startsWith('LOT-')) {
      lot = await this.lotRepository.findOneBy({ lotCode: dto.lotId });
    }

    // 2. Tìm theo UUID ID
    if (!lot && dto.lotId) {
      try {
        lot = await this.lotRepository.findOneBy({ id: dto.lotId });
      } catch (err) {
        // Tránh lỗi invalid UUID format từ postgres
      }
    }

    // 3. Tìm theo lotCode nếu chưa thấy
    if (!lot && dto.lotId) {
      lot = await this.lotRepository.findOneBy({ lotCode: dto.lotId });
    }

    if (!lot) {
      throw new NotFoundException(`Không tìm thấy lô hàng với mã/ID ${dto.lotId}`);
    }

    if (dto.warehouseCode && lot.warehouseCode !== dto.warehouseCode) throw new BadRequestException('Sai kho kiểm kê.');
    if (!Number.isFinite(dto.actualQuantity) || dto.actualQuantity < 0 || +dto.actualQuantity.toFixed(3) !== dto.actualQuantity)
      throw new BadRequestException('Số lượng kiểm kê không hợp lệ.');
    if (dto.actualQuantity > lot.remainingQty) throw new BadRequestException('Lập phiếu nhập kiểm kê thừa cho phần tăng để quản lý duyệt.');
    const previousQty = lot.remainingQty;
    const difference = dto.actualQuantity - lot.remainingQty;

    const updatedLot = await this.lotRepository.manager.transaction(async manager => {
      const current = await manager.findOne(Lot,{where:{id:lot.id}, lock:{mode:'pessimistic_write'}});
      if (current?.reservedQty > 0) throw new ConflictException('Lô đang được giữ. Hoàn tất phiếu trước khi kiểm kê.');
      if (!current || current.remainingQty !== previousQty) throw new ConflictException('Tồn đã thay đổi, hãy kiểm đếm lại.');
      if (difference) await manager.save(StockMovement, manager.create(StockMovement,{
        lotId: current.id, movementType: MovementType.OUT, quantity: Math.abs(difference),
        reason: '[KIỂM KÊ] ' + (dto.reason || 'Chênh lệch'), performedBy:dto.performedBy,
      }));
      current.remainingQty = dto.actualQuantity;
      current.lastAuditedAt = new Date();
      current.lastAuditedBy = dto.performedBy;
      current.lastAuditDiff = difference;
      current.lastAuditReason = dto.reason;
      current.lastAuditActualQty = dto.actualQuantity;
      return manager.save(Lot,current);
    });

    // Push audit log to user-service
    fetch('http://localhost:3012/audit-logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actorName: dto.performedBy || 'Nhân viên trực ca',
        actorRole: 'WAREHOUSE_STAFF',
        clientApp: 'STAFF_APP',
        serviceName: 'inventory-service',
        action: difference === 0
          ? `Kiểm kê khớp 100% lô [${lot.lotCode}]`
          : `Kiểm kê phát hiện lệch tồn lô [${lot.lotCode}] (${difference > 0 ? `+${difference} thừa` : `${difference} thiếu`})`,
        actionCode: difference === 0 ? 'INVENTORY_AUDIT_MATCH' : 'INVENTORY_AUDIT_DIFF',
        target: 'lots',
        targetId: lot.lotCode,
        severity: difference === 0 ? 'INFO' : 'WARN',
        details: `Lý do: ${dto.reason || 'Kiểm kê thực tế tại giá kệ'}. Số lượng tồn sổ sách: ${previousQty}, thực đếm: ${dto.actualQuantity}.`,
        payloadBefore: { remainingQty: previousQty },
        payloadAfter: { actualQuantity: dto.actualQuantity, difference, reason: dto.reason },
      }),
    }).catch(() => {});

    this.invalidateLotsCache();
    await this.syncProductServiceStock(lot.productId);
    return updatedLot;
  }

  private async temperatureAlerts() {
    try {
      return new Set(await this.redisClient.hkeys('inventory:temperature-alerts'));
    } catch {
      throw new ServiceUnavailableException('Chưa đọc được cảnh báo nhiệt độ. Vui lòng thử lại.');
    }
  }

  private safeLot(lot: Lot, alerts: Set<string>) {
    const zone = lot.zone.toUpperCase().replace(/^COOL$/, 'COLD');
    const days = Number(process.env.FEFO_BUFFER_DAYS ?? 2);
    const buffer = Number.isSafeInteger(days) && days >= 0 ? days : 2;
    const cutoff = new Date(Date.now() + 7 * 3600000 + buffer * 86400000).toISOString().slice(0,10);
    // expiry_date is a PostgreSQL timestamp without timezone, read as local wall time.
    const date = lot.expiryDate;
    const expiry = new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0,10);
    return lot.status === LotStatus.NORMAL && expiry > cutoff &&
      !alerts.has('*:' + zone) && !alerts.has(lot.warehouseCode + ':' + zone);
  }

  async changeReservation(input: {
    reservationId: string; revision: string; previous?: string;
    action: 'hold' | 'release' | 'post' | 'check';
    items?: { sku: string; quantity: number; warehouseId: string; preferredLotId?: string; excludeLotCodes?: string[] }[];
    actor?: string;
  }) {
    const { reservationId: id, action, revision, previous, items = [] } = input;
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
    if (!uuid.test(id) || !uuid.test(revision) || !['hold','release','post','check'].includes(action))
      throw new BadRequestException('Lệnh giữ hàng không hợp lệ.');
    const aliases = new Map<string, Set<string>>();
    if (action === 'hold') {
      if (!Array.isArray(items) || !items.length) throw new BadRequestException('Thiếu mặt hàng.');
      for (const line of items) {
        if (!line?.sku?.trim() || !line.warehouseId || line.warehouseId === 'ALL' ||
            !Number.isFinite(line.quantity) || line.quantity <= 0 || +line.quantity.toFixed(3) !== line.quantity)
          throw new BadRequestException('Cần SKU, kho và số lượng dương, tối đa 3 chữ số thập phân.');
        if (!aliases.has(line.sku)) {
          const p = await this.productService.findOneBySku(line.sku);
          aliases.set(line.sku, new Set([line.sku, p?.id, p?.sku].filter(Boolean)));
        }
      }
    }
    const changed = new Set<string>();
    const result = await this.lotRepository.manager.transaction(async manager => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const old = await manager.findOneBy(Reservation, {id});
      if (old && old.state !== 'HELD') {
        if ((action === 'release' && old.state === 'RELEASED') ||
            (action === 'post' && old.state === 'POSTED' && old.revision === revision)) return old;
        throw new ConflictException('Phân bổ đã đóng.');
      }
      if (action === 'hold' && old?.revision === revision) return old;
      if (action === 'hold' ? (old?.revision || null) !== (previous || null) :
          !old || old.revision !== revision)
        throw new ConflictException('Phiên bản giữ hàng đã thay đổi. Hãy tải lại phiếu.');

      // Acquire the union of the old and new rows in one stable order, even on a warehouse change.
      const ids = old?.allocations.map(a => a.lotId) || [];
      const products = [...new Set([...aliases.values()].flatMap(set => [...set]))];
      const warehouses = items.map(line => line.warehouseId);
      const lots = await manager.createQueryBuilder(Lot, 'lot')
        .where('lot.id = ANY(CAST(:ids AS uuid[]))', {ids})
        .orWhere('lot.product_id = ANY(:products) AND (lot.warehouse_code = ANY(:warehouses) OR lot.warehouse_id = ANY(:warehouses)) AND lot.remaining_qty > 0',
          {products, warehouses})
        .orderBy('lot.id','ASC').setLock('pessimistic_write').getMany();
      const alerts = action === 'release' ? new Set<string>() : await this.temperatureAlerts();
      const byId = new Map(lots.map(l => [l.id,l]));
      for (const line of old?.allocations || []) {
        const lot = byId.get(line.lotId);
        if (!lot || lot.reservedQty < line.requestedQuantity)
          throw new ConflictException('Sai lệch giữ hàng tại lô ' + line.lotCode);
        if ((action === 'post' || action === 'check') && !this.safeLot(lot, alerts))
          throw new ConflictException('Lô ' + lot.lotCode + ' không còn an toàn để xuất.');
        if (action === 'check') continue;
        lot.reservedQty = +(lot.reservedQty - line.requestedQuantity).toFixed(3);
        if (action === 'post') {
          await manager.save(StockMovement, manager.create(StockMovement, {
            lotId: lot.id, reservationId: id, movementType: MovementType.OUT,
            quantity: line.requestedQuantity, reason: 'Xuất từ giữ hàng ' + id,
            performedBy: input.actor || 'SYSTEM',
          }));
        } else {
          lot.remainingQty = +(lot.remainingQty + line.requestedQuantity).toFixed(3);
        }
        changed.add(lot.productId);
      }
      if (action === 'check') return old;

      const allocations: Allocation[] = [];
      if (action === 'hold') {
        for (const line of items) {
          let need = line.quantity;
          const excluded = new Set((line.excludeLotCodes || []).map((c) => c.toUpperCase()));
          const orderedLots = [...lots].sort((a, b) => {
            if (line.preferredLotId) {
              if (a.id === line.preferredLotId && b.id !== line.preferredLotId) return -1;
              if (b.id === line.preferredLotId && a.id !== line.preferredLotId) return 1;
            }
            return +a.expiryDate - +b.expiryDate || b.riskScore - a.riskScore || a.id.localeCompare(b.id);
          });
          for (const lot of orderedLots) {
            if (!need) break;
            if (lot.remainingQty <= 0 || !aliases.get(line.sku).has(lot.productId) ||
                ![lot.warehouseCode,lot.warehouseId].includes(line.warehouseId) ||
                excluded.has((lot.lotCode || '').toUpperCase()) ||
                !this.safeLot(lot,alerts)) continue;
            const take = Math.min(need, lot.remainingQty);
            need = +(need - take).toFixed(3);
            lot.remainingQty = +(lot.remainingQty - take).toFixed(3);
            lot.reservedQty = +(lot.reservedQty + take).toFixed(3);
            changed.add(lot.productId);
            const same = allocations.find(a => a.lotId === lot.id && a.sku === line.sku);
            if (same) same.requestedQuantity = +(same.requestedQuantity + take).toFixed(3);
            else allocations.push({sku:line.sku, warehouseId:line.warehouseId, lotId:lot.id,
              lotCode:lot.lotCode, slotId:lot.location, zone:lot.zone, expiryDate:lot.expiryDate, requestedQuantity:take});
          }
          if (need > 0) throw new ConflictException(line.sku + ' tại ' + line.warehouseId +
            ': thiếu ' + need + ' sau khi loại lô cận hạn, có rủi ro hoặc cảnh báo nhiệt.');
        }
      }
      await manager.save(Lot, lots.filter(l => changed.has(l.productId)));
      return manager.save(Reservation, manager.create(Reservation, {
        id, revision, state: action === 'hold' ? 'HELD' : action === 'post' ? 'POSTED' : 'RELEASED',
        allocations: action === 'hold' ? allocations : old.allocations,
      }));
    });
    if (changed.size) {
      await this.invalidateLotsCache();
      for (const product of changed) this.syncProductServiceStock(product).catch(() => {});
      fetch('http://localhost:3004/orders/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'inventory_updated',
          payload: { action, reservationId: id, productIds: Array.from(changed), timestamp: new Date().toISOString() },
        }),
      }).catch(() => {});
    }
    return result;
  }

  /**
   * Smart Substitution (2-tier):
   * 1. Alternative safe FEFO lots of the SAME SKU (staff can switch immediately).
   * 2. Top 2-3 equivalent SKUs in the same category & storage zone, scored by price similarity, unit match, and shelf life (requires Manager approval after contacting customer).
   */
  async suggestSubstitutions(input: {
    sku: string;
    warehouseCode: string;
    quantity: number;
    excludeLotCode?: string;
  }) {
    const cleanSku = input.sku?.trim();
    const warehouseCode = input.warehouseCode?.trim() || 'WH-006';
    const quantity = Math.max(0.001, Number(input.quantity || 1));
    if (!cleanSku) throw new BadRequestException('Thiếu mã SKU sản phẩm cần thay thế.');

    const [source, allProducts, alerts, warehouseLots] = await Promise.all([
      this.productService.findOneBySku(cleanSku, true),
      this.productService.listAll(),
      this.temperatureAlerts(),
      this.lotRepository.find({
        where: { warehouseCode, remainingQty: MoreThan(0) },
        order: { expiryDate: 'ASC' },
      }),
    ]);

    if (!source) throw new NotFoundException(`Không tìm thấy sản phẩm ${cleanSku}.`);

    const excludedLot = (input.excludeLotCode || '').trim().toUpperCase();
    const safeLots = warehouseLots.filter(
      (l) => this.safeLot(l, alerts) && l.remainingQty > 0 && (!excludedLot || (l.lotCode || '').toUpperCase() !== excludedLot),
    );

    const sameSkuKeys = new Set([source.id, source.sku].filter(Boolean));
    const alternativeLots = safeLots
      .filter((l) => sameSkuKeys.has(l.productId) && l.remainingQty >= quantity)
      .slice(0, 3)
      .map((l) => ({
        type: 'SAME_SKU_LOT' as const,
        sku: source.sku,
        productName: source.name,
        unit: source.unit,
        price: Number(source.price || 0),
        priceDiff: 0,
        lotId: l.id,
        lotCode: l.lotCode,
        slotId: l.location,
        zone: l.zone,
        expiryDate: l.expiryDate,
        availableQty: Number(l.remainingQty),
        score: 100,
      }));

    const sPrice = Number(source.price || 0);
    const now = Date.now();
    const alternativeSkus = allProducts
      .filter(
        (p) =>
          p.sku !== source.sku &&
          p.category &&
          source.category &&
          p.category.toLowerCase() === source.category.toLowerCase() &&
          (!source.storageType || p.storageType === source.storageType),
      )
      .map((candidate) => {
        const keys = new Set([candidate.id, candidate.sku].filter(Boolean));
        const candidateLots = safeLots.filter((l) => keys.has(l.productId));
        const availableQty = candidateLots.reduce((sum, l) => sum + Number(l.remainingQty || 0), 0);
        if (availableQty < quantity || !candidateLots.length) return null;

        const bestLot = candidateLots[0];
        const cPrice = Number(candidate.price || 0);
        const priceDiff = cPrice - sPrice;
        const priceRatio = sPrice > 0 ? Math.abs(priceDiff) / sPrice : cPrice === 0 ? 0 : 1;
        const priceScore = 25 * Math.max(0, 1 - priceRatio);
        const unitScore = candidate.unit?.toLowerCase() === source.unit?.toLowerCase() ? 10 : 0;
        const daysLeft = Math.max(0, Math.ceil((new Date(bestLot.expiryDate).getTime() - now) / 86400000));
        const shelfBonus = Math.min(5, daysLeft / 6);
        const score = Math.round((60 + priceScore + unitScore + shelfBonus) * 10) / 10;

        return {
          type: 'EQUIVALENT_SKU' as const,
          sku: candidate.sku,
          productName: candidate.name,
          category: candidate.category,
          unit: candidate.unit,
          price: cPrice,
          priceDiff,
          lotId: bestLot.id,
          lotCode: bestLot.lotCode,
          slotId: bestLot.location,
          zone: bestLot.zone,
          expiryDate: bestLot.expiryDate,
          availableQty: Math.round(availableQty * 1000) / 1000,
          score,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.score - a.score || Math.abs(a.priceDiff) - Math.abs(b.priceDiff))
      .slice(0, 3);

    return {
      sourceSku: source.sku,
      sourceName: source.name,
      sourcePrice: sPrice,
      sourceUnit: source.unit,
      category: source.category,
      alternativeLots,
      alternativeSkus,
    };
  }

  async releaseReservation(reservationId: string, actor?: string) {
    if (!reservationId || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(reservationId)) throw new BadRequestException('Thiếu mã giữ hàng.');
    const hold = await this.lotRepository.manager.findOneBy(Reservation, {id: reservationId});
    if (hold) {
      await this.changeReservation({reservationId, revision:hold.revision, action:'release', actor});
      return { restored: true };
    }
    // Orders created before stock_reservations used reversible OUT movements.
    const products = await this.lotRepository.manager.transaction(async manager => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [reservationId]);
      const held = await manager.find(StockMovement, {
        where: { reservationId, movementType: MovementType.OUT }, order: { lotId: 'ASC' },
      });
      if (!held.length && actor === 'CHECKOUT_ROLLBACK') {
        const pending = await manager.findOneBy(Reservation,{id:reservationId});
        if (pending) throw new ConflictException('Chờ thử lại hoàn giữ hàng.');
        await manager.insert(Reservation,{id:reservationId,revision:reservationId,state:'RELEASED',allocations:[]});
        return new Set<string>();
      }
      if (!held.length) throw new ConflictException('Không có phân bổ theo lô. Cần đối chiếu kho.');
      const changed = new Set<string>();
      for (const movement of held) {
        if (movement.releasedAt) continue;
        const lot = await manager.findOne(Lot, { where: { id: movement.lotId }, lock: { mode: 'pessimistic_write' } });
        if (!lot) throw new ConflictException('Lô gốc không còn. Cần kiểm kê trước khi hoàn.');
        if (lot.remainingQty === 0 && await manager.findOneBy(Lot, {
          warehouseCode: lot.warehouseCode, location: lot.location, remainingQty: MoreThan(0),
        })) throw new ConflictException('Ô cũ đã có lô khác. Cần đối chiếu vị trí.');
        lot.remainingQty = +(lot.remainingQty + movement.quantity).toFixed(3);
        await manager.save(Lot, lot);
        movement.releasedAt = new Date();
        await manager.save(StockMovement, movement);
        await manager.save(StockMovement, manager.create(StockMovement, {
          reservationId, lotId: lot.id, movementType: MovementType.IN, quantity: movement.quantity,
          reason: 'Hoàn giữ hàng đơn ' + reservationId, performedBy: actor || 'SYSTEM',
        }));
        changed.add(lot.productId);
      }
      return changed;
    });
    this.invalidateLotsCache();
    for (const id of products) this.syncProductServiceStock(id).catch(() => {});
    fetch('http://localhost:3004/orders/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'inventory_updated',
        payload: { action: 'release', reservationId, productIds: Array.from(products), timestamp: new Date().toISOString() },
      }),
    }).catch(() => {});
    return { restored: true };
  }

  async getSmartFefoSuggestions(sku: string, requiredQty: number, warehouseId?: string): Promise<any> {
    const product = await this.productService.findOneBySku(sku);
    if (!product) {
      throw new NotFoundException(`Product with SKU ${sku} not found`);
    }

    // Get all lots with remaining stock for this product that are not expired
    const qb = this.lotRepository.createQueryBuilder('lot')
      .where('lot.product_id IN (:...ids)', { ids: [product.id, product.sku] })
      .andWhere('lot.remaining_qty > 0')
      .andWhere("lot.status <> 'EXPIRED'")
      .andWhere("lot.expiry_date::date > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date");

    if (warehouseId) {
      qb.andWhere('(lot.warehouse_id = :warehouseId OR lot.warehouse_code = :warehouseId)', { warehouseId });
    }

    const alerts = await this.temperatureAlerts();
    const activeLots = (await qb.getMany()).filter(lot => this.safeLot(lot,alerts));

    const today = new Date();

    // Map and score each lot
    // Priority Score = (SpoilageRiskScore * 2) - DaysUntilExpiry
    // Lots with higher Priority Scores will be suggested FIRST.
    const scoredLots = activeLots.map(lot => {
      const daysUntilExpiry = Math.max(0, (new Date(lot.expiryDate).getTime() - today.getTime()) / (1000 * 3600 * 24));
      const priorityScore = (lot.riskScore * 2.0) - daysUntilExpiry;
      return {
        ...lot,
        daysUntilExpiry: Math.round(daysUntilExpiry * 10) / 10,
        priorityScore: Math.round(priorityScore * 10) / 10,
      };
    });

    // FEFO first, then risk for lots with the same expiry.
    scoredLots.sort((a,b) => +new Date(a.expiryDate) - +new Date(b.expiryDate) ||
      b.priorityScore - a.priorityScore || a.id.localeCompare(b.id));

    // Compute the collection list needed to satisfy the required quantity
    let allocatedQty = 0;
    const suggestionList = [];

    for (const lot of scoredLots) {
      if (allocatedQty >= requiredQty) break;

      const qtyToTake = +Math.min(lot.remainingQty, requiredQty - allocatedQty).toFixed(3);
      suggestionList.push({
        lotId: lot.id,
        lotCode: lot.lotCode,
        location: lot.location,
        zone: lot.zone,
        remainingQty: lot.remainingQty,
        qtyToTake,
        expiryDate: lot.expiryDate,
        daysUntilExpiry: lot.daysUntilExpiry,
        riskScore: lot.riskScore,
        status: lot.status,
        priorityScore: lot.priorityScore,
      });

      allocatedQty = +(allocatedQty + qtyToTake).toFixed(3);
    }

    return {
      sku,
      productName: product.name,
      requiredQty,
      satisfied: allocatedQty >= requiredQty,
      allocatedQty,
      suggestions: suggestionList,
    };
  }

  async getWarehouseStock(skus: string[]): Promise<any> {
    const results: Record<string, Record<string, number>> = Object.create(null);
    const alerts = await this.temperatureAlerts();
    const requested = new Set(skus.map(s => s.trim()).filter(Boolean));
    // Resolve each catalog alias once and sum each physical lot only once.
    const aliases = new Map<string,Set<string>>();
    const keys = [...requested];
    for (let start = 0; start < keys.length; start += 12) {
      await Promise.all(keys.slice(start,start+12).map(async key => {
        const product = await this.productService.findOneBySku(key);
        const ids = [key,product?.sku,product?.id].filter(Boolean);
        for (const id of ids) {
          if (!aliases.has(id)) aliases.set(id,new Set());
          for (const alias of ids) aliases.get(id).add(alias);
        }
      }));
    }
    if (!aliases.size) return results;
    const lots = await this.lotRepository.findBy({productId:In([...aliases.keys()]),remainingQty:MoreThan(0)});
    for (const lot of lots) {
      if (!lot.warehouseCode || !this.safeLot(lot,alerts)) continue;
      const stock = results[lot.warehouseCode] ||= Object.create(null);
      for (const alias of aliases.get(lot.productId)) {
        stock[alias] = +((stock[alias] || 0) + lot.remainingQty).toFixed(3);
      }
    }
    return results;
  }

  async getMovementsReport(): Promise<StockMovement[]> {
    return this.movementRepository.find({
      order: { createdAt: 'DESC' },
    });
  }

  async getExpiryAlertReport(days: number): Promise<any[]> {
    const today = new Date();
    const thresholdDate = new Date();
    thresholdDate.setDate(today.getDate() + days);

    const lots = await this.lotRepository.createQueryBuilder('lot')
      .where('lot.remaining_qty > 0')
      .andWhere('lot.expiry_date BETWEEN :today AND :thresholdDate', { today, thresholdDate })
      .getMany();

    const result = [];
    for (const lot of lots) {
      const product = await this.productService.findOne(lot.productId);
      result.push({
        ...lot,
        productName: product?.name || 'Unknown',
        sku: product?.sku || 'Unknown',
      });
    }

    return result;
  }

  async updateLotRisk(id: string, riskScore: number, status: LotStatus): Promise<Lot> {
    const lot = await this.lotRepository.findOneBy({ id });
    if (!lot) {
      throw new NotFoundException(`Lot with ID ${id} not found`);
    }
    lot.riskScore = riskScore;
    lot.status = status;
    await this.lotRepository.update(id, {riskScore,status});
    return lot;
  }

  // ─────────────────────────────────────────────────────────
  //  🤖 MACHINE LEARNING SPOILAGE PREDICTION PIPELINE
  // ─────────────────────────────────────────────────────────

  /**
   * Run batch ML risk prediction across all active lots in a warehouse
   */
  async getMLBatchAssessment(warehouseCode?: string): Promise<{
    timestamp: string;
    model: string;
    warehouseCode: string;
    totalLotsEvaluated: number;
    dangerCount: number;
    warningCount: number;
    safeCount: number;
    averageRiskScore: number;
    predictions: MLPredictionResult[];
  }> {
    const qb = this.lotRepository.createQueryBuilder('lot')
      .where('lot.remaining_qty > 0');

    if (warehouseCode && warehouseCode !== 'ALL') {
      qb.andWhere('(lot.warehouse_code = :warehouseCode OR lot.warehouse_id = :warehouseCode)', { warehouseCode });
    }

    const lots = await qb.getMany();
    const predictions: MLPredictionResult[] = [];

    let dangerCount = 0;
    let warningCount = 0;
    let safeCount = 0;
    let scoreSum = 0;

    for (const lot of lots) {
      let product: any = null;
      try {
        if (lot.productId) {
          product = await this.productService.findOne(lot.productId);
        }
      } catch (e) {
        // ignore product lookup failure
      }

      const prediction = this.mlSpoilageService.predictLotRisk(lot, {
        productName: product?.name,
        sku: product?.sku || lot.productId,
      });

      if (prediction.riskLevel === 'DANGER') dangerCount++;
      else if (prediction.riskLevel === 'WARNING') warningCount++;
      else safeCount++;

      scoreSum += prediction.mlRiskScore;
      predictions.push(prediction);
    }

    // Sort predictions: highest risk first
    predictions.sort((a, b) => b.mlRiskScore - a.mlRiskScore);

    return {
      timestamp: new Date().toISOString(),
      model: 'Ensemble Arrhenius Gradient-Boosted Spoilage Estimator v2.1',
      warehouseCode: warehouseCode || 'ALL',
      totalLotsEvaluated: lots.length,
      dangerCount,
      warningCount,
      safeCount,
      averageRiskScore: lots.length > 0 ? Math.round((scoreSum / lots.length) * 10) / 10 : 0,
      predictions,
    };
  }

  /**
   * Predict degradation & risk for a single lot
   */
  async predictSingleLotML(lotId: string): Promise<MLPredictionResult> {
    const lot = await this.lotRepository.findOneBy({ id: lotId });
    if (!lot) {
      throw new NotFoundException(`Lot with ID ${lotId} not found`);
    }

    let product: any = null;
    try {
      if (lot.productId) {
        product = await this.productService.findOne(lot.productId);
      }
    } catch (e) {}

    return this.mlSpoilageService.predictLotRisk(lot, {
      productName: product?.name,
      sku: product?.sku || lot.productId,
    });
  }

  /**
   * Run ML model across all lots and sync predicted risk scores back to DB
   */
  async syncMLRiskScores(warehouseCode?: string): Promise<{
    syncedCount: number;
    updatedToDanger: number;
    updatedToWarning: number;
    message: string;
  }> {
    const qb = this.lotRepository.createQueryBuilder('lot')
      .where('lot.remaining_qty > 0');

    if (warehouseCode && warehouseCode !== 'ALL') {
      qb.andWhere('(lot.warehouse_code = :warehouseCode OR lot.warehouse_id = :warehouseCode)', { warehouseCode });
    }

    const lots = await qb.getMany();
    let updatedToDanger = 0;
    let updatedToWarning = 0;

    for (const lot of lots) {
      let product: any = null;
      try {
        if (lot.productId) product = await this.productService.findOne(lot.productId);
      } catch (e) {}

      const prediction = this.mlSpoilageService.predictLotRisk(lot, {
        productName: product?.name,
        sku: product?.sku || lot.productId,
      });

      lot.riskScore = prediction.mlRiskScore;
      if (prediction.riskLevel === 'DANGER' && lot.status !== LotStatus.EXPIRED) {
        lot.status = LotStatus.AT_RISK;
        updatedToDanger++;
      } else if (prediction.riskLevel === 'WARNING') {
        lot.status = LotStatus.AT_RISK;
        updatedToWarning++;
      }

      await this.lotRepository.update(lot.id, {riskScore:lot.riskScore, ...(lot.status === LotStatus.AT_RISK ? {status:lot.status} : {})});
    }

    return {
      syncedCount: lots.length,
      updatedToDanger,
      updatedToWarning,
      message: `Successfully synchronized ML Spoilage Risk Scores for ${lots.length} active lots.`,
    };
  }

  private async syncProductServiceStock(skuOrProductId: string) {
    if (!skuOrProductId) return;
    try {
      let product: any = null;
      try {
        product = await this.productService.findOne(skuOrProductId, true);
      } catch (e) {}

      const targetIds = [skuOrProductId];
      if (product?.id) targetIds.push(product.id);
      if (product?.sku) targetIds.push(product.sku);

      const lots = await this.lotRepository
        .createQueryBuilder('lot')
        .where('lot.productId IN (:...targetIds)', { targetIds })
        .getMany();

      const now = new Date();
      const alerts = await this.temperatureAlerts();
      const unexpiredLots = lots.filter(l => l.remainingQty > 0 && this.safeLot(l,alerts));
      const totalRemaining = unexpiredLots.reduce((sum, l) => sum + Number(l.remainingQty), 0);
      const hasLots = lots.length > 0;
      const isExpired = hasLots && totalRemaining === 0 && lots.some(l => new Date(l.expiryDate) <= now || l.status === LotStatus.EXPIRED);

      const skuToSync = product?.sku || skuOrProductId;
      const synced = await fetch((process.env.PRODUCT_SERVICE_URL || 'http://localhost:3010') + '/products/sync-stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku: skuToSync, productId: product?.id, stock: +totalRemaining.toFixed(3), isExpired })
      });
      if (!synced.ok) console.warn('Không đồng bộ được tồn sản phẩm', skuToSync, synced.status);
      console.log(`[INVENTORY SERVICE] 🔄 Synced unexpired stock for ${skuToSync} (${product?.id || 'no-id'}) to product-service: ${totalRemaining} (isExpired: ${isExpired})`);
    } catch (e: any) {
      console.warn(`[INVENTORY SERVICE] Failed to sync stock to product-service: ${e.message}`);
    }
  }

  /**
   * Smart Flash Sale & Clearance Suggestions Engine
   * Evaluates near-expiry lots (FEFO), overstocked inventories, and generates optimal discount rates.
   */
  async getFlashSaleSuggestions(warehouseCode?: string): Promise<{
    timestamp: string;
    warehouseCode: string;
    totalSuggestions: number;
    criticalCount: number;
    highRiskCount: number;
    overstockCount: number;
    totalPotentialLossAtRisk: number;
    suggestions: FlashSaleSuggestion[];
  }> {
    const qb = this.lotRepository.createQueryBuilder('lot')
      .where('lot.remaining_qty > 0');

    if (warehouseCode && warehouseCode !== 'ALL') {
      qb.andWhere('(lot.warehouse_code = :warehouseCode OR lot.warehouse_id = :warehouseCode)', { warehouseCode });
    }

    const lots = await qb.orderBy('lot.expiry_date', 'ASC').getMany();

    // Group lots by productId
    const grouped = new Map<string, Lot[]>();
    for (const lot of lots) {
      const pid = lot.productId || (lot as any).sku;
      if (!pid) continue;
      if (!grouped.has(pid)) {
        grouped.set(pid, []);
      }
      grouped.get(pid)!.push(lot);
    }

    const suggestions: FlashSaleSuggestion[] = [];
    const now = Date.now();
    let criticalCount = 0;
    let highRiskCount = 0;
    let overstockCount = 0;
    let totalPotentialLossAtRisk = 0;

    for (const [productId, productLots] of grouped.entries()) {
      let product = await this.productService.findOne(productId, true);
      if (!product && productLots[0]?.lotCode) {
        product = {
          id: productId,
          sku: productId,
          name: `Sản phẩm ${productId}`,
          category: 'Thực phẩm',
          storageType: (productLots[0].zone as any) || 'DRY',
          unit: 'Hộp',
          price: 45000,
          originalPrice: 45000,
        };
      }
      // QUY TẮC NGHIỆP VỤ: Nếu sản phẩm không tồn tại hoặc ĐÃ ĐANG CHẠY Flash Sale -> Loại khỏi danh sách gợi ý
      if (!product || product.isFlashSale) continue;

      const totalStock = productLots.reduce((sum, l) => sum + (Number(l.remainingQty) || 0), 0);
      if (totalStock <= 0) continue;

      // Sort lots by expiry ascending
      productLots.sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
      const earliestLot = productLots[0];
      const earliestExpiry = new Date(earliestLot.expiryDate);
      const daysRemaining = Math.ceil((earliestExpiry.getTime() - now) / (1000 * 60 * 60 * 24));

      // Near expiry stock: lots expiring within 15 days
      const nearExpiryLots = productLots.filter(l => {
        const d = Math.ceil((new Date(l.expiryDate).getTime() - now) / (1000 * 60 * 60 * 24));
        return d <= 15;
      });
      const nearExpiryStock = nearExpiryLots.reduce((sum, l) => sum + (Number(l.remainingQty) || 0), 0);

      const origPrice = Number(product.originalPrice) || Number(product.price) || 30000;
      const currentPrice = Number(product.price) || origPrice;

      let urgencyTier: 'CRITICAL' | 'HIGH_RISK' | 'OVERSTOCK' | 'MONITOR' = 'MONITOR';
      let suggestedDiscountPercent = 10;
      let reason = '';

      if (daysRemaining <= 5) {
        urgencyTier = 'CRITICAL';
        suggestedDiscountPercent = daysRemaining <= 2 ? 50 : 40;
        reason = `Lô ${earliestLot.lotCode} chỉ còn ${daysRemaining <= 0 ? 'hôm nay' : `${daysRemaining} ngày`} hết hạn (tồn ${earliestLot.remainingQty} ${product.unit}). Khẩn cấp giảm ${suggestedDiscountPercent}% để thu hồi vốn, tránh hư hỏng.`;
        criticalCount++;
        totalPotentialLossAtRisk += origPrice * (nearExpiryStock || earliestLot.remainingQty);
      } else if (daysRemaining <= 12) {
        urgencyTier = 'HIGH_RISK';
        suggestedDiscountPercent = 25;
        reason = `Lô ${earliestLot.lotCode} còn ${daysRemaining} ngày hết hạn (tồn ${earliestLot.remainingQty} ${product.unit}). Khuyến nghị mở Flash Sale giảm ${suggestedDiscountPercent}% kích cầu FEFO.`;
        highRiskCount++;
        totalPotentialLossAtRisk += origPrice * (nearExpiryStock || earliestLot.remainingQty);
      } else if (totalStock >= 150) {
        urgencyTier = 'OVERSTOCK';
        suggestedDiscountPercent = 15;
        reason = `Tồn kho tích lũy cao (${totalStock} ${product.unit}). Đề xuất giờ vàng giảm ${suggestedDiscountPercent}% để giải phóng sức chứa kho.`;
        overstockCount++;
      } else if (daysRemaining <= 25) {
        urgencyTier = 'MONITOR';
        suggestedDiscountPercent = 10;
        reason = `Lô ${earliestLot.lotCode} còn ${daysRemaining} ngày hết hạn. Có thể cân nhắc bổ sung Flash Sale định kỳ.`;
      } else {
        // Skip items that are completely safe and balanced
        continue;
      }

      const suggestedPrice = Math.round(origPrice * (1 - suggestedDiscountPercent / 100));
      const suggestedQuota = Math.min(nearExpiryStock > 0 ? nearExpiryStock : Math.round(totalStock * 0.4), totalStock);
      const estimatedSaved = suggestedPrice * suggestedQuota;

      suggestions.push({
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        category: product.category,
        imageUrl: product.imageUrl,
        unit: product.unit || 'Cái',
        originalPrice: origPrice,
        currentPrice: currentPrice,
        isAlreadyFlashSale: Boolean(product.isFlashSale),
        currentDiscountPercent: Number(product.discountPercent || 0),
        warehouseCode: earliestLot.warehouseCode || warehouseCode || 'WH-006',

        totalStock,
        nearExpiryStock: nearExpiryStock > 0 ? nearExpiryStock : earliestLot.remainingQty,
        lotCode: earliestLot.lotCode,
        earliestExpiryDate: earliestExpiry.toISOString(),
        daysRemaining,
        spoilageRiskScore: earliestLot.riskScore || (daysRemaining <= 5 ? 85 : daysRemaining <= 12 ? 65 : 20),

        urgencyTier,
        suggestedDiscountPercent,
        suggestedFlashSalePrice: suggestedPrice,
        suggestedQuota,
        estimatedRevenueSaved: estimatedSaved,
        recommendationReason: reason,
      });
    }

    // Sort: CRITICAL -> HIGH_RISK -> OVERSTOCK -> MONITOR, then daysRemaining ASC
    const tierPriority = { CRITICAL: 1, HIGH_RISK: 2, OVERSTOCK: 3, MONITOR: 4 };
    suggestions.sort((a, b) => {
      const pDiff = tierPriority[a.urgencyTier] - tierPriority[b.urgencyTier];
      if (pDiff !== 0) return pDiff;
      return a.daysRemaining - b.daysRemaining;
    });

    return {
      timestamp: new Date().toISOString(),
      warehouseCode: warehouseCode || 'ALL',
      totalSuggestions: suggestions.length,
      criticalCount,
      highRiskCount,
      overstockCount,
      totalPotentialLossAtRisk,
      suggestions,
    };
  }
}

export interface FlashSaleSuggestion {
  productId: string;
  sku: string;
  productName: string;
  category: string;
  imageUrl?: string;
  unit: string;
  originalPrice: number;
  currentPrice: number;
  isAlreadyFlashSale: boolean;
  currentDiscountPercent: number;
  warehouseCode: string;

  totalStock: number;
  nearExpiryStock: number;
  lotCode: string;
  earliestExpiryDate: string;
  daysRemaining: number;
  spoilageRiskScore: number;

  urgencyTier: 'CRITICAL' | 'HIGH_RISK' | 'OVERSTOCK' | 'MONITOR';
  suggestedDiscountPercent: number;
  suggestedFlashSalePrice: number;
  suggestedQuota: number;
  estimatedRevenueSaved: number;
  recommendationReason: string;
}
