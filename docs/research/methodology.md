# Phương pháp nghiên cứu đề xuất – Đồng bộ xem YouTube

**Tình trạng:** PLANNED / NOT RUN. Chưa có Watch Together trong code và chưa có số đo benchmark.

## 1. Câu hỏi nghiên cứu

1. Độ lệch playback giữa các client thay đổi thế nào theo số người (2, 4, 6), điều kiện mạng và loại thao tác?
2. Event-only, hiệu chỉnh định kỳ và hiệu chỉnh theo ngưỡng khác nhau thế nào về độ chính xác, thời gian hội tụ và số lần can thiệp nhìn thấy được?
3. Sequence/version phía server có loại bỏ event cũ mà không làm tăng lỗi hoặc thời gian hội tụ không?

Phương pháp này hỗ trợ [#46](https://github.com/BaoSon287/discord-clone/issues/46)–[#52](https://github.com/BaoSon287/discord-clone/issues/52), nhưng không thay thế implementation hoặc kết quả của các Issue đó.

## 2. Đơn vị đo và công thức

Tại thời điểm mẫu `t`, client `i` báo vị trí phát `p_i(t)` theo mili giây và version session. Phải ghi trạng thái playing/paused/seeking; không trộn mẫu thuộc video/version khác nhau.

- **Độ lệch so với tham chiếu:** `d_i(t) = |p_i(t) - p_ref(t)|`.
- **Độ lệch cặp lớn nhất:** `D_pair(t) = max_i,j |p_i(t) - p_j(t)|`.
- **Độ trễ sự kiện:** `L_event = t_applied_client - t_accepted_server`, chỉ tính sau khi hiệu chỉnh clock hoặc dùng timestamp cùng nguồn.
- **Thời gian hội tụ:** thời gian từ `t_accepted_server` đến mẫu đầu tiên mà `D_pair <= T` liên tục trong cửa sổ `W`.
- **Tỷ lệ thất bại:** số thao tác không hội tụ trong timeout hoặc sai video/state chia tổng thao tác.
- **Tỷ lệ event cũ bị loại:** `stale_rejected / stale_received`; phải kèm số lượng tuyệt đối.
- **Tần suất correction:** số seek/rate adjustment mỗi client-phút; dùng để phản ánh gián đoạn do thuật toán.

Ngưỡng `T`, cửa sổ `W`, timeout và sampling interval phải được chốt trước pilot và ghi vào run metadata; hiện là **NEEDS VERIFICATION**, không tự đặt để hợp thức hoá kết quả.

Báo cáo count, missing rate, mean, median, P95, max và khoảng tin cậy/độ phân tán phù hợp. P95 dùng phương pháp tính được ghi rõ trong script phân tích; không chỉ báo average.

## 3. Biến và test matrix tối thiểu

### Biến độc lập

- Số client: 2, 4, 6.
- Chiến lược: event-only; periodic correction; threshold-based correction (chỉ so sánh sau khi mỗi biến thể được định nghĩa và test).
- Network profile: baseline và các profile delay/jitter/loss đã chốt.
- Hành động: play, pause, seek tiến/lùi, switch video, late join, reconnect.
- Trạng thái ban đầu: playing và paused khi phù hợp.

### Biến kiểm soát

- Cùng video embeddable, browser/version, thiết bị hoặc phân bổ thiết bị cố định, build/commit, sampling interval, thời lượng quan sát và thứ tự action.
- Không đổi thuật toán, threshold hoặc hạ tầng giữa các run cùng block.
- Tách thí nghiệm YouTube khỏi voice/video để tránh confounder, trừ khi câu hỏi nghiên cứu yêu cầu chạy đồng thời.

### Ma trận đề xuất

Với mỗi tổ hợp `participants × strategy × network_profile × action`, chạy ít nhất số lần lặp được xác định trước bằng pilot/power rationale. Randomize hoặc counterbalance thứ tự strategy/profile để giảm ảnh hưởng warm-up và thời gian. Không ghi số lần lặp giả định như đã thực hiện.

| Chiều | Giá trị bắt buộc |
|---|---|
| Participants | 2, 4, 6 |
| Strategy | tối thiểu 2 biến thể đã triển khai; mục tiêu 3 biến thể nêu trên |
| Network | baseline + profile delay/jitter/loss được đo lại |
| Action | play, pause, seek, switch, late join, reconnect |
| Repetition | chốt sau pilot; ghi từng `run_id` |

## 4. Quy trình có thể tái lập

1. **Đăng ký trước run:** commit SHA, config strategy, thiết bị/OS/browser, vị trí server, video ID công khai, số client, network profile, công cụ impairment và timezone.
2. **Đồng bộ thời gian:** đo clock offset/RTT hoặc dùng server timestamp; mô tả sai số. Không coi timestamp máy khác là trực tiếp so sánh nếu chưa hiệu chỉnh.
3. **Warm-up:** tải player và video, chờ trạng thái sẵn sàng theo thời lượng cố định đã chốt.
4. **Baseline:** lấy mẫu trước action; loại run nếu video/version không đồng nhất và ghi lý do, không xoá âm thầm.
5. **Action:** controller thực hiện một thao tác theo run sheet; server gán sequence/version và timestamp accept.
6. **Quan sát:** mỗi client ghi player time, local timestamp, corrected timestamp, session version/state và correction; không ghi user identity.
7. **Network verification:** ghi cả cấu hình impairment và RTT/jitter/loss quan sát được.
8. **Kết thúc:** lưu raw CSV bất biến, checksum, log lỗi và run disposition; derived data ở file khác.
9. **Phân tích:** script có version tính metrics bằng cùng quy tắc; biểu đồ phân phối/time-series và outlier có giải thích.
10. **Lặp lại:** chạy lại ít nhất một block ở thời điểm khác để đánh giá repeatability.

## 5. Dữ liệu và quyền riêng tư

- Raw observation dùng [sync-results-template.csv](experiments/sync-results-template.csv); metadata/run plan dùng [run-matrix-template.csv](experiments/run-matrix-template.csv).
- `client_id` là mã giả theo run, không phải username/email/IP. Không lưu JWT, credential hoặc participant identity.
- Video ID chỉ dùng nội dung công khai cho phép nhúng; không tải/lưu video trên server.
- Chính sách consent và retention cho người tham gia: **NEEDS VERIFICATION** trước pilot.

## 6. Kiểm tra chất lượng và threat to validity

- YouTube IFrame API, buffering, quảng cáo, autoplay policy và browser scheduling có thể ảnh hưởng phép đo ngoài thuật toán.
- Network emulation local không đại diện đầy đủ Internet thật; phải tách configured profile và observed condition.
- Nhiều tab trên một máy chia sẻ CPU/network và không tương đương người dùng độc lập.
- Clock correction sai sẽ làm sai event latency; playback position từ player có độ phân giải/độ trễ riêng.
- Run thiếu mẫu, outlier và failure phải được giữ/ghi lý do; không chỉ báo run đẹp.
- Không suy rộng từ 2–6 client sang quy mô production.

## 7. Tiêu chí sẵn sàng thu thập dữ liệu

- Protocol #38 và features #37–#45 có version/event logging ổn định.
- Metrics #46 có formula, threshold và script kiểm tra bằng synthetic data biết trước.
- Protocol #47 pilot với 2 client và sửa mọi bước mơ hồ.
- Raw/derived schema, consent, retention, seed/randomization và version analysis đã khoá.
- Chỉ sau các điều kiện này mới thu thập #48–#51; mọi bảng kết quả trước đó phải ghi NOT RUN.
