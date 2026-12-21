# 01. DANH MỤC CÁC LỚP VÀ THÀNH PHẦN HƯỚNG ĐỐI TƯỢNG (CLASS INVENTORY)

> **Dự án**: Smart Food Warehouse Management System (SmartWarehouse)
> **Phương pháp thu thập**: Phân tích trực tiếp cú pháp TypeScript AST (Abstract Syntax Tree) trên toàn bộ mã nguồn backend, frontend và IoT.
> **Tổng số thành phần OOP xác minh**: 179 thành phần (bao gồm Entities, Services, Controllers, DTOs, Interfaces, Enums).

---

## 1. Microservice: user-service (22 thành phần)

### Entitys (5)

#### AuditLog (Class)
- **Đường dẫn file**: [backend\services\user-service\src\audit-log\audit-log.entity.ts](file:///backend\services\user-service\src\audit-log\audit-log.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + timestamp: Date *[@CreateDateColumn]*
  - + actorId: string *[@Column]*
  - + actorName: string *[@Column]*
  - + actorRole: string *[@Column]*
  - + action: string *[@Column]*
  - + actionCode: string *[@Column]*
  - + target: string *[@Column]*
  - + targetId: string *[@Column]*
  - + clientApp: string *[@Column]*
  - + serviceName: string *[@Column]*
  - + ipAddress: string *[@Column]*
  - + severity: AuditSeverity *[@Column]*
  - + details: string *[@Column]*
  - + payloadBefore: any *[@Column]*
  - + payloadAfter: any *[@Column]*

#### OtpVerification (Class)
- **Đường dẫn file**: [backend\services\user-service\src\auth\otp-verification.entity.ts](file:///backend\services\user-service\src\auth\otp-verification.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + phone: string *[@Index, @Column]*
  - + otpCode: string *[@Column]*
  - + actionType: string *[@Column]*
  - + expiresAt: Date *[@Column]*
  - + isUsed: boolean *[@Column]*
  - + attempts: number *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*

#### SystemSetting (Class)
- **Đường dẫn file**: [backend\services\user-service\src\system-settings\system-setting.entity.ts](file:///backend\services\user-service\src\system-settings\system-setting.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + key: string *[@PrimaryColumn]*
  - + value: string *[@Column]*
  - + description: string *[@Column]*
  - + updatedAt: Date *[@UpdateDateColumn]*

#### Address (Class)
- **Đường dẫn file**: [backend\services\user-service\src\user\address.entity.ts](file:///backend\services\user-service\src\user\address.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + userId: string *[@Column]*
  - + user: User *[@ManyToOne, @JoinColumn]*
  - + streetAddress: string *[@Column]*
  - + latitude: number *[@Column]*
  - + longitude: number *[@Column]*
  - + isDefault: boolean *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
- **Quan hệ TypeORM**:
  - ManyToOne tới () => User qua thuộc tính user

#### User (Class)
- **Đường dẫn file**: [backend\services\user-service\src\user\user.entity.ts](file:///backend\services\user-service\src\user\user.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + name: string *[@Column]*
  - + email: string *[@Column]*
  - + passwordHash: string *[@Column]*
  - + role: UserRole *[@Column]*
  - + phone: string *[@Column]*
  - + warehouseCode: string *[@Column]*
  - + code: string *[@Column]*
  - + assignedZone: string *[@Column]*
  - + shift: string *[@Column]*
  - + status: string *[@Column]*
  - + department: string *[@Column]*
  - + tasksCompleted: number *[@Column]*
  - + rating: number *[@Column]*
  - + gender: string *[@Column]*
  - + dob: string *[@Column]*
  - + addresses: Address[] *[@OneToMany]*
  - + lockedAt: Date *[@Column]*
  - + firebaseUid: string *[@Column]*
  - + tier: string *[@Column]*
  - + points: number *[@Column]*
  - + licensePlate: string *[@Column]*
  - + vehicleType: string *[@Column]*
  - + currentTemp: number *[@Column]*
  - + targetTempMin: number *[@Column]*
  - + targetTempMax: number *[@Column]*
  - + totalEarningsToday: number *[@Column]*
  - + companyName: string *[@Column]*
  - + taxCode: string *[@Column]*
  - + b2bType: string *[@Column]*
  - + creditLimit: number *[@Column]*
  - + debtBalance: number *[@Column]*
  - + discountRate: number *[@Column]*
  - + billingAddress: string *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
- **Quan hệ TypeORM**:
  - OneToMany tới () => Address qua thuộc tính addresses

### Services (5)

#### AuditLogService (Class)
- **Đường dẫn file**: [backend\services\user-service\src\audit-log\audit-log.service.ts](file:///backend\services\user-service\src\audit-log\audit-log.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - auditLogRepository: Repository<AuditLog> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + create(dto: Partial<AuditLog>): Promise<AuditLog>
  - + getStats(): Promise<{
    total: number;
    infoCount: number;
    warnCount: number;
    criticalCount: number;
    todayCount: number;
  }>
  - + findById(id: string): Promise<AuditLog>
  - + findAll(filters?: {
    severity?: AuditSeverity | 'ALL';
    serviceName?: string;
    clientApp?: string;
    actorRole?: string;
    actionCode?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ data: AuditLog[]; total: number }>

#### AuthService (Class)
- **Đường dẫn file**: [backend\services\user-service\src\auth\auth.service.ts](file:///backend\services\user-service\src\auth\auth.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - userService: UserService
  - - jwtService: JwtService
  - - esmsService: EsmsService
  - - auditLogService: AuditLogService *[@Optional]*
- **Phương thức (Methods)**:
  - + validateUser(identifier: string, pass: string): Promise<any>
  - + login(user: any): void
  - + sendOtp(phone: string, actionType: string): void
  - + verifyOtp(phone: string, otpCode: string, actionType?: string): void
  - + forgotPasswordConfirm(phone: string, otpCode: string, newPassword: string): void
  - + sendChangePasswordOtp(userId: string): void
  - + changePassword(userId: string, oldPassword: string, newPassword: string, otpCode: string): void
  - + sendPhoneUpdateOtp(userId: string, newPhone: string): void
  - + verifyPhoneUpdateOtp(userId: string, newPhone: string, otpCode: string): void
  - + registerWithOtp(dto: {
    phone: string;
    name: string;
    password: string;
    otpCode: string;
    role?: UserRole;
  }): void
  - + loginWithOtp(phone: string, otpCode: string): void

#### EsmsService (Class)
- **Đường dẫn file**: [backend\services\user-service\src\auth\esms.service.ts](file:///backend\services\user-service\src\auth\esms.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - apiKey: string
  - - secretKey: string
  - - smsType: string
  - - brandname: string
  - - isLiveSend: boolean
  - - otpRepository: Repository<OtpVerification> *[@InjectRepository]*
  - - configService: ConfigService
- **Phương thức (Methods)**:
  - + normalizePhone(rawPhone: string): string
  - + isValidVietnamPhone(phone: string): boolean
  - + sendOtp(rawPhone: string, actionType: OtpActionType | string): Promise<{
    success: boolean;
    phone: string;
    cooldownSeconds: number;
    expiresAt: Date;
    otpCode?: string;
    message: string;
  }>
  - + verifyOtp(rawPhone: string, otpCode: string, actionType?: string): Promise<{ success: boolean; verified: boolean }>
  - - broadcastToFrontendTerminals(data: { phone: string; otpCode: string; action?: string }): void

#### SystemSettingsService (Class)
- **Đường dẫn file**: [backend\services\user-service\src\system-settings\system-settings.service.ts](file:///backend\services\user-service\src\system-settings\system-settings.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - settingsRepo: Repository<SystemSetting> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + getAllSettings(): Promise<Record<string, string>>
  - + getSetting(key: string): Promise<string | null>
  - + updateSettings(updates: Record<string, string>): Promise<void>
  - + triggerBackup(): Promise<{ message: string, timestamp: string }>
  - + triggerAIRetrain(): Promise<{ message: string, jobId: string }>

#### UserService (Class)
- **Đường dẫn file**: [backend\services\user-service\src\user\user.service.ts](file:///backend\services\user-service\src\user\user.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - userRepository: Repository<User> *[@InjectRepository]*
  - - addressRepository: Repository<Address> *[@InjectRepository]*
  - - auditLogService: AuditLogService *[@Optional]*
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - - ensureDefaultAccountsAndAddresses(): void
  - + findOneByEmail(email: string): Promise<User | null>
  - + findOneByIdentifier(identifier: string): Promise<User | null>
  - + findOneById(id: string): Promise<User | null>
  - + findAll(query?: {
    role?: string;
    warehouseCode?: string;
    status?: string;
    search?: string;
  }): Promise<User[]>
  - + findAllDrivers(filters?: { warehouseCode?: string; status?: string }): Promise<User[]>
  - + findDriverProfile(identifier: string): Promise<User | null>
  - + findAllB2BCustomers(search?: string): Promise<User[]>
  - + createB2BCustomer(data: Partial<User>): Promise<User>
  - + findAllStaff(query?: { warehouseCode?: string; role?: string; search?: string; status?: string }): Promise<User[]>
  - + createStaff(dto: CreateStaffDto): Promise<User>
  - + updateStaff(id: string, dto: UpdateStaffDto): Promise<User>
  - + toggleStaffStatus(id: string, status?: string): Promise<User>
  - + remove(id: string): Promise<void>
  - + updatePasswordDirect(userId: string, newPasswordPlain: string): Promise<User>
  - + findByPhone(phone: string): Promise<User | null>
  - + saveUser(user: User): Promise<User>
  - + create(userDto: Partial<User>): Promise<User>
  - + update(id: string, updateDto: any): Promise<User>
  - + onboardCustomer(firebaseUid: string, phone: string, name: string, addressStr?: string, lat?: number, lng?: number): Promise<User>
  - + updateProfile(userId: string, body: any): Promise<User>
  - + toggleLock(id: string): Promise<any>
  - + resetPassword(id: string, customPassword?: string): Promise<{ newPassword: string }>
  - + updateRole(id: string, role: UserRole): Promise<User>

### Controllers (4)

#### AuditLogController (Class)
- **Đường dẫn file**: [backend\services\user-service\src\audit-log\audit-log.controller.ts](file:///backend\services\user-service\src\audit-log\audit-log.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - auditLogService: AuditLogService
- **Phương thức (Methods)**:
  - + getStats(): void
  - + findById(id: string): void
  - + findAll(severity?: AuditSeverity, serviceName?: string, clientApp?: string, actorRole?: string, actionCode?: string, search?: string, dateFrom?: string, dateTo?: string, limit?: string, offset?: string): void
  - + create(body: any): void

#### AuthController (Class)
- **Đường dẫn file**: [backend\services\user-service\src\auth\auth.controller.ts](file:///backend\services\user-service\src\auth\auth.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - authService: AuthService
  - - userService: UserService
- **Phương thức (Methods)**:
  - + login(body: any): void
  - + sendOtp(body: any): void
  - + verifyOtp(body: any): void
  - + forgotPasswordConfirm(body: any): void
  - + register(body: any): void
  - + loginOtp(body: any): void
  - + sendChangePasswordOtp(req: any): void
  - + changePassword(req: any, body: any): void
  - + sendPhoneOtp(req: any, body: { phone: string }): void
  - + verifyPhoneOtp(req: any, body: { phone: string; otpCode: string }): void
  - + getMe(req: any): void
  - + getProfile(req: any): void
  - + updateProfile(req: any, body: any): void

#### SystemSettingsController (Class)
- **Đường dẫn file**: [backend\services\user-service\src\system-settings\system-settings.controller.ts](file:///backend\services\user-service\src\system-settings\system-settings.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - settingsService: SystemSettingsService
- **Phương thức (Methods)**:
  - + getSettings(): void
  - + updateSettings(updates: Record<string, string>): void
  - + triggerBackup(): void
  - + triggerAIRetrain(): void

#### UserController (Class)
- **Đường dẫn file**: [backend\services\user-service\src\user\user.controller.ts](file:///backend\services\user-service\src\user\user.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - userService: UserService
- **Phương thức (Methods)**:
  - + onboardCustomer(body: { firebaseUid: string; phone: string; name: string }): void
  - + updateProfile(req: any, body: any): void
  - + findAllDrivers(warehouseCode?: string, status?: string): void
  - + getDriverMe(req: any): void
  - + findAllB2BCustomers(search?: string): void
  - + createB2BCustomer(body: any): void
  - + findAllStaff(warehouseCode?: string, role?: string, search?: string, status?: string): void
  - + createStaff(body: CreateStaffDto): void
  - + updateStaff(id: string, body: UpdateStaffDto): void
  - + toggleStaffStatus(id: string, body?: { status?: string }): void
  - + deleteStaff(id: string): void
  - + findAll(role?: string, warehouseCode?: string, status?: string, search?: string): void
  - + findOne(id: string): void
  - + create(body: any): void
  - + updateUser(id: string, body: any): void
  - + remove(id: string): void
  - + toggleLock(id: string): void
  - + resetPassword(id: string, body?: { password?: string }): void
  - + updateRole(id: string, body: { role: UserRole }): void

### Interfaces (2)

#### CreateStaffDto (Interface)
- **Đường dẫn file**: [backend\services\user-service\src\user\user.service.ts](file:///backend\services\user-service\src\user\user.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + name: string
  - + email: string
  - + password?: string
  - + phone?: string
  - + role?: UserRole
  - + warehouseCode?: string
  - + assignedZone?: string
  - + shift?: string
  - + status?: string
  - + department?: string
  - + code?: string

#### UpdateStaffDto (Interface)
- **Đường dẫn file**: [backend\services\user-service\src\user\user.service.ts](file:///backend\services\user-service\src\user\user.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + name?: string
  - + email?: string
  - + password?: string
  - + phone?: string
  - + role?: UserRole
  - + warehouseCode?: string
  - + assignedZone?: string
  - + shift?: string
  - + status?: string
  - + department?: string
  - + code?: string
  - + tasksCompleted?: number
  - + rating?: number

### Enums (3)

#### AuditSeverity (Enum)
- **Đường dẫn file**: [backend\services\user-service\src\audit-log\audit-log.entity.ts](file:///backend\services\user-service\src\audit-log\audit-log.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - INFO = 'INFO'
  - WARN = 'WARN'
  - CRITICAL = 'CRITICAL'

#### OtpActionType (Enum)
- **Đường dẫn file**: [backend\services\user-service\src\auth\otp-verification.entity.ts](file:///backend\services\user-service\src\auth\otp-verification.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - REGISTER = 'REGISTER'
  - RESET_PASSWORD = 'RESET_PASSWORD'
  - LOGIN_OTP = 'LOGIN_OTP'
  - UPDATE_PHONE = 'UPDATE_PHONE'
  - CHANGE_PASSWORD = 'CHANGE_PASSWORD'

#### UserRole (Enum)
- **Đường dẫn file**: [backend\services\user-service\src\user\user.entity.ts](file:///backend\services\user-service\src\user\user.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - ADMIN = 'ADMIN'
  - WAREHOUSE_MANAGER = 'WAREHOUSE_MANAGER'
  - WAREHOUSE_STAFF = 'WAREHOUSE_STAFF'
  - SALES_STAFF = 'SALES_STAFF'
  - DRIVER = 'DRIVER'
  - CUSTOMER = 'CUSTOMER'

### Guards (2)

#### JwtAuthGuard (Class)
- **Đường dẫn file**: [backend\services\user-service\src\auth\jwt-auth.guard.ts](file:///backend\services\user-service\src\auth\jwt-auth.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: AuthGuard('jwt')

#### RolesGuard (Class)
- **Đường dẫn file**: [backend\services\user-service\src\auth\roles.guard.ts](file:///backend\services\user-service\src\auth\roles.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: CanActivate
- **Thuộc tính (Attributes)**:
  - - reflector: Reflector
- **Phương thức (Methods)**:
  - + canActivate(context: ExecutionContext): boolean

### Strategys (1)

#### JwtStrategy (Class)
- **Đường dẫn file**: [backend\services\user-service\src\auth\jwt.strategy.ts](file:///backend\services\user-service\src\auth\jwt.strategy.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: PassportStrategy(Strategy)
- **Thuộc tính (Attributes)**:
  - - config: ConfigService
  - - userService: UserService
- **Phương thức (Methods)**:
  - + validate(payload: any): void

## 2. Microservice: product-service (18 thành phần)

### Entitys (3)

#### Category (Class)
- **Đường dẫn file**: [backend\services\product-service\src\category\category.entity.ts](file:///backend\services\product-service\src\category\category.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + name: string *[@Column]*
  - + slug: string *[@Column]*
  - + description: string *[@Column]*
  - + imageUrl: string *[@Column]*
  - + isActive: boolean *[@Column]*
  - + productCount: number *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*

#### Product (Class)
- **Đường dẫn file**: [backend\services\product-service\src\product\product.entity.ts](file:///backend\services\product-service\src\product\product.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + sku: string *[@Column]*
  - + name: string *[@Column]*
  - + category: string *[@Column]*
  - + storageType: StorageType *[@Column]*
  - + minTemp: number *[@Column]*
  - + maxTemp: number *[@Column]*
  - + maxHumidity: number *[@Column]*
  - + unit: string *[@Column]*
  - + price: number *[@Column]*
  - + originalPrice: number *[@Column]*
  - + imageUrl: string *[@Column]*
  - + description: string *[@Column]*
  - + origin: string *[@Column]*
  - + preservation: string *[@Column]*
  - + isFlashSale: boolean *[@Column]*
  - + discountPercent: number *[@Column]*
  - + rating: number *[@Column]*
  - + soldCount: number *[@Column]*
  - + stock: number *[@Column]*
  - + isExpired: boolean *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*

#### Voucher (Class)
- **Đường dẫn file**: [backend\services\product-service\src\voucher\voucher.entity.ts](file:///backend\services\product-service\src\voucher\voucher.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + code: string *[@Column]*
  - + title: string *[@Column]*
  - + description: string *[@Column]*
  - + discountType: DiscountType *[@Column]*
  - + discountValue: number *[@Column]*
  - + minOrderValue: number *[@Column]*
  - + maxDiscount: number *[@Column]*
  - + usageLimit: number *[@Column]*
  - + usedCount: number *[@Column]*
  - + limitPerUser: number *[@Column]*
  - + applicableScope: ApplicableScope *[@Column]*
  - + applicableCategories: string[] *[@Column]*
  - + applicableProductIds: string[] *[@Column]*
  - + startDate: Date *[@Column]*
  - + endDate: Date *[@Column]*
  - + isActive: boolean *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*

### Services (4)

#### CategoryService (Class)
- **Đường dẫn file**: [backend\services\product-service\src\category\category.service.ts](file:///backend\services\product-service\src\category\category.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - categoryRepository: Repository<Category> *[@InjectRepository]*
  - - productRepository: Repository<Product> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + syncStandardCategories(): void
  - + findAll(): Promise<Category[]>
  - + findOne(id: string): Promise<Category>
  - + create(dto: Partial<Category>): Promise<Category>
  - + update(id: string, dto: Partial<Category>): Promise<Category>
  - + remove(id: string): Promise<void>

#### ProductService (Class)
- **Đường dẫn file**: [backend\services\product-service\src\product\product.service.ts](file:///backend\services\product-service\src\product\product.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - redisClient: Redis
  - - productRepository: Repository<Product> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - - seedMissingInventorySkus(): void
  - - invalidateProductCache(): void
  - + findAll(keyword?: string, category?: string, isFlashSale?: boolean, page: number, limit: number): Promise<{ items: Product[], total: number, page: number, totalPages: number }>
  - + getCategories(): Promise<{ name: string; count: number }[]>
  - + findOne(id: string): Promise<Product | null>
  - + findOneBySku(sku: string): Promise<Product | null>
  - - sanitizeProductData(data: any): Partial<Product>
  - - broadcastProductEvent(event: string, payload: any): void
  - + generateNextSku(): Promise<string>
  - + create(prod: Partial<Product>): Promise<Product>
  - + update(id: string, prod: Partial<Product>): Promise<Product>
  - + remove(id: string): Promise<void>
  - + batchUpdateFlashSale(items: Array<{
    productId: string;
    price: number;
    originalPrice: number;
    discountPercent: number;
    isFlashSale: boolean;
  }>): Promise<{ successCount: number; updatedProducts: Product[] }>
  - + syncStock(skuOrId: string, directStock?: number, isExpiredFlag?: boolean): Promise<Product | null>
  - + syncAllStock(): Promise<{ updated: number; zero: number }>

#### S3StorageService (Class)
- **Đường dẫn file**: [backend\services\product-service\src\storage\s3-storage.service.ts](file:///backend\services\product-service\src\storage\s3-storage.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - s3Client: S3Client | null
  - - bucketName: any
  - - region: any
  - - accessKeyId: any
  - - secretAccessKey: any
- **Phương thức (Methods)**:
  - + uploadProductImage(base64Data: string, sku: string, mimeType: string): Promise<{ url: string; bucket: string; key: string; isSimulated: boolean }>

#### VoucherService (Class)
- **Đường dẫn file**: [backend\services\product-service\src\voucher\voucher.service.ts](file:///backend\services\product-service\src\voucher\voucher.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - voucherRepo: Repository<Voucher> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + findAll(): Promise<Voucher[]>
  - + findActive(): Promise<Voucher[]>
  - + findOne(id: string): Promise<Voucher>
  - + findByCode(code: string): Promise<Voucher | null>
  - + validateCode(code: string, orderAmount: number, items: CartItemCheck[], customerId?: string): Promise<{ valid: boolean; discountAmount: number; voucher: Voucher; message?: string }>
  - + create(dto: Partial<Voucher>): Promise<Voucher>
  - + update(id: string, dto: Partial<Voucher>): Promise<Voucher>
  - + remove(id: string): Promise<void>
  - + incrementUsage(code: string): Promise<void>

### Controllers (3)

#### CategoryController (Class)
- **Đường dẫn file**: [backend\services\product-service\src\category\category.controller.ts](file:///backend\services\product-service\src\category\category.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - categoryService: CategoryService
- **Phương thức (Methods)**:
  - + findAll(): void
  - + findOne(id: string): void
  - + create(body: any): void
  - + update(id: string, body: any): void
  - + remove(id: string): void

#### ProductController (Class)
- **Đường dẫn file**: [backend\services\product-service\src\product\product.controller.ts](file:///backend\services\product-service\src\product\product.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - productService: ProductService
  - - s3StorageService: S3StorageService
- **Phương thức (Methods)**:
  - + findAll(keyword?: string, category?: string, isFlashSale?: boolean, page?: number, limit?: number): void
  - + getCategories(): void
  - + getNextSku(): void
  - + findBySku(sku: string): void
  - + findOne(id: string): void
  - + uploadImage(body: { imageBase64: string; sku?: string; mimeType?: string }): void
  - + create(body: any): void
  - + update(id: string, body: any): void
  - + batchFlashSale(body: { items: Array<{ productId: string; price: number; originalPrice: number; discountPercent: number; isFlashSale: boolean }> }): void
  - + syncStock(body: { sku?: string; productId?: string; stock?: number; isExpired?: boolean }): void
  - + syncAllStock(): void
  - + delete(id: string): void

#### VoucherController (Class)
- **Đường dẫn file**: [backend\services\product-service\src\voucher\voucher.controller.ts](file:///backend\services\product-service\src\voucher\voucher.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - voucherService: VoucherService
- **Phương thức (Methods)**:
  - + findAll(activeOnly?: string): Promise<Voucher[]>
  - + findActive(): Promise<Voucher[]>
  - + validateCode(code: string, orderAmount?: string, itemsJson?: string): void
  - + validatePost(body: { code: string; orderAmount: number; items?: any[]; customerId?: string }): void
  - + findOne(id: string): Promise<Voucher>
  - + create(body: Partial<Voucher>): Promise<Voucher>
  - + update(id: string, body: Partial<Voucher>): Promise<Voucher>
  - + remove(id: string): void

### Interfaces (1)

#### CartItemCheck (Interface)
- **Đường dẫn file**: [backend\services\product-service\src\voucher\voucher.service.ts](file:///backend\services\product-service\src\voucher\voucher.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + productId?: string
  - + id?: string
  - + sku?: string
  - + name?: string
  - + category?: string
  - + price: number
  - + quantity: number

### Enums (4)

#### UserRole (Enum)
- **Đường dẫn file**: [backend\services\product-service\src\auth\user-role.enum.ts](file:///backend\services\product-service\src\auth\user-role.enum.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - ADMIN = 'ADMIN'
  - WAREHOUSE_MANAGER = 'WAREHOUSE_MANAGER'
  - WAREHOUSE_STAFF = 'WAREHOUSE_STAFF'
  - SALES_STAFF = 'SALES_STAFF'
  - DRIVER = 'DRIVER'
  - CUSTOMER = 'CUSTOMER'

#### StorageType (Enum)
- **Đường dẫn file**: [backend\services\product-service\src\product\product.entity.ts](file:///backend\services\product-service\src\product\product.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - COLD = 'COLD'
  - FROZEN = 'FROZEN'
  - DRY = 'DRY'

#### DiscountType (Enum)
- **Đường dẫn file**: [backend\services\product-service\src\voucher\voucher.entity.ts](file:///backend\services\product-service\src\voucher\voucher.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - FIXED = 'FIXED'
  - PERCENT = 'PERCENT'
  - FREESHIP = 'FREESHIP'

#### ApplicableScope (Enum)
- **Đường dẫn file**: [backend\services\product-service\src\voucher\voucher.entity.ts](file:///backend\services\product-service\src\voucher\voucher.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - ALL = 'ALL'
  - CATEGORY = 'CATEGORY'
  - PRODUCT = 'PRODUCT'

### Guards (2)

#### JwtAuthGuard (Class)
- **Đường dẫn file**: [backend\services\product-service\src\auth\jwt-auth.guard.ts](file:///backend\services\product-service\src\auth\jwt-auth.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: AuthGuard('jwt')
- **Phương thức (Methods)**:
  - + handleRequest(err: any, user: any, info: any, context: ExecutionContext): void

#### RolesGuard (Class)
- **Đường dẫn file**: [backend\services\product-service\src\auth\roles.guard.ts](file:///backend\services\product-service\src\auth\roles.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: CanActivate
- **Thuộc tính (Attributes)**:
  - - reflector: Reflector
- **Phương thức (Methods)**:
  - + canActivate(context: ExecutionContext): boolean

### Strategys (1)

#### JwtStrategy (Class)
- **Đường dẫn file**: [backend\services\product-service\src\auth\jwt.strategy.ts](file:///backend\services\product-service\src\auth\jwt.strategy.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: PassportStrategy(Strategy)
- **Thuộc tính (Attributes)**:
  - - config: ConfigService
- **Phương thức (Methods)**:
  - + validate(payload: any): void

## 3. Microservice: warehouse-service (12 thành phần)

### Entitys (4)

#### Shelf (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\shelf\shelf.entity.ts](file:///backend\services\warehouse-service\src\shelf\shelf.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + code: string *[@Column]*
  - + name: string *[@Column]*
  - + maxSlots: number *[@Column]*
  - + floor: number *[@Column]*
  - + currentSlotsUsed: number *[@Column]*
  - + zoneId: string *[@Column]*
  - + zone: Zone *[@ManyToOne, @JoinColumn]*
  - + slots: StorageSlot[] *[@OneToMany]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
- **Quan hệ TypeORM**:
  - ManyToOne tới () => Zone qua thuộc tính zone
  - OneToMany tới () => StorageSlot qua thuộc tính slots

#### StorageSlot (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\storage-slot\storage-slot.entity.ts](file:///backend\services\warehouse-service\src\storage-slot\storage-slot.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + code: string *[@Column]*
  - + shelfId: string *[@Column]*
  - + shelf: Shelf *[@ManyToOne, @JoinColumn]*
  - + status: string *[@Column]*
  - + lotId: string *[@Column]*
  - + lotCode: string *[@Column]*
  - + productSku: string *[@Column]*
  - + maxWeightKg: number *[@Column]*
  - + currentWeightKg: number *[@Column]*
  - + row: number *[@Column]*
  - + position: number *[@Column]*
  - + isPriority: boolean *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
- **Quan hệ TypeORM**:
  - ManyToOne tới () => Shelf qua thuộc tính shelf

#### Warehouse (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\warehouse\warehouse.entity.ts](file:///backend\services\warehouse-service\src\warehouse\warehouse.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + code: string *[@Column]*
  - + name: string *[@Column]*
  - + address: string *[@Column]*
  - + latitude: number *[@Column]*
  - + longitude: number *[@Column]*
  - + isActive: boolean *[@Column]*
  - + zones: Zone[] *[@OneToMany]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
- **Quan hệ TypeORM**:
  - OneToMany tới () => Zone qua thuộc tính zones

#### Zone (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\zone\zone.entity.ts](file:///backend\services\warehouse-service\src\zone\zone.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + warehouseId: string *[@Column]*
  - + warehouse: Warehouse *[@ManyToOne, @JoinColumn]*
  - + code: string *[@Column]*
  - + name: string *[@Column]*
  - + type: string *[@Column]*
  - + description: string *[@Column]*
  - + minTemp: number *[@Column]*
  - + maxTemp: number *[@Column]*
  - + minHumidity: number *[@Column]*
  - + maxHumidity: number *[@Column]*
  - + maxCapacity: number *[@Column]*
  - + currentOccupancy: number *[@Column]*
  - + isActive: boolean *[@Column]*
  - + shelves: Shelf[] *[@OneToMany]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
- **Quan hệ TypeORM**:
  - ManyToOne tới () => Warehouse qua thuộc tính warehouse
  - OneToMany tới () => Shelf qua thuộc tính shelves

### Services (4)

#### ShelfService (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\shelf\shelf.service.ts](file:///backend\services\warehouse-service\src\shelf\shelf.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - shelfRepository: Repository<Shelf> *[@InjectRepository]*
  - - zoneService: ZoneService
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + findAll(): Promise<Shelf[]>
  - + findByZone(zoneId: string): Promise<Shelf[]>
  - + findOne(id: string): Promise<Shelf>
  - + create(dto: Partial<Shelf>): Promise<Shelf>
  - + update(id: string, dto: Partial<Shelf>): Promise<Shelf>

#### StorageSlotService (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\storage-slot\storage-slot.service.ts](file:///backend\services\warehouse-service\src\storage-slot\storage-slot.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - slotRepository: Repository<StorageSlot> *[@InjectRepository]*
  - - shelfService: ShelfService
  - - zoneService: ZoneService
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + findAll(zoneCode?: string): Promise<StorageSlot[]>
  - + findOne(id: string): Promise<StorageSlot>
  - + findEmpty(zoneCode?: string): Promise<StorageSlot[]>
  - + assignLot(slotId: string, dto: { lotId: string; lotCode: string; productSku: string; weightKg?: number }): Promise<StorageSlot>
  - + releaseLot(slotId: string): Promise<StorageSlot>
  - + setMaintenance(slotId: string): Promise<StorageSlot>
  - + suggestSlot(zoneCode: string, isPriority: any): Promise<StorageSlot | null>
  - + getSlotMap(zoneCode: string): Promise<any>

#### WarehouseService (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\warehouse\warehouse.service.ts](file:///backend\services\warehouse-service\src\warehouse\warehouse.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - warehouseRepository: Repository<Warehouse> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + findAll(): Promise<Warehouse[]>
  - + findOne(id: string): Promise<Warehouse>
  - + findByCode(code: string): Promise<Warehouse>
  - + create(dto: Partial<Warehouse>): Promise<Warehouse>
  - + update(id: string, dto: Partial<Warehouse>): Promise<Warehouse>
  - + remove(id: string): Promise<void>

#### ZoneService (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\zone\zone.service.ts](file:///backend\services\warehouse-service\src\zone\zone.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - zoneRepository: Repository<Zone> *[@InjectRepository]*
  - - warehouseRepository: Repository<Warehouse> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + findAll(): Promise<Zone[]>
  - + findOne(id: string): Promise<Zone>
  - + findByCode(code: string): Promise<Zone>
  - + create(dto: Partial<Zone>): Promise<Zone>
  - + update(id: string, dto: Partial<Zone>): Promise<Zone>
  - + updateOccupancy(id: string, delta: number): Promise<Zone>
  - + getCapacitySummary(): Promise<any[]>

### Controllers (4)

#### ShelfController (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\shelf\shelf.controller.ts](file:///backend\services\warehouse-service\src\shelf\shelf.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - shelfService: ShelfService
- **Phương thức (Methods)**:
  - + findAll(): void
  - + findByZone(zoneId: string): void
  - + findOne(id: string): void
  - + create(body: any): void
  - + update(id: string, body: any): void

#### StorageSlotController (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\storage-slot\storage-slot.controller.ts](file:///backend\services\warehouse-service\src\storage-slot\storage-slot.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - slotService: StorageSlotService
- **Phương thức (Methods)**:
  - + findAll(zone?: string): void
  - + findEmpty(zone?: string): void
  - + suggestSlot(zone: string, priority?: string): void
  - + getSlotMap(zoneCode: string): void
  - + findOne(id: string): void
  - + assignLot(id: string, body: any): void
  - + releaseLot(id: string): void
  - + setMaintenance(id: string): void

#### WarehouseController (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\warehouse\warehouse.controller.ts](file:///backend\services\warehouse-service\src\warehouse\warehouse.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - warehouseService: WarehouseService
- **Phương thức (Methods)**:
  - + findAll(): void
  - + findOne(id: string): void
  - + findByCode(code: string): void
  - + create(body: any): void
  - + update(id: string, body: any): void
  - + remove(id: string): void

#### ZoneController (Class)
- **Đường dẫn file**: [backend\services\warehouse-service\src\zone\zone.controller.ts](file:///backend\services\warehouse-service\src\zone\zone.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)

## 4. Microservice: inventory-service (23 thành phần)

### Entitys (4)

#### Lot (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\entities\lot.entity.ts](file:///backend\services\inventory-service\src\inventory\entities\lot.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + lotCode: string *[@Index, @Column]*
  - + productId: string *[@Column]*
  - + supplierId: string *[@Column]*
  - + importDate: Date *[@Column]*
  - + expiryDate: Date *[@Column]*
  - + quantity: number *[@Column]*
  - + remainingQty: number *[@Column]*
  - + zone: string *[@Column]*
  - + location: string *[@Column]*
  - + warehouseId: string *[@Column]*
  - + warehouseCode: string *[@Column]*
  - + riskScore: number *[@Column]*
  - + status: LotStatus *[@Column]*
  - + createdBy: string *[@Column]*
  - + lastAuditedAt?: Date *[@Column]*
  - + lastAuditedBy?: string *[@Column]*
  - + lastAuditDiff?: number *[@Column]*
  - + lastAuditReason?: string *[@Column]*
  - + lastAuditActualQty?: number *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*

#### StockMovement (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\entities\stock-movement.entity.ts](file:///backend\services\inventory-service\src\inventory\entities\stock-movement.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + lotId: string *[@Column]*
  - + movementType: MovementType *[@Column]*
  - + quantity: number *[@Column]*
  - + reason: string *[@Column]*
  - + performedBy: string *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*

#### Supplier (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\entities\supplier.entity.ts](file:///backend\services\inventory-service\src\inventory\entities\supplier.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + code: string *[@Column]*
  - + name: string *[@Column]*
  - + shortName: string *[@Column]*
  - + contact: string *[@Column]*
  - + address: string *[@Column]*
  - + phone: string *[@Column]*
  - + email: string *[@Column]*
  - + taxCode: string *[@Column]*
  - + status: SupplierStatus *[@Column]*
  - + category: string *[@Column]*
  - + paymentTerms: string *[@Column]*
  - + rating: number *[@Column]*
  - + leadTimeDays: number *[@Column]*
  - + certifications: string *[@Column]*
  - + notes: string *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*

#### InventoryOutboxEvent (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\outbox\outbox.entity.ts](file:///backend\services\inventory-service\src\outbox\outbox.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + aggregateType: string *[@Column]*
  - + aggregateId: string *[@Column]*
  - + eventType: string *[@Column]*
  - + payload: any *[@Column]*
  - + status: OutboxStatus *[@Column]*
  - + retryCount: number *[@Column]*
  - + errorReason: string *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + processedAt: Date *[@Column]*

### Services (4)

#### InventoryService (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\inventory.service.ts](file:///backend\services\inventory-service\src\inventory\inventory.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - redisClient: Redis
  - - lotRepository: Repository<Lot> *[@InjectRepository]*
  - - supplierRepository: Repository<Supplier> *[@InjectRepository]*
  - - movementRepository: Repository<StockMovement> *[@InjectRepository]*
  - - productService: ProductService
  - - mlSpoilageService: MLSpoilageService
  - - outboxService: InventoryOutboxService
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - - initializeData(): void
  - + findMovements(limit: any): Promise<StockMovement[]>
  - + findAllSuppliers(query?: { search?: string; status?: string; category?: string }): Promise<Supplier[]>
  - + findSupplierById(id: string): Promise<any>
  - + createSupplier(dto: Partial<Supplier>): Promise<Supplier>
  - + updateSupplier(id: string, dto: Partial<Supplier>): Promise<Supplier>
  - + deleteSupplier(id: string): Promise<{ message: string; action: 'DELETED' | 'DEACTIVATED' }>
  - - invalidateLotsCache(): void
  - + findAllLots(options?: { warehouseCode?: string; zone?: string; limit?: number; search?: string }): Promise<Lot[]>
  - + findLotsByProduct(productId: string): Promise<Lot[]>
  - + importLot(dto: {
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
  }): Promise<Lot>
  - + exportStock(dto: {
    lotId?: string;
    lotCode?: string;
    quantity: number;
    reason?: string;
    performedBy?: string;
  }): Promise<Lot | null>
  - + deleteLot(idOrCode: string): Promise<{ success: boolean; message: string }>
  - + adjustLotQuantity(dto: {
    lotId: string;
    actualQuantity: number;
    reason: string;
    performedBy: string;
  }): Promise<Lot>
  - + reserveInventory(items: { sku: string; quantity: number }[], warehouseId?: string): Promise<boolean>
  - + releaseInventory(items: { sku: string; quantity: number }[], warehouseId?: string, orderId?: string, reason?: string): Promise<boolean>
  - + getSmartFefoSuggestions(sku: string, requiredQty: number, warehouseId?: string): Promise<any>
  - + getWarehouseStock(skus: string[]): Promise<any>
  - + getMovementsReport(): Promise<StockMovement[]>
  - + getExpiryAlertReport(days: number): Promise<any[]>
  - + updateLotRisk(id: string, riskScore: number, status: LotStatus): Promise<Lot>
  - + getMLBatchAssessment(warehouseCode?: string): Promise<{
    timestamp: string;
    model: string;
    warehouseCode: string;
    totalLotsEvaluated: number;
    dangerCount: number;
    warningCount: number;
    safeCount: number;
    averageRiskScore: number;
    predictions: MLPredictionResult[];
  }>
  - + predictSingleLotML(lotId: string): Promise<MLPredictionResult>
  - + syncMLRiskScores(warehouseCode?: string): Promise<{
    syncedCount: number;
    updatedToDanger: number;
    updatedToWarning: number;
    message: string;
  }>
  - - syncProductServiceStock(skuOrProductId: string): void
  - + getFlashSaleSuggestions(warehouseCode?: string): Promise<{
    timestamp: string;
    warehouseCode: string;
    totalSuggestions: number;
    criticalCount: number;
    highRiskCount: number;
    overstockCount: number;
    totalPotentialLossAtRisk: number;
    suggestions: FlashSaleSuggestion[];
  }>

#### MLSpoilageService (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\ml-spoilage.service.ts](file:///backend\services\inventory-service\src\inventory\ml-spoilage.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - categoryProfiles: Record<string, {
    label: string;
    icon: string;
    optimalTemp: number; // °C
    q10Factor: number;
    activationEnergy: number; // kJ/mol
    spoilageBaseDays: number;
  }>
- **Phương thức (Methods)**:
  - + detectCategory(nameOrCode: string): string
  - - getZoneTemperature(zone: string): number
  - + predictLotRisk(lot: Lot, extraInfo?: { productName?: string; sku?: string }): MLPredictionResult
  - - generateRecommendation(riskLevel: 'SAFE' | 'WARNING' | 'DANGER', isExpired: boolean, isDamaged: boolean, zoneMatched: boolean, catKey: string, catLabel: string, estimatedDays: number, nominalDays: number): void

#### InventoryOutboxService (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\outbox\outbox.service.ts](file:///backend\services\inventory-service\src\outbox\outbox.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - redisClient: Redis
  - - workerInterval: NodeJS.Timeout | null
  - - isProcessing: any
  - - outboxRepository: Repository<InventoryOutboxEvent> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - + recordEvent(aggregateType: string, aggregateId: string, eventType: string, payload: any, manager?: EntityManager): Promise<InventoryOutboxEvent>
  - + publishPendingEvents(): Promise<number>
  - + getOutboxStats(): Promise<{ pending: number; processed: number; failed: number }>

#### ProductService (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\product\product.service.ts](file:///backend\services\inventory-service\src\product\product.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - cache: any
  - - productServiceUrl: any
- **Phương thức (Methods)**:
  - + clearCache(idOrSku?: string): void
  - + findOneBySku(sku: string, forceFresh: any): Promise<Product | null>
  - + findOne(idOrSku: string, forceFresh: any): Promise<Product | null>

### Controllers (2)

#### InventoryInternalController (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\inventory-internal.controller.ts](file:///backend\services\inventory-service\src\inventory\inventory-internal.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - inventoryService: InventoryService
- **Phương thức (Methods)**:
  - + reserve(body: { items: { sku: string; quantity: number }[], warehouseId?: string }): void
  - + release(body: { items: { sku: string; quantity: number }[], warehouseId?: string, orderId?: string, reason?: string }): void
  - + getWarehouseStock(skus: string): void

#### InventoryController (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\inventory.controller.ts](file:///backend\services\inventory-service\src\inventory\inventory.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - inventoryService: InventoryService
- **Phương thức (Methods)**:
  - + getMovements(limit?: number): void
  - + getSuppliers(search?: string, status?: string, category?: string): void
  - + getSupplierById(id: string): void
  - + createSupplier(body: any): void
  - + updateSupplier(id: string, body: any): void
  - + deleteSupplier(id: string): void
  - + getLots(warehouseCode?: string, zone?: string, limit?: number, search?: string): void
  - + importLot(body: any, req: any): void
  - + exportStock(body: any, req: any): void
  - + deleteLot(id: string): void
  - + getFefoSuggestions(sku: string, quantity: string, warehouseId?: string): void
  - + getWarehouseStock(skus: string): void
  - + getExpiryAlert(days: string): void
  - + getFlashSaleSuggestions(warehouseCode?: string): void
  - + updateLotRisk(id: string, body: { riskScore: number; status: string }): void
  - + adjustLotQuantity(id: string, body: any, req: any): void

### Interfaces (2)

#### FlashSaleSuggestion (Interface)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\inventory.service.ts](file:///backend\services\inventory-service\src\inventory\inventory.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + productId: string
  - + sku: string
  - + productName: string
  - + category: string
  - + imageUrl?: string
  - + unit: string
  - + originalPrice: number
  - + currentPrice: number
  - + isAlreadyFlashSale: boolean
  - + currentDiscountPercent: number
  - + warehouseCode: string
  - + totalStock: number
  - + nearExpiryStock: number
  - + lotCode: string
  - + earliestExpiryDate: string
  - + daysRemaining: number
  - + spoilageRiskScore: number
  - + urgencyTier: 'CRITICAL' | 'HIGH_RISK' | 'OVERSTOCK' | 'MONITOR'
  - + suggestedDiscountPercent: number
  - + suggestedFlashSalePrice: number
  - + suggestedQuota: number
  - + estimatedRevenueSaved: number
  - + recommendationReason: string

#### MLPredictionResult (Interface)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\ml-spoilage.service.ts](file:///backend\services\inventory-service\src\inventory\ml-spoilage.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + lotId: string
  - + lotCode: string
  - + productName?: string
  - + sku?: string
  - + category: {
    key: string;
    label: string;
    icon: string;
    optimalTemp: number; // in Celsius
    q10Factor: number;   // Temperature sensitivity coefficient
  }
  - + storage: {
    zone: string;
    actualTemp: number;
    tempDeviation: number; // delta T
    zoneMatched: boolean;
  }
  - + shelfLife: {
    daysTotal: number;
    daysStored: number;
    daysRemaining: number;
    shelfLifeConsumedPct: number;
    estimatedDaysToSpoil: number; // ML adjusted days
  }
  - + mlRiskScore: number
  - + riskLevel: 'SAFE' | 'WARNING' | 'DANGER'
  - + confidenceScore: number
  - + featureImportance: {
    temperatureImpactPct: number;
    shelfLifeImpactPct: number;
    categorySensitivityPct: number;
    zoneMismatchImpactPct: number;
  }
  - + recommendation: {
    actionCode: 'DISPATCH_IMMEDIATE' | 'RELOCATE_ZONE' | 'DISCOUNT_CLEARANCE' | 'QUALITY_AUDIT' | 'NORMAL_MONITOR' | 'DISPOSE_EXPIRED';
    headline: string;
    detail: string;
    priorityRank: number; // 1 (Highest) to 5 (Lowest)
  }

### Enums (7)

#### UserRole (Enum)
- **Đường dẫn file**: [backend\services\inventory-service\src\auth\user-role.enum.ts](file:///backend\services\inventory-service\src\auth\user-role.enum.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - ADMIN = 'ADMIN'
  - WAREHOUSE_MANAGER = 'WAREHOUSE_MANAGER'
  - WAREHOUSE_STAFF = 'WAREHOUSE_STAFF'
  - SALES_STAFF = 'SALES_STAFF'
  - DRIVER = 'DRIVER'
  - CUSTOMER = 'CUSTOMER'

#### LotStatus (Enum)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\entities\lot.entity.ts](file:///backend\services\inventory-service\src\inventory\entities\lot.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - NORMAL = 'NORMAL'
  - AT_RISK = 'AT_RISK'
  - EXPIRED = 'EXPIRED'

#### MovementType (Enum)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\entities\stock-movement.entity.ts](file:///backend\services\inventory-service\src\inventory\entities\stock-movement.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - IN = 'IN'
  - OUT = 'OUT'

#### SupplierStatus (Enum)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\entities\supplier.entity.ts](file:///backend\services\inventory-service\src\inventory\entities\supplier.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - ACTIVE = 'ACTIVE'
  - INACTIVE = 'INACTIVE'

#### SupplierCategory (Enum)
- **Đường dẫn file**: [backend\services\inventory-service\src\inventory\entities\supplier.entity.ts](file:///backend\services\inventory-service\src\inventory\entities\supplier.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - RAU_CU_QUA = 'RAU_CU_QUA'
  - THIT_CA_TUOI = 'THIT_CA_TUOI'
  - DO_DONG_LANH = 'DO_DONG_LANH'
  - SUA_BO_TRUNG = 'SUA_BO_TRUNG'
  - KHO_GIA_VI = 'KHO_GIA_VI'
  - DONG_GOI_BAO_BI = 'DONG_GOI_BAO_BI'

#### OutboxStatus (Enum)
- **Đường dẫn file**: [backend\services\inventory-service\src\outbox\outbox.entity.ts](file:///backend\services\inventory-service\src\outbox\outbox.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - PENDING = 'PENDING'
  - PROCESSED = 'PROCESSED'
  - FAILED = 'FAILED'

#### StorageType (Enum)
- **Đường dẫn file**: [backend\services\inventory-service\src\product\product.service.ts](file:///backend\services\inventory-service\src\product\product.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - COLD = 'COLD'
  - FROZEN = 'FROZEN'
  - DRY = 'DRY'

### Guards (2)

#### JwtAuthGuard (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\auth\jwt-auth.guard.ts](file:///backend\services\inventory-service\src\auth\jwt-auth.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: AuthGuard('jwt')
- **Phương thức (Methods)**:
  - + handleRequest(err: any, user: any, info: any, context: ExecutionContext): void

#### RolesGuard (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\auth\roles.guard.ts](file:///backend\services\inventory-service\src\auth\roles.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: CanActivate
- **Thuộc tính (Attributes)**:
  - - reflector: Reflector
- **Phương thức (Methods)**:
  - + canActivate(context: ExecutionContext): boolean

### Strategys (1)

#### JwtStrategy (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\auth\jwt.strategy.ts](file:///backend\services\inventory-service\src\auth\jwt.strategy.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: PassportStrategy(Strategy)
- **Thuộc tính (Attributes)**:
  - - config: ConfigService
- **Phương thức (Methods)**:
  - + validate(payload: any): void

### Classs (1)

#### Product (Class)
- **Đường dẫn file**: [backend\services\inventory-service\src\product\product.service.ts](file:///backend\services\inventory-service\src\product\product.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + sku: string
  - + name: string
  - + category: string
  - + storageType: StorageType
  - + minTemp?: number
  - + maxTemp?: number
  - + maxHumidity?: number
  - + unit: string
  - + price?: number
  - + originalPrice?: number
  - + imageUrl?: string
  - + isFlashSale?: boolean
  - + discountPercent?: number

## 5. Microservice: inbound-service (15 thành phần)

### Entitys (3)

#### InboundOrderItem (Class)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\inbound-order-item.entity.ts](file:///backend\services\inbound-service\src\inbound-order\inbound-order-item.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + inboundOrder: InboundOrder *[@ManyToOne, @JoinColumn]*
  - + sku: string *[@Column]*
  - + productName: string *[@Column]*
  - + expectedQuantity: number *[@Column]*
  - + unit: string *[@Column]*
  - + unitPrice: number *[@Column]*
  - + receivedQuantity: number *[@Column]*
  - + expiryDate: Date *[@Column]*
  - + status: string *[@Column]*
  - + lotCode: string *[@Column]*
  - + assignedZone: string *[@Column]*
  - + assignedSlotId: string *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
- **Quan hệ TypeORM**:
  - ManyToOne tới () => InboundOrder qua thuộc tính inboundOrder

#### InboundOrder (Class)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\inbound-order.entity.ts](file:///backend\services\inbound-service\src\inbound-order\inbound-order.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + orderCode: string *[@Column]*
  - + supplierId: string *[@Column]*
  - + supplierName: string *[@Column]*
  - + invoiceNumber: string *[@Column]*
  - + delivererName: string *[@Column]*
  - + totalAmount: number *[@Column]*
  - + status: string *[@Column]*
  - + expectedDate: Date *[@Column]*
  - + receivedDate: Date *[@Column]*
  - + totalItems: number *[@Column]*
  - + totalQuantity: number *[@Column]*
  - + qualityCheckPassed: boolean *[@Column]*
  - + packageCondition: string *[@Column]*
  - + destinationStation: string *[@Column]*
  - + packingNote: string *[@Column]*
  - + rejectionReason: string *[@Column]*
  - + rejectionLiability: string *[@Column]*
  - + rejectionAction: string *[@Column]*
  - + measuredTemperature: number *[@Column]*
  - + evidencePhotoUrl: string *[@Column]*
  - + disposalOrderCode: string *[@Column]*
  - + warehouseId: string *[@Column]*
  - + warehouseCode: string *[@Column]*
  - + items: InboundOrderItem[] *[@OneToMany]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
- **Quan hệ TypeORM**:
  - OneToMany tới () => InboundOrderItem qua thuộc tính items

#### QualityCheck (Class)
- **Đường dẫn file**: [backend\services\inbound-service\src\quality-check\quality-check.entity.ts](file:///backend\services\inbound-service\src\quality-check\quality-check.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + inboundOrderId: string *[@Column]*
  - + itemId: string *[@Column]*
  - + sku: string *[@Column]*
  - + productName: string *[@Column]*
  - + result: string *[@Column]*
  - + receivedTemp: number *[@Column]*
  - + tempAcceptable: boolean *[@Column]*
  - + visualCheckPassed: boolean *[@Column]*
  - + packagingIntact: boolean *[@Column]*
  - + expiryValid: boolean *[@Column]*
  - + notes: string *[@Column]*
  - + checkedBy: string *[@Column]*
  - + checkedAt: Date *[@CreateDateColumn]*

### Services (4)

#### ExternalMarketIntelligenceService (Class)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\external-market-intelligence.service.ts](file:///backend\services\inbound-service\src\inbound-order\external-market-intelligence.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - MARKET_EVENTS: MarketEvent[]
- **Phương thức (Methods)**:
  - + getActiveEvent(eventId?: string): MarketEvent
  - + autoDetectCurrentEvent(): MarketEvent
  - + getAllEvents(): MarketEvent[]
  - + computeAnnualTimeline(sku: string, productName: string, category: string, baseDailyDemand: number, leadTimeDays: number, stdDev: number, currentStock: number): SeasonalTimelineItem[]
  - + computeSkuMultiplier(sku: string, productName: string, category: string, activeEventId?: string): { multiplier: number; eventName: string; reason: string; isSurgeActive: boolean }
  - + generateMarketInsights(activeEventId?: string): ExternalMarketInsightResponse

#### InboundOrderService (Class)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\inbound-order.service.ts](file:///backend\services\inbound-service\src\inbound-order\inbound-order.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - orderRepo: Repository<InboundOrder> *[@InjectRepository]*
  - - itemRepo: Repository<InboundOrderItem> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + findAll(warehouseCode?: string): Promise<InboundOrder[]>
  - + findOne(id: string): Promise<InboundOrder>
  - + create(createDto: any): Promise<InboundOrder>
  - + updateStatus(id: string, status: string, optionsOrQcPassed?: boolean | any, packageCondition?: string, destinationStation?: string, packingNote?: string): Promise<InboundOrder>
  - + updateItem(itemId: string, data: Partial<InboundOrderItem>): Promise<InboundOrderItem>

#### MLDemandForecastingService (Class)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts](file:///backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - inboundOrderService: InboundOrderService *[@Inject]*
  - - externalMarketIntelligenceService: ExternalMarketIntelligenceService
  - - cachedForecastMap: any
  - - CACHE_TTL_MS: any
  - - CATEGORY_PRIORS: Record<string, { meanDailyDemand: number; variance: number; seasonalityWeights: number[] }>
- **Phương thức (Methods)**:
  - + getForecast(warehouseCode?: string, forceRecalculate: any, eventId?: string): Promise<FullInboundForecastResponse>
  - + getSkuForecast(sku: string, warehouseCode?: string, eventId?: string): Promise<SkuReplenishmentForecast | null>
  - + computeFullForecast(warehouseCode?: string, eventId?: string): Promise<FullInboundForecastResponse>
  - - generateSafetyFallback(warehouseCode?: string): FullInboundForecastResponse
  - - fetchLiveProductAndStock(warehouseCode?: string): Promise<{
    skus: string[];
    productsMap: Map<string, any>;
    stockMap: Map<string, number>;
    salesVelocityMap: Map<string, { totalSold: number; orderCount: number; dailyRate: number }>;
  }>

#### QualityCheckService (Class)
- **Đường dẫn file**: [backend\services\inbound-service\src\quality-check\quality-check.service.ts](file:///backend\services\inbound-service\src\quality-check\quality-check.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - qcRepository: Repository<QualityCheck> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + create(dto: Partial<QualityCheck>): Promise<QualityCheck>
  - + findByOrder(orderId: string): Promise<QualityCheck[]>
  - + findOne(id: string): Promise<QualityCheck>

### Controllers (1)

#### InboundOrderController (Class)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\inbound-order.controller.ts](file:///backend\services\inbound-service\src\inbound-order\inbound-order.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - inboundOrderService: InboundOrderService
  - - mlDemandForecastingService: MLDemandForecastingService
  - - externalMarketIntelligenceService: ExternalMarketIntelligenceService
- **Phương thức (Methods)**:
  - + getAIForecast(recalculate?: string, warehouseCode?: string, eventId?: string): void
  - + getMarketInsights(eventId?: string): void
  - + getSkuForecast(sku: string, warehouseCode?: string, eventId?: string): void
  - + recalculateForecast(warehouseCode?: string, eventId?: string): void
  - + findAll(warehouseCode: string): void
  - + findOne(id: string): void
  - + create(createDto: any): void
  - + updateStatus(id: string, body: {
      status: string;
      qualityCheckPassed?: boolean;
      packageCondition?: string;
      destinationStation?: string;
      packingNote?: string;
      rejectionReason?: string;
      rejectionLiability?: string;
      measuredTemperature?: number;
      evidencePhotoUrl?: string;
    }): void
  - + updateItem(itemId: string, body: { receivedQuantity?: number, assignedZone?: string, assignedSlotId?: string, lotCode?: string, expiryDate?: string, status?: string }): void

### Interfaces (7)

#### MarketEvent (Interface)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\external-market-intelligence.service.ts](file:///backend\services\inbound-service\src\inbound-order\external-market-intelligence.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + name: string
  - + code: string
  - + seasonType: 'FESTIVAL' | 'WEATHER' | 'COMMERCIAL'
  - + approximateSolarPeriod: string
  - + lunarDateNote?: string
  - + peakDaysNotice: number
  - + macroReasoning: string
  - + categoryMultipliers: Record<string, number>
  - + keywordMultipliers: Array<{
    keyword: string;
    multiplier: number;
    reason: string;
  }>

#### SeasonalTimelineItem (Interface)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\external-market-intelligence.service.ts](file:///backend\services\inbound-service\src\inbound-order\external-market-intelligence.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + eventId: string
  - + eventName: string
  - + period: string
  - + seasonType: string
  - + multiplier: number
  - + projectedDailyDemand: number
  - + safetyStock: number
  - + reorderPoint: number
  - + suggestedOrderQty: number
  - + reason: string
  - + isPeak: boolean

#### ExternalMarketInsightResponse (Interface)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\external-market-intelligence.service.ts](file:///backend\services\inbound-service\src\inbound-order\external-market-intelligence.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + currentActiveEvent: MarketEvent
  - + availableEvents: Array<{ id: string; name: string; code: string; seasonType: string; approximateSolarPeriod: string }>
  - + eventNoticeDays: number
  - + macroReasoning: string
  - + topImpactedCategories: Array<{ category: string; multiplier: number; growthPercent: number }>
  - + priorityStockpileProducts: Array<{
    keyword: string;
    sampleSku?: string;
    sampleName?: string;
    multiplier: number;
    reason: string;
  }>

#### DailyDataPoint (Interface)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts](file:///backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + date: string
  - + dayOfWeek: string
  - + actual: number | null
  - + forecast: number
  - + lowerBound95: number
  - + upperBound95: number
  - + isColdStart?: boolean

#### SkuReplenishmentForecast (Interface)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts](file:///backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + sku: string
  - + productName: string
  - + category: string
  - + unit: string
  - + unitPrice: number
  - + supplierId: string
  - + supplierName: string
  - + leadTimeDays: number
  - + currentStock: number
  - + dailyAvgDemand: number
  - + baseDemandWithoutEvent: number
  - + demandStdDev: number
  - + safetyStock: number
  - + reorderPoint: number
  - + suggestedOrderQty: number
  - + estimatedCost: number
  - + urgency: 'CRITICAL' | 'WARNING' | 'SAFE'
  - + urgencyLabel: string
  - + daysOfInventoryLeft: number
  - + forecastMethod: 'HOLT_WINTERS_SEASONAL' | 'BAYESIAN_COLD_START'
  - + confidenceScore: number
  - + historicalDataPoints: number
  - + dailyForecast: DailyDataPoint[]
  - + externalEventMultiplier: number
  - + externalEventName?: string
  - + externalEventReason?: string
  - + isEventSurge: boolean
  - + seasonalTimeline?: SeasonalTimelineItem[]

#### ModelEvaluationMetrics (Interface)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts](file:///backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + mape: number
  - + accuracyPct: number
  - + rmse: number
  - + mae: number
  - + r2: number
  - + bias: number
  - + trackingSignal: number
  - + totalEvaluatedDataPoints: number
  - + lastTrainedAt: string

#### FullInboundForecastResponse (Interface)
- **Đường dẫn file**: [backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts](file:///backend\services\inbound-service\src\inbound-order\ml-demand-forecasting.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + summary: {
    totalSkus: number;
    criticalCount: number;
    warningCount: number;
    safeCount: number;
    totalSuggestedUnits: number;
    totalEstimatedBudget: number;
    coldStartCount: number;
    avgConfidencePct: number;
    eventSurgeCount: number;
  }
  - + modelMetrics: ModelEvaluationMetrics
  - + marketInsight: ExternalMarketInsightResponse
  - + skuRecommendations: SkuReplenishmentForecast[]
  - + aggregateTrend: DailyDataPoint[]
  - + generatedAt: string
  - + executionTimeMs: number

## 6. Microservice: outbound-service (10 thành phần)

### Entitys (3)

#### OutboundOrderItem (Class)
- **Đường dẫn file**: [backend\services\outbound-service\src\outbound-order\outbound-order-item.entity.ts](file:///backend\services\outbound-service\src\outbound-order\outbound-order-item.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + outboundOrderId: string *[@Column]*
  - + outboundOrder: OutboundOrder *[@ManyToOne, @JoinColumn]*
  - + sku: string *[@Column]*
  - + productName: string *[@Column]*
  - + requestedQuantity: number *[@Column]*
  - + pickedQuantity: number *[@Column]*
  - + status: string *[@Column]*
  - + lotId: string *[@Column]*
  - + lotCode: string *[@Column]*
  - + slotId: string *[@Column]*
  - + expiryDate: Date *[@Column]*
  - + riskScore: number *[@Column]*
  - + priorityScore: number *[@Column]*
- **Quan hệ TypeORM**:
  - ManyToOne tới () => OutboundOrder qua thuộc tính outboundOrder

#### OutboundOrder (Class)
- **Đường dẫn file**: [backend\services\outbound-service\src\outbound-order\outbound-order.entity.ts](file:///backend\services\outbound-service\src\outbound-order\outbound-order.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + orderCode: string *[@Column]*
  - + status: string *[@Column]*
  - + requestedBy: string *[@Column]*
  - + requesterName: string *[@Column]*
  - + destination: string *[@Column]*
  - + totalItems: number *[@Column]*
  - + totalQuantity: number *[@Column]*
  - + warehouseId: string *[@Column]*
  - + warehouseCode: string *[@Column]*
  - + latitude: number *[@Column]*
  - + longitude: number *[@Column]*
  - + notes: string *[@Column]*
  - + confirmedBy: string *[@Column]*
  - + confirmedAt: Date *[@Column]*
  - + assignedDriverId: string *[@Column]*
  - + assignedDriverName: string *[@Column]*
  - + assignedDriverPhone: string *[@Column]*
  - + assignedDriverPlate: string *[@Column]*
  - + customerPhone: string *[@Column]*
  - + podPhotoUrl: string *[@Column]*
  - + failureReason: string *[@Column]*
  - + failurePhotoUrl: string *[@Column]*
  - + items: OutboundOrderItem[] *[@OneToMany]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
- **Quan hệ TypeORM**:
  - OneToMany tới () => OutboundOrderItem qua thuộc tính items

#### OutboxEvent (Class)
- **Đường dẫn file**: [backend\services\outbound-service\src\outbox\outbox.entity.ts](file:///backend\services\outbound-service\src\outbox\outbox.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + aggregateType: string *[@Column]*
  - + aggregateId: string *[@Column]*
  - + eventType: string *[@Column]*
  - + payload: any *[@Column]*
  - + status: OutboxStatus *[@Column]*
  - + retryCount: number *[@Column]*
  - + errorReason: string *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + processedAt: Date *[@Column]*

### Services (3)

#### OutboundOrderService (Class)
- **Đường dẫn file**: [backend\services\outbound-service\src\outbound-order\outbound-order.service.ts](file:///backend\services\outbound-service\src\outbound-order\outbound-order.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - rmqConnection: any
  - - rmqChannel: any
  - - redisClient: Redis
  - - orderRepository: Repository<OutboundOrder> *[@InjectRepository]*
  - - itemRepository: Repository<OutboundOrderItem> *[@InjectRepository]*
  - - outboxService: OutboxService
  - - sagaOrchestrator: OutboundSagaOrchestrator
  - - orderLocks: any
  - - iotMqttClient: any
  - - IOT_GATEWAY_URL: any
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - - getAuthToken(): Promise<string>
  - - generateOrderCode(): Promise<string>
  - + create(dto: CreateOutboundOrderDto): Promise<OutboundOrder>
  - + splitCreate(dto: CreateOutboundOrderDto): Promise<OutboundOrder[]>
  - + calculateNearestWarehouse(dto: {
    latitude: number;
    longitude: number;
    items: Array<{ sku: string; requestedQuantity: number }>;
  }): Promise<any>
  - + findAll(status?: string, warehouseCode?: string): Promise<OutboundOrder[]>
  - + findOne(id: string): Promise<OutboundOrder>
  - + assignDriver(id: string, body: { 
    driverId?: string; 
    assignedDriverId?: string; 
    driverName?: string; 
    assignedDriverName?: string; 
    driverPhone?: string; 
    assignedDriverPhone?: string; 
    driverPlate?: string; 
    assignedDriverPlate?: string; 
    status?: string 
  }): Promise<OutboundOrder>
  - + applyFefoSuggestions(orderId: string, suggestions: Array<{
    itemId: string;
    lotId: string;
    lotCode: string;
    slotId?: string;
    expiryDate: string;
    riskScore: number;
    priorityScore: number;
    quantity: number;
  }>): Promise<OutboundOrder>
  - + approve(orderId: string): Promise<OutboundOrder>
  - + confirmPicking(orderId: string): Promise<OutboundOrder>
  - + confirm(orderId: string, confirmedBy: string): Promise<OutboundOrder>
  - - processOrderInventoryDeduction(order: OutboundOrder): void
  - - syncStatusToOrderService(order: any, orderStatus: string): void
  - - deductInventoryStock(warehouseCode: string, items: { sku: string; quantity: number }[]): void
  - + ship(orderId: string): Promise<OutboundOrder>
  - + updateStatus(orderId: string, status: string, extraBody?: any): Promise<OutboundOrder>
  - + createReturnInboundOrder(order: OutboundOrder): Promise<any>
  - + createDisposalFromRejectedInbound(body: any): Promise<OutboundOrder>
  - + createRtvFromRejectedInbound(body: any): Promise<OutboundOrder>
  - + cancel(orderId: string): Promise<OutboundOrder>
  - + getStats(): Promise<any>
  - + updateOrder(id: string, updateDto: any): Promise<OutboundOrder>
  - + lockOrder(orderId: string, user: { userId: string; userName: string; role?: string }): Promise<any>
  - + unlockOrder(orderId: string, userId?: string): Promise<any>
  - + getActiveLocks(): Promise<Record<string, any>>
  - - findMatchingLotForSku(sku: string, warehouseCode?: string): Promise<any | null>
  - + syncLotLocationsForAllPendingOrders(): Promise<{ updatedOrders: number; updatedItems: number }>
  - + executeSaga(orderId: string): void
  - + getOutboxStats(): void
  - - broadcastOrderEvent(event: string, payload: any): void
  - - callIotGateway(path: string, payload: any): Promise<any>
  - - publishToMqtt(topic: string, payload: any): void
  - - normalizeShelfCode(input: string): string | null
  - + triggerIotLocateShelf(dto: { warehouseCode?: string; shelfCode: string; slotCode?: string; productName?: string; qty?: number; step?: number }): void
  - + triggerIotChirpShelf(dto: { warehouseCode?: string; shelfCode: string }): void
  - + triggerIotCompleteShelf(dto: { warehouseCode?: string; shelfCode: string }): void
  - + triggerIotStopShelf(dto: { warehouseCode?: string; shelfCode: string }): void

#### OutboxService (Class)
- **Đường dẫn file**: [backend\services\outbound-service\src\outbox\outbox.service.ts](file:///backend\services\outbound-service\src\outbox\outbox.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - rmqConnection: any
  - - rmqChannel: any
  - - redisClient: Redis
  - - workerInterval: NodeJS.Timeout | null
  - - isProcessing: any
  - - outboxRepository: Repository<OutboxEvent> *[@InjectRepository]*
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - + recordEvent(aggregateType: string, aggregateId: string, eventType: string, payload: any, manager?: EntityManager): Promise<OutboxEvent>
  - + publishPendingEvents(): Promise<number>
  - + getOutboxStats(): Promise<{ pending: number; processed: number; failed: number }>

#### OutboundSagaOrchestrator (Class)
- **Đường dẫn file**: [backend\services\outbound-service\src\saga\outbound-saga.orchestrator.ts](file:///backend\services\outbound-service\src\saga\outbound-saga.orchestrator.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - orderRepository: Repository<OutboundOrder> *[@InjectRepository]*
  - - outboxService: OutboxService
- **Phương thức (Methods)**:
  - + executeOrderSaga(orderId: string): Promise<SagaExecutionResult>

### Controllers (1)

#### OutboundOrderController (Class)
- **Đường dẫn file**: [backend\services\outbound-service\src\outbound-order\outbound-order.controller.ts](file:///backend\services\outbound-service\src\outbound-order\outbound-order.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - service: OutboundOrderService
- **Phương thức (Methods)**:
  - + create(body: any): void
  - + splitCreate(body: any): void
  - + createDisposalFromRejectedInbound(body: any): void
  - + createRtvFromRejectedInbound(body: any): void
  - + calculateNearest(body: { latitude: number; longitude: number; items: any[] }): void
  - + syncLotLocations(): void
  - + locateShelf(body: { warehouseCode?: string; shelfCode: string; slotCode?: string; productName?: string; qty?: number; step?: number }): void
  - + chirpShelf(body: { warehouseCode?: string; shelfCode: string }): void
  - + completeShelf(body: { warehouseCode?: string; shelfCode: string }): void
  - + stopShelf(body: { warehouseCode?: string; shelfCode: string }): void
  - + findAll(status?: string, warehouseCode?: string): void
  - + getStats(): void
  - + getLocks(): void
  - + getOutboxStats(): void
  - + executeSaga(id: string): void
  - + lockOrder(id: string, body: { userId: string; userName: string; role?: string }): void
  - + unlockOrder(id: string, body?: { userId?: string }): void
  - + findOne(id: string): void
  - + approve(id: string): void
  - + applyFefo(id: string, body: { suggestions: any[] }): void
  - + confirmPicking(id: string): void
  - + confirm(id: string, body?: { confirmedBy?: string }): void
  - + assignDriver(id: string, body: any): void
  - + ship(id: string): void
  - + createReturnInbound(id: string): void
  - + updateStatus(id: string, body: any): void
  - + deliver(id: string, body?: any): void
  - + update(id: string, body: any): void
  - + updatePut(id: string, body: any): void
  - + cancel(id: string): void
  - + cancelPost(id: string): void

### Interfaces (2)

#### CreateOutboundOrderDto (Interface)
- **Đường dẫn file**: [backend\services\outbound-service\src\outbound-order\outbound-order.service.ts](file:///backend\services\outbound-service\src\outbound-order\outbound-order.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + orderCode?: string
  - + requestedBy: string
  - + requesterName?: string
  - + destination?: string
  - + warehouseId?: string
  - + warehouseCode?: string
  - + latitude?: number
  - + longitude?: number
  - + items: Array<{
    sku: string;
    productName: string;
    requestedQuantity: number;
    lotId?: string;
    lotCode?: string;
    slotId?: string;
    expiryDate?: string;
  }>
  - + notes?: string
  - + assignedDriverId?: string
  - + assignedDriverName?: string
  - + assignedDriverPhone?: string
  - + assignedDriverPlate?: string
  - + customerPhone?: string

#### SagaExecutionResult (Interface)
- **Đường dẫn file**: [backend\services\outbound-service\src\saga\outbound-saga.orchestrator.ts](file:///backend\services\outbound-service\src\saga\outbound-saga.orchestrator.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + orderId: string
  - + success: boolean
  - + stage: string
  - + errorMessage?: string
  - + status: string

### Enums (1)

#### OutboxStatus (Enum)
- **Đường dẫn file**: [backend\services\outbound-service\src\outbox\outbox.entity.ts](file:///backend\services\outbound-service\src\outbox\outbox.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - PENDING = 'PENDING'
  - PROCESSED = 'PROCESSED'
  - FAILED = 'FAILED'

## 7. Microservice: order-service (35 thành phần)

### Entitys (5)

#### ChatMessage (Class)
- **Đường dẫn file**: [backend\services\order-service\src\chat\entities\chat-message.entity.ts](file:///backend\services\order-service\src\chat\entities\chat-message.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + sessionId: string *[@Column]*
  - + sender: ChatSenderType *[@Column]*
  - + senderName: string *[@Column]*
  - + text: string *[@Column]*
  - + imageUrl?: string *[@Column]*
  - + productCard?: {
    id?: string;
    sku: string;
    name: string;
    price: number;
    originalPrice?: number;
    unit?: string;
    imageUrl?: string;
    category?: string;
    stock?: number;
  } *[@Column]*
  - + quickOptions?: string[] *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + session: ChatSession *[@ManyToOne, @JoinColumn]*
- **Quan hệ TypeORM**:
  - ManyToOne tới () => ChatSession qua thuộc tính session

#### ChatSession (Class)
- **Đường dẫn file**: [backend\services\order-service\src\chat\entities\chat-session.entity.ts](file:///backend\services\order-service\src\chat\entities\chat-session.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + customerId?: string *[@Column]*
  - + customerName: string *[@Column]*
  - + customerPhone: string *[@Column]*
  - + status: ChatSessionStatus *[@Column]*
  - + assignedStaffId?: string *[@Column]*
  - + assignedStaffName?: string *[@Column]*
  - + aiSummary?: string *[@Column]*
  - + unreadCount: number *[@Column]*
  - + lastMessage?: string *[@Column]*
  - + lastMessageAt: Date *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
  - + messages: ChatMessage[] *[@OneToMany]*
- **Quan hệ TypeORM**:
  - OneToMany tới () => ChatMessage qua thuộc tính messages

#### CodSettlement (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\entities\cod-settlement.entity.ts](file:///backend\services\order-service\src\order\entities\cod-settlement.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + settlementCode: string *[@Column]*
  - + driverId: string *[@Column]*
  - + driverName: string *[@Column]*
  - + warehouseCode: string *[@Column]*
  - + shiftDate: string *[@Column]*
  - + totalOrders: number *[@Column]*
  - + totalCodAmount: number *[@Column]*
  - + settledAmount: number *[@Column]*
  - + paymentMethod: string *[@Column]*
  - + status: string *[@Column]*
  - + notes: string *[@Column]*
  - + createdAt: Date *[@CreateDateColumn]*

#### OrderItem (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\entities\order-item.entity.ts](file:///backend\services\order-service\src\order\entities\order-item.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + order: Order *[@ManyToOne]*
  - + productId: string *[@Column]*
  - + sku: string *[@Column]*
  - + productName: string *[@Column]*
  - + quantity: number *[@Column]*
  - + price: number *[@Column]*
- **Quan hệ TypeORM**:
  - ManyToOne tới () => Order qua thuộc tính order

#### Order (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\entities\order.entity.ts](file:///backend\services\order-service\src\order\entities\order.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + customerId: string *[@Column]*
  - + status: OrderStatus *[@Column]*
  - + totalAmount: number *[@Column]*
  - + customerName: string *[@Column]*
  - + customerPhone: string *[@Column]*
  - + customerAddress: string *[@Column]*
  - + note: string *[@Column]*
  - + deliveryMethod: string *[@Column]*
  - + paymentMethod: string *[@Column]*
  - + shippingFee: number *[@Column]*
  - + discount: number *[@Column]*
  - + voucherCode: string *[@Column]*
  - + shippingLat: number *[@Column]*
  - + shippingLng: number *[@Column]*
  - + assignedWarehouseId: string *[@Column]*
  - + assignedWarehouseCode: string *[@Column]*
  - + assignedWarehouseName: string *[@Column]*
  - + assignedDriverId: string *[@Column]*
  - + assignedDriverName: string *[@Column]*
  - + assignedDriverPhone: string *[@Column]*
  - + assignedDriverPlate: string *[@Column]*
  - + failureReason: string *[@Column]*
  - + failurePhotoUrl: string *[@Column]*
  - + podPhotoUrl: string *[@Column]*
  - + podSignature: string *[@Column]*
  - + cancelReason: string *[@Column]*
  - + cancelledAt: Date *[@Column]*
  - + cancelledBy: string *[@Column]*
  - + idempotencyKey: string *[@Column]*
  - + transactionId: string *[@Column]*
  - + paidAt: Date *[@Column]*
  - + isPaid: boolean *[@Column]*
  - + codCollectedAmount: number *[@Column]*
  - + codSettledStatus: string *[@Column]*
  - + codSettledAt: Date *[@Column]*
  - + currentTemperature: number *[@Column]*
  - + trafficCongestionLevel: string *[@Column]*
  - + items: OrderItem[] *[@OneToMany]*
  - + createdAt: Date *[@CreateDateColumn]*
  - + updatedAt: Date *[@UpdateDateColumn]*
- **Quan hệ TypeORM**:
  - OneToMany tới () => OrderItem qua thuộc tính items

### Services (9)

#### ChatService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\chat\chat.service.ts](file:///backend\services\order-service\src\chat\chat.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - sessionRepo: Repository<ChatSession> *[@InjectRepository]*
  - - messageRepo: Repository<ChatMessage> *[@InjectRepository]*
  - - orderRepo: Repository<Order> *[@InjectRepository]*
  - - geminiService: GeminiChatService
  - - s3StorageService: S3StorageService
- **Phương thức (Methods)**:
  - + uploadMedia(base64Data: string, filename?: string, mimeType?: string): void
  - + streamChatMedia(key: string, res: Response): void
  - + initOrGetSession(customerPhone?: string, customerName?: string, customerId?: string, sessionId?: string): Promise<ChatSession>
  - + saveCustomerMessage(sessionId: string, text: string, customerName?: string, imageUrl?: string): Promise<ChatMessage>
  - + processAiReply(sessionId: string, userText: string): Promise<{
    message: ChatMessage;
    session: ChatSession;
    handoffRequested: boolean;
    handoffReason?: string;
  }>
  - + requestHandoff(sessionId: string, reason: any): Promise<{ session: ChatSession; systemMessage: ChatMessage }>
  - + staffTakeover(sessionId: string, staffId: string, staffName: string): Promise<{ session: ChatSession; systemMessage: ChatMessage }>
  - + saveStaffReply(sessionId: string, staffId: string, staffName: string, text: string, imageUrl?: string): Promise<ChatMessage>
  - + handBackToAi(sessionId: string): Promise<{ session: ChatSession; systemMessage: ChatMessage }>
  - + getAllSessions(statusFilter?: string): Promise<ChatSession[]>
  - + updateSessionStatus(sessionId: string, status: ChatSessionStatus): Promise<void>
  - + getSessionMessages(sessionId: string): Promise<ChatMessage[]>
  - + markSessionAsRead(sessionId: string): Promise<{ success: boolean; sessionId: string }>
  - + markAllSessionsAsRead(): Promise<{ success: boolean }>
  - + deleteSession(sessionId: string): Promise<boolean>

#### GeminiChatService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\chat\gemini-chat.service.ts](file:///backend\services\order-service\src\chat\gemini-chat.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - apiKey: string
  - - models: any
  - - productCache: ProductCatalogItem[]
  - - lastCacheTime: any
  - - config: ConfigService
  - - vectorStore: VectorStoreService
- **Phương thức (Methods)**:
  - - getFreshProducts(): Promise<ProductCatalogItem[]>
  - - callGemini(contents: any[]): Promise<string>
  - + generateAiReply(userMessage: string, customerInfo: { name?: string; phone?: string; customerId?: string }, recentHistory: Array<{ sender: string; text: string }>, recentOrders: any[]): Promise<AiReplyResult>
  - + generateAiSummary(messages: Array<{ sender: string; text: string }>): Promise<string>
  - - fallbackRuleBasedReply(userMessage: string, products: ProductCatalogItem[], recentOrders: any[]): AiReplyResult

#### VectorStoreService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\chat\vector-store.service.ts](file:///backend\services\order-service\src\chat\vector-store.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - apiKey: string
  - - embeddingModel: any
  - - documents: Map<string, VectorDocument>
  - - embeddingCache: Map<string, number[]>
  - - config: ConfigService
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - - seedDefaultKnowledgeBase(): void
  - + getEmbedding(text: string): Promise<number[]>
  - - generateFallbackEmbedding(text: string, dim: any): number[]
  - - cosineSimilarity(vecA: number[], vecB: number[]): number
  - + indexAllDocuments(): void
  - + syncProductsToVectorDb(products: any[]): void
  - + searchSimilar(queryText: string, topK: any, threshold: any): Promise<SearchResult[]>
  - + formatKnowledgeContext(results: SearchResult[]): string

#### ColdChainMonitorService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\cold-chain-monitor.service.ts](file:///backend\services\order-service\src\dispatch\cold-chain-monitor.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - tempHistory: Map<string, { temp: number; time: number }[]>
  - - latestLiveDrivers: Map<string, any>
  - - orderGateway: OrderGateway
- **Phương thức (Methods)**:
  - + processTelemetry(data: ColdChainTelemetry): {
    isBreach: boolean;
    alert?: ColdChainAlert;
  }
  - + getAllLiveDrivers(): any[]

#### SmartRoutingService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\smart-routing.service.ts](file:///backend\services\order-service\src\dispatch\smart-routing.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
- **Phương thức (Methods)**:
  - + calculateHaversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number
  - - deg2rad(deg: number): number
  - + geocodeAddress(address: string): { lat: number; lng: number }
  - + findOptimalWarehouse(customerAddress: string, customerLat?: number, customerLng?: number): {
    warehouse: WarehouseLocation;
    distanceKm: number;
    estimatedDeliveryMinutes: number;
  }

#### ThirdPartyDispatcherService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\third-party-dispatcher.service.ts](file:///backend\services\order-service\src\dispatch\third-party-dispatcher.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - circuitState: CircuitState
  - - failureCount: any
  - - lastFailureTime: any
  - - FAILURE_THRESHOLD: any
  - - RESET_TIMEOUT_MS: any
- **Phương thức (Methods)**:
  - + dispatchToPartner(order: any, preferredPartner: 'AHAMOVE' | 'GHN'): Promise<DispatchResult>
  - - call3plApiWithTimeout(partner: string, order: any, timeoutMs: number): Promise<any>
  - - fallbackToInternalFleet(order: any, reason: string): DispatchResult

#### VrpBatchingService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\vrp-batching.service.ts](file:///backend\services\order-service\src\dispatch\vrp-batching.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - smartRoutingService: SmartRoutingService
- **Phương thức (Methods)**:
  - - calculateBearing(lat1: number, lon1: number, lat2: number, lon2: number): number
  - - identifyCorridor(address: string, bearing: number): string
  - + getCurrentTrafficProfile(): {
    trafficLevel: 'LOW' | 'MEDIUM' | 'HEAVY' | 'RUSH_HOUR';
    averageSpeedKmh: number;
    delayFactor: number;
  }
  - - isSameCustomerOrAddress(a: VrpOrderCandidate, b: VrpOrderCandidate): boolean
  - + optimizeBatchRoutes(orders: VrpOrderCandidate[], warehouseLat: any, warehouseLng: any, warehouseCode: any, warehouseName: any): VrpBatchRoute[]

#### OrderService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\order.service.ts](file:///backend\services\order-service\src\order\order.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - inventoryApi: any
  - - productApi: any
  - - orderRepository: Repository<Order> *[@InjectRepository]*
  - - codSettlementRepository: Repository<CodSettlement> *[@InjectRepository]*
  - - orderGateway: OrderGateway
  - - smartRoutingService: SmartRoutingService
  - - vrpBatchingService: VrpBatchingService
  - - coldChainMonitorService: ColdChainMonitorService
  - - thirdPartyDispatcherService: ThirdPartyDispatcherService
  - - s3StorageService: S3StorageService
- **Phương thức (Methods)**:
  - + create(createOrderDto: CreateOrderDto): Promise<Order>
  - + findAll(warehouseCode?: string): Promise<Order[]>
  - + findCustomerOrders(customerId?: string, customerPhone?: string): Promise<Order[]>
  - + findOne(id: string): Promise<Order>
  - + cancelOrder(id: string, body?: { reason?: string; cancelledBy?: string }): Promise<Order>
  - + updateStatus(id: string, status: OrderStatus, body?: any): Promise<Order>
  - + assignDriver(id: string, dto: { driverId?: string; driverName?: string; driverPhone?: string; driverPlate?: string; status?: OrderStatus }): Promise<Order>
  - + autoDispatchVrp(warehouseCode: any): Promise<{
    message: string;
    totalOrdersProcessed: number;
    routes: VrpBatchRoute[];
  }>
  - + getBatchVrpRoutes(warehouseCode: any): Promise<VrpBatchRoute[]>
  - + reportFailure(id: string, dto: { reason: string; photoUrl?: string; returnToWarehouse?: boolean }): Promise<Order>
  - + processTelemetry(data: ColdChainTelemetry): void
  - + getLiveDrivers(): void
  - + uploadPodImage(imageBase64: string, orderId: string, type: 'POD' | 'RETURN'): void
  - + getDriverCodSummary(driverId: string, dateStr?: string): void
  - + settleDriverCod(dto: {
    driverId: string;
    driverName?: string;
    warehouseCode?: string;
    shiftDate?: string;
    amount: number;
    paymentMethod?: string;
    notes?: string;
  }): void
  - + getCodReconciliationReport(filter: {
    startDate?: string;
    endDate?: string;
    warehouseCode?: string;
    driverId?: string;
    status?: string;
  }): void
  - + streamPodPhoto(filename: string, res: Response): void

#### S3StorageService (Class)
- **Đường dẫn file**: [backend\services\order-service\src\storage\s3-storage.service.ts](file:///backend\services\order-service\src\storage\s3-storage.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - s3Client: S3Client | null
  - - bucketName: any
  - - region: any
  - - accessKeyId: any
  - - secretAccessKey: any
- **Phương thức (Methods)**:
  - + hasS3Client(): boolean
  - + getObjectStream(key: string): Promise<Readable | null>
  - + uploadImage(base64Data: string, orderId: string, type: 'POD' | 'RETURN'): Promise<{ url: string; bucket: string; key: string; isSimulated: boolean }>
  - + uploadChatMedia(base64Data: string, filename: any, mimeType: any): Promise<{ url: string; key: string; mediaType: 'IMAGE' | 'VIDEO'; isSimulated: boolean }>

### Controllers (3)

#### ChatController (Class)
- **Đường dẫn file**: [backend\services\order-service\src\chat\chat.controller.ts](file:///backend\services\order-service\src\chat\chat.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - chatService: ChatService
- **Phương thức (Methods)**:
  - + initSession(body: { customerPhone?: string; customerName?: string; customerId?: string; sessionId?: string }): void
  - + getSessions(status?: string): void
  - + uploadMedia(body: { mediaBase64: string; filename?: string; mimeType?: string }): void
  - + getChatMedia(folder: string, subfolder: string, filename: string, res: Response): void
  - + getChatMediaSingle(filename: string, res: Response): void
  - + getMessages(sessionId: string): void
  - + sendMessage(sessionId: string, body: { sender: 'CUSTOMER' | 'STAFF'; text: string; staffId?: string; staffName?: string; customerName?: string; imageUrl?: string }): void
  - + takeover(sessionId: string, body: { staffId: string; staffName: string }): void
  - + requestHandoff(sessionId: string, body: { reason?: string }): void
  - + handback(sessionId: string): void
  - + markAllRead(): void
  - + markSessionRead(sessionId: string): void
  - + deleteSession(sessionId: string): void

#### NotificationController (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\notification.controller.ts](file:///backend\services\order-service\src\order\notification.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - orderGateway: OrderGateway
- **Phương thức (Methods)**:
  - + broadcast(body: any): void

#### OrderController (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\order.controller.ts](file:///backend\services\order-service\src\order\order.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - orderService: OrderService
  - - orderGateway: OrderGateway
- **Phương thức (Methods)**:
  - + broadcast(body: any): void
  - + create(createOrderDto: CreateOrderDto): void
  - + getMyOrders(authHeader?: string, customerId?: string, customerPhone?: string): void
  - + findAll(authHeader?: string, warehouseCode?: string, customerId?: string, customerPhone?: string): void
  - + autoDispatch(warehouseCode?: string): void
  - + getVrpRoutes(warehouseCode?: string): void
  - + receiveTelemetry(data: ColdChainTelemetry): void
  - + getLiveDrivers(): void
  - + getDriverCodSummary(driverId: string, date?: string): void
  - + getCodReconciliationReport(startDate?: string, endDate?: string, warehouseCode?: string, driverId?: string, status?: string): void
  - + settleDriverCod(dto: {
      driverId: string;
      driverName?: string;
      warehouseCode?: string;
      shiftDate?: string;
      amount: number;
      paymentMethod?: string;
      notes?: string;
    }): void
  - + findOne(id: string, authHeader?: string): void
  - + updateStatus(id: string, status: OrderStatus): void
  - + cancelOrder(id: string, body: { reason?: string; cancelledBy?: string }, authHeader?: string): void
  - + syncStatus(id: string, body: any): void
  - + assignDriver(id: string, dto: { driverId?: string; driverName?: string; driverPhone?: string; driverPlate?: string; status?: OrderStatus }): void
  - + assignDriverPrefix(id: string, dto: { driverId?: string; driverName?: string; driverPhone?: string; driverPlate?: string; status?: OrderStatus }): void
  - + reportFailure(id: string, dto: { reason: string; photoUrl?: string; returnToWarehouse?: boolean }): void
  - + uploadPodImage(body: { imageBase64: string; orderId: string; type?: 'POD' | 'RETURN' }): void
  - + getPodPhotoByFolder(folder: string, filename: string, res: Response): void
  - + getPodPhoto(filename: string, res: Response): void

### DTOs (2)

#### CreateOrderItemDto (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\dto\create-order.dto.ts](file:///backend\services\order-service\src\order\dto\create-order.dto.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + productId: string *[@ApiProperty, @IsString]*
  - + sku: string *[@ApiProperty, @IsString]*
  - + productName: string *[@ApiProperty, @IsString]*
  - + quantity: number *[@ApiProperty, @IsNumber]*
  - + price: number *[@ApiProperty, @IsNumber]*

#### CreateOrderDto (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\dto\create-order.dto.ts](file:///backend\services\order-service\src\order\dto\create-order.dto.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + customerId?: string *[@ApiProperty, @IsOptional, @IsString]*
  - + customerName: string *[@ApiProperty, @IsString]*
  - + customerPhone: string *[@ApiProperty, @IsString]*
  - + customerAddress: string *[@ApiProperty, @IsString]*
  - + note?: string *[@ApiProperty, @IsOptional, @IsString]*
  - + deliveryMethod: string *[@ApiProperty, @IsString]*
  - + paymentMethod: string *[@ApiProperty, @IsString]*
  - + shippingFee?: number *[@ApiProperty, @IsOptional, @IsNumber]*
  - + discount?: number *[@ApiProperty, @IsOptional, @IsNumber]*
  - + voucherCode?: string *[@ApiProperty, @IsOptional, @IsString]*
  - + shippingLat?: number *[@ApiProperty, @IsOptional, @IsNumber]*
  - + shippingLng?: number *[@ApiProperty, @IsOptional, @IsNumber]*
  - + assignedWarehouseId?: string *[@ApiProperty, @IsOptional, @IsString]*
  - + assignedWarehouseCode?: string *[@ApiProperty, @IsOptional, @IsString]*
  - + assignedWarehouseName?: string *[@ApiProperty, @IsOptional, @IsString]*
  - + idempotencyKey?: string *[@ApiProperty, @IsOptional, @IsString]*
  - + transactionId?: string *[@ApiProperty, @IsOptional, @IsString]*
  - + items: CreateOrderItemDto[] *[@ApiProperty, @IsArray, @ValidateNested, @Type]*

### Interfaces (11)

#### ProductCatalogItem (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\chat\gemini-chat.service.ts](file:///backend\services\order-service\src\chat\gemini-chat.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + sku: string
  - + name: string
  - + category: string
  - + price: number
  - + originalPrice?: number
  - + unit: string
  - + imageUrl?: string
  - + stock: number

#### AiReplyResult (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\chat\gemini-chat.service.ts](file:///backend\services\order-service\src\chat\gemini-chat.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + text: string
  - + handoffRequested: boolean
  - + handoffReason?: string
  - + productCard?: ProductCatalogItem
  - + quickOptions?: string[]

#### VectorDocument (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\chat\vector-store.service.ts](file:///backend\services\order-service\src\chat\vector-store.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + category: 'POLICY' | 'LOGISTICS' | 'STORAGE' | 'PROMOTION' | 'B2B' | 'PRODUCT' | 'FAQ'
  - + title: string
  - + content: string
  - + metadata?: Record<string, any>
  - + embedding?: number[]

#### SearchResult (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\chat\vector-store.service.ts](file:///backend\services\order-service\src\chat\vector-store.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + doc: VectorDocument
  - + score: number

#### ColdChainTelemetry (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\cold-chain-monitor.service.ts](file:///backend\services\order-service\src\dispatch\cold-chain-monitor.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + driverId: string
  - + driverName: string
  - + orderId?: string
  - + currentOrderId?: string
  - + orderCode?: string
  - + currentCustomerName?: string
  - + currentCustomerAddress?: string
  - + temperatureCelsius?: number
  - + tempC?: number
  - + latitude?: number
  - + longitude?: number
  - + lat?: number
  - + lng?: number
  - + speedKmh?: number
  - + phone?: string
  - + licensePlate?: string
  - + isOnline?: boolean
  - + timestamp?: string

#### ColdChainAlert (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\cold-chain-monitor.service.ts](file:///backend\services\order-service\src\dispatch\cold-chain-monitor.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + alertId: string
  - + driverId: string
  - + driverName: string
  - + currentTemp: number
  - + durationMinutes: number
  - + severity: 'WARNING' | 'CRITICAL'
  - + recommendedWarehouseId: string
  - + recommendedWarehouseName: string
  - + message: string
  - + timestamp: string

#### WarehouseLocation (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\smart-routing.service.ts](file:///backend\services\order-service\src\dispatch\smart-routing.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + code: string
  - + name: string
  - + address?: string
  - + latitude: number
  - + longitude: number
  - + isActive: boolean

#### DispatchResult (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\third-party-dispatcher.service.ts](file:///backend\services\order-service\src\dispatch\third-party-dispatcher.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + success: boolean
  - + provider: 'AHAMOVE' | 'GHN' | 'INTERNAL_FLEET_FALLBACK'
  - + trackingCode?: string
  - + assignedDriverName?: string
  - + estimatedFee: number
  - + message: string

#### VrpOrderCandidate (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\vrp-batching.service.ts](file:///backend\services\order-service\src\dispatch\vrp-batching.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + orderCode: string
  - + customerName: string
  - + customerPhone: string
  - + customerAddress: string
  - + latitude: number
  - + longitude: number
  - + totalWeightKg: number
  - + totalAmount: number
  - + storageType: 'COLD' | 'FROZEN' | 'AMBIENT'
  - + corridorAxis?: string
  - + bearingAngle?: number
  - + timeSlot?: string

#### VrpStop (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\vrp-batching.service.ts](file:///backend\services\order-service\src\dispatch\vrp-batching.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + sequence: number
  - + orderId: string
  - + orderCode: string
  - + customerName: string
  - + customerAddress: string
  - + corridorName?: string
  - + latitude: number
  - + longitude: number
  - + distanceFromPreviousKm: number
  - + estimatedTravelTimeMinutes: number
  - + estimatedArrivalTime: string
  - + codAmount: number

#### VrpBatchRoute (Interface)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\vrp-batching.service.ts](file:///backend\services\order-service\src\dispatch\vrp-batching.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + routeId: string
  - + warehouseCode: string
  - + warehouseName: string
  - + corridorName: string
  - + assignedDriverId: string
  - + assignedDriverName: string
  - + assignedDriverPhone: string
  - + assignedDriverPlate: string
  - + totalOrders: number
  - + totalWeightKg: number
  - + totalDistanceKm: number
  - + estimatedTotalMinutes: number
  - + trafficLevel: 'LOW' | 'MEDIUM' | 'HEAVY' | 'RUSH_HOUR'
  - + averageSpeedKmh: number
  - + stops: VrpStop[]
  - + dispatchType: 'INTERNAL_FLEET' | '3PL_PARTNER'

### Enums (2)

#### CircuitState (Enum)
- **Đường dẫn file**: [backend\services\order-service\src\dispatch\third-party-dispatcher.service.ts](file:///backend\services\order-service\src\dispatch\third-party-dispatcher.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - CLOSED = 'CLOSED'
  - OPEN = 'OPEN'
  - HALF_OPEN = 'HALF_OPEN'

#### OrderStatus (Enum)
- **Đường dẫn file**: [backend\services\order-service\src\order\entities\order.entity.ts](file:///backend\services\order-service\src\order\entities\order.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - PENDING = 'PENDING'
  - WAITING_TRANSFER = 'WAITING_TRANSFER'
  - PROCESSING = 'PROCESSING'
  - PICKING = 'PICKING'
  - PACKING = 'PACKING'
  - PACKED = 'PACKED'
  - CONFIRMED = 'CONFIRMED'
  - READY_FOR_DELIVERY = 'READY_FOR_DELIVERY'
  - DELIVERING = 'DELIVERING'
  - COMPLETED = 'COMPLETED'
  - FAILED_DELIVERY = 'FAILED_DELIVERY'
  - RETURN_TO_WAREHOUSE = 'RETURN_TO_WAREHOUSE'
  - CANCELLED = 'CANCELLED'

### Classs (1)

#### OrderGateway (Class)
- **Đường dẫn file**: [backend\services\order-service\src\order\order.gateway.ts](file:///backend\services\order-service\src\order\order.gateway.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnGatewayConnection, OnGatewayDisconnect
- **Thuộc tính (Attributes)**:
  - + server: Server *[@WebSocketServer]*
  - - logger: any
  - - chatService: ChatService
- **Phương thức (Methods)**:
  - + handleConnection(client: Socket): void
  - + handleDisconnect(client: Socket): void
  - + handleJoinChatSession(data: any, client: Socket): void
  - + handleCustomerChatMessage(data: any, client: Socket): void
  - + handleRequestHumanHandoff(data: any, client: Socket): void
  - + handleStaffTakeover(data: any): void
  - + handleStaffChatReply(data: any): void
  - + handleHandBackToAi(data: any): void
  - + handleDeleteChatSession(data: any): void
  - + emitNewOrder(orderData: any): void
  - + emitOrderStatusUpdated(orderData: any): void
  - + broadcastEvent(event: string, payload: any): void

## 8. Microservice: transport-service (10 thành phần)

### Services (2)

#### ProductService (Class)
- **Đường dẫn file**: [backend\services\transport-service\src\product\product.service.ts](file:///backend\services\transport-service\src\product\product.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - productServiceUrl: string
  - - cache: any
  - - config: ConfigService
- **Phương thức (Methods)**:
  - + findOneBySku(sku: string): Promise<Product | null>
  - + findOne(id: string): Promise<Product | null>
  - + findProductByIdOrSku(idOrSku: string): Promise<Product | null>

#### TransportService (Class)
- **Đường dẫn file**: [backend\services\transport-service\src\transport\transport.service.ts](file:///backend\services\transport-service\src\transport\transport.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - WAREHOUSE_COORDS: Record<string, { lat: number; lng: number }>
  - - productService: ProductService
- **Phương thức (Methods)**:
  - + suggestZonePlacement(sku: string): Promise<any>
  - + getInboundSchedule(): any[]
  - + groupOutboundLots(lots: any[]): any
  - + solveVrp(stops: Stop[], vehicleCapacity: number, drivers: any[]): any
  - - calculateHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number
  - + optimizeBatch(orders: any[]): Promise<any[]>
  - + get3plQuote(routeInfo: any): Promise<any[]>

### Controllers (1)

#### TransportController (Class)
- **Đường dẫn file**: [backend\services\transport-service\src\transport\transport.controller.ts](file:///backend\services\transport-service\src\transport\transport.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - transportService: TransportService
- **Phương thức (Methods)**:
  - + suggestZone(sku: string): void
  - + getInboundSchedule(): void
  - + groupLots(body: any[]): void
  - + solveVrp(body: { stops: any[]; capacity?: number; drivers?: any[] }): void
  - + optimizeBatch(body: { orders: any[] }): void
  - + get3plQuote(body: { routeInfo: any }): void

### Interfaces (1)

#### Stop (Interface)
- **Đường dẫn file**: [backend\services\transport-service\src\transport\transport.service.ts](file:///backend\services\transport-service\src\transport\transport.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + name: string
  - + lat: number
  - + lng: number
  - + demand: number
  - + requiredVehicleType?: 'REFRIGERATED' | 'FROZEN' | 'NORMAL'

### Enums (2)

#### UserRole (Enum)
- **Đường dẫn file**: [backend\services\transport-service\src\auth\user-role.enum.ts](file:///backend\services\transport-service\src\auth\user-role.enum.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - ADMIN = 'ADMIN'
  - WAREHOUSE_MANAGER = 'WAREHOUSE_MANAGER'
  - WAREHOUSE_STAFF = 'WAREHOUSE_STAFF'
  - SALES_STAFF = 'SALES_STAFF'
  - DRIVER = 'DRIVER'
  - CUSTOMER = 'CUSTOMER'

#### StorageType (Enum)
- **Đường dẫn file**: [backend\services\transport-service\src\product\product.service.ts](file:///backend\services\transport-service\src\product\product.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - COLD = 'COLD'
  - FROZEN = 'FROZEN'
  - DRY = 'DRY'

### Guards (2)

#### JwtAuthGuard (Class)
- **Đường dẫn file**: [backend\services\transport-service\src\auth\jwt-auth.guard.ts](file:///backend\services\transport-service\src\auth\jwt-auth.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: CanActivate
- **Phương thức (Methods)**:
  - + canActivate(context: ExecutionContext): boolean

#### RolesGuard (Class)
- **Đường dẫn file**: [backend\services\transport-service\src\auth\roles.guard.ts](file:///backend\services\transport-service\src\auth\roles.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: CanActivate
- **Thuộc tính (Attributes)**:
  - - reflector: Reflector
- **Phương thức (Methods)**:
  - + canActivate(context: ExecutionContext): boolean

### Strategys (1)

#### JwtStrategy (Class)
- **Đường dẫn file**: [backend\services\transport-service\src\auth\jwt.strategy.ts](file:///backend\services\transport-service\src\auth\jwt.strategy.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: PassportStrategy(Strategy)
- **Thuộc tính (Attributes)**:
  - - config: ConfigService
- **Phương thức (Methods)**:
  - + validate(payload: any): void

### Classs (1)

#### Product (Class)
- **Đường dẫn file**: [backend\services\transport-service\src\product\product.service.ts](file:///backend\services\transport-service\src\product\product.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + sku: string
  - + name: string
  - + category: string
  - + storageType: StorageType
  - + minTemp?: number
  - + maxTemp?: number
  - + maxHumidity?: number
  - + unit: string

## 9. Microservice: iot-service (27 thành phần)

### Entitys (1)

#### SensorReading (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\sensor\sensor.entity.ts](file:///backend\services\iot-service\src\sensor\sensor.entity.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string *[@PrimaryGeneratedColumn]*
  - + zoneId: string *[@Column]*
  - + temperature: number *[@Column]*
  - + humidity: number *[@Column]*
  - + timestamp: Date *[@CreateDateColumn]*

### Services (5)

#### ClimateService (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\climate\climate.service.ts](file:///backend\services\iot-service\src\climate\climate.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - logger: any
  - + SAFE_ENVELOPE: any
  - + HYSTERESIS: any
  - + VIOLATION_WINDOW_MS: any
  - + SENSOR_TIMEOUT_MS: any
  - - currentTemp: any
  - - currentHum: any
  - - lastTelemetryAt: Date | null
  - - isSimulated: any
  - - violationStartedAt: Date | null
  - - violationType: string | null
  - - isAlarmActive: any
  - - alarmReason: string | null
  - - isSilenced: any
  - - silencedUntil: Date | null
  - - heartbeatInterval: NodeJS.Timeout
  - - mqttGateway: MqttGatewayService
  - - shelfService: ShelfService
  - - rabbitMqService: RabbitMqService
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - - handleIncomingTelemetry(data: any): void
  - - checkSensorHeartbeat(): void
  - - checkSilenceExpiration(): void
  - - evaluateSafetyEnvelope(temp: number, hum: number): void
  - + setSimulation(dto: SimulateClimateDto): void
  - + triggerTestAlarm(): void
  - + silenceAlarm(dto?: SilenceAlarmDto): void
  - + clearAlarm(): void
  - + getStatus(): ClimateStatus

#### MqttGatewayService (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\mqtt\mqtt-gateway.service.ts](file:///backend\services\iot-service\src\mqtt\mqtt-gateway.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: EventEmitter
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - client: mqtt.MqttClient
  - - isConnected: any
  - - brokerUrl: string
  - - lastMessageAt: Date | null
  - - lastEsp32SeenAt: Date | null
  - + TOPIC_CMD_SHELF: any
  - + TOPIC_CMD_SYSTEM: any
  - + TOPIC_EVT_SHELF: any
  - + TOPIC_ENV: any
  - + TOPIC_CMD_LEGACY: any
  - + TOPIC_CMD_GV: any
  - + TOPIC_EVT_LEGACY: any
  - + TOPIC_EVT_GV: any
  - + TOPIC_ENV_LEGACY: any
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - - connect(): void
  - + publish(topic: string, payload: any): Promise<boolean>
  - + publishShelfCommand(payload: any): Promise<boolean>
  - + publishSystemCommand(payload: any): Promise<boolean>
  - + getConnectionStatus(): void

#### RabbitMqService (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\rabbitmq\rabbitmq.service.ts](file:///backend\services\iot-service\src\rabbitmq\rabbitmq.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - connection: any
  - - channel: any
  - - isConnected: any
  - - EXCHANGE: any
  - - RABBITMQ_URL: any
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - - connect(): void
  - + publishEvent(routingKey: string, message: any): Promise<boolean>
  - + getStatus(): void
  - - disconnect(): void

#### SensorService (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\sensor\sensor.service.ts](file:///backend\services\iot-service\src\sensor\sensor.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - mqttBroker: any
  - - tcpServer: net.Server
  - - mqttClient: mqtt.MqttClient
  - - redisClient: Redis
  - - influxClient: InfluxDB | null
  - - influxWriteApi: WriteApi | null
  - - lastMetrics: Record<string, { temperature?: number; humidity?: number; timestamp?: Date }>
  - - activeViolations: Record<string, Date>
  - - ANOMALY_TIME_LIMIT_MS: any
  - - SAFETY_ENVELOPE: any
  - - readingRepository: Repository<SensorReading> *[@InjectRepository]*
  - - rabbitMqService: RabbitMqService
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - - startMqttBroker(): void
  - - connectMqttClient(): void
  - - recordTelemetry(zoneId: string, temp: number, hum: number): void
  - - handleMqttMessage(topic: string, payload: string): void
  - - checkAnomaly(zoneId: string, temp: number, humidity: number): void
  - + getHistory(zoneId?: string, limit: any): Promise<SensorReading[]>
  - + getActiveViolations(): any[]

#### ShelfService (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.service.ts](file:///backend\services\iot-service\src\shelf\shelf.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - logger: any
  - - redisClient: Redis
  - - shelves: Record<ShelfCode, ShelfState>
  - - eventLogs: HardwareEventLog[]
  - - MAX_LOGS: any
  - - pendingCommands: any
  - - lastSeenEventKeys: any
  - - mqttGateway: MqttGatewayService
  - - rabbitMqService: RabbitMqService
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - - restoreShelvesFromRedis(): void
  - - syncStateAndPublish(eventType: string, shelfCode: ShelfCode | 'ALL', extraData?: any): void
  - + normalizeShelfCode(input: string): ShelfCode | null
  - - addLog(shelfCode: ShelfCode | 'ALL', eventType: HardwareEventLog['eventType'], message: string, data?: any): void
  - - handleIncomingShelfEvent(event: any): void
  - + locateShelf(dto: LocateShelfDto): void
  - - setupCommandRetry(code: ShelfCode, action: string, payload: any): void
  - + chirpShelf(dto: ChirpShelfDto): void
  - + stopShelf(dto: StopShelfDto): void
  - + completeShelf(dto: CompleteShelfDto): void
  - + resetAllShelves(): void
  - + triggerAllShelvesAlarm(reason: string): void
  - + silenceAllBuzzers(): void
  - + getAllStatus(): void
  - + getEventLogs(limit: any): void

### Controllers (3)

#### ClimateController (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\climate\climate.controller.ts](file:///backend\services\iot-service\src\climate\climate.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - climateService: ClimateService
- **Phương thức (Methods)**:
  - + getStatus(): void
  - + simulate(dto: SimulateClimateDto): void
  - + testAlarm(): void
  - + silenceAlarm(dto: SilenceAlarmDto): void
  - + clearAlarm(): void

#### SensorController (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\sensor\sensor.controller.ts](file:///backend\services\iot-service\src\sensor\sensor.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - sensorService: SensorService
- **Phương thức (Methods)**:
  - + getHistory(zoneId?: string, limit?: string): void
  - + getActiveViolations(): void

#### ShelfController (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.controller.ts](file:///backend\services\iot-service\src\shelf\shelf.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - shelfService: ShelfService
- **Phương thức (Methods)**:
  - + locateShelf(dto: LocateShelfDto): void
  - + chirpShelf(dto: ChirpShelfDto): void
  - + stopShelf(dto: StopShelfDto): void
  - + completeShelf(dto: CompleteShelfDto): void
  - + resetAll(): void
  - + getStatus(): void
  - + getLogs(limit?: string): void

### DTOs (6)

#### SimulateClimateDto (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\climate\climate.dto.ts](file:///backend\services\iot-service\src\climate\climate.dto.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + temperature: number *[@ApiProperty, @IsNumber]*
  - + humidity: number *[@ApiProperty, @IsNumber]*
  - + enabled: boolean *[@ApiProperty, @IsBoolean]*

#### SilenceAlarmDto (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\climate\climate.dto.ts](file:///backend\services\iot-service\src\climate\climate.dto.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + durationSeconds?: number *[@ApiPropertyOptional, @IsNumber, @IsOptional]*

#### LocateShelfDto (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.dto.ts](file:///backend\services\iot-service\src\shelf\shelf.dto.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + shelfCode: string *[@ApiProperty, @IsString, @IsNotEmpty]*
  - + orderId?: string *[@ApiPropertyOptional, @IsString, @IsOptional]*
  - + productName?: string *[@ApiPropertyOptional, @IsString, @IsOptional]*
  - + qty?: number *[@ApiPropertyOptional, @IsNumber, @IsOptional]*
  - + slotCode?: string *[@ApiPropertyOptional, @IsString, @IsOptional]*
  - + warehouseCode?: string *[@ApiPropertyOptional, @IsString, @IsOptional]*

#### ChirpShelfDto (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.dto.ts](file:///backend\services\iot-service\src\shelf\shelf.dto.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + shelfCode: string *[@ApiProperty, @IsString, @IsNotEmpty]*
  - + warehouseCode?: string *[@ApiPropertyOptional, @IsString, @IsOptional]*

#### StopShelfDto (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.dto.ts](file:///backend\services\iot-service\src\shelf\shelf.dto.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + shelfCode: string *[@ApiProperty, @IsString, @IsNotEmpty]*
  - + warehouseCode?: string *[@ApiPropertyOptional, @IsString, @IsOptional]*

#### CompleteShelfDto (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.dto.ts](file:///backend\services\iot-service\src\shelf\shelf.dto.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + shelfCode: string *[@ApiProperty, @IsString, @IsNotEmpty]*
  - + orderId?: string *[@ApiPropertyOptional, @IsString, @IsOptional]*
  - + warehouseCode?: string *[@ApiPropertyOptional, @IsString, @IsOptional]*

### Interfaces (5)

#### ClimateStatus (Interface)
- **Đường dẫn file**: [backend\services\iot-service\src\climate\climate.service.ts](file:///backend\services\iot-service\src\climate\climate.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + zoneId: string
  - + zoneName: string
  - + temperature: number
  - + humidity: number
  - + safeEnvelope: {
    minTemp: number;
    maxTemp: number;
    minHumidity: number;
    maxHumidity: number;
  }
  - + sensorStatus: SensorStatus
  - + isSimulated: boolean
  - + isAlarmActive: boolean
  - + isSilenced: boolean
  - + silencedRemainingSeconds: number
  - + alarmReason: string | null
  - + violationDurationSeconds: number
  - + lastTelemetryAt: string | null
  - + telemetryAgeSeconds: number

#### MqttMessageEvent (Interface)
- **Đường dẫn file**: [backend\services\iot-service\src\mqtt\mqtt-gateway.service.ts](file:///backend\services\iot-service\src\mqtt\mqtt-gateway.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + topic: string
  - + payload: any
  - + rawPayload: string

#### ShelfState (Interface)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.service.ts](file:///backend\services\iot-service\src\shelf\shelf.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + code: ShelfCode
  - + label: string
  - + zone: string
  - + pinInfo: {
    ledPin: number;
    buzzerPin: number;
    buttonPin: number;
  }
  - + status: ShelfStatus
  - + ledOn: boolean
  - + buzzerOn: boolean
  - + waitingCheckin: boolean
  - + orderId: string | null
  - + productName: string | null
  - + qty: number
  - + activatedAt: string | null
  - + arrivedAt: string | null
  - + completedAt: string | null
  - + lastAckAt: string | null

#### HardwareEventLog (Interface)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.service.ts](file:///backend\services\iot-service\src\shelf\shelf.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + id: string
  - + timestamp: string
  - + shelfCode: ShelfCode | 'ALL'
  - + eventType: 'COMMAND_DISPATCHED' | 'STOP_PRESSED' | 'SMARTKEY_CHIRP' | 'ORDER_COMPLETED' | 'RESET' | 'ALARM_TRIGGERED'
  - + message: string
  - + data?: any

#### PendingCommand (Interface)
- **Đường dẫn file**: [backend\services\iot-service\src\shelf\shelf.service.ts](file:///backend\services\iot-service\src\shelf\shelf.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - + shelfCode: ShelfCode
  - + action: string
  - + dispatchedAt: number
  - + retries: number
  - + payload: any
  - + timer?: NodeJS.Timeout

### Enums (1)

#### UserRole (Enum)
- **Đường dẫn file**: [backend\services\iot-service\src\auth\user-role.enum.ts](file:///backend\services\iot-service\src\auth\user-role.enum.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Giá trị Enum**:
  - ADMIN = 'ADMIN'
  - WAREHOUSE_MANAGER = 'WAREHOUSE_MANAGER'
  - WAREHOUSE_STAFF = 'WAREHOUSE_STAFF'
  - DRIVER = 'DRIVER'
  - CUSTOMER = 'CUSTOMER'

### Guards (2)

#### JwtAuthGuard (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\auth\jwt-auth.guard.ts](file:///backend\services\iot-service\src\auth\jwt-auth.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: AuthGuard('jwt')

#### RolesGuard (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\auth\roles.guard.ts](file:///backend\services\iot-service\src\auth\roles.guard.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: CanActivate
- **Thuộc tính (Attributes)**:
  - - reflector: Reflector
- **Phương thức (Methods)**:
  - + canActivate(context: ExecutionContext): boolean

### Strategys (1)

#### JwtStrategy (Class)
- **Đường dẫn file**: [backend\services\iot-service\src\auth\jwt.strategy.ts](file:///backend\services\iot-service\src\auth\jwt.strategy.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Kế thừa (extends)**: PassportStrategy(Strategy)
- **Thuộc tính (Attributes)**:
  - - config: ConfigService
- **Phương thức (Methods)**:
  - + validate(payload: any): void

## 10. Microservice: report-service (3 thành phần)

### Services (2)

#### ExcelExportService (Class)
- **Đường dẫn file**: [backend\services\report-service\src\report\excel-export.service.ts](file:///backend\services\report-service\src\report\excel-export.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Phương thức (Methods)**:
  - + generateInventoryExcel(report: any): Promise<Buffer>
  - + generateExpiryExcel(report: any): Promise<Buffer>

#### ReportService (Class)
- **Đường dẫn file**: [backend\services\report-service\src\report\report.service.ts](file:///backend\services\report-service\src\report\report.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - productServiceUrl: string
  - - inventoryServiceUrl: string
  - - config: ConfigService
- **Phương thức (Methods)**:
  - - fetchFromService(serviceUrl: string, path: string, token?: string): Promise<any>
  - + getInventorySummaryReport(token?: string): Promise<any>
  - + getExpiryReport(days: number, token?: string): Promise<any>
  - + getWarehousePerformanceReport(token?: string): Promise<any>

### Controllers (1)

#### ReportController (Class)
- **Đường dẫn file**: [backend\services\report-service\src\report\report.controller.ts](file:///backend\services\report-service\src\report\report.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - reportService: ReportService
  - - excelService: ExcelExportService
- **Phương thức (Methods)**:
  - - extractToken(req: Request): string | undefined
  - + getInventorySummary(req: Request): void
  - + getExpiryAlert(days?: string, req?: Request): void
  - + getPerformance(req: Request): void
  - + exportInventoryExcel(res: Response, req: Request): void
  - + exportExpiryExcel(days: string, res: Response, req: Request): void

## 11. Microservice: ai-service (2 thành phần)

### Services (1)

#### AiService (Class)
- **Đường dẫn file**: [backend\services\ai-service\src\ai\ai.service.ts](file:///backend\services\ai-service\src\ai\ai.service.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnModuleInit, OnModuleDestroy
- **Thuộc tính (Attributes)**:
  - - redisSub: Redis
  - - redisPub: Redis
  - - token: string | null
  - - tokenExpiry: number
- **Phương thức (Methods)**:
  - + onModuleInit(): void
  - + onModuleDestroy(): void
  - - getAuthToken(): Promise<string>
  - + recalculateZoneRisk(zoneId: string, temp: number, humidity: number, durationMinutes: number): Promise<any[]>
  - + getDemandForecast(sku: string): Promise<any>

### Controllers (1)

#### AiController (Class)
- **Đường dẫn file**: [backend\services\ai-service\src\ai\ai.controller.ts](file:///backend\services\ai-service\src\ai\ai.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - aiService: AiService
- **Phương thức (Methods)**:
  - + predictSpoilage(body: any): void
  - + getForecast(sku: string): void

## 12. Microservice: notification-service (2 thành phần)

### Controllers (1)

#### NotificationController (Class)
- **Đường dẫn file**: [backend\services\notification-service\src\notification\notification.controller.ts](file:///backend\services\notification-service\src\notification\notification.controller.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Thuộc tính (Attributes)**:
  - - gateway: NotificationGateway
- **Phương thức (Methods)**:
  - + broadcastEvent(body: { event?: string; type?: string; payload?: any; data?: any }): void
  - + syncOrderStatus(orderId: string, body: any): void

### Classs (1)

#### NotificationGateway (Class)
- **Đường dẫn file**: [backend\services\notification-service\src\notification\notification.gateway.ts](file:///backend\services\notification-service\src\notification\notification.gateway.ts)
- **Trạng thái**: VERIFIED (Mã nguồn thực tế)
- **Hiện thực (implements)**: OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
- **Thuộc tính (Attributes)**:
  - + server: Server *[@WebSocketServer]*
  - - redisSub: Redis
- **Phương thức (Methods)**:
  - + afterInit(server: Server): void
  - + handleConnection(client: Socket): void
  - + handleDisconnect(client: Socket): void

