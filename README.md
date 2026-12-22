# CityMart SFWMS — Hệ thống Quản lý Kho Vận & Giao nhận Thực phẩm Thông minh

<div align="center">

[![NestJS](https://img.shields.io/badge/Backend-NestJS%2010-E0234E?style=for-the-badge&logo=nestjs&logoColor=white)](https://nestjs.com/)
[![React](https://img.shields.io/badge/Frontend-React%2019%20%7C%20Vite-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![React Native](https://img.shields.io/badge/Mobile-Expo%20SDK%2054-000020?style=for-the-badge&logo=expo&logoColor=white)](https://expo.dev/)
[![Capacitor](https://img.shields.io/badge/PDA-Capacitor%208-119EFF?style=for-the-badge&logo=capacitor&logoColor=white)](https://capacitorjs.com/)
[![TypeScript](https://img.shields.io/badge/Language-TypeScript%205-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL%2015-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![RabbitMQ](https://img.shields.io/badge/Broker-RabbitMQ-FF6600?style=for-the-badge&logo=rabbitmq&logoColor=white)](https://www.rabbitmq.com/)
[![MQTT](https://img.shields.io/badge/IoT-Mosquitto%20MQTT-660066?style=for-the-badge&logo=eclipse-mosquitto&logoColor=white)](https://mosquitto.org/)
[![Three.js](https://img.shields.io/badge/3D-Three.js%20Digital%20Twin-black?style=for-the-badge&logo=three.js&logoColor=white)](https://threejs.org/)
[![Docker](https://img.shields.io/badge/DevOps-Docker%20Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)

**Smart Food Warehouse Management System (SFWMS)**  
*Nền tảng số hóa toàn trình chuỗi cung ứng thực phẩm tươi sống, lạnh & đông lạnh: từ Nhập kho QC, Lưu trữ Digital Twin 3D, Giám sát Chuỗi lạnh IoT, Soạn hàng FEFO & Pick-to-Light đến Tối ưu Định tuyến VRP & Đối soát COD.*

🌐 **Production Web Dashboard:** `https://ctmart.click` • 📱 **Staff Portal:** `https://ctmart.click/staff/` • 📖 **[Xem Cẩm nang Khởi chạy (RUN_GUIDE.md)](./RUN_GUIDE.md)**

</div>

---

## 📑 Mục lục
1. [Tóm tắt Khóa luận & Giá trị Cốt lõi (Poster Summary)](#-tóm-tắt-khóa-luận--giá-trị-cốt-lõi-poster-summary)
2. [5 Trụ cột Công nghệ](#-5-trụ-cột-công-nghệ)
3. [Kiến trúc Hệ thống (System Architecture)](#-kiến-trúc-hệ-thống-system-architecture)
4. [Hệ sinh thái Ứng dụng Đa nền tảng](#-hệ-sinh-thái-ứng-dụng-đa-nền-tảng)
5. [Danh mục Microservices & Cổng kết nối](#-danh-mục-microservices--cổng-kết-nối)
6. [Cài đặt & Khởi chạy Local](#-cài-đặt--khởi-chạy-local)
7. [Đóng gói Mobile APK & Triển khai AWS EC2](#-đóng-gói-mobile-apk--triển-khai-aws-ec2)
8. [Cấu trúc Thư mục Monorepo](#-cấu-trúc-thư-mục-monorepo)

---

## 🎯 Tóm tắt Khóa luận & Giá trị Cốt lõi (Poster Summary)

Kho vận thực phẩm tươi sống, mát và đông lạnh đối mặt với 3 điểm nghẽn lớn: **(1) Hạn sử dụng ngắn dễ hư hỏng**, **(2) Đứt gãy chuỗi lạnh khó phát hiện kịp thời**, và **(3) Chi phí giao hàng chặng cuối cao khi tách xe lạnh/xe thường thủ công**.

**CityMart SFWMS** giải quyết bài toán trên bằng quy trình khép kín (Closed-Loop):

| Thách thức thực tế | Giải pháp trong CityMart SFWMS | Hiệu quả nghiệp vụ |
| :--- | :--- | :--- |
| Thất thoát do hết hạn dùng | Quản lý theo Lô (Lot) & chiến lược **FEFO** (*First Expired, First Out*) tự động giữ tồn và chỉ định kệ lấy hàng cận date trước | Giảm lãng phí tồn kho, tránh xuất nhầm lô hết hạn / đang cách ly QC |
| Đứt gãy chuỗi lạnh (0–4°C / -18°C) | Giám sát cảm biến **ESP32 + MQTT** thời gian thực kết hợp bản đồ nhiệt **Digital Twin 3D** & cảnh báo vượt ngưỡng | Phát hiện sự cố nhiệt độ tức thì, tự động khóa lô rủi ro |
| Sai sót khi soạn hàng thủ công | **Pick-to-Light** (LED WS2812B) + **Cân điện tử HX711** + Quét QR xác thực từng lô/kệ trên Staff App | Xác nhận đúng kệ, đúng lô, đúng số lượng theo thời gian thực |
| Điều phối giao hàng chưa tối ưu | Thuật toán **VRP (Clarke-Wright Savings)** tự động phân tách xe lạnh (`COLD`/`FROZEN`) và xe thường (`DRY`), hỗ trợ nhiều route/tài xế | Tối ưu quãng đường, bảo toàn chuỗi lạnh suốt chặng cuối |
| Thiếu minh bạch dòng tiền & hàng hoàn | **POD** (chụp ảnh giao/sự cố), **Đối soát COD** theo chuyến, **Reverse Logistics** (hoàn hàng đúng lô gốc hoặc tiêu hủy/cách ly) | Khép kín dữ liệu từ kho đến tài xế và kế toán |

---

## 🚀 5 Trụ cột Công nghệ

### 1. 🏢 Digital Twin 3D Kho Vận (`Three.js` / `React Three Fiber`)
- Mô phỏng không gian kho 3D theo tỉ lệ thực (Khu Khô `DRY`, Khu Mát `COOL`, Khu Đông `FROZEN`) cho các chi nhánh (`WH-006` Gò Vấp, `WH-001` Quận 12, `WH-002` Thủ Đức...).
- Hiển thị trực quan từng dãy kệ, ô chứa (`slotId`), sức chứa, danh sách lô hàng, mã QR vị trí và lớp phủ cảnh báo nhiệt độ thời gian thực.

### 2. ❄️ Giám sát Chuỗi lạnh IoT (`ESP32` + `Mosquitto MQTT`)
- Thu thập nhiệt độ/độ ẩm liên tục qua MQTT (`:1883`), lưu buffer SQLite (`sfwms_iot.db`) và đẩy cảnh báo qua WebSocket/RabbitMQ khi vượt ngưỡng an toàn.
- Điều khiển đèn LED chỉ dẫn kệ (**Pick-to-Light**) trực tiếp từ thao tác soạn hàng hoặc Dashboard.

### 3. 📦 Quản trị Lô hàng, FEFO & Khép kín Nhập/Xuất/Hoàn
- Định danh lô chuẩn hóa (`LOT-...`), phân biệt rõ **Tồn khả dụng** vs **Đang giữ (`reserved_qty`)** theo trạng thái đơn.
- Hỗ trợ đầy đủ quy trình: Nhập mua NCC, QC đầu vào, Xuất bán E-Commerce (`ECOMM-...`), Xuất điều chuyển/trả NCC/tiêu hủy (`02-VT`), và **Nhập hàng hoàn** (tự động ưu tiên hoàn về đúng lô gốc khi xuất đi).

### 4. 🤖 Trợ lý AI Vận hành & Dự báo Nhu cầu
- Tích hợp Gemini AI Co-Pilot truy vấn trực tiếp dữ liệu tồn kho theo lô, đơn đang giữ hàng, trạng thái đội xe và đề xuất nhập hàng theo dự báo tiêu thụ.

### 5. 🚚 Tối ưu Định tuyến VRP & Quản lý Chuyến Tài xế
- Phân tuyến tự động theo tải trọng, thể tích, điều kiện bảo quản lạnh và khu vực giao hàng.
- App Tài xế hỗ trợ tách riêng nhiều `routeId` thành **Chuyến đang giao** & **Chuyến chờ giao**, quét QR xếp hàng lên xe, báo sự cố kèm ảnh, gỡ hàng khi đơn bị hủy/thu hồi và đối soát COD.

---

## 🏛️ Kiến trúc Hệ thống (System Architecture)

Hệ thống xây dựng theo kiến trúc **Monorepo Workspaces** + **Event-Driven Microservices**:

```mermaid
flowchart TB
    subgraph Clients["LỚP ỨNG DỤNG GIAO DIỆN (CLIENTS)"]
        DASH["Web Dashboard Quản trị<br/>React 19 + Vite + Three.js (:5173)"]
        STAFF_A["Staff App (PDA / Kho)<br/>React + Capacitor 8 (:5174 / APK)"]
        DRIVER_A["Driver App (Tài xế)<br/>React Native + Expo 54 (:8081 / APK)"]
    end

    subgraph Gateway["NGINX REVERSE PROXY & WEBSOCKET"]
        NGINX["Nginx SSL (ctmart.click)<br/>REST API Proxy & Socket.IO"]
    end

    subgraph Services["MICROSERVICES (NESTJS + TYPESCRIPT)"]
        USER_S["user-service (:3012)<br/>Auth JWT, RBAC, Kho & Đội xe"]
        PROD_S["product-service (:3010)<br/>Danh mục, Sản phẩm & Voucher"]
        INV_S["inventory-service (:3011)<br/>Lô hàng, FEFO & Giữ tồn"]
        WH_S["warehouse-service (:3005)<br/>Mặt bằng Kho 3D, Khu & Ô kệ"]
        ORD_S["order-service (:3004)<br/>OMS, COD & AI Co-Pilot"]
        INB_S["inbound-service (:3006)<br/>Nhập kho, QC & Hàng hoàn"]
        OUTB_S["outbound-service (:3007)<br/>Xuất kho, Soạn & Đóng gói"]
        TRANS_S["transport-service (:3013)<br/>VRP Engine & Phân tuyến"]
        REP_S["report-service (:3008)<br/>KPI & Thống kê Vận hành"]
        IOT_S["iot-service (:3002)<br/>MQTT Telemetry & Pick-to-Light"]
    end

    subgraph Infra["HẠ TẦNG DỮ LIỆU & EVENT BUS (DOCKER)"]
        PG[("PostgreSQL 15 (:5432)<br/>Database độc lập theo Service")]
        REDIS[("Redis 7 (:6379)")]
        RABBIT["RabbitMQ (:5672 / :15672)"]
        MQTT["Mosquitto MQTT (:1883)"]
        MINIO[("MinIO S3 (:9000/:9001)")]
        SQLITE[("SQLite (sfwms_iot.db)")]
    end

    Clients --> NGINX --> Services
    Services <--> RABBIT
    Services <--> PG
    Services <--> REDIS
    ORD_S <--> MINIO
    IOT_S <--> MQTT
    IOT_S <--> SQLITE
```

---

## 📱 Hệ sinh thái Ứng dụng Đa nền tảng

| Ứng dụng | Nền tảng | Cổng Dev / Build | Đối tượng sử dụng |
| :--- | :--- | :---: | :--- |
| **Web Dashboard** | React 19, Vite, Three.js | `:5173` | **Quản lý kho, Điều phối viên, Admin, Kinh doanh**: Giám sát 3D, duyệt nhập/xuất, phân tuyến VRP, in phiếu `02-VT`, đối soát COD, báo cáo. |
| **Staff App** | React, Vite, Capacitor 8 | `:5174` / `CT-Mart-Staff.apk` | **Nhân viên kho**: Tiếp nhận & QC nhập kho, xếp kệ, soạn hàng FEFO + Pick-to-Light, đóng gói & xử lý hàng hoàn. |
| **Driver App** | React Native, Expo SDK 54 | `:8081` / `CT-Mart-Driver.apk` | **Tài xế giao nhận**: Quét QR xếp hàng lên xe, dẫn đường theo tuyến VRP, chụp ảnh POD/sự cố, nộp & đối soát COD. |
| **Customer App** | React Native, Expo | Workspace `customer-app` | **Khách hàng**: Đặt hàng thực phẩm tươi sống/lạnh và theo dõi trạng thái giao hàng. |

---

## 🔌 Danh mục Microservices & Cổng kết nối

| Service | Thư mục | Cổng | Database (`PostgreSQL`) | Chức năng chính |
| :--- | :--- | :---: | :--- | :--- |
| `sfwms-user` | `backend/services/user-service` | `3012` | `sfwms_auth` | Xác thực JWT, phân quyền RBAC, quản lý nhân sự & tài xế |
| `sfwms-product` | `backend/services/product-service` | `3010` | `sfwms_product` | Sản phẩm, danh mục, giá bán, voucher |
| `sfwms-inventory` | `backend/services/inventory-service` | `3011` | `sfwms_inventory` | Lô hàng, FEFO, giữ/nhả/ghi tồn (`stock_reservations`, `lots`) |
| `sfwms-warehouse` | `backend/services/warehouse-service` | `3005` | `sfwms_warehouse` | Kho, khu vực (`zones`), dãy kệ (`shelves`), ô chứa (`storage_slots`) |
| `sfwms-order` | `backend/services/order-service` | `3004` | `sfwms_order` | Đơn E-Commerce, đối soát COD, WebSocket Gateway, AI Co-Pilot |
| `sfwms-inbound` | `backend/services/inbound-service` | `3006` | `sfwms_inbound` | Phiếu nhập kho, kiểm định QC, nhập hàng hoàn |
| `sfwms-outbound` | `backend/services/outbound-service` | `3007` | `sfwms_outbound` | Phiếu xuất kho, soạn hàng, đóng gói, bàn giao tài xế |
| `sfwms-report` | `backend/services/report-service` | `3008` | `sfwms_report` | Thống kê doanh thu, tỷ lệ giao thành công, hiệu suất kho |
| `sfwms-transport` | `backend/services/transport-service` | `3013` | `sfwms_transport` | Thuật toán định tuyến VRP & phân bổ chuyến xe |
| `sfwms-iot` | `backend/services/iot-service` | `3002` | SQLite (`sfwms_iot.db`) | Kết nối ESP32 qua MQTT, giám sát nhiệt/ẩm & Pick-to-Light |

---

## 💻 Cài đặt & Khởi chạy Local

### 1. Yêu cầu môi trường
- **Node.js** `>= 20 LTS` & `npm`
- **Docker** & **Docker Compose** (PostgreSQL 15, Redis 7, RabbitMQ, Mosquitto, MinIO, InfluxDB)
- *(Tùy chọn build mobile)* **Android Studio / Android SDK** & **JDK 17**

### 2. Khởi chạy hạ tầng & cài đặt phụ thuộc
```bash
# Cài đặt toàn bộ dependencies cho monorepo
npm install

# Khởi chạy PostgreSQL, Redis, RabbitMQ, MQTT, MinIO qua Docker
npm run infra:up
```

### 3. Khởi chạy Backend & Frontend
```bash
# Build & chạy nhanh toàn bộ 9 backend services (hoặc dùng backend:all ở chế độ dev)
npm run backend:build
npm run backend:fast

# Khởi chạy Web Dashboard (:5173)
npm run dashboard:start

# Khởi chạy Staff App (:5174)
npm run staff-web:start

# Khởi chạy Driver App (Expo :8081)
npm run driver:start
```

---

## 📦 Đóng gói Mobile APK & Triển khai AWS EC2

### 1. Build APK (Staff App & Driver App)
```bash
# Đóng gói cả 2 file APK vào thư mục build-apks/ và tự động cài qua ADB nếu có điện thoại kết nối
node scripts/build-mobile-apps.js
```
Sản phẩm đầu ra:
- `build-apks/CT-Mart-Staff.apk`
- `build-apks/CT-Mart-Driver.apk`

### 2. Cập nhật & Vận hành trên AWS EC2 (`ctmart.click`)
```bash
cd ~/SmartWarehouse

# Kéo code mới nhất, build frontend/backend, reload Nginx & PM2
bash scripts/ec2-update.sh

# Đồng bộ cấu trúc kệ (sfwms_warehouse) & nhân sự Kho Gò Vấp (sfwms_auth.users) từ bản chụp local
bash scripts/ec2-sync-govap.sh

# (Tùy chọn) Dọn toàn bộ đơn hàng phát sinh trước ngày hôm nay trên DB deploy
bash scripts/ec2-clean-old-orders.sh
```

---

## 📁 Cấu trúc Thư mục Monorepo

```text
SmartWarehouse/
├── backend/
│   └── services/                # 12 thư mục NestJS microservices (user, product, inventory, warehouse, order, inbound, outbound, report, transport, iot, ai, notification)
├── frontend/
│   ├── web-dashboard/           # Cổng Quản trị Web (React 19 + Vite + Three.js 3D)
│   ├── staff-app/               # Ứng dụng Nhân viên Kho (Capacitor + Android)
│   ├── driver-app/              # Ứng dụng Tài xế Giao nhận (React Native + Expo 54)
│   ├── customer-app/            # Ứng dụng Khách hàng (Expo)
│   └── shared-inbound/          # Component dùng chung cho quy trình Nhập kho & Hàng hoàn
├── hardware/                    # Firmware ESP32 (Cảm biến lạnh & Pick-to-Light)
├── simulators/                  # Trình mô phỏng dữ liệu cảm biến IoT
├── scripts/                     # Script seed DB, build APK, đồng bộ EC2 & chuẩn hóa dữ liệu
├── ecosystem.config.js          # Cấu hình PM2 cho toàn bộ microservices trên EC2
├── nginx.ec2.conf               # Cấu hình Reverse Proxy & Rate Limit trên EC2
├── docker-compose.yml           # Hạ tầng Docker môi trường Local
└── docker-compose.ec2.yml       # Hạ tầng Docker môi trường EC2
```

---

<div align="center">

**CityMart SFWMS** — *Khóa luận Tốt nghiệp • Hệ thống Tối ưu Xử lý Đơn hàng và Điều phối Giao hàng cho Siêu thị*

</div>
