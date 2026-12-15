# Pilot đồng bộ YouTube Watch Party — Slice 7

Đã chạy **10 lượt** ngày 15/12/2026, từ 15:48:53 đến 16:00:49 giờ Việt Nam. Mỗi lượt mất 65,0–67,9 giây gồm chuẩn bị và export. Có **28 cặp export CSV/JSON**, tổng cộng **4.732 hàng**, mỗi cặp được tính một lần. Cả **50/50 thao tác theo kế hoạch** đạt tiêu chí hội tụ trong các lượt này.

## Thiết lập và phép đo

- App tại `db4f38371817ef15896590eb138b95f5e0787e84` (PR #71). Vite và Express local, PostgreSQL 17 test riêng đã xác minh. LiveKit v1.13.11 (local Docker). Không chạy migration. Fixture dùng các tài khoản thử nghiệm.
- Một Apple M1 Pro, 10 CPU logic, 16 GiB RAM, macOS 27.0.1, Chrome 159.0.8154.59 headless, Node v24.22.3, Playwright 1.65.1, Docker Engine 29.6.1. Mỗi client là một context Chrome độc lập. YouTube truy cập qua Wi-Fi thực của máy. Các kết nối ứng dụng và LiveKit chạy local. Mic và camera tắt.
- Thêm 75 ms mỗi chiều cho frame WebSocket Watch ở điều kiện delay. Các luồng YouTube, LiveKit và HTTP giữ nguyên. Ứng dụng dùng player thật của video công khai `M7lc1UVf-VE`. Video này xuất hiện trong ví dụ chính thức của YouTube. [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference#Getting_Started)
- Mỗi lượt có Play, Pause, Seek tới 20 giây, một client tham gia lại khi đang phát và một lần đóng Watch WebSocket. Hai khung hội tụ liên tiếp có tâm cách 500 ms. Cả hai dùng cùng party, revision, video và trạng thái đích. Mỗi client phải có hai mẫu player liên tiếp, không buffering hoặc autoplay blocked, với drift tuyệt đối và độ lệch cặp lớn nhất cùng ≤1.500 ms. Khoảng cách thời gian quan sát giữa hai mẫu được chọn của mỗi client trong các cặp hội tụ là 497,4–502,9 ms. ACK và lệnh gọi iframe chỉ dùng làm mốc điều khiển. [Giao thức pilot](../slice-7-protocol.md)
- Cửa sổ quan sát 10 giây bắt đầu tại mốc driver. Mốc gốc cho hội tụ Play/Pause/Seek là thời điểm server chấp nhận, nên độ trễ uplink trước lúc chấp nhận nằm ngoài số đo đó. Late join và reconnect dùng mốc driver, có đối chiếu snapshot hoặc khoảng ngắt/khôi phục. Recovery riêng của client dùng thời lượng monotonic do recorder ghi. Tần suất Hard Seek dùng đủ 10 giây quan sát cho mỗi client mỗi thao tác, gồm cả lúc mất kết nối. [Cách tái lập và đơn vị](../slice-7-reproduce.md)

## Kết quả theo điều kiện

| Client | Điều kiện | Lượt | RTT P50 / P95 (ms) | Drift TB / P95 / max (ms) | Lệch cặp lớn nhất mỗi khung P95 / max (ms) | Hội tụ nhóm P50 / P95 (s) | Recovery P50 / P95 (s) | Hard Seek / client-phút |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 2 | Baseline | 3 | 4,4 / 8,5 | 164,9 / 326,3 / 333,2 | 494,2 / 497,5 | 2,00 / 2,15 | 1,55 / 2,00 | 1,80 |
| 2 | +75 ms/chiều | 3 | 160,2 / 167,5 | 204,3 / 376,9 / 382,7 | 430,1 / 433,3 | 1,50 / 2,15 | 1,71 / 2,14 | 1,80 |
| 4 | Baseline | 2 | 4,5 / 9,3 | 191,2 / 392,1 / 548,7 | 315,8 / 315,8 | 1,50 / 2,28 | 1,81 / 2,03 | 1,50 |
| 4 | +75 ms/chiều | 2 | 158,7 / 168,3 | 209,7 / 384,4 / 406,6 | 468,8 / 470,8 | 1,75 / 2,50 | 2,19 / 2,20 | 1,50 |

| Client | Điều kiện | Hàng raw | Mẫu RTT | Mẫu drift hợp lệ trong cửa sổ | Khung ghép được / dự kiến | Thao tác hội tụ / tổng | Hard Seek · do drift | Buffering episode · tổng thời lượng (s) |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 2 | Baseline | 1021 | 124 | 559 | 261/300 | 15/15 | 9 · 0 | 11 · 4,38 |
| 2 | +75 ms/chiều | 1024 | 123 | 557 | 267/300 | 15/15 | 9 · 0 | 14 · 5,75 |
| 4 | Baseline | 1345 | 166 | 755 | 179/200 | 10/10 | 10 · 0 | 17 · 8,06 |
| 4 | +75 ms/chiều | 1342 | 164 | 742 | 173/200 | 10/10 | 10 · 0 | 17 · 6,95 |

| Client | Điều kiện | Offset P50 / P95 (ms) | Disconnect gap | Not-ready | Tab suspension | Player error | Hàng bị recorder loại |
|---:|---|---:|---:|---:|---:|---:|---:|
| 2 | Baseline | -0,5 / 1,5 | 3 | 10 | 0 | 0 | 0 |
| 2 | +75 ms/chiều | -0,7 / 3,7 | 3 | 9 | 0 | 0 | 0 |
| 4 | Baseline | 0,2 / 2,0 | 2 | 11 | 0 | 0 | 0 |
| 4 | +75 ms/chiều | -0,2 / 2,5 | 2 | 11 | 0 | 0 | 0 |

Trong 1.000 khung theo lịch ghép, 120 khung thiếu ít nhất một mẫu dùng được hoặc không đạt điều kiện ghép về party, revision, video, trạng thái hoặc lifecycle. Đây là số khung, khác đơn vị với số mẫu recorder làm rơi (0). Log giữ cả buffering và ngắt kết nối. Cả 59 episode buffering, 41 khoảng not-ready và 10 khoảng disconnect đều có mốc mở và đóng. Các khoảng có thể chồng nhau. Không ghi nhận player error, command timeout hoặc ACK lỗi. Trong 38 Hard Seek, cả 38 dùng để căn chỉnh và 0 có `reason=drift`. Thời lượng gap, ACK lỗi và phân bố recovery có trong [summary.json](summary.json).

Bảng điều kiện gộp trực tiếp các mẫu hoặc thao tác trong từng nhóm, nên lượt có nhiều mẫu hợp lệ đóng góp nhiều hơn cho RTT và drift. [Bảng theo từng lượt](per-run.csv) tính lại trên từng run với cùng công thức, không lấy trung bình các P95 từng run để tạo P95 gộp. Các mẫu trong cùng run có tương quan. P95 dùng nội suy tuyến tính tại chỉ số `(n−1)×0,95`.

### Hội tụ theo thao tác

Mỗi ô là P50/P95 tính bằng giây, kèm số lần quan sát được hội tụ trên số lần theo kế hoạch. Các lượt chưa đủ bằng chứng có dòng riêng trong [actions.csv](actions.csv).

| Client | Điều kiện | Play | Pause | Seek | Late join | Reconnect |
|---:|---|---:|---:|---:|---:|---:|
| 2 | Baseline | 2,00 / 2,00 (3/3) | 1,50 / 1,50 (3/3) | 1,50 / 1,50 (3/3) | 2,00 / 2,00 (3/3) | 2,00 / 2,45 (3/3) |
| 2 | +75 ms/chiều | 1,50 / 1,95 (3/3) | 1,00 / 1,45 (3/3) | 1,00 / 1,00 (3/3) | 2,00 / 2,00 (3/3) | 2,00 / 2,45 (3/3) |
| 4 | Baseline | 1,50 / 1,50 (2/2) | 1,00 / 1,00 (2/2) | 1,00 / 1,00 (2/2) | 2,00 / 2,00 (2/2) | 2,25 / 2,48 (2/2) |
| 4 | +75 ms/chiều | 1,75 / 1,98 (2/2) | 1,50 / 1,50 (2/2) | 1,50 / 1,50 (2/2) | 2,00 / 2,00 (2/2) | 2,50 / 2,50 (2/2) |

## Diễn giải

- Trong pilot, RTT P50 tăng 155,8 ms ở nhóm 2 client và 154,2 ms ở nhóm 4 client sau khi thêm delay. Thời gian hội tụ quan sát được của 50 thao tác tối đa 2,50 s tại độ phân giải khung 500 ms. Số lượt nhỏ, các mốc hội tụ khác nhau giữa nhóm thao tác và các client chạy chung máy. Kết quả chỉ mô tả pilot, chưa xác lập tác động nhân quả lên hội tụ, tỷ lệ thành công phổ quát hay khả năng mở rộng.
- Trên 2.640 phép ghép cặp, chênh lệch thời điểm lấy mẫu P95 là 313,1 ms. Phép ghép không nội suy vị trí. Pairwise drift khi phát vì vậy chứa cả ảnh hưởng của việc lấy mẫu lệch pha.

### Hạn chế nghiên cứu

Pilot sử dụng một máy, một video và một phiên bản Chrome, với 2 hoặc 4 browser context cùng chia sẻ tài nguyên và LiveKit chạy local. Tác động mạng chỉ là độ trễ đối xứng được chèn vào Watch WebSocket. Video vẫn được tải qua kết nối Internet của máy, còn LiveKit và HTTP giữ nguyên. Thiết kế chưa đại diện cho người dùng phân tán qua WAN, jitter, mất gói, hoặc sự cố LiveKit. Recorder xuất RTT và offset đã tính, song thiếu timestamp gốc, timeout và loại transport của từng mẫu clock. Vì vậy có thể tính lại thống kê từ export nhưng chưa thể xác minh độc lập độ chính xác của từng phép ước lượng clock. Các cửa sổ ghép 500 ms làm giới hạn độ phân giải của hội tụ và có thể góp phần vào độ lệch cặp. Số lần lặp ít và các mẫu trong cùng lượt phụ thuộc lẫn nhau. Kết quả phù hợp để báo cáo thăm dò, với nghiên cứu xác nhận cần thêm lượt độc lập, nhiều thiết bị và điều kiện mạng thực.

## Tệp bàn giao

- [Raw pilot CSV/JSON + manifest từng lượt](raw-pilot.zip) và [SHA-256](SHA256SUMS). Mỗi manifest có mốc thao tác, cấu hình, kết quả export và checksum. Tất cả dữ liệu pilot đến từ YouTube thật. Smoke test, fake player và fixture mô phỏng không tham gia thống kê.
- [Bảng gộp theo điều kiện](summary.csv), [bảng theo từng lượt](per-run.csv), [bảng theo thao tác](actions.csv), [số liệu JSON](summary.json), [chuỗi drift CSV](timeseries.csv) và [chi tiết từng cặp CSV](pairs.csv).
- [Đồ thị drift theo thời gian](drift-timeseries.png) và [đồ thị so sánh RTT, hội tụ và Hard Seek](condition-comparison.png).
- [Hướng dẫn tái lập](../slice-7-reproduce.md) cho phép tính lại từ raw và tạo lại biểu đồ.

![Drift theo thời gian của lượt đầu mỗi điều kiện](drift-timeseries.png)

![So sánh RTT, thời gian hội tụ và tần suất Hard Seek](condition-comparison.png)
