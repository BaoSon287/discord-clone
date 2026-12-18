# A2.1 · Điều phối batch theo blockId

Phê duyệt 18/12/2026. A2 đã đóng lượt 123, sau đó guard cũ từ chối batch 124–126 do đếm vị trí từ đầu kho A2. Chưa mở lượt 124 khi dừng. Bản vá dẫn xuất bắt đầu ở lượt 124. Giữ nguyên mọi dữ liệu, trạng thái, seal và phiên bản của 123 lượt trước.

Supervisor lấy số lượt liên tiếp có cùng blockId từ vị trí chưa mở đầu tiên. Node xác minh đủ số phần tử, kích thước 1–3 và cùng blockId trên lịch đã khóa. Chỉ thực thi danh sách đã kiểm tra. Khi có STOP, hoàn tất lượt đang mở, ghi seal và checkpoint phần đã chạy rồi dừng trước lượt kế tiếp. Không lấp chỗ trống bằng lượt thuộc block khác. Lỗi, cờ review, dữ liệu bị sửa hay thiếu ở giữa lịch đều yêu cầu dừng.

Chỉ thay điều phối và nhận dạng release. Không đổi thời lượng, thuật toán, probe, network, lịch, seed, thống kê, tiêu chí hay loại trừ. Lượt 81 vẫn version-uncertain. Block 41 vẫn mixed-runner-version. Xem phụ lục A2 cho chính sách phân tích. Các bảng độ nhạy theo cơ chế readiness vẫn chia ở mốc A2, có nhãn bản vá riêng từ 124. Không kiểm định trước khi kiểm toán đủ 828 lượt.
