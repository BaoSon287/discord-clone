# Tiền kiểm ngày 18/12/2026

**Phạm vi** · Chỉ đánh giá khả năng đo. Chưa thu lượt chính thức nào trong 828 lượt. Không kiểm định H1/H2 từ các lượt dưới đây. Không đổi giả thuyết, ngưỡng drift 1.500 ms, cooldown, độ dài cửa sổ hay điều kiện xác nhận hội tụ.

Máy M1 Pro 10 CPU logic, RAM 16 GiB, macOS 27.0.1. Docker Desktop 29.6.1, Linux 6.12.76. Node 24.22.3, Chrome 159.0.8154.60, Playwright 1.65.1. Các context trên một máy dùng chung trình duyệt và host. Gốc mã nghiên cứu acd3d60. Xem README về hai SHA thuật toán.

## Sổ lượt chạy

Dữ liệu ngoài git trong INT3132-Demo/Slice7-Preflight-20261218. Khóa truy xuất là tên thư mục đợt và runId. Các lần lặp kỹ thuật giữ lại runId, phân biệt bằng đợt và hash runner. Không ghép các đợt thành một bộ phân tích.

| Đợt | Attempt | Đã ghi xong | Ghi chú |
|---|---:|---:|---|
| try01 | 1 | 1 | Kiểm tra recorder B R2. Có seek lùi từ 10,68 s đến 7,05 s |
| smoke | 6 | 4 | R2 theo BAC, YouTube F2 C, hai lần dừng ở bước chuẩn bị |
| recheck4 | 3 | 3 | Cả block F4 theo ACB sau khi pressure trở về bình thường |
| check-v2 | 4 | 4 | R6 theo CBA sau khi xếp Join tuần tự và core C2 D150 |
| final-path | 2 | 2 | Kiểm tra lại D150 C2 sau hiệu chuẩn gateway, R2 A sau ràng buộc chống phát lại |
| Tổng | 16 | 14 | 708,33 s tổng runtime runner gồm hai lần dừng. JSONL 3.557.406 byte |

Hai lần dừng đều giữ raw. A4 dừng sau bốn lần liên tiếp pressure mức 2, 13,11 s. C6 dừng khi chờ player của client thứ sáu, 27,14 s. Có sáu stream clock, năm snapshot Join. Năm request đồng thời có thể vượt bốn slot database ở WatchAccess. Trace cũ thiếu mã từ chối nên chưa khẳng định WATCH_BUSY. Phiên bản tiếp theo ghi mã lỗi và khởi tạo Join lần lượt trước đo. Không sửa backend.

Các đợt dùng instrument khác nhau, xem runner-v1, runner-v2 và runner-final ngoài repo. Lịch và bản ghi riêng của try01 có hash khác do điều chỉnh cách băm danh sách nguồn khi tách bộ phân tích. Hai bản đầu của A đã tắt correction và bỏ qua payload playback của heartbeat, phiên bản cuối còn giới hạn pendingPlayback vào revision mới. Chỉ A R2 và C D150 chạy lại trên gateway cuối. Không xem so sánh khác build là đối chứng chính thức.

## Quan sát

| Tác động | A | B | C |
|---|---|---|---|
| R, 2 controlled | 6,25 s | Tua lùi, timeout | 6,25 s |
| F, 4 controlled | Timeout | 1,75 s | 2,25 s |
| R, 6 controlled | 5,25 s | Tua lùi, timeout | 5,25 s |
| F, 2 YouTube thật | Chưa chạy | Chưa chạy | 2,75 s |

Mỗi ô chỉ một lượt của block kỹ thuật. Timeout nghĩa là chưa xác nhận hội tụ nhóm trong 10 s. Trong smoke R2 B, ngay sau rejoin cùng revision 1, lệnh alignment từ 10.578 ms về 6.937 ms có callback PLAYING xác nhận. Ở F4 A có callback buffering 4,83 s, không có drift correction. Không dùng các quan sát này để suy diễn ưu thế thuật toán.

C2 D150 xác nhận 7/8 thao tác ở cả hai lần. Đổi video cho đúng ID mới ở 0 s nhưng CUED, app báo not-ready. Không có hai khung PAUSED. Kết quả cuối là insufficient-evidence, không tự thay tiêu chí. RTT Watch median từ 169,40 xuống 163,50 ms sau hiệu chuẩn, P95 cuối 169,08 ms. Trên YouTube thật hai client đều giải mã quá 60 s trước SEEK 600. Một yêu cầu media bị giữ, callback buffering khoảng 5,10 s. Ghi 10 frame rơi trên 4.989 frame, không gặp player-error. Độ lệch cặp P95 trong cửa sổ recovery 4.918 ms gồm giai đoạn bị tụt. Không bỏ mẫu bất lợi.

16 lượt có 14 bộ hiệu chuẩn đầy đủ. Biên lớn nhất của một peer được chọn 1,84 ms, thay đổi offset lớn nhất trong lượt 0,44 ms. Biên quy đổi hai peer có thể cộng dồn. Tổng CPU host tại các mốc lấy mẫu cao nhất 63,42%. Mức RAM tính bằng total − free lên tới 16.349 MiB, có cả cache. Swap quan sát khoảng 1.437–2.034 MiB. Ba lượt 6 client hoàn tất có pressure 1, P95 trễ timer tối đa 1,32 ms, không mất tick ước lượng. Vẫn cần kiểm tra tải dài và giải mã YouTube N4/N6.

## Mạng và tái lập

Đợt UDP dày đầu tiên đạt các ngưỡng nhưng echo thưa D50/D150 lần đầu là 65,68/167,03 ms, vượt dung sai. Nhịp đánh thức 2 ms riêng vẫn cho D50 62,53 ms. Cố định một CPU ảo và nhịp 0,5 ms đạt ở hai lần echo. Giữ cùng điều kiện cho N0. Chưa tách tác động riêng của từng thay đổi. Xem network-01, echo, echo2, echo3, network-02 và echo-final. Hiệu chuẩn cuối dùng 32.000 gói UDP và thêm 21 echo mỗi cấu hình N0/D.

| Profile | Quan sát cuối |
|---|---|
| N0 / D50 / D150 / D300 | Median echo 0,007 / 51,99 / 152,09 / 301,99 ms |
| J150 | SD hai chiều 20,03 / 19,99 ms |
| L1 / L3 / L5 | Mất gói hai chiều 0,85 / 1,00%, 2,65 / 2,65%, 4,85 / 3,95% |

Các số loss là datagram đối chiếu qdisc. Chưa chạy đủ các profile này với Watch TCP. R là trễ phản hồi ứng dụng, F là can thiệp media. Thư mục report chứa attempts.csv và các bảng, hình, checksum của từng đợt. Các thư mục preview và verified là kết quả trung gian, trong đó lần dựng hình đầu dừng vì bảng F-only thiếu cột unintended. Dùng report sau sửa.

## Quyết định trước thu

Giữ 828 lượt, dự toán 22,8–29,4 giờ máy trước dự phòng, 28,5–36,75 giờ với 25% dự phòng. Tiền kiểm core khoảng 103,5 s, R 31–33 s, F controlled 36–37 s và F YouTube 93,3 s đã rút warm-up hoặc quan sát. Giữ dự toán bảo thủ vì chưa đo tải dài. Phương án 576 lượt giữ toàn bộ 288 R/F controlled, 216 core N0/D150/J150/L3 ở 2/4/6 client và 72 YouTube ở 2/4 client, dự toán 18–23,25 giờ gồm dự phòng. Cần duyệt riêng.

Trước thu cần khóa một build duy nhất, xác nhận ảnh hưởng probe và độ phù hợp mô hình controlled, kiểm tra các profile J/L với Watch TCP, tải thật N4/N6, rà soát REPLACE_VIDEO và kiểm tra hành vi với lệnh trùng/sai thứ tự. Không thay đổi định nghĩa kết cục vì kết quả tiền kiểm. Giữ hướng Soft Sync và periodic correction cho nghiên cứu mở rộng.
