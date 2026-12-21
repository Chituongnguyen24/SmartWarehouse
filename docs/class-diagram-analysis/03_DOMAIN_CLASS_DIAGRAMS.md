# 03. THIẾT KẾ CÁC SƠ ĐỒ LỚP THEO MIỀN NGHIỆP VỤ (DOMAIN CLASS DIAGRAMS)

> **Bối cảnh**: Hệ thống SmartWarehouse được xây dựng trên kiến trúc Microservices Monorepo. Thay vì gộp toàn bộ 179+ thành phần vào một sơ đồ khổng lồ gây quá tải và vi phạm nguyên tắc thiết kế UML, hệ thống được phân chia thành **8 Domain Class Diagrams** tương ứng với các phân hệ nghiệp vụ độc lập, gắn kết cao (High Cohesion) và ghép nối lỏng (Loose Coupling).

---

## Domain 1: Sơ đồ Lớp Phân hệ Quản trị Người dùng & Phân quyền (User & RBAC Domain)

- **Microservice sở hữu**: user-service
- **Mục đích**: Mô hình hóa thực thể Người dùng (User), Địa chỉ giao hàng (Address), Nhật ký kiểm toán (AuditLog), Xác thực OTP và cơ chế phân quyền RBAC đa cấp độ trong chuỗi cung ứng thực phẩm.
- **Phạm vi Class & Thành phần**:
  - Entities: User, Address, AuditLog, OtpVerification, SystemSetting
  - Controllers: UserController, AuthController, AuditLogController, SystemSettingsController
  - Services: UserService, AuthService, AuditLogService, SystemSettingsService
  - Security: JwtStrategy, JwtAuthGuard, RolesGuard
  - Enums: UserRole, AuditSeverity, OtpActionType
  - DTOs/Interfaces: CreateStaffDto, UpdateStaffDto
- **Các quan hệ chính**:
  - User 1 --* 0..* Address (Composition: Một người dùng sở hữu nhiều địa chỉ nhận hàng)
  - User --> UserRole (Association: Người dùng mang một vai trò trong hệ thống)
  - AuditLog --> User (Association: Nhật ký ghi nhận actorId là User)
  - AuditLog --> AuditSeverity (Association: Mức độ nghiêm trọng của hành động)
  - UserController ..> UserService (Dependency)
  - AuthController ..> AuthService (Dependency)
  - AuthService ..> UserService (Dependency)
  - UserService ..> User (Dependency Injection Repository)
- **Lý do phân nhóm**: Đảm bảo an toàn thông tin, bảo mật truy cập và truy vết toàn diện mọi thao tác nghiệp vụ trong kho.
- **Thành phần không đưa vào & Lý do**: Các boilerplate module (AppModule, AuthModule, UserModule) và các DTO chuyển đổi trung gian không ảnh hưởng mô hình dữ liệu.

---

## Domain 2: Sơ đồ Lớp Phân hệ Danh mục Sản phẩm & Khuyến mãi (Product & Catalog Domain)

- **Microservice sở hữu**: product-service
- **Mục đích**: Mô hình hóa thông tin sản phẩm thực phẩm, điều kiện bảo quản nhiệt độ/độ ẩm, danh mục hàng hóa và chính sách mã giảm giá (Voucher).
- **Phạm vi Class & Thành phần**:
  - Entities: Product, Category, Voucher
  - Controllers: ProductController, CategoryController, VoucherController
  - Services: ProductService, CategoryService, VoucherService
  - Enums: StorageType, DiscountType, ApplicableScope
  - Interfaces: CartItemCheck
- **Các quan hệ chính**:
  - Product --> Category (Association: Sản phẩm thuộc về danh mục thông qua slug/category)
  - Product --> StorageType (Association: Sản phẩm xác định loại bảo quản COLD, FROZEN, DRY)
  - Voucher --> DiscountType (Association: Loại giảm giá cố định, phần trăm, freeship)
  - Voucher --> ApplicableScope (Association: Phạm vi áp dụng toàn sàn, danh mục, sản phẩm)
  - ProductController ..> ProductService (Dependency)
  - CategoryController ..> CategoryService (Dependency)
  - VoucherController ..> VoucherService (Dependency)
- **Lý do phân nhóm**: Quản lý thông tin đặc thù của thực phẩm (dải nhiệt độ bảo quản, đơn vị tính, flash sale) phục vụ hiển thị trên Web/App và phân luồng kho.
- **Thành phần không đưa vào & Lý do**: Seed data scripts và mock catalog generator.

---

## Domain 3: Sơ đồ Lớp Phân hệ Cấu trúc Mặt bằng & Không gian Kho 3D (Warehouse Topology Domain)

- **Microservice sở hữu**: warehouse-service
- **Mục đích**: Mô hình hóa cấu trúc phân cấp không gian vật lý của kho hàng (Kho -> Khu vực nhiệt độ -> Kệ hàng -> Ô chứa) tương ứng với Digital Twin 3D.
- **Phạm vi Class & Thành phần**:
  - Entities: Warehouse, Zone, Shelf, StorageSlot
  - Controllers: WarehouseController, ShelfController, StorageSlotController
  - Services: WarehouseService, ShelfService, StorageSlotService
- **Các quan hệ chính**:
  - Warehouse 1 --* 0..* Zone (Composition: Kho hàng chứa nhiều khu vực nhiệt độ)
  - Zone 1 --* 0..* Shelf (Composition: Khu vực chứa các dãy kệ)
  - Shelf 1 --* 0..* StorageSlot (Composition: Kệ hàng chia thành nhiều ô/slot)
  - StorageSlot 0..1 --> 0..1 Lot (Association: Ô chứa hàng liên kết với Lô hàng đang lưu trữ)
  - WarehouseController ..> WarehouseService (Dependency)
  - ShelfController ..> ShelfService (Dependency)
  - StorageSlotController ..> StorageSlotService (Dependency)
- **Lý do phân nhóm**: Đóng vai trò nền tảng mô hình hóa không gian 3 chiều (Digital Twin) phục vụ thuật toán chỉ dẫn đường đi và cất/nhặt hàng.
- **Thành phần không đưa vào & Lý do**: ZoneController (do là empty class controller được khai báo trong ZoneModule).

---

## Domain 4: Sơ đồ Lớp Phân hệ Quản trị Tồn kho & Lô hàng FEFO (Inventory & Lots Domain)

- **Microservice sở hữu**: inventory-service
- **Mục đích**: Mô hình hóa quản lý tồn kho theo lô (Lot / Batch), tính toán điểm rủi ro hạn dùng (Risk Score), chiến lược FEFO, lịch sử biến động kho và thông tin Nhà cung cấp.
- **Phạm vi Class & Thành phần**:
  - Entities: Lot, StockMovement, Supplier, InventoryOutboxEvent
  - Controllers: InventoryController, SupplierController
  - Services: InventoryService, SupplierService, OutboxService
  - Enums: LotStatus, MovementType, SupplierStatus, SupplierCategory, StorageType, OutboxStatus
- **Các quan hệ chính**:
  - Lot 1 --* 0..* StockMovement (Association: Mỗi lô hàng có lịch sử xuất/nhập/điều chỉnh)
  - Lot --> Supplier (Association: Lô hàng gắn với nhà cung cấp cung ứng)
  - Lot --> LotStatus (Association: Trạng thái NORMAL, AT_RISK, EXPIRED)
  - StockMovement --> MovementType (Association: Biến động loại IN hoặc OUT)
  - Supplier --> SupplierStatus (Association: Trạng thái ACTIVE, INACTIVE)
  - InventoryController ..> InventoryService (Dependency)
  - SupplierController ..> SupplierService (Dependency)
  - InventoryService ..> Lot (Dependency Injection Repository)
- **Lý do phân nhóm**: Là trái tim nghiệp vụ của hệ thống kho thực phẩm, đảm bảo kiểm soát chất lượng và giảm hao hụt hàng cận date.
- **Thành phần không đưa vào & Lý do**: Các scripts migration cũ và test ad-hoc.

---

## Domain 5: Sơ đồ Lớp Phân hệ Nhập kho & Kiểm định Chất lượng QC (Inbound Logistics Domain)

- **Microservice sở hữu**: inbound-service
- **Mục đích**: Mô hình hóa toàn bộ quy trình nhập hàng từ nhà cung cấp: tiếp nhận phiếu nhập, đo nhiệt độ thùng xe, kiểm định ngoại quan QC, và gợi ý xếp hàng vào kệ (Putaway).
- **Phạm vi Class & Thành phần**:
  - Entities: InboundOrder, InboundOrderItem, QualityCheck
  - Controllers: InboundOrderController, QualityCheckController
  - Services: InboundOrderService, QualityCheckService, SeasonalDemandService
  - Interfaces: MarketEvent, SeasonalTimelineItem, ExternalMarketInsightResponse
- **Các quan hệ chính**:
  - InboundOrder 1 --* 1..* InboundOrderItem (Composition: Phiếu nhập gồm nhiều dòng sản phẩm chi tiết)
  - QualityCheck 0..* --> 1 InboundOrder (Association: Bản ghi kiểm tra chất lượng tham chiếu phiếu nhập)
  - InboundOrderController ..> InboundOrderService (Dependency)
  - QualityCheckController ..> QualityCheckService (Dependency)
  - InboundOrderService ..> InboundOrder (Repository)
- **Lý do phân nhóm**: Đảm bảo mọi lô thực phẩm nhập vào đều đạt tiêu chuẩn an toàn nhiệt độ và quy cách đóng gói trước khi đưa lên kệ.
- **Thành phần không đưa vào & Lý do**: External mock API clients.

---

## Domain 6: Sơ đồ Lớp Phân hệ Quản lý Đơn hàng & Dịch vụ Khách hàng (Order Management & OMS Domain)

- **Microservice sở hữu**: order-service
- **Mục đích**: Mô hình hóa quy trình vòng đời đơn hàng thương mại điện tử, phiên hỗ trợ chat trực tuyến với AI RAG, và đối soát tiền thu hộ COD của tài xế.
- **Phạm vi Class & Thành phần**:
  - Entities: Order, OrderItem, ChatSession, ChatMessage, CodSettlement, OrderOutboxEvent
  - Controllers: OrderController, ChatController, CodSettlementController
  - Services: OrderService, ChatService, AiRagService, CodSettlementService, ColdChainMonitorService, VrpDispatchService
  - Enums: OrderStatus, CircuitState
  - DTOs: CreateOrderDto, CreateOrderItemDto
  - Interfaces: ColdChainTelemetry, ColdChainAlert, VrpBatchRoute, VrpStop
- **Các quan hệ chính**:
  - Order 1 --* 1..* OrderItem (Composition: Đơn hàng gồm các mục hàng được đặt)
  - Order --> OrderStatus (Association: Trạng thái 7 bước PENDING -> PROCESSING -> PICKING -> ... -> COMPLETED)
  - ChatSession 1 --* 0..* ChatMessage (Composition: Phiên chat gồm chuỗi tin nhắn)
  - CodSettlement --> Order (Association: Bảng đối soát tổng hợp các đơn COD)
  - OrderController ..> OrderService (Dependency)
  - ChatController ..> ChatService (Dependency)
  - ChatService ..> AiRagService (Dependency)
- **Lý do phân nhóm**: Kết nối khách hàng mua sắm với kho vận, theo dõi hành trình đơn hàng và tiền COD minh bạch.
- **Thành phần không đưa vào & Lý do**: Redis lock test helpers.

---

## Domain 7: Sơ đồ Lớp Phân hệ Xuất kho & Soạn hàng Theo Đợt (Outbound & Wave Picking Domain)

- **Microservice sở hữu**: outbound-service
- **Mục đích**: Mô hình hóa việc tạo lệnh xuất kho từ đơn hàng đã duyệt, phân bổ theo đợt lấy hàng (Wave Picking), đóng gói kiểm tra niêm phong và phối hợp Saga.
- **Phạm vi Class & Thành phần**:
  - Entities: OutboundOrder, OutboundOrderItem, WavePicking, OutboxEvent
  - Controllers: OutboundOrderController
  - Services: OutboundOrderService, OutboundSagaCoordinatorService, WavePickingService, OutboxService
  - DTOs/Interfaces: CreateOutboundOrderDto, SagaExecutionResult
- **Các quan hệ chính**:
  - OutboundOrder 1 --* 1..* OutboundOrderItem (Composition: Lệnh xuất kho gồm nhiều sản phẩm)
  - WavePicking 0..1 --> 1..* OutboundOrder (Aggregation: Đợt gom hàng nhóm nhiều đơn cùng khu vực kệ)
  - OutboundOrderController ..> OutboundOrderService (Dependency)
  - OutboundOrderService ..> OutboundSagaCoordinatorService (Dependency)
  - OutboundOrderService ..> WavePickingService (Dependency)
- **Lý do phân nhóm**: Tối ưu hóa năng suất nhân viên kho, giảm thiểu thời gian di chuyển giữa các kệ hàng bằng thuật toán gom đợt.
- **Thành phần không đưa vào & Lý do**: Local test seeds.

---

## Domain 8: Sơ đồ Lớp Phân hệ IoT Chuỗi lạnh, Phần cứng Pick-to-Light & Điều phối Vận chuyển VRP (IoT & Logistics Engine Domain)

- **Microservice sở hữu**: iot-service, transport-service, report-service, ai-service, notification-service
- **Mục đích**: Mô hình hóa việc thu thập cảm biến nhiệt độ kho lạnh qua MQTT, điều khiển tín hiệu LED/Còi trên kệ Pick-to-Light, tối ưu hóa định tuyến xe tải VRP, xuất báo cáo KPI và cảnh báo sớm AI.
- **Phạm vi Class & Thành phần**:
  - Entities: SensorReading
  - Controllers: SensorController, ClimateController, ShelfController, TransportController, ReportController, AiController, NotificationController
  - Services: SensorService, ClimateService, ShelfService, MqttGatewayService, TransportService, ReportService, ExcelExportService, AiService, NotificationGateway
  - DTOs: SimulateClimateDto, SilenceAlarmDto, LocateShelfDto, ChirpShelfDto, StopShelfDto, CompleteShelfDto
  - Interfaces: Stop, VrpStop, HardwareEventLog, PendingCommand
- **Các quan hệ chính**:
  - ClimateService ..> MqttGatewayService (Dependency: Xuất bản lệnh còi/đèn qua MQTT)
  - ShelfService ..> MqttGatewayService (Dependency: Điều khiển đèn LED WS2812B kệ hàng)
  - SensorService ..> SensorReading (Dependency: Lưu trữ chuỗi thời gian telemetry)
  - TransportService ..> Stop (Dependency: Giải bài toán định tuyến VRP Heuristic)
  - ReportService ..> ExcelExportService (Dependency: Xuất file báo cáo thống kê)
  - SensorController ..> SensorService (Dependency)
  - ClimateController ..> ClimateService (Dependency)
  - ShelfController ..> ShelfService (Dependency)
  - TransportController ..> TransportService (Dependency)
- **Lý do phân nhóm**: Đại diện cho phần công nghệ cao (Deep-tech) của đồ án: kết nối IoT thời gian thực, thuật toán VRP, Digital Twin và trí tuệ nhân tạo.
- **Thành phần không đưa vào & Lý do**: Wokwi simulator mock scripts.

---

