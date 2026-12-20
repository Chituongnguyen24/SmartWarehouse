# Demo giữ tồn FEFO và gom đợt soạn hàng

## Giữ đúng lô và hoàn đúng số lượng

Mở hai tab **Tồn kho** và **Xuất kho** với cùng kho. Tại WH-006, dữ liệu ngày 20/12/2026 có SKU `MILK-YOGURT-01` ở hai ô `WH-006_CL-A-01` và `WH-006_CL-A-02`. Lô thứ nhất có HSD 26/12/2026, lô thứ hai có HSD 12/01/2027. Ví dụ dưới đây giả định cả hai lô vẫn đủ điều kiện, không có phiếu khác thay đổi tồn.

| Thao tác trên phiếu chờ duyệt | Ô 01 khả dụng / giữ | Ô 02 khả dụng / giữ |
|---|---:|---:|
| Trước khi tạo phiếu | 4 / 0 | 100 / 0 |
| Yêu cầu 6 | 0 / 4 | 98 / 2 |
| Sửa tổng SKU về 3 | 1 / 3 | 100 / 0 |
| Hủy phiếu | 4 / 0 | 100 / 0 |

Mở chi tiết phiếu để xem từng dòng phân bổ, sau đó tải lại danh sách lô để đối chiếu. Nếu một lô đã cận hạn hoặc có cảnh báo, chọn SKU khác có hai lô hợp lệ. Không cần thay ngày hết hạn hay xóa dữ liệu.

Inventory chỉ chọn lô NORMAL, còn hạn trên `FEFO_BUFFER_DAYS` ngày (mặc định 2, tính theo ngày tại Việt Nam). Cảnh báo nhiệt độ đang hoạt động trong Redis loại cả khu của kho liên quan. Bản tin không có mã kho áp dụng cho mọi kho. Khi cảm biến báo bình thường, khu được xét lại. Cờ AT_RISK trên chính lô vẫn loại lô đó.

Mỗi lần sửa, Inventory khóa các lô cũ và mới theo thứ tự ID, trả phân bổ cũ vào số khả dụng rồi phân bổ lại theo HSD trong cùng giao dịch. Thiếu một dòng thì toàn bộ thay đổi bị hoàn tác. Khi xuất, số đang giữ giảm và phát sinh bút toán OUT. Khi hủy trước soạn, số đang giữ chuyển lại sang khả dụng. Đơn bán đã lấy hàng cần nhân viên xác nhận trả kệ.

Các dịch vụ có cơ sở dữ liệu riêng. Giao dịch PostgreSQL bao trùm các lô trong Inventory. Order và Outbound lưu yêu cầu để tiếp tục nếu mất phản hồi, dùng mã phiên bản để tránh trừ hoặc hoàn hai lần. Trong thời gian mất kết nối, trạng thái giữa các màn hình có thể chênh lệch. Đơn đã trả tiền, có voucher, nhập CSV hoặc điều chuyển liên kho không hỗ trợ sửa số lượng từ phiếu bán liên kết.

## Gom đợt trên màn hình Xuất kho

Mở **Đợt soạn tự động**. Chọn một kho và một khu nhiệt. Đơn nhiều khu xuất hiện trong nhiều đợt, mỗi dòng hàng chỉ thuộc một đợt. Phiếu cũ chưa giữ hàng hiển thị vị trí dự kiến. Khi duyệt, hệ thống giữ lại theo tồn hiện tại rồi tính lại tuyến. Duyệt áp dụng cho toàn bộ phiếu. Bấm **Lấy đủ** theo từng dòng sau khi nhặt đúng ô và đúng lô. Phiếu lấy đủ mọi khu chuyển sang đóng gói.

Đợt là danh sách động theo các phiếu đang chờ và đang soạn. Để so sánh trước và sau, giữ nguyên bộ lọc và quan sát trước khi hoàn tất phiếu.

- **Soạn riêng** tính một lượt đi từ bàn đóng gói rồi về bàn cho từng đơn trong từng khu. Mỗi kệ tính một lần trong lượt đó.
- **Gom đợt** tính một lượt chung cho tất cả dòng ở cùng kho và cùng khu. Mỗi kệ chỉ ghé một lần, kể cả khi có nhiều ô hoặc nhiều đơn.
- Cả hai phương án chọn kệ gần nhất chưa ghé theo khoảng cách Manhattan, bằng tổng độ lệch trên hai trục. Tọa độ ước tính theo bố trí hai dãy trong mô hình 3D. Nếu thiếu tọa độ, màn hình chỉ so sánh lượt ghé. Đây là cách tìm tuyến nhanh, không bảo đảm quãng đường ngắn nhất.

Ví dụ hai phiếu cùng cần kệ C1, trong đó một phiếu còn cần C2. Soạn riêng cần 3 lượt ghé, gom chung cần 2, giảm khoảng 33%. Số liệu hiển thị được tính từ phiếu thực tế.
