# Runner A2 · khóa khởi tạo phiên Watch

Đọc [A2](AMENDMENT.md), [A1](../evaluation-a1/AMENDMENT.md) và [protocol RC2](../evaluation/PROTOCOL.md) trước khi sử dụng. Tách dữ liệu khởi tạo, phép thử đảo thứ tự kết nối và dữ liệu nghiên cứu. Không đưa kho mẫu, profile, khóa máy hay telemetry vào Git.

## Dựng và xác minh

Từ thư mục chiến dịch, chuẩn bị một thư mục a2 mới theo hướng dẫn [A1](../evaluation-a1/README.md) với clone ở a2/runner, các bản build ở a2/work, browser riêng ở a2/bins và môi trường Python của RC2. Không dùng symlink tới Chrome hệ thống. Các thư mục evaluation-runtime-* chỉ tồn tại trong clone lab cục bộ. Giữ nguyên các clone RC2, A1 và raw gốc. Chạy một lần trong clone mới.

~~~sh
source ops/env
PY=py/bin/python3
BASE=a2/runner/docs/research/experiments
Q="$BASE/evaluation-a2"
B="$BASE/evaluation-runtime-a2"
"$PY" -B "$BASE/evaluation-a1/build.py" install
"$PY" -B "$Q/materialize.py" install
"$PY" -B "$Q/materialize.py" verify
S7_WORK="$PWD/a2/work" node --test "$B/tests/runner.test.mjs" "$B/readiness.test.mjs"
"$PY" -B "$B/tests/test_analysis.py"
"$PY" -B "$BASE/evaluation-a1/test_pair.py"
"$PY" -B "$Q/test_campaign.py"
~~~

materialize.py áp dụng các thay đổi có kiểm tra vị trí trên bản A1 đã xác minh. Không tái tạo release.json để vượt kiểm tra. Đối chiếu SHA-256 với bản khóa và kiểm tra git HEAD trong supervisor. release.json khóa các tệp runtime, phiên bản browser, lịch, probe và các adapter. Commit Git còn khóa script dựng, kiểm toán và các test bên ngoài runtime.

## Tiền kiểm

Không chạy song song hai lab. Dùng nguồn AC, caffeinate, Docker Desktop, các image đúng digest và dung lượng trống theo RC2. Mỗi lần khởi tạo dùng PostgreSQL tmpfs được xác minh, gateway netem và LiveKit riêng.

~~~sh
mkdir -p a2/preflight
caffeinate -dis node "$B/preflight.mjs"
"$PY" -B "$Q/verify_preflight.py" a2/preflight/trials
caffeinate -dis node "$Q/browser-race.mjs"
~~~

Lịch tiền kiểm độc lập gồm 18 tổ hợp A/B/C × 2/4/6 × controlled D300 hoặc YouTube thật N0. Ba lượt controlled D300 N6 chạy toàn bộ core với cùng thời lượng. 15 lượt còn lại chỉ kiểm tra vào phòng và khởi động playback của tất cả client. Chúng dùng warm-up 2,2 giây và dừng sau baseline cùng 2,2 giây quan sát. Xác minh click khi connected, emit, ACK, player ready, sample PLAYING đúng video và số frame đã giải mã ở mỗi client YouTube. Chỉ công nhận preflight khi tất cả lượt đã đóng và kiểm tra đạt. Lệnh từ chối ghi đè thư mục trials. Không dùng thời lượng hoặc chỉ số của các lượt này làm kết quả nghiên cứu.

browser-race.mjs dùng 2 client, giữ phản hồi CONNECT ở lớp Socket.IO trước khi cho qua. Kiểm tra thao tác kiểu cũ bị bỏ qua, sau đó thử guard trên cả host và member trong lab khác. Test không tạo slot chính thức và không thay đổi cấu hình netem.

## Thu thập và kiểm toán

Root có ba kho raw, a1/raw và a2/raw. Tạo riêng schedule.json cho A2 với danh sách 828 slot ban đầu, hash driver và SHA-256 release A2. Kiểm toán trước khi chạy. Bản đọc từ chối slot ngoài giai đoạn, lỗ hổng, nhầm phiên bản, ghi trùng và dữ liệu preflight. Mỗi lần resume phải kiểm tra cả seal, checkpoint và trạng thái supervisor cục bộ. Lượt 123 kết thúc phần còn lại của block 41. Các block sau có tối đa 3 lượt mới. Không dùng launcher A1 để chạy tiếp.

~~~sh
"$PY" -B "$Q/campaign.py" audit "$PWD"
./s7-a2 status
./s7-a2 resume
./s7-a2 log
~~~

s7-a2 là launcher cục bộ của chiến dịch trên Mac, dùng launchd và caffeinate. Dừng có kiểm soát bằng `./s7-a2 stop`, chờ PAUSED hoặc REVIEW. Không khởi tạo lại slot có thư mục, kể cả interrupted. Khi có lỗi, giữ failed và dừng kiểm tra. Bản A2 ghi thêm diagnostic trong events.jsonl. Chỉ sử dụng dữ liệu này để chẩn đoán. File summary chính được tính bằng logic RC2 sau khi loại đúng loại sự kiện diagnostic bổ sung.

Sau đủ 828 slot, supervisor chạy audit-complete và tạo checksum raw. Chỉ dùng analyze-complete trong giai đoạn tổng hợp đã duyệt, với thư mục đích mới. Lệnh đó kiểm toán đủ ba kho trước khi tính các chỉ số và bảng nhạy cảm. Bảng theo runner chỉ chứa block đồng nhất. Bảng without-41 bỏ nguyên ba slot của block giao phiên bản. Bảng chính giữ nguyên mọi slot và quy tắc dữ liệu thiếu.

~~~sh
"$PY" -B "$Q/campaign.py" audit-complete "$PWD"
"$PY" -B "$Q/campaign.py" analyze-complete "$PWD" "$PWD/final-analysis"
~~~
