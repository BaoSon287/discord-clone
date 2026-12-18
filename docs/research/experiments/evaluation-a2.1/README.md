# Vận hành bản vá A2.1

Đọc [phạm vi A2.1](AMENDMENT.md), [A2](../evaluation-a2/README.md) và [protocol](../evaluation/PROTOCOL.md). Giữ nguyên clone và dữ liệu RC2 (1–81), A1 (82–122), A2 (123). Dùng clone sạch ở a21/runner, work, bins và browser.lock.json riêng trong a21 theo [hướng dẫn A1](../evaluation-a1/README.md). Không dùng Chrome hệ thống. Bỏ qua evaluation-runtime-* trong .git/info/exclude của clone lab. Các lệnh dưới đây chạy từ root chiến dịch trên máy lab đã cấu hình.

## Dựng trong clone mới

~~~sh
source ops/env
PY=py/bin/python3
BASE=a21/runner/docs/research/experiments
Q="$BASE/evaluation-a2.1"
RUN="$BASE/evaluation-runtime-a2.1"
"$PY" -B "$BASE/evaluation-a1/build.py" install
"$PY" -B "$BASE/evaluation-a2/materialize.py" install
"$PY" -B "$Q/patch.py" install
"$PY" -B "$Q/patch.py" verify
~~~

patch.py tạo run.mjs mới từ nguồn A2 xác minh theo SHA-256, giữ nguyên run.mjs gốc để tái lập lượt 123. release.json khóa driver, supervisor, adapter và lịch. Commit Git khóa thêm ledger, trình kiểm toán và test. Manifest cục bộ khóa cả controller lẫn bằng chứng preflight. Dừng nếu sai hash, không tạo lại release để vượt kiểm tra.

## Hồi quy và tiền kiểm độc lập

~~~sh
node "$Q/test-batches.mjs" matrix
"$PY" -B "$Q/test_supervisor.py" -v
S7_WORK="$PWD/a21/work" node --test "$RUN/tests/runner.test.mjs" "$RUN/readiness.test.mjs"
"$PY" -B "$RUN/tests/test_analysis.py"
"$PY" -B "$BASE/evaluation-a1/test_pair.py"
"$PY" -B "$BASE/evaluation-a2/test_campaign.py"
"$PY" -B "$Q/test_audit.py"
"$PY" -B "$Q/test_cli.py"
mkdir -p a21/preflight
caffeinate -dis node "$RUN/preflight.mjs"
"$PY" -B "$Q/preflight.py" a21/preflight/trials
~~~

Ma trận gồm 829 vị trí con trỏ (kể cả hết lịch) × 3 giới hạn, trong đó 2.121 trường hợp từ đầu A2. Test supervisor chạy Node thật với workload mô phỏng trong thư mục tạm. Test CLI dùng bản sao APFS của lab và STOP cố định trước khi reserve. Tiền kiểm riêng theo thiết kế A2 gồm 3 lượt controlled D300 với 6 client đủ thời lượng core và 15 lượt thử khởi động. Trong đó có 9 lượt YouTube thật N0. Giữ tiền tố a2-preflight để bảo toàn fixture. Không nhập bất kỳ lượt nào trong số này vào kho chính thức.

## Thu thập và kiểm toán

Tạo a21/raw/schedule.json từ danh sách gốc, driver và hash release A2.1. Xác minh checkpoint 123, các seal, inventory và manifest trước khi chạy. Controller trên máy lab dùng supervisor.py và ledger.py. Chỉ dùng launcher A2.1 sau khi khóa manifest. Giữ máy cắm điện, mở nắp và Docker Desktop hoạt động.

~~~sh
"$PY" -B "$Q/audit.py" audit "$PWD"
./s7-a21 resume
./s7-a21 status
./s7-a21 log
~~~

Lệnh ./s7-a21 stop yêu cầu dừng sau lượt đang mở. Đợi PAUSED và checkpoint rồi mới tắt máy. Dùng resume để chạy tiếp. Nếu REVIEW, giữ nguyên mọi attempt và kiểm toán log trước khi quyết định tiếp tục. Không chạy song song hoặc gọi CLI official thủ công. Mỗi batch chỉ lấy phần còn lại của cùng blockId. Ví dụ sau 123 chọn 124–126, sau 124 chọn 125–126, sau 125 chọn 126, sau 126 chọn 127–129. Không mở lại lượt đã seal, kể cả failed.

Khi đủ 828 lượt, chạy audit-complete trên cả bốn kho trước khi dùng analyze-complete với thư mục đầu ra mới. Chỉ thực hiện phân tích theo kế hoạch sau khi kiểm toán hoàn tất. Không dùng số liệu tạm thời để kiểm định H1/H2 hoặc quyết định thay đổi lịch.
