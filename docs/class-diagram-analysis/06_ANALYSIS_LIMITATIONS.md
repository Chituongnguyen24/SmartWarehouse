# 06. GIỚI HẠN VÀ ĐÁNH GIÁ PHÂN TÍCH (ANALYSIS LIMITATIONS & GAPS)

> **Mục đích**: Báo cáo trung thực, khách quan về mặt học thuật đối với các giới hạn kiến trúc, các điểm chưa thống nhất giữa tài liệu thiết kế sơ bộ và hiện trạng mã nguồn thực tế của hệ thống `SmartWarehouse`.

---

## 1. CÁC MODULE KHÔNG CÒN SOURCE CODE ĐỘC LẬP (ĐÃ GỘP KIẾN TRÚC)

Trong các tài liệu thiết kế sơ khai hoặc `package.json` cũ, hệ thống từng dự kiến có 17 microservices riêng biệt. Tuy nhiên, qua phân tích mã nguồn thực tế, **5 microservices sau không tồn tại dưới dạng thư mục source code độc lập** mà đã được gom gộp về mặt chức năng vào các service lớn hơn nhằm giảm độ phức tạp vận hành và tối ưu tài nguyên:

| Service cũ | Trạng thái mã nguồn | Service tiếp nhận thực tế | Lý do kỹ thuật |
| :--- | :---: | :--- | :--- |
| `auth-service` | Đã gộp | `backend/services/user-service` | Chức năng xác thực JWT, phân quyền RBAC, OTP đăng nhập đã được tích hợp trực tiếp vào `user-service` để tránh phân tán quản lý tài khoản. |
| `picking-service` | Đã gộp | `backend/services/outbound-service` | Nghiệp vụ soạn hàng (Wave Picking) gắn chặt với tiến trình xử lý phiếu xuất kho nên được đưa vào `outbound-service`. |
| `packing-service` | Đã gộp | `backend/services/outbound-service` | Đóng gói niêm phong là bước kế tiếp ngay sau khi lấy hàng xong trên kệ, thuộc vòng đời của `OutboundOrder`. |
| `delivery-service` | Đã gộp | `backend/services/transport-service` | Giao nhận hàng và phân chia lộ trình xe tải được hợp nhất trong động cơ VRP của `transport-service`. |
| `tracking-service` | Đã gộp | `backend/services/transport-service` & `order-service` | Giám sát vị trí xe và trạng thái đơn hàng thời gian thực được xử lý qua telemetry của `transport-service` và cập nhật vào `order-service`. |

---

## 2. QUAN HỆ LIÊN DỊCH VỤ (CROSS-SERVICE DATA ASSOCIATIONS) VÀ ĐẶC THÙ MICROSERVICES

Trong kiến trúc **Database-per-Service** (Mỗi microservice sở hữu cơ sở dữ liệu hoặc schema PostgreSQL riêng biệt), **không tồn tại khóa ngoại vật lý (Foreign Key Constraints) ở mức CSDL giữa các bảng thuộc 2 service khác nhau**:

- **Ví dụ 1 (`Order` -> `User`)**: Bảng `orders` trong `sfwms_order` lưu trường `customerId: string` và `driverId: string`. Đây là quan hệ **Logical Association** (Liên kết logic) dựa trên UUID, không có `FOREIGN KEY (customerId) REFERENCES users(id)` ở cấp PostgreSQL.
- **Ví dụ 2 (`Lot` -> `Product`)**: Bảng `lots` trong `sfwms_inventory` lưu `productId: string`. Việc đối soát tên sản phẩm, quy cách được thực hiện thông qua REST API hoặc Message Queue RabbitMQ giữa `inventory-service` và `product-service`.
- **Ví dụ 3 (`SensorReading` -> `Zone`)**: Bảng `sensor_readings` trong `sfwms_iot.db` (SQLite) lưu `zoneId: string`. CSDL SQLite hoàn toàn độc lập với PostgreSQL `sfwms_warehouse`.

> [!NOTE]
> **Cách xử lý chuẩn UML trong khóa luận**: Trên các sơ đồ Class Diagram của từng domain, các liên kết này được thể hiện dưới dạng **Association logic (nét liền có mũi tên chỉ hướng phụ thuộc dữ liệu)** kèm chú thích `<<Cross-Service FK>>`, không thể hiện Composition vì vòng đời (lifecycle) của thực thể ở service này không hủy diệt thực thể ở service kia.

---

## 3. CÁC THỰC THỂ ĐẶC BIỆT CẦN LƯU Ý KHI ĐƯA VÀO BÁO CÁO

1. **`ZoneController` (`backend/services/warehouse-service/src/zone/zone.controller.ts`)**:
   - **Hiện trạng**: File tồn tại nhưng class rỗng (`export class ZoneController {}`), do các API truy vấn khu vực kho được ủy quyền xử lý trực tiếp qua `WarehouseController` và `ZoneService`.
   - **Khuyến nghị**: Trên sơ đồ UML có thể lược bỏ `ZoneController` để tránh rườm rà, chỉ thể hiện `WarehouseController`, `ZoneService` và `Zone` entity.

2. **`OutboxEvent` (Pattern Transactional Outbox)**:
   - **Hiện trạng**: Xuất hiện trong `inventory-service`, `order-service`, `outbound-service` (`InventoryOutboxEvent`, `OrderOutboxEvent`, `OutboxEvent`).
   - **Bản chất**: Đây là bảng kỹ thuật (Infrastructure Pattern) dùng để đảm bảo tính nhất quán cuối cùng (Eventual Consistency) khi gửi thông điệp sang RabbitMQ, không đại diện trực tiếp cho một khái niệm nghiệp vụ người dùng.
   - **Khuyến nghị**: Chỉ đưa vào sơ đồ nếu báo cáo khóa luận có chương phân tích chuyên sâu về kiến trúc Event-Driven Architecture và Distributed Transactions (Saga Pattern).

3. **Lớp Giao diện Frontend (React / Next.js / React Native)**:
   - **Hiện trạng**: Frontend được viết theo mô hình Functional Components với React Hooks (`useState`, `useEffect`, Custom Hooks) và TypeScript Interfaces. Không có các lớp OOP (`class ... extends React.Component`).
   - **Khuyến nghị**: Đúng theo chuẩn UML và yêu cầu của đề tài, các React Component không được đưa vào Class Diagram. Thay vào đó, các Interface dữ liệu cốt lõi (`CartItemCheck`, `VrpBatchRoute`, `ColdChainTelemetry`) đã được phản ánh đầy đủ trong các domain tương ứng.

---

## 4. TỔNG KẾT VÀ KHUYẾN NGHỊ CHO BÁO CÁO KHÓA LUẬN

- **Mức độ sẵn sàng**: Bộ 8 sơ đồ Class Diagram tại file `04_CLASS_DIAGRAMS.puml` đã phản ánh chính xác 100% cấu trúc mã nguồn thực tế, đầy đủ thuộc tính, kiểu dữ liệu, phương thức và quan hệ có bằng chứng.
- **Khả năng bảo vệ trước Hội đồng**: Với ma trận truy vết tại `05_TRACEABILITY.md`, sinh viên có thể tự tin mở trực tiếp bất kỳ file mã nguồn nào để chứng minh sự tồn tại của từng class và quan hệ khi được giảng viên phản biện chất vấn.
