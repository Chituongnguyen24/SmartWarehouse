# Nhập kho trên Web Dashboard và Staff App

## Từ chứng từ đến tồn bán được

1. **Lập yêu cầu trên Web Dashboard.** Chọn hình thức nhập, kho nhận và bên giao. Với đơn mua, chọn nhà cung cấp đang hoạt động rồi nhập người giao, số và ngày hóa đơn, ngày dự kiến nhận, số lượng cùng đơn giá trên chứng từ. Nếu giao nhiều đợt theo một hóa đơn, dùng số phiếu giao hàng riêng cho từng đợt.
2. **Kiểm đếm khi hàng đến.** Mở phiếu trên web hoặc ứng dụng nhân viên. Ghi số thực nhận, số lô nhà sản xuất và hạn sử dụng từng dòng. Để trống nghĩa là chưa đếm. Nhập 0 khi không nhận được hàng. Ghi lý do nếu có chênh lệch.
3. **Kiểm định.** Nhập số đạt để đưa vào kho. Số này tối đa bằng số nhỏ hơn giữa thực nhận và chứng từ. Khi có hàng bị loại, ghi lý do và chọn trả ngay tại cửa kho, cách ly để trả nhà cung cấp hoặc cách ly chờ hủy. Nếu không có hàng đạt, dùng **Từ chối cả phiếu**. Hàng thiếu không được tính vào lượng xuất trả.
4. **Cất hàng.** Chọn ô còn trống đúng vùng bảo quản cho từng lô đạt. Có thể dùng gợi ý, sơ đồ hoặc quét mã để đối chiếu. Lưu vị trí chưa làm thay đổi tồn và chưa giữ chỗ. Nếu ô đã có người sử dụng, tải lại danh sách và chọn ô khác.
5. **Ghi tồn.** Sau khi đối chiếu hàng thực tế, nhấn **Hoàn tất và ghi tồn**. Kiểm tra mã lô nội bộ, số lượng đạt, giá trị và mã phiếu trả hoặc hủy nếu có. In phiếu từ trang chi tiết.

## Ví dụ đối chiếu

Chứng từ ghi 10 kg, giá 20.000 đồng/kg. Xe giao 6,125 kg, trong đó 0,125 kg bị dập. Nhân viên ghi thiếu 3,875 kg khi kiểm đếm, nhập số đạt 6 kg khi kiểm định và chọn cách ly phần dập để trả nhà cung cấp.

| Kết quả | Giá trị cần thấy |
| --- | --- |
| Giá trị theo chứng từ | 200.000 đồng |
| Tồn trước khi chốt | Không đổi |
| Tồn tăng khi chốt | 6 kg |
| Giá trị đạt kiểm định | 120.000 đồng |
| Số lượng trên phiếu trả | 0,125 kg |

## Khi gặp sự cố

- **Chờ ghi tồn** — mở lại đúng phiếu và bấm **Thử lại ghi tồn**. Hệ thống đối chiếu mã phiếu và nội dung đã ghi để tránh cộng hai lần.
- **Chờ trả/hủy** — dùng **Thử lại tạo phiếu trả/hủy**. Phần hàng đạt đã ghi sổ được giữ nguyên. Lệnh trả hoặc hủy chỉ dùng lượng bị loại. Lệnh này vẫn cần được thực hiện ở khâu xuất hàng.
- **Phiếu đã thay đổi** — tải lại để xem phiên bản mới trước khi tiếp tục.
- **Phiếu cũ có dòng đã lưu kho** — đối chiếu lịch sử biến động và lô thực tế trước khi xử lý tiếp. Bản cập nhật không tự sửa số tồn trong quá khứ.

## Quy ước hiện tại

- Tải mẫu Excel từ màn hình lập phiếu. Các cột là `SKU`, `SoLuong`, `DonGia`, `SoLo`, `HanSuDung`. Dùng mỗi dòng cho một lô. Nhập ngày theo dạng `YYYY-MM-DD`. Đơn giá là số nguyên đồng. Dữ liệu Excel phải là giá trị, không chứa công thức.
- Lịch sử nhập giúp ưu tiên SKU của nhà cung cấp. SKU mới cần nhân viên đối chiếu chứng từ. Danh mục hiện chưa có bảng hợp đồng cung ứng theo SKU.
- Mỗi dòng đạt chiếm một ô riêng. Kiểm tra tải trọng theo kg hoặc g. Đơn vị đóng gói chưa có quy đổi khối lượng thì nhân viên cần đối chiếu sức chứa thực tế.
- Mô hình WH-006 dùng đèn A1, A2, A3 tương ứng kệ lạnh CL-A, CL-B, CL-C. Đèn chỉ kệ. Mã quét phải khớp toàn bộ ô.
- Phiếu `TRF-IMP-` từ đơn thương mại điện tử yêu cầu nhận đủ, kiểm định rồi chuyển thẳng sang bàn đóng gói. Phiếu điều chuyển lập tay đi qua bước cất kệ. Đối chiếu chứng từ xuất ở kho nguồn riêng.

## Kiểm thử và cập nhật phiên bản

Từ thư mục gốc dự án, chạy `node scripts/test-inbound-flow.cjs` với PostgreSQL cục bộ. Bộ thử dùng schema tạm trong cơ sở dữ liệu `postgres`, mô phỏng kết nối HTTP và tự dọn dữ liệu thử.

Sao lưu trước khi triển khai. Các dịch vụ inbound, inventory, outbound và product tự chạy migration chuyển số lượng sang `numeric(15,3)` khi khởi động. Cập nhật đồng bộ cả bốn dịch vụ, warehouse-service, Web Dashboard và Staff App. Dịch vụ người dùng cần hoạt động để xác minh tài khoản. Màn hình cũ thiếu phiên bản phiếu nên không tương thích với luồng cập nhật mới.
