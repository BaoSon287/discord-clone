# Phương pháp nghiên cứu đề xuất – Đồng bộ xem YouTube

**Tình trạng:** Telemetry WATCH-6 đã merge qua PR #71. Slice 7 có [giao thức pilot](experiments/slice-7-protocol.md) và [kết quả pilot](experiments/slice-7-pilot/README.md). Ma trận nhiều thuật toán và nhiều máy ở mục 3 là hướng nghiên cứu tiếp theo.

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

Ngưỡng `T`, cửa sổ `W`, timeout và sampling interval được chốt trước pilot trong [giao thức](experiments/slice-7-protocol.md). Tiêu chí đánh giá cho nghiên cứu đầy đủ vẫn cần chốt trước khi thu dữ liệu của ma trận mở rộng.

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

## 8. Thu thập thử nghiệm trong WATCH-6

- Mở **Ghi số liệu thí nghiệm**, nhập cùng mã lượt đo ở các thiết bị rồi chọn nguồn `fake`, `simulated`, `real-youtube` hoặc `benchmark`. Chỉ chọn `benchmark` cho lượt chạy theo giao thức nghiên cứu đã chốt. Mỗi client tạo mã giả ngẫu nhiên riêng. Một lượt đo nằm trong RAM của tab, giới hạn 6000 hàng mỗi client và đếm hàng vượt giới hạn. Rời giao diện Watch kết thúc lượt đo với `endReason=unmount`. Có thể quay lại Watch để xuất lượt vừa kết thúc trước khi tải lại tab hoặc bắt đầu lượt mới.
- Lấy mẫu player theo chu kỳ mục tiêu 500 ms khi đang đồng bộ. Chờ phản hồi lệnh tối đa 12 giây, lấy mẫu clock tối đa 2 giây, nạp API YouTube tối đa 10 giây và chờ iframe sẵn sàng tối đa 12 giây. Các timeout vận hành này không phải tiêu chí hội tụ của Slice 7.
- Ghi thời điểm gửi/nhận bằng epoch cục bộ kèm thời gian monotonic, thời điểm server nhận/chấp nhận, revision, command ID, vị trí đo được, vị trí kỳ vọng, cờ buffering/autoplay và RTT/clock offset. Mỗi kết nối ưu tiên mẫu RTT thấp nhất trong tám mẫu gần nhất. Đường truyền bất đối xứng và tab bị giảm tần suất timer làm giảm độ chính xác.
- ACK latency đo gửi đến ACK trên cùng đồng hồ client. State delivery là thời gian client nhận đã hiệu chỉnh trừ thời điểm server chấp nhận. Player reaction là khi áp dụng tới mẫu đầu tiên ổn định. Hội tụ giữa nhiều client phải ghép mẫu cùng party, video/revision ở cùng thời điểm ước lượng. Tách mẫu missing, buffering, autoplay blocked và player error.
- Các hàng `gap-start` và `gap-end` đánh dấu disconnect, buffering, player chưa sẵn sàng, autoplay bị chặn và lỗi player. Khoảng trễ giữa hai tick vượt 1000 ms được ghi là `tab-suspension`, một chỉ báo timer bất thường. Khi unmount, có mốc kết thúc lượt đo. Hàng JSON và CSV dùng cùng tên trường và cùng đơn vị mili giây.
- Mốc `player-converged` yêu cầu hai mẫu liên tiếp có video ID từ player khớp video mục tiêu, đúng trạng thái phát và nằm trong ngưỡng drift. Cửa sổ lấy mẫu bắt đầu lại khi đổi video, revision hoặc yêu cầu đồng bộ lại. Lệnh điều khiển iframe và ACK được ghi riêng. Watch-6 giữ Hard Seek, quảng cáo và tốc độ phát mặc định. Giao thức Slice 7 định nghĩa riêng cửa sổ hội tụ đa client, timeout và số lần lặp cho pilot tự động.

## 9. Kiểm chứng phép đo cho pilot Slice 7

- `clockSample` dùng bốn timestamp `t0` đến `t3`. Offset là `((t1−t0)+(t2−t3))/2`, theo dấu server trừ client. RTT là `max(0, (t3−t0)−(t2−t1))`. Watch chọn mẫu có RTT nhỏ nhất trong tám mẫu gần nhất để tính đồng hồ của player. Báo cáo RTT dùng mọi mẫu clock nhận được, gồm cả RTT cao. Export hiện tại chứa offset/RTT đã tính, nên bộ phân tích có thể kiểm tra dấu và phép ghép mẫu. Bốn timestamp gốc không xuất cùng từng hàng clock, vì vậy không thể tính lại RTT cho từng mẫu từ export. [RFC 5905 §8](https://www.rfc-editor.org/rfc/rfc5905.html#section-8)
- `watchPositionAt` lấy vị trí tại anchor cộng thời gian từ anchor khi đang phát. Vị trí giữ cố định khi pause. Player có thể giới hạn vị trí theo thời lượng video. Drift trong export có dấu `observedPositionMs − expectedPositionMs`. Bộ phân tích kiểm tra lại hiệu, sau đó dùng trị tuyệt đối cho bảng thống kê. Mốc hội tụ nhóm lấy trực tiếp từ mẫu player và kiểm tra video, trạng thái, revision, ghép thời gian và khoảng mất mẫu. [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference)
- Heartbeat hoặc ACK cho biết ứng dụng đã nhận trạng thái. Hội tụ cần hai khung quan sát liên tiếp đạt điều kiện trong [giao thức pilot](experiments/slice-7-protocol.md). App recorder ghi `player-converged` của riêng client. Bộ phân tích tính riêng hội tụ nhóm và xác minh late join/reconnect từ các sự kiện lifecycle. Fixture tổng hợp chỉ dùng để kiểm tra phép tính.
- Pilot dùng các browser context tự động và tài khoản thử nghiệm. Bộ dữ liệu lưu mã client giả danh, video công khai, manifest và checksum. Không áp dụng tiêu chí consent của nghiên cứu có người tham gia cho pilot này. Cần chốt consent và thời hạn lưu trước khi tuyển người tham gia.
