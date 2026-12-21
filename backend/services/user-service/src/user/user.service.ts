import { Injectable, OnModuleInit, NotFoundException, ConflictException, BadRequestException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, ILike } from 'typeorm';
import { User, UserRole } from './user.entity';
import { Address } from './address.entity';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AuditSeverity } from '../audit-log/audit-log.entity';
import * as bcrypt from 'bcrypt';

export interface CreateStaffDto {
  name: string;
  email: string;
  password?: string;
  phone?: string;
  role?: UserRole;
  warehouseCode?: string;
  assignedZone?: string;
  shift?: string;
  status?: string;
  department?: string;
  code?: string;
  vehicleType?: string;
  licensePlate?: string;
  vehicleCategory?: string;
  maxCapacityKg?: number;
  maxVolumeLiters?: number;
}

export interface UpdateStaffDto {
  name?: string;
  email?: string;
  password?: string;
  phone?: string;
  role?: UserRole;
  warehouseCode?: string;
  assignedZone?: string;
  shift?: string;
  status?: string;
  department?: string;
  code?: string;
  tasksCompleted?: number;
  rating?: number;
  vehicleType?: string;
  licensePlate?: string;
  vehicleCategory?: string;
  maxCapacityKg?: number;
  maxVolumeLiters?: number;
}

@Injectable()
export class UserService implements OnModuleInit {
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @InjectRepository(Address)
    private addressRepository: Repository<Address>,
    @Optional()
    private auditLogService?: AuditLogService,
  ) {}

  async onModuleInit() {
    // Luôn đảm bảo tài khoản và địa chỉ mặc định của hệ thống tồn tại ngay cả khi reset CSDL
    await this.ensureDefaultAccountsAndAddresses();

    // Only auto-seed full staff list if database has no users at all
    const existingCount = await this.userRepository.count();
    if (existingCount > 0) {
      console.log(`[UserService] Cơ sở dữ liệu đã có ${existingCount} người dùng. Bỏ qua auto-seed để bảo toàn thao tác xóa của quản trị viên.`);
      return;
    }

    // Auto-seed default realistic accounts
    const initialUsers = [
      {
        email: 'lecongchung@sfwms.vn',
        name: 'Lê Công Chung',
        role: UserRole.ADMIN,
        warehouseCode: 'WH-006',
        code: 'ADMIN-CHUNG',
        phone: '0377019958',
        department: 'Ban Quản Trị Hệ Thống',
        assignedZone: 'Toàn bộ kho',
        shift: 'HANH_CHINH',
        status: 'ACTIVE',
      },
      {
        email: 'customer@sfwms.vn',
        name: 'Khách Hàng Thử Nghiệm',
        role: UserRole.CUSTOMER,
        warehouseCode: undefined,
        code: 'KH-001',
        phone: '0909999999',
        department: 'Khách hàng',
        assignedZone: 'Online',
        shift: 'HANH_CHINH',
        status: 'ACTIVE',
      },
      {
        email: 'admin@sfwms.vn',
        name: 'Nguyễn Chi Tường',
        role: UserRole.ADMIN,
        warehouseCode: undefined,
        code: 'ADMIN-01',
        phone: '0909000001',
        department: 'Ban Giám Đốc',
        assignedZone: 'Toàn hệ thống',
        shift: 'HANH_CHINH',
        status: 'ACTIVE',
      },
      // WH-006 (Kho Gò Vấp)
      {
        email: 'govap@sfwms.vn',
        name: 'Nguyễn Hoàng Nam',
        role: UserRole.WAREHOUSE_MANAGER,
        warehouseCode: 'WH-006',
        code: 'NV-GV01',
        phone: '0908123456',
        department: 'Quản trị kho',
        assignedZone: 'Toàn bộ kho',
        shift: 'HANH_CHINH',
        status: 'ACTIVE',
        tasksCompleted: 1420,
        rating: 4.9,
      },
      {
        email: 'staff@sfwms.vn',
        name: 'Trần Văn Bình',
        role: UserRole.WAREHOUSE_STAFF,
        warehouseCode: 'WH-006',
        code: 'NV-GV02',
        phone: '0912345678',
        department: 'Vận hành kho',
        assignedZone: 'Khu Khô C & Soạn hàng',
        shift: 'CA_SANG',
        status: 'ACTIVE',
        tasksCompleted: 860,
        rating: 4.8,
      },
      {
        email: 'staff.kho@sfwms.vn',
        name: 'Lê Văn Kho',
        role: UserRole.WAREHOUSE_STAFF,
        warehouseCode: 'WH-006',
        code: 'NV-GV03',
        phone: '0933987654',
        department: 'Vận hành kho',
        assignedZone: 'Khu Mát A (0-4°C)',
        shift: 'CA_SANG',
        status: 'ACTIVE',
        tasksCompleted: 920,
        rating: 4.7,
      },
      {
        email: 'staff.thuy@sfwms.vn',
        name: 'Phạm Thị Thúy',
        role: UserRole.WAREHOUSE_STAFF,
        warehouseCode: 'WH-006',
        code: 'NV-GV04',
        phone: '0987654321',
        department: 'Vận hành kho',
        assignedZone: 'Khu Đông B (-18°C)',
        shift: 'CA_CHIEU',
        status: 'ACTIVE',
        tasksCompleted: 640,
        rating: 4.9,
      },
      {
        email: 'driver.tri@sfwms.vn',
        name: 'Võ Minh Trí',
        role: UserRole.DRIVER,
        warehouseCode: 'WH-006',
        code: 'NV-GV05',
        phone: '0977112233',
        department: 'Vận chuyển (Fleet)',
        assignedZone: 'Xe Máy Thùng Lạnh (0-4°C)',
        shift: 'CA_SANG',
        status: 'ACTIVE',
        tasksCompleted: 12,
        rating: 4.95,
        licensePlate: '59-V1 888.99',
        vehicleType: 'Xe Máy Thùng Lạnh (0-4°C)',
        currentTemp: 3.2,
        targetTempMin: 0.0,
        targetTempMax: 4.0,
        totalEarningsToday: 420000,
      },
      // WH-001 (Kho Quận 12)
      {
        email: 'manager_wh001@sfwms.vn',
        name: 'Đặng Quốc Huy (QL Q12)',
        role: UserRole.WAREHOUSE_MANAGER,
        warehouseCode: 'WH-001',
        code: 'NV-Q12-01',
        phone: '0901234567',
        department: 'Quản trị kho',
        assignedZone: 'Toàn bộ Kho Quận 12',
        shift: 'HANH_CHINH',
        status: 'ACTIVE',
      },
      {
        email: 'staff_wh001@sfwms.vn',
        name: 'Hoàng Minh Tuấn (Trực Kho Q12)',
        role: UserRole.WAREHOUSE_STAFF,
        warehouseCode: 'WH-001',
        code: 'NV-Q12-02',
        phone: '0902345678',
        department: 'Vận hành kho',
        assignedZone: 'Khu Lạnh & Soạn hàng Q12',
        shift: 'CA_SANG',
        status: 'ACTIVE',
      },
      // WH-002 (Kho Thủ Đức)
      {
        email: 'manager_wh002@sfwms.vn',
        name: 'Bùi Anh Tuấn (QL Thủ Đức)',
        role: UserRole.WAREHOUSE_MANAGER,
        warehouseCode: 'WH-002',
        code: 'NV-TD01',
        phone: '0903456789',
        department: 'Quản trị kho',
        assignedZone: 'Toàn bộ Kho Thủ Đức',
        shift: 'HANH_CHINH',
        status: 'ACTIVE',
      },
      {
        email: 'staff_wh002@sfwms.vn',
        name: 'Ngô Thanh Hải (Trực Kho Thủ Đức)',
        role: UserRole.WAREHOUSE_STAFF,
        warehouseCode: 'WH-002',
        code: 'NV-TD02',
        phone: '0904567890',
        department: 'Vận hành kho',
        assignedZone: 'Khu Khô & Đóng gói Thủ Đức',
        shift: 'CA_CHIEU',
        status: 'ACTIVE',
      },
      // WH-005 (Kho Bình Thạnh)
      {
        email: 'manager@sfwms.vn',
        name: 'Trần Văn Bình (Quản lý BThanh)',
        role: UserRole.WAREHOUSE_MANAGER,
        warehouseCode: 'WH-005',
        code: 'NV-BT01',
        phone: '0905678901',
        department: 'Quản trị kho',
        assignedZone: 'Toàn bộ Kho Bình Thạnh',
        shift: 'HANH_CHINH',
        status: 'ACTIVE',
      },
      {
        email: 'staff_wh005@sfwms.vn',
        name: 'Vũ Đức Thịnh (Trực Kho BThanh)',
        role: UserRole.WAREHOUSE_STAFF,
        warehouseCode: 'WH-005',
        code: 'NV-BT02',
        phone: '0906789012',
        department: 'Vận hành kho',
        assignedZone: 'Khu Nhập hàng & Kiểm kê BThanh',
        shift: 'CA_SANG',
        status: 'ACTIVE',
      },
      // ── ĐỘI XE KHO GÒ VẤP (WH-006) CHUẨN HÓA ──
      // 1. Xe Tải Lạnh 2.5T (Đặng Hoàng Phúc)
      {
        email: 'truck@sfwms.vn',
        name: 'Đặng Hoàng Phúc',
        role: UserRole.DRIVER,
        warehouseCode: 'WH-006',
        code: 'NV-GV09',
        phone: '0944778899',
        department: 'Vận chuyển (Fleet)',
        assignedZone: 'Xe Tải Lạnh 2.5 Tấn',
        shift: 'CA_SANG',
        status: 'ACTIVE',
        licensePlate: '51D-892.45',
        vehicleType: 'Xe Tải Lạnh 2.5 Tấn',
        currentTemp: -2.0,
        targetTempMin: -5.0,
        targetTempMax: 4.0,
        rating: 4.98,
        tasksCompleted: 6,
        totalEarningsToday: 750000,
      },
      // 2. Xe Bán Tải 1.5T (Phan Hữu Nam)
      {
        email: 'van@sfwms.vn',
        name: 'Phan Hữu Nam',
        role: UserRole.DRIVER,
        warehouseCode: 'WH-006',
        code: 'NV-GV08',
        phone: '0918776655',
        department: 'Vận chuyển (Fleet)',
        assignedZone: 'Xe Bán Tải Thùng Kín 1.5 Tấn',
        shift: 'CA_SANG',
        status: 'ACTIVE',
        licensePlate: '51C-734.12',
        vehicleType: 'Xe Bán Tải Thùng Kín 1.5 Tấn',
        currentTemp: 2.5,
        targetTempMin: 0.0,
        targetTempMax: 4.0,
        rating: 4.92,
        tasksCompleted: 8,
        totalEarningsToday: 520000,
      },
      // 3. Đội Xe Máy Gò Vấp (WH-006)
      {
        email: 'hung.nguyen@sfwms.vn',
        name: 'Nguyễn Văn Hùng',
        role: UserRole.DRIVER,
        warehouseCode: 'WH-006',
        code: 'NV-GV06',
        phone: '0909888111',
        department: 'Vận chuyển (Fleet)',
        assignedZone: 'Xe Máy Thường',
        shift: 'CA_SANG',
        status: 'ACTIVE',
        licensePlate: '59-G2 688.39',
        vehicleType: 'Xe Máy Thường',
        currentTemp: 2.8,
        targetTempMin: 0.0,
        targetTempMax: 4.0,
        rating: 4.90,
        tasksCompleted: 10,
        totalEarningsToday: 350000,
      },
      {
        email: 'bao.tran@sfwms.vn',
        name: 'Trần Quốc Bảo',
        role: UserRole.DRIVER,
        warehouseCode: 'WH-006',
        code: 'NV-GV07',
        phone: '0933445566',
        department: 'Vận chuyển (Fleet)',
        assignedZone: 'Xe Máy Lạnh',
        shift: 'CA_CHIEU',
        status: 'ACTIVE',
        licensePlate: '59-P1 456.78',
        vehicleType: 'Xe Máy Lạnh',
        currentTemp: 3.5,
        targetTempMin: 0.0,
        targetTempMax: 4.0,
        rating: 4.85,
        tasksCompleted: 8,
        totalEarningsToday: 280000,
      },
      // 4. Xe Máy Liên Kho (Bình Thạnh & Tân Bình)
      {
        email: 'long.bui@sfwms.vn',
        name: 'Bùi Hoàng Long',
        role: UserRole.DRIVER,
        warehouseCode: 'WH-002',
        code: 'TX-BT01',
        phone: '0988112244',
        department: 'Vận chuyển Hub Bình Thạnh',
        assignedZone: 'Xe Máy Thùng Lạnh',
        shift: 'CA_SANG',
        status: 'ACTIVE',
        licensePlate: '59-S2 555.66',
        vehicleType: 'Xe Máy Thùng Lạnh',
        currentTemp: 2.9,
        targetTempMin: 0.0,
        targetTempMax: 4.0,
        rating: 4.88,
        tasksCompleted: 11,
        totalEarningsToday: 380000,
      },
      {
        email: 'huy.truong@sfwms.vn',
        name: 'Trương Gia Huy',
        role: UserRole.DRIVER,
        warehouseCode: 'WH-003',
        code: 'TX-TB01',
        phone: '0977223344',
        department: 'Vận chuyển Hub Tân Bình',
        assignedZone: 'Xe Máy Thùng Lạnh',
        shift: 'CA_SANG',
        status: 'ACTIVE',
        licensePlate: '59-H1 333.22',
        vehicleType: 'Xe Máy Thùng Lạnh',
        currentTemp: 2.7,
        targetTempMin: 0.0,
        targetTempMax: 4.0,
        rating: 4.88,
        tasksCompleted: 10,
        totalEarningsToday: 350000,
      },
      {
        email: 'sales@sfwms.vn',
        name: 'Phạm Minh Đức (Kinh Doanh)',
        role: UserRole.SALES_STAFF,
        warehouseCode: undefined,
        code: 'KD-01',
        phone: '0908901234',
        department: 'Kinh doanh',
        assignedZone: 'Văn phòng',
        shift: 'HANH_CHINH',
        status: 'ACTIVE',
      },
    ];

    for (const item of initialUsers) {
      let user = await this.userRepository.findOneBy({ email: item.email });
      if (!user) {
        const passwordHash = await bcrypt.hash('password123', 10);
        const newUser = this.userRepository.create({
          email: item.email,
          name: item.name,
          passwordHash,
          role: item.role,
          warehouseCode: item.warehouseCode,
          code: item.code,
          phone: item.phone,
          department: item.department,
          assignedZone: item.assignedZone,
          shift: item.shift || 'HANH_CHINH',
          status: item.status || 'ACTIVE',
          tasksCompleted: (item as any).tasksCompleted || 0,
          rating: (item as any).rating || 5.0,
          licensePlate: (item as any).licensePlate,
          vehicleType: (item as any).vehicleType,
          currentTemp: (item as any).currentTemp ?? 3.2,
          targetTempMin: (item as any).targetTempMin ?? 0.0,
          targetTempMax: (item as any).targetTempMax ?? 4.0,
          totalEarningsToday: (item as any).totalEarningsToday ?? 0,
        });
        await this.userRepository.save(newUser);
        console.log(`Seeded user: ${item.email} (${item.name}) with default pass: password123`);
      } else {
        // Sync warehouseCode and meta if changed
        let needsUpdate = false;
        if (item.warehouseCode && user.warehouseCode !== item.warehouseCode) {
          user.warehouseCode = item.warehouseCode;
          needsUpdate = true;
        }
        if (item.code && user.code !== item.code) {
          user.code = item.code;
          needsUpdate = true;
        }
        if (item.assignedZone && user.assignedZone !== item.assignedZone) {
          user.assignedZone = item.assignedZone;
          needsUpdate = true;
        }
        if (item.department && user.department !== item.department) {
          user.department = item.department;
          needsUpdate = true;
        }
        if ((item as any).licensePlate && user.licensePlate !== (item as any).licensePlate) {
          user.licensePlate = (item as any).licensePlate;
          needsUpdate = true;
        }
        if ((item as any).vehicleType && user.vehicleType !== (item as any).vehicleType) {
          user.vehicleType = (item as any).vehicleType;
          needsUpdate = true;
        }
        if ((item as any).currentTemp !== undefined && user.currentTemp !== (item as any).currentTemp) {
          user.currentTemp = (item as any).currentTemp;
          needsUpdate = true;
        }
        if ((item as any).targetTempMin !== undefined && user.targetTempMin !== (item as any).targetTempMin) {
          user.targetTempMin = (item as any).targetTempMin;
          needsUpdate = true;
        }
        if ((item as any).targetTempMax !== undefined && user.targetTempMax !== (item as any).targetTempMax) {
          user.targetTempMax = (item as any).targetTempMax;
          needsUpdate = true;
        }
        if ((item as any).totalEarningsToday !== undefined && user.totalEarningsToday !== (item as any).totalEarningsToday) {
          user.totalEarningsToday = (item as any).totalEarningsToday;
          needsUpdate = true;
        }
        if ((item as any).rating !== undefined && user.rating !== (item as any).rating) {
          user.rating = (item as any).rating;
          needsUpdate = true;
        }
        if (needsUpdate) {
          await this.userRepository.save(user);
        }
      }
    }
  }

  private async ensureDefaultAccountsAndAddresses() {
    const defaultAccounts = [
      {
        email: 'lecongchung@sfwms.vn',
        name: 'Lê Công Chung',
        phone: '0377019958',
        role: UserRole.ADMIN,
        code: 'ADMIN-CHUNG',
        department: 'Ban Quản Trị Hệ Thống',
        warehouseCode: 'WH-006',
        assignedZone: 'Toàn bộ kho',
        shift: 'HANH_CHINH',
        address: '618/51/18 Quang Trung, Phường Thông Tây Hội, Thành phố Hồ Chí Minh',
        lat: 10.8407,
        lng: 106.6578,
        licensePlate: '51-A1 999.99',
        vehicleType: 'Xe Giao Hàng & Giám Sát Quản Trị',
        currentTemp: 3.2,
        targetTempMin: 0.0,
        targetTempMax: 4.0,
        rating: 5.0,
        tasksCompleted: 15,
        totalEarningsToday: 550000,
      },
      {
        email: 'customer@sfwms.vn',
        name: 'Khách Hàng Thử Nghiệm',
        phone: '0909999999',
        role: UserRole.CUSTOMER,
        code: 'KH-001',
        department: 'Khách hàng',
        address: '456 Lê Văn Thọ, Phường 11, Quận Gò Vấp, TP.HCM',
        lat: 10.8465,
        lng: 106.6622,
      },
      {
        email: 'admin@sfwms.vn',
        name: 'Nguyễn Chi Tường',
        phone: '0909000001',
        role: UserRole.ADMIN,
        code: 'ADMIN-01',
        department: 'Ban Giám Đốc',
        address: '123 Đường Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP.HCM',
        lat: 10.7769,
        lng: 106.7009,
      },
    ];

    for (const acc of defaultAccounts) {
      try {
        let user = await this.userRepository.findOne({
          where: [{ email: ILike(acc.email) }, { phone: acc.phone }],
          relations: ['addresses'],
        });

        if (!user) {
          const passwordHash = await bcrypt.hash('password123', 10);
          user = this.userRepository.create({
            email: acc.email,
            name: acc.name,
            phone: acc.phone,
            role: acc.role,
            code: acc.code,
            department: acc.department,
            warehouseCode: acc.warehouseCode,
            assignedZone: acc.assignedZone,
            shift: acc.shift || 'HANH_CHINH',
            status: 'ACTIVE',
            passwordHash,
          });
          user = await this.userRepository.save(user);
          console.log(`[UserService] Đã khởi tạo tài khoản mặc định: ${acc.email} (${acc.name})`);
        } else {
          // Luôn đảm bảo số điện thoại chính xác
          if (!user.phone && acc.phone) {
            user.phone = acc.phone;
          }
          if ((acc as any).licensePlate) user.licensePlate = (acc as any).licensePlate;
          if ((acc as any).vehicleType) user.vehicleType = (acc as any).vehicleType;
          if ((acc as any).currentTemp !== undefined) user.currentTemp = (acc as any).currentTemp;
          if ((acc as any).targetTempMin !== undefined) user.targetTempMin = (acc as any).targetTempMin;
          if ((acc as any).targetTempMax !== undefined) user.targetTempMax = (acc as any).targetTempMax;
          if ((acc as any).totalEarningsToday !== undefined) user.totalEarningsToday = (acc as any).totalEarningsToday;
          await this.userRepository.save(user);
        }

        // Đảm bảo luôn có địa chỉ mặc định
        if (!user.addresses || user.addresses.length === 0) {
          const addr = this.addressRepository.create({
            user,
            streetAddress: acc.address,
            latitude: acc.lat as any,
            longitude: acc.lng as any,
            isDefault: true,
          });
          await this.addressRepository.save(addr);
          console.log(`[UserService] Đã tự động gắn địa chỉ mặc định cho ${acc.email}: ${acc.address}`);
        }
      } catch (err: any) {
        console.warn(`[UserService] ensureDefaultAccountsAndAddresses error for ${acc.email}:`, err.message);
      }
    }
  }

  async findOneByEmail(email: string): Promise<User | null> {
    if (!email) return null;
    return this.findOneByIdentifier(email);
  }

  async findOneByIdentifier(identifier: string): Promise<User | null> {
    if (!identifier) return null;
    const clean = identifier.trim().toLowerCase();
    const digits = clean.replace(/\D/g, '');
    const isPhoneQuery = !clean.includes('@') && digits.length >= 9 && /^[+\d\s.()-]+$/.test(clean);

    const whereConditions: any[] = [
      { email: ILike(clean) },
      { code: ILike(clean) },
    ];
    if (isPhoneQuery) {
      whereConditions.push({ phone: digits });
      if (digits.startsWith('84') && digits.length === 11) {
        whereConditions.push({ phone: `0${digits.slice(2)}` });
      }
    }

    const directMatch = await this.userRepository.findOne({
      where: whereConditions,
      relations: ['addresses'],
    });
    if (directMatch) return directMatch;

    // Legacy generic alias support when driver@sfwms.vn is used
    if (clean === 'driver@sfwms.vn') {
      return this.userRepository.findOne({
        where: { email: ILike('driver.tri@sfwms.vn') },
        relations: ['addresses'],
      });
    }

    return null;
  }

  async findOneById(id: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { id },
      relations: ['addresses'],
    });
  }

  async findAll(query?: {
    role?: string;
    warehouseCode?: string;
    status?: string;
    search?: string;
  }): Promise<User[]> {
    const qb = this.userRepository.createQueryBuilder('user')
      .leftJoinAndSelect('user.addresses', 'address');

    if (query?.role && query.role !== 'ALL') {
      qb.andWhere('user.role = :role', { role: query.role });
    }

    if (query?.warehouseCode && query.warehouseCode !== 'ALL') {
      qb.andWhere('user.warehouseCode = :wh', { wh: query.warehouseCode });
    }

    if (query?.status && query.status !== 'ALL') {
      if (query.status === 'LOCKED') {
        qb.andWhere('(user.status = :lockedStatus OR user.lockedAt IS NOT NULL)', { lockedStatus: 'INACTIVE' });
      } else {
        qb.andWhere('user.status = :status AND user.lockedAt IS NULL', { status: query.status });
      }
    }

    if (query?.search && query.search.trim()) {
      const q = `%${query.search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(user.name) LIKE :q OR LOWER(user.email) LIKE :q OR LOWER(user.phone) LIKE :q OR LOWER(user.code) LIKE :q OR LOWER(user.companyName) LIKE :q)',
        { q },
      );
    }

    qb.orderBy('user.code', 'ASC');
    return qb.getMany();
  }

  private inferVehicleSpecs(vehicleType?: string): {
    vehicleCategory: 'MOTORBIKE' | 'VAN' | 'TRUCK';
    maxCapacityKg: number;
    maxVolumeLiters: number;
  } {
    const vt = String(vehicleType || '').toLowerCase();
    if (vt.includes('xe tải') || vt.includes('truck') || vt.includes('2.5t')) {
      return { vehicleCategory: 'TRUCK', maxCapacityKg: 2500, maxVolumeLiters: 6000 };
    }
    if (vt.includes('bán tải') || vt.includes('van') || vt.includes('1.5t')) {
      return { vehicleCategory: 'VAN', maxCapacityKg: 1500, maxVolumeLiters: 3000 };
    }
    if (vt.includes('mát')) {
      return { vehicleCategory: 'MOTORBIKE', maxCapacityKg: 25, maxVolumeLiters: 50 };
    }
    return { vehicleCategory: 'MOTORBIKE', maxCapacityKg: 30, maxVolumeLiters: 55 };
  }

  async findAllDrivers(filters?: { warehouseCode?: string; status?: string }): Promise<User[]> {
    const qb = this.userRepository.createQueryBuilder('user')
      .where('user.role = :role', { role: UserRole.DRIVER });

    if (filters?.warehouseCode && filters.warehouseCode !== 'ALL') {
      qb.andWhere('user.warehouseCode = :wh', { wh: filters.warehouseCode });
    }
    if (filters?.status && filters.status !== 'ALL') {
      qb.andWhere('user.status = :status', { status: filters.status });
    }
    qb.orderBy('user.warehouseCode', 'ASC').addOrderBy('user.name', 'ASC');
    const list = await qb.getMany();
    return list.map((u) => {
      const specs = this.inferVehicleSpecs(u.vehicleType);
      return {
        ...u,
        vehicleCategory: u.vehicleCategory || specs.vehicleCategory,
        maxCapacityKg: u.maxCapacityKg || specs.maxCapacityKg,
        maxVolumeLiters: u.maxVolumeLiters || specs.maxVolumeLiters,
      };
    });
  }

  async findDriverProfile(identifier: string): Promise<User | null> {
    return this.findOneByIdentifier(identifier);
  }

  async findAllB2BCustomers(search?: string): Promise<User[]> {
    const qb = this.userRepository.createQueryBuilder('user')
      .where('user.role = :role', { role: UserRole.CUSTOMER });

    if (search && search.trim()) {
      const q = `%${search.trim().toLowerCase()}%`;
      qb.andWhere('(LOWER(user.name) LIKE :q OR LOWER(user.companyName) LIKE :q OR LOWER(user.phone) LIKE :q OR LOWER(user.code) LIKE :q)', { q });
    }

    qb.orderBy('user.code', 'ASC');
    return qb.getMany();
  }

  async createB2BCustomer(data: Partial<User>): Promise<User> {
    const count = await this.userRepository.count({ where: { role: UserRole.CUSTOMER } });
    const code = data.code || `B2B-${String(count + 1).padStart(3, '0')}`;
    const email = data.email || `b2b.${code.toLowerCase()}@sfwms.vn`;

    const user = this.userRepository.create({
      ...data,
      name: data.name || data.companyName || 'Khách Hàng Doanh Nghiệp',
      companyName: data.companyName || data.name,
      code,
      email,
      role: UserRole.CUSTOMER,
      passwordHash: data.passwordHash || '$2b$10$EpRnTzVlqHNP0.fUbXUwSOyuiXe/QLSUG6x8ek5q79G/y/5qg9eG.', // password123
      creditLimit: data.creditLimit ? Number(data.creditLimit) : 50000000,
      debtBalance: data.debtBalance ? Number(data.debtBalance) : 0,
      discountRate: data.discountRate !== undefined ? Number(data.discountRate) : 5,
      b2bType: data.b2bType || 'DAILY',
      billingAddress: data.billingAddress || '',
      status: 'ACTIVE',
    });

    return this.userRepository.save(user);
  }

  async findAllStaff(query?: { warehouseCode?: string; role?: string; search?: string; status?: string }): Promise<User[]> {
    const qb = this.userRepository.createQueryBuilder('user');

    // Filter staff & managers & drivers (exclude pure customers if queried as staff)
    if (query?.role && query.role !== 'ALL') {
      qb.andWhere('user.role = :role', { role: query.role });
    } else {
      qb.andWhere('user.role IN (:...roles)', {
        roles: [UserRole.WAREHOUSE_STAFF, UserRole.WAREHOUSE_MANAGER, UserRole.DRIVER, UserRole.ADMIN, UserRole.SALES_STAFF],
      });
    }

    if (query?.warehouseCode && query.warehouseCode !== 'ALL') {
      qb.andWhere('user.warehouseCode = :warehouseCode', { warehouseCode: query.warehouseCode });
    }

    if (query?.status && query.status !== 'ALL') {
      qb.andWhere('user.status = :status', { status: query.status });
    }

    if (query?.search && query.search.trim()) {
      const s = `%${query.search.trim()}%`;
      qb.andWhere('(user.name ILIKE :s OR user.email ILIKE :s OR user.phone ILIKE :s OR user.code ILIKE :s OR user.assignedZone ILIKE :s)', { s });
    }

    qb.orderBy('user.createdAt', 'DESC');
    const staff = await qb.getMany();
    return staff.map((u) => {
      if (u.role !== UserRole.DRIVER) return u;
      const specs = this.inferVehicleSpecs(u.vehicleType);
      return {
        ...u,
        vehicleCategory: u.vehicleCategory || specs.vehicleCategory,
        maxCapacityKg: u.maxCapacityKg || specs.maxCapacityKg,
        maxVolumeLiters: u.maxVolumeLiters || specs.maxVolumeLiters,
      };
    });
  }

  async createStaff(dto: CreateStaffDto): Promise<User> {
    const cleanEmail = dto.email.trim().toLowerCase();
    const existing = await this.userRepository.findOne({
      where: { email: ILike(cleanEmail) },
    });
    if (existing) {
      throw new ConflictException(`Email "${dto.email}" đã tồn tại trong hệ thống (${existing.name})!`);
    }

    if (dto.code && dto.code.trim()) {
      const existingCode = await this.userRepository.findOne({
        where: { code: dto.code.trim() },
      });
      if (existingCode) {
        throw new ConflictException(`Mã nhân viên "${dto.code}" đã được sử dụng (${existingCode.name})!`);
      }
    }

    const passwordHash = await bcrypt.hash(dto.password || 'password123', 10);
    const autoCode = dto.code?.trim() || `NV-${(dto.warehouseCode || 'WH').replace('WH-', '')}-${Math.floor(100 + Math.random() * 900)}`;

    const isDriver = (dto.role || UserRole.WAREHOUSE_STAFF) === UserRole.DRIVER;
    const defaultVehicle = isDriver ? (dto.vehicleType || 'Xe Máy Thường') : dto.vehicleType;
    const specs = isDriver ? this.inferVehicleSpecs(defaultVehicle) : null;

    const user = this.userRepository.create({
      name: dto.name.trim(),
      email: cleanEmail,
      passwordHash,
      phone: dto.phone?.trim() || '',
      role: dto.role || UserRole.WAREHOUSE_STAFF,
      warehouseCode: dto.warehouseCode || 'WH-006',
      assignedZone: dto.assignedZone || (isDriver ? defaultVehicle : 'Toàn bộ kho'),
      shift: dto.shift || 'HANH_CHINH',
      status: dto.status || 'ACTIVE',
      department: dto.department || (dto.role === UserRole.DRIVER ? 'Vận chuyển (Fleet)' : dto.role === UserRole.WAREHOUSE_MANAGER ? 'Quản trị kho' : 'Vận hành kho'),
      code: autoCode,
      vehicleType: defaultVehicle,
      licensePlate: dto.licensePlate?.trim() || (isDriver ? '59-X1 000.00' : undefined),
      vehicleCategory: dto.vehicleCategory || specs?.vehicleCategory,
      maxCapacityKg: dto.maxCapacityKg ?? specs?.maxCapacityKg,
      maxVolumeLiters: dto.maxVolumeLiters ?? specs?.maxVolumeLiters,
      tasksCompleted: 0,
      rating: 5.0,
    });

    try {
      return await this.userRepository.save(user);
    } catch (err: any) {
      if (err.code === '23505' || err.message?.includes('duplicate key') || err.message?.includes('violates unique constraint')) {
        throw new ConflictException('Email hoặc Mã nhân viên đã tồn tại trên hệ thống!');
      }
      throw err;
    }
  }

  async updateStaff(id: string, dto: UpdateStaffDto): Promise<User> {
    let user: User | null = null;

    if (id && id.length > 10) {
      user = await this.userRepository.findOneBy({ id });
    }

    // Fallback: match by email or code if client had stale cached ID
    if (!user && dto.email) {
      user = await this.userRepository.findOne({
        where: { email: ILike(dto.email.trim().toLowerCase()) },
      });
    }

    if (!user && dto.code) {
      user = await this.userRepository.findOne({
        where: { code: dto.code.trim() },
      });
    }

    if (!user) {
      throw new NotFoundException(`Không tìm thấy nhân viên với ID hoặc Email ${dto.email || id}. Vui lòng làm mới danh sách!`);
    }

    // Check email uniqueness if email is changed
    if (dto.email !== undefined && dto.email.trim().length > 0) {
      const newEmail = dto.email.trim().toLowerCase();
      if (newEmail !== user.email.toLowerCase()) {
        const existingWithEmail = await this.userRepository.findOne({
          where: { email: ILike(newEmail) },
        });
        if (existingWithEmail && existingWithEmail.id !== user.id) {
          throw new ConflictException(`Email "${newEmail}" đã được sử dụng bởi nhân viên khác (${existingWithEmail.name})!`);
        }
        user.email = newEmail;
      }
    }

    // Check code uniqueness if code is changed
    if (dto.code !== undefined && dto.code.trim().length > 0) {
      const newCode = dto.code.trim();
      if (newCode !== user.code) {
        const existingWithCode = await this.userRepository.findOne({
          where: { code: newCode },
        });
        if (existingWithCode && existingWithCode.id !== user.id) {
          throw new ConflictException(`Mã nhân viên "${newCode}" đã được sử dụng bởi nhân viên khác (${existingWithCode.name})!`);
        }
        user.code = newCode;
      }
    }

    if (dto.name !== undefined) user.name = dto.name.trim();
    if (dto.phone !== undefined) user.phone = dto.phone.trim();
    if (dto.role !== undefined) user.role = dto.role;
    if (dto.warehouseCode !== undefined) user.warehouseCode = dto.warehouseCode;
    if (dto.assignedZone !== undefined) user.assignedZone = dto.assignedZone;
    if (dto.shift !== undefined) user.shift = dto.shift;
    if (dto.status !== undefined) user.status = dto.status;
    if (dto.department !== undefined) user.department = dto.department;
    if (dto.tasksCompleted !== undefined) user.tasksCompleted = dto.tasksCompleted;
    if (dto.rating !== undefined) user.rating = dto.rating;
    if (dto.vehicleType !== undefined) user.vehicleType = dto.vehicleType.trim();
    if (dto.licensePlate !== undefined) user.licensePlate = dto.licensePlate.trim();
    if (dto.vehicleCategory !== undefined) user.vehicleCategory = dto.vehicleCategory;
    if (dto.maxCapacityKg !== undefined) user.maxCapacityKg = Number(dto.maxCapacityKg);
    if (dto.maxVolumeLiters !== undefined) user.maxVolumeLiters = Number(dto.maxVolumeLiters);
    if (user.role === UserRole.DRIVER && !user.vehicleCategory) {
      const specs = this.inferVehicleSpecs(user.vehicleType);
      user.vehicleCategory = specs.vehicleCategory;
      user.maxCapacityKg = user.maxCapacityKg || specs.maxCapacityKg;
      user.maxVolumeLiters = user.maxVolumeLiters || specs.maxVolumeLiters;
    }

    if (dto.password && dto.password.trim().length > 0) {
      user.passwordHash = await bcrypt.hash(dto.password.trim(), 10);
    }

    try {
      return await this.userRepository.save(user);
    } catch (err: any) {
      if (err.code === '23505' || err.message?.includes('duplicate key') || err.message?.includes('violates unique constraint')) {
        throw new ConflictException('Email hoặc Mã nhân viên đã tồn tại trên hệ thống!');
      }
      throw err;
    }
  }

  async toggleStaffStatus(id: string, status?: string): Promise<User> {
    const user = await this.userRepository.findOneBy({ id });
    if (!user) {
      throw new NotFoundException(`Không tìm thấy nhân viên với ID ${id}. Vui lòng làm mới danh sách!`);
    }

    if (status) {
      user.status = status;
    } else {
      user.status = user.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    }

    return this.userRepository.save(user);
  }

  async remove(id: string): Promise<void> {
    await this.userRepository.delete(id);
  }

  async updatePasswordDirect(userId: string, newPasswordPlain: string): Promise<User> {
    const user = await this.findOneById(userId);
    if (!user) throw new NotFoundException('Không tìm thấy người dùng!');
    user.passwordHash = await bcrypt.hash(newPasswordPlain.trim(), 10);
    return this.userRepository.save(user);
  }

  async findByPhone(phone: string): Promise<User | null> {
    if (!phone) return null;
    const clean = phone.trim();
    return this.userRepository.findOne({
      where: [{ phone: clean }, { phone: ILike(`%${clean.slice(-9)}%`) }],
    });
  }

  async saveUser(user: User): Promise<User> {
    return this.userRepository.save(user);
  }

  async create(userDto: Partial<User>): Promise<User> {
    let passwordHash = userDto.passwordHash;
    if (passwordHash && passwordHash.trim()) {
      passwordHash = await bcrypt.hash(passwordHash.trim(), 10);
    } else if (userDto.role !== UserRole.CUSTOMER) {
      passwordHash = await bcrypt.hash('password123', 10);
    } else {
      passwordHash = null;
    }

    const email = userDto.email && userDto.email.trim() ? userDto.email.trim() : null;
    const phone = userDto.phone && userDto.phone.trim() ? userDto.phone.trim() : null;
    
    // Auto-generate employee/partner code if not provided
    let code = userDto.code;
    if (!code || !code.trim()) {
      const rolePrefix: Record<string, string> = {
        ADMIN: 'ADM',
        WAREHOUSE_MANAGER: 'MGR',
        WAREHOUSE_STAFF: 'NV',
        SALES_STAFF: 'SLS',
        DRIVER: 'DRV',
        CUSTOMER: userDto.companyName ? 'B2B' : 'CUST',
      };
      const prefix = rolePrefix[userDto.role || 'WAREHOUSE_STAFF'] || 'USR';
      const count = await this.userRepository.count({ where: { role: userDto.role } });
      code = `${prefix}-${String(count + 1).padStart(2, '0')}`;
    }

    const user = this.userRepository.create({
      ...userDto,
      email,
      phone,
      code,
      status: userDto.status || 'ACTIVE',
      shift: userDto.shift || 'HANH_CHINH',
      warehouseCode: userDto.warehouseCode || 'WH-006',
      passwordHash,
    });
    return this.userRepository.save(user);
  }

  async update(id: string, updateDto: any): Promise<User> {
    const user = await this.findOneById(id);
    if (!user) {
      throw new Error('User not found');
    }
    const updatableFields = [
      'name', 'phone', 'role', 'warehouseCode', 'code',
      'assignedZone', 'shift', 'status', 'department', 'gender', 'dob',
      'companyName', 'taxCode', 'b2bType', 'creditLimit', 'debtBalance',
      'discountRate', 'billingAddress', 'licensePlate', 'vehicleType',
      'targetTempMin', 'targetTempMax'
    ];
    for (const field of updatableFields) {
      if (updateDto[field] !== undefined) {
        (user as any)[field] = updateDto[field];
      }
    }
    if (updateDto.email !== undefined) {
      user.email = updateDto.email && updateDto.email.trim() ? updateDto.email.trim() : null;
    }
    if (updateDto.password && updateDto.password.trim()) {
      user.passwordHash = await bcrypt.hash(updateDto.password.trim(), 10);
    }
    return this.userRepository.save(user);
  }

  async onboardCustomer(firebaseUid: string, phone: string, name: string, addressStr?: string, lat?: number, lng?: number): Promise<User> {
    let user = await this.userRepository.findOneBy({ firebaseUid });
    let isNewUser = false;
    if (!user) {
      isNewUser = true;
      user = this.userRepository.create({
        firebaseUid,
        phone,
        name,
        role: UserRole.CUSTOMER,
        points: 0,
        tier: 'Thành viên mới',
      });
    } else {
      if (name) user.name = name;
      if (phone) user.phone = phone;
    }
    const savedUser = await this.userRepository.save(user);
    return savedUser;
  }

  async updateProfile(userId: string, body: any): Promise<User> {
    const user = await this.findOneById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (body.name !== undefined && body.name !== null) user.name = body.name.toString().trim();
    if (body.gender !== undefined && body.gender !== null) user.gender = body.gender.toString();
    if (body.dob !== undefined && body.dob !== null) user.dob = body.dob.toString();
    if (body.phone !== undefined && body.phone !== null && body.phone !== '') user.phone = body.phone.toString().trim();
    if (body.email !== undefined && body.email !== null && body.email !== '') user.email = body.email.toString().trim();

    await this.userRepository.save(user);

    // Xử lý lưu địa chỉ vào bảng addresses
    const addressStr = (body.addressStr || body.streetAddress || body.address || '').toString().trim();
    const lat = body.lat !== undefined ? body.lat : (body.latitude !== undefined ? body.latitude : null);
    const lng = body.lng !== undefined ? body.lng : (body.longitude !== undefined ? body.longitude : null);

    if (addressStr) {
      let addr = await this.addressRepository.findOne({
        where: { userId, isDefault: true },
      });
      if (!addr) {
        addr = await this.addressRepository.findOne({
          where: { userId },
          order: { createdAt: 'DESC' },
        });
      }

      if (addr) {
        addr.streetAddress = addressStr;
        if (lat !== null && lat !== undefined) addr.latitude = lat;
        if (lng !== null && lng !== undefined) addr.longitude = lng;
        addr.isDefault = true;
        await this.addressRepository.save(addr);
      } else {
        addr = this.addressRepository.create({
          userId,
          streetAddress: addressStr,
          latitude: lat || null,
          longitude: lng || null,
          isDefault: true,
        });
        await this.addressRepository.save(addr);
      }
    }

    const updatedUser = await this.findOneById(userId);
    return updatedUser!;
  }

  async toggleLock(id: string): Promise<any> {
    const user = await this.findOneById(id);
    if (!user) {
      throw new Error('User not found');
    }
    const isLocked = user.status === 'INACTIVE';
    user.status = isLocked ? 'ACTIVE' : 'INACTIVE';
    user.lockedAt = isLocked ? null : new Date();
    await this.userRepository.save(user);

    this.auditLogService?.create({
      actorName: 'Quản trị viên (Admin)',
      actorRole: 'ADMIN',
      action: isLocked ? 'Mở khóa tài khoản nhân sự' : 'Khóa tài khoản nhân sự',
      actionCode: isLocked ? 'USER_ACCOUNT_UNLOCKED' : 'USER_ACCOUNT_LOCKED',
      target: 'users',
      targetId: user.email || user.code || user.id,
      clientApp: 'WEB_DASHBOARD',
      serviceName: 'user-service',
      severity: isLocked ? AuditSeverity.INFO : AuditSeverity.WARN,
      details: `Tài khoản [${user.code || 'USER'}] ${user.name} (${user.email || user.phone}) đã được ${isLocked ? 'mở khóa hoạt động' : 'khóa ngưng hoạt động'}.`,
      payloadBefore: { status: isLocked ? 'INACTIVE' : 'ACTIVE' },
      payloadAfter: { status: isLocked ? 'ACTIVE' : 'INACTIVE' },
    }).catch(() => {});

    return { isLocked: !isLocked };
  }

  async resetPassword(id: string, customPassword?: string): Promise<{ newPassword: string }> {
    const user = await this.findOneById(id);
    if (!user) {
      throw new Error('User not found');
    }
    let newPassword = customPassword && customPassword.trim() ? customPassword.trim() : '';
    if (!newPassword) {
      // Generate random 8-char password
      const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
      for (let i = 0; i < 8; i++) {
        newPassword += chars.charAt(Math.floor(Math.random() * chars.length));
      }
    }
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await this.userRepository.save(user);

    this.auditLogService?.create({
      actorName: 'Quản trị viên (Admin)',
      actorRole: 'ADMIN',
      action: 'Đặt lại mật khẩu người dùng',
      actionCode: 'USER_PASSWORD_RESET',
      target: 'users',
      targetId: user.email || user.code || user.id,
      clientApp: 'WEB_DASHBOARD',
      serviceName: 'user-service',
      severity: AuditSeverity.WARN,
      details: `Mật khẩu của tài khoản [${user.code || 'USER'}] ${user.name} (${user.email || user.phone}) đã được quản trị viên đặt lại thành công.`,
    }).catch(() => {});

    return { newPassword };
  }

  async updateRole(id: string, role: UserRole): Promise<User> {
    const user = await this.findOneById(id);
    if (!user) {
      throw new Error('User not found');
    }
    user.role = role;
    return this.userRepository.save(user);
  }
}
