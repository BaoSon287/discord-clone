# Slice 7 · Phụ lục A1 đã duyệt ngày 18/12/2026

RC2 tại 2f2caa8d377eb503fc173bb3053185f336b5d0fd giữ nguyên. Xem [giao thức gốc](../evaluation/PROTOCOL.md). Thay đổi môi trường ở ranh giới block do trình duyệt hệ thống tự cập nhật. Không có giả định tương đương giữa hai bản Chrome.

| Giai đoạn | Slot | Block | Trình duyệt |
|---|---|---|---|
| E0 | 1–81 | 1–27 | Google Chrome Stable 159.0.8154.60 ở thời điểm khởi tạo |
| E1 | 82–828 | 28–276 | Google Chrome for Testing 159.0.8154.112, mac-arm64 |

## Nguồn và kiểm toán

[Danh mục chính thức](https://googlechromelabs.github.io/chrome-for-testing/159.0.8154.112.json) trỏ tới [ZIP ARM64](https://storage.googleapis.com/chrome-for-testing-public/159.0.8154.112/mac-arm64/chrome-mac-arm64.zip). Tải độc lập hai lần qua HTTPS, đối chiếu từng byte và hash với bản validation. SHA-256 ZIP là `5e17989f49537c43cc79c976d395f59fdae24d3e5c819922fd7ead662d9ad743`. Khóa tệp thực thi, danh mục 348 mục và symlink, kiến trúc, đường dẫn tương đối cố định từ gốc lab, tên sản phẩm và CLI trước mỗi lượt. Đối chiếu phiên bản CDP khi mở Chrome. Bản này có chữ ký ad hoc, không có TeamIdentifier, kiểm tra codesign sâu toàn bundle không đạt. Không tự ký lại. Hash chứng minh tính nhất quán của bản tải về, không chứng thực danh tính người ký.

Slot 81 chạy từ 14:31:50 đến 14:33:42 UTC+7. Đã qua kiểm tra CLI và CDP .60 lúc khởi tạo. Tệp Chrome trên đĩa thay đổi lúc 14:32:33 giữa Pause và Seek. Không có hash tiến trình hoặc mẫu CDP thứ hai sau đó. Đánh dấu `version-uncertain` trong bảng dẫn xuất, giữ nguyên manifest và kết cục. Không chuyển slot sang E1. Phân tích nhạy cảm bỏ nguyên block 27, không bỏ một arm đơn lẻ.

## Thu thập và phân tích

- Giữ lịch 828 slot, seed 20261218, thứ tự ghép cặp, A/B/C, workload, instrumentation, heartbeat 3 s, lấy mẫu 500 ms, drift và cooldown 1.500 ms, cửa sổ 10 s và quy tắc CUED. Không thêm slot. Dữ liệu readiness tách riêng kể cả lần dừng do pressure. Chỉ hợp nhất khi đọc. Từ chối trùng, sai giai đoạn, sai release hoặc sai thứ tự. Manifest E1 mang phiên bản, hash executable, hash khóa browser và hash release. Không trộn trình duyệt trong block.
- Bảo toàn failed, interrupted, timeout, thiếu bằng chứng và no-impact. Không chạy bù. Giữ 48 block kế hoạch mỗi giả thuyết, H1 C−B với R và H2 C−A với F, controlled N4/N6. Hàm đối chiếu gốc yêu cầu cả ba lượt đủ điều kiện. Vì B ở block 4 không đủ điều kiện, H2 có tối đa 47 block, không thể tuyên bố đạt quy tắc đủ 48. Giữ sổ lỗi trung thực.
- Chỉ sau kiểm toán đủ ma trận mới áp dụng phân tích gốc, bootstrap nguyên block trong tầng N, trọng số bằng nhau, 10.000 lần, McNemar exact và Holm. Không kiểm định giữa kỳ. Báo riêng theo giai đoạn, N, player, profile và arm gồm số cặp đủ và thiếu, cặp bất đồng, độ phủ, sai số clock, timer, lỗi player, autoplay, dropped frames, no-impact. Làm phân tích phụ E1 và bỏ block 27. Chỉ mô tả thay đổi chênh lệch ghép cặp E1−E0 khi có dữ liệu ở cả hai giai đoạn, bootstrap mô tả theo giai đoạn và N. Không thêm kiểm định chính. Nêu rõ ô nhỏ hoặc trống. Lịch có 16/40 tổ hợp player × profile × N xuất hiện ở cả hai giai đoạn. E0 không có R6 controlled. Không quy thay đổi cho riêng phiên bản vì thời gian và dòng trình duyệt cùng thay đổi. Không gộp YouTube với controlled.
