# Runner A1 · chuyển trình duyệt sau block 27

Xem [phụ lục được duyệt](AMENDMENT.md). Thư mục này nằm cạnh evaluation để giữ nguyên mã và khóa RC2. Dùng một clone lab riêng, có đủ git object B và C. Không build vào checkout ứng dụng. Không đưa ZIP, bundle, raw, manifest từng lượt hay profile vào Git.

## Chuẩn bị

Từ gốc chiến dịch có raw/ của E0, tạo a1/ riêng. Chuẩn bị a1/work theo [hướng dẫn RC2](../evaluation/README.md), với archive B, C đã kiểm tra, dependencies và Playwright đã khóa. Có thể sao chép work đã xác minh. Đặt clone tại a1/runner. Đặt ZIP của Google vào a1/bins/cft112.zip sau khi đối chiếu SHA-256 ở phụ lục. Dùng ditto -x -k để bung ZIP vào a1/bins/cft112. Không di chuyển hoặc đổi tên app trong bundle.

Từ gốc chiến dịch, dùng Node 24.22.3, Python 3.14.6 với requirements.lock của RC2 và Docker Desktop. build.py install chỉ chạy một lần. Lệnh tạo evaluation-runtime-a1 bên cạnh evaluation, không ghi đè thư mục đã có. Không stage thư mục runtime. RC2 và A1 đều kiểm tra hash nguồn. Quá trình tạo chỉ thay đổi vị trí và kiểm tra browser, mã release, ranh giới thu và kiểm tra metadata. Các adapter, scenario, các probe, gateway, lịch và công thức thống kê không đổi.

~~~sh
A1=a1/runner/docs/research/experiments/evaluation-a1
RUN=a1/runner/docs/research/experiments/evaluation-runtime-a1
python3 -B "$A1/build.py" install
python3 -B "$A1/build.py" verify
python3 -B "$A1/test_pair.py"
node "$RUN/schedule.mjs" official | cmp - plan.json
~~~

## Vận hành

Giữ nguyên raw/ và checkpoint-081. Thư mục a1/raw/ dùng cùng danh sách 828 slot nhưng có driver và hash release của A1. Nếu chuẩn bị trước lần chạy, tạo riêng schedule.json gồm driver, list và release theo run.mjs. Không sao chép attempt vào a1/raw/. Bộ điều phối phải kiểm tra checksum E0, khóa môi trường, đúng nguồn điện và pressure, không có lab khác, xác minh prefix liên tục trước khi gọi. Dùng một tiến trình duy nhất với caffeinate, biến S7_APPROVED=828-approved và giao diện run.mjs như RC2, work và raw của a1. Giới hạn lượt mới mỗi lần gọi bằng số slot còn lại trong block đang mở. Driver bỏ qua 81 slot đầu và các thư mục đã có. Xem xét lỗi trước khi tiếp tục. Không chạy bản gốc với browser thay thế.

Ở máy thu, s7 status, s7 log, s7 stop và s7 resume áp dụng cho toàn chiến dịch. Stop đợi ranh giới block. Lưu seal cho từng attempt, checkpoint sau từng block, đối chiếu toàn bộ định kỳ và khi resume. Dữ liệu validation không được đặt trong hai thư mục raw. Chỉ gọi audit khi runner đã đóng lượt và kiểm tra checkpoint. Lệnh audit-complete yêu cầu đủ 828 slot đã mở, vẫn phản ánh failed và interrupted.

~~~sh
python3 -B "$A1/paired.py" audit .
python3 -B "$A1/paired.py" audit-complete .
~~~

Không dùng analyze.py của riêng một giai đoạn để phân tích chính thức. Sau khi hoàn tất và duyệt kiểm toán, paired.py analyze-complete . THU_MUC_MOI kiểm toán lại trước khi gọi các hàm đo và đối chiếu RC2. Đầu ra có bảng từng lượt, thao tác, thống kê chung, E0 và E1 riêng. Thực hiện phân tích nhạy cảm theo phụ lục trước diễn giải. Không dùng thiếu dữ liệu để suy diễn thành công.

## Tiền kiểm

Bản validation tách biệt có 12 lượt ghi đủ sau một lần dừng do pressure ở thiết lập Voice. Cả ba adapter chạy với controlled R4, F6, YouTube D150 hai client và F bốn client. CUED được giữ là thiếu bằng chứng. Không chuyển các lượt này sang E1. Bộ thử test_pair.py chỉ dùng dữ liệu tổng hợp tạm để kiểm tra hai trình đọc, từ chối nhầm phiên bản, gap, trùng, validation và phân tích sớm.
