# Kiểm tra phát YouTube thật trong Watch Party

Dùng quy trình này để phân biệt lỗi phát của IFrame với lệnh đồng bộ sai. Đây là kiểm tra chức năng trên hai client. Số liệu thu được không thay thế thí nghiệm Slice 7.

## Chuẩn bị

- Dùng hai tài khoản thử nghiệm riêng, cùng server, cùng kênh VOICE. Mở Chrome thông thường trên mỗi máy với hồ sơ sạch. Ghi phiên bản Chrome, hệ điều hành, video ID, thời gian chạy và loại mạng. Dùng tai nghe để tránh vọng tiếng.
- Nếu chạy trên hai thiết bị, cả hai phải truy cập được cùng frontend, Express/Socket.IO và LiveKit. Cấu hình Compose mặc định trong [README](../../README.md#livekit-cho-voice-5) chỉ phục vụ loopback. Dùng môi trường thử nghiệm đã có HTTPS, WSS và đường truyền media khả dụng trên cả hai thiết bị. Trên máy thứ hai, `localhost` chỉ tới chính máy đó. Không công khai PostgreSQL hoặc chia sẻ khóa LiveKit. Nếu chỉ có môi trường local, dùng hai hồ sơ trên cùng máy và ghi đúng giới hạn này.
- Giữ cả hai player hiển thị, tắt chế độ ngủ trong lúc đo. Xác nhận hai bên nghe nhau và thấy đủ thành viên. Nếu cần, bấm **Bấm để phát và đồng bộ** để cấp quyền phát trước khi bắt đầu tính giờ.
- Ở bản development, ngay khi mỗi bên đã tạo hoặc tham gia phiên, mở **Ghi số liệu thí nghiệm**, dùng cùng mã lượt mới cho cả hai bên, chọn `real-youtube` và bấm **Bắt đầu ghi**. Chỉ bắt đầu lượt xem liên tục khi cả hai đang ghi. Ghi lại các mốc thao tác bằng đồng hồ bấm giờ. Với lần vào muộn ban đầu, ghi riêng thời điểm bấm tham gia và lúc hình ảnh khớp vì nút ghi chỉ xuất hiện sau khi vào phiên. Không chia sẻ HAR thô, URL media có chữ ký, JWT hoặc thông tin tài khoản.

## Kịch bản và tiêu chí

| Thao tác | Điều cần quan sát |
|---|---|
| A tạo phiên với video nhúng dài hơn 5 phút, ví dụ `M7lc1UVf-VE`. B vào sau khi A đang phát. | B vào đúng video, phát tiếp gần vị trí A. |
| Khi cả hai đã phát ổn định, để yên ít nhất 305 giây. | Mỗi client có ít nhất 300 giây phát liên tục, thời gian tăng đều, không có lệnh tua, tạm dừng, phát lại hoặc lỗi bất ngờ. Kiểm tra thoại đồng thời. |
| A rồi B lần lượt bấm **Tạm dừng chung**, **Phát chung**. | Cả hai dừng, rồi cùng phát tiếp. Không có thao tác lặp. |
| Ở ô **Vị trí (giây)**, A tua 10, B tua 30, A tua 60, B tua 120. Chờ từng lệnh hội tụ trước lệnh kế tiếp. | Mỗi lần cả hai phải phát tiếp từ vị trí đích. Chỉ thấy thanh tua đổi vị trí là chưa đủ. |
| Ngắt rồi nối lại riêng kết nối Watch của B. Lặp lại với phản hồi Watch chậm khoảng 3,7 giây. | Quan sát trạng thái kết nối lại, nhận snapshot và hội tụ. Không tua ngược về thời điểm gửi snapshot. |
| Giới hạn mạng tải media ở B trong vài giây rồi tua tới đoạn chưa tải. Khôi phục mạng. | Xác nhận B thực sự buffering. Không hiệu chỉnh drift trong buffering. Sau khi phát ổn định, cho phép hiệu chỉnh nếu drift liên tiếp cùng chiều vượt 1.500 ms. |
| A rời phòng thoại. Sau khi B thấy **Kết thúc phiên xem**, A vào lại. B thử Pause và Play. | B giữ quyền Host, A đồng bộ lại, thoại hai chiều hoạt động. |

Nếu chỉ có thể ngắt Wi-Fi, ghi đó là thử mất toàn bộ mạng. Thử riêng Socket.IO cần công cụ thử nghiệm chỉ tác động kết nối Watch. Không đánh dấu đạt kịch bản trễ có kiểm soát nếu chưa đo được độ trễ. Nếu rời VOICE làm panel bị tháo, xuất dữ liệu đã ghi khi trở lại và tạo lượt mới cho phần còn lại nếu cần.

## Đọc bằng chứng

1. Dừng ghi, xuất JSON hoặc CSV trên cả hai client. Đối chiếu theo mã lượt, party, revision và commandId. Giữ cả mẫu lỗi, gián đoạn và buffering.
2. Xác nhận hội tụ bằng hai mẫu liên tiếp cách nhau khoảng 500 ms, video thực tế khớp video đích, trạng thái đúng và trị tuyệt đối drift không quá 1.500 ms. Với PLAY, kiểm tra thêm vị trí tiếp tục tăng. ACK hoặc lời gọi `seekTo` chỉ chứng minh đã nhận hoặc yêu cầu thao tác.
3. Đối chiếu `clock` để lấy RTT và offset, `playback-sample` để tính drift, `player-converged` để xác nhận lại, `recovery` để đo phục hồi. Nếu so sánh hai thiết bị, quy đổi thời điểm về đồng hồ server bằng offset của từng client. Với sự kiện đồng bộ sau reconnect, cùng revision có thể không sinh thêm `player-converged`. Kiểm tra các mẫu mới sau snapshot.
4. Nếu gặp lỗi 5, chạy lại đúng video trên trang IFrame độc lập cùng mạng. Ghi trạng thái thực tế ở giây 40–50 và sau khi tua 60. So sánh Chrome thường với trình duyệt do Playwright khởi chạy. Lưu mã trạng thái HTTP, số byte tải và thời lượng đã đệm, tránh lưu URL hoặc header. Phân biệt lỗi tải/phát media với callback chặn autoplay. Xem [tài liệu sự kiện YouTube IFrame](https://developers.google.com/youtube/iframe_api_reference#Events).
5. Nếu cần tự động hóa, có thể khởi chạy Chrome thử nghiệm riêng và kết nối Playwright qua CDP nội bộ. Chỉ dùng hồ sơ tạm, cổng debug giới hạn trên máy thử nghiệm và thiết bị media giả. Đóng tiến trình thử nghiệm sau khi đo. Ghi rõ cách khởi chạy trình duyệt vì kết quả có thể khác giữa các chế độ.
