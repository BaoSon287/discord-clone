# Giao thức pilot Slice 7

Giao thức chốt trước khi thu mẫu. Đối tượng là thuật toán Watch Party đã merge qua PR #71 với sửa sai bằng Hard Seek. Chrome dùng YouTube IFrame thật và LiveKit WebRTC local. Các client là browser context tự động độc lập trên cùng máy, mỗi context có một tài khoản thử nghiệm. Không thu dữ liệu từ người tham gia. Giữ mic/camera tắt, không đổi playback rate, giữ nguyên một video nhúng công khai `M7lc1UVf-VE`.

| Thiết lập | Giá trị |
|---|---|
| 2 client | 3 lượt mỗi điều kiện. Thứ tự baseline, delay, delay, baseline, baseline, delay |
| 4 client | 2 lượt mỗi điều kiện nếu tài nguyên cho phép. Thứ tự delay, baseline, baseline, delay |
| Baseline | WebSocket Watch chạy qua cùng lớp chặn, không chèn độ trễ |
| Delay | Thêm 75 ms mỗi chiều vào frame WebSocket Watch sau khi kết nối. YouTube, LiveKit, HTTP Long Polling và đường truyền Internet giữ nguyên |
| Cửa sổ | Warm-up 7 giây sau khi bật recorder. Sau đó quan sát mỗi thao tác 10 giây. Một lượt có 5 thao tác, cộng thời gian chuẩn bị |
| Thao tác | Play từ paused, Pause từ playing, Seek khi paused tới 20 giây, late join khi đang phát, đóng WebSocket Watch rồi quan sát tự reconnect khi đang phát. Client thứ hai rời party rồi tham gia lại ở late join. LiveKit vẫn kết nối |
| Điều kiện hội tụ | Mỗi client đúng video và trạng thái, sai lệch tuyệt đối ≤ 1.500 ms. Với cả nhóm, độ lệch cặp lớn nhất cũng ≤ 1.500 ms. Cần hai khung liên tiếp cách 500 ms |
| Ghép mẫu | Dùng khung giờ server 500 ms cố định kể từ mốc thao tác, lấy mẫu gần nhất trong ±250 ms mỗi client, cùng party, revision, video đích và trạng thái. Không dùng một mẫu cho hai khung. Không nội suy vị trí |
| Mốc và censor | Play/Pause/Seek lấy thời điểm server chấp nhận theo command ID. Late join/reconnect lấy mốc thao tác trên máy chạy trình duyệt. Nếu không quan sát được hai khung hợp lệ trong 10 giây, giữ thao tác với trạng thái timeout, thiếu bằng chứng hoặc lỗi |
| Autoplay | Chrome headless có cờ cho phép autoplay đồng nhất giữa các lượt. Biến autoplay của người dùng thực không nằm trong pilot này |

RTT lấy từ tất cả hàng `clock`. Clock offset ước lượng server trừ client bằng trung bình của hai chênh lệch timestamp, sau khi loại thời gian xử lý server khỏi RTT. Thời điểm mẫu trên clock server là `clientSampleMs + offsetMs`. Drift tuyệt đối lấy từ chênh lệch vị trí quan sát từ player và vị trí kỳ vọng đã tính cục bộ, chỉ tổng hợp các mẫu clock hợp lệ, video đúng, player ổn định và không buffering. Khung ghép lệch tối đa 500 ms giữa hai mẫu nên khi đang phát, bản thân độ lệch thời gian ghép có thể chiếm tới 500 ms trong pairwise drift.

Trung vị và P95 lấy theo nội suy tuyến tính tại chỉ số `(n−1)×q` trên dãy tăng dần. Báo cáo độ lệch cặp mỗi khung bằng max trừ min, thời gian hội tụ cả nhóm tại khung thứ hai và recovery client từ sự kiện `recovery`. Tần suất Hard Seek dùng tổng sự kiện `hard-seek` trên tổng client-phút trong các cửa sổ quan sát, gồm thời gian gián đoạn. Báo riêng `alignment-cue`, buffering episode, khoảng gap, số khung thiếu và số hàng bị giới hạn recorder. Thống kê gộp có trọng số theo số mẫu và là mô tả pilot. Các mẫu trong cùng lượt có tương quan.

Giữ nguyên CSV/JSON từng client, mốc thao tác và tình trạng từng lượt. `benchmark` trong recorder là nhãn giao thức cho pilot bằng YouTube thật. Metadata ghi độc lập player và điều kiện mạng. `real-youtube` trước đây là smoke test, `fake` là thay player, `simulated` mô tả dữ liệu mô phỏng. Mạng mô phỏng với YouTube thật vẫn là phép đo thực nghiệm. Không gộp nguồn khác vào bảng pilot. Không tự thử lại để thay thế lượt lỗi. Export thất bại hoặc thiếu clock được giữ trong manifest.
