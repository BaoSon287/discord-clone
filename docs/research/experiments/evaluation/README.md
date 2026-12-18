# Slice 7 · Đánh giá đồng bộ Watch Party

**Tiền kiểm. Chưa phê duyệt thu mẫu chính thức.** Tách riêng toàn bộ thư mục đầu ra theo phiên bản runner. Không ghép số liệu preflight, fixture, pilot cũ hoặc YouTube vào hai kiểm định chính. Mỗi lần chạy tạo một cụm tạm, tài khoản tổng hợp, profile Chrome và server mới. Lịch 828 ô được sinh để kiểm tra thiết kế.

## Thiết kế cố định

| Tầng | Điều kiện | N | Block mỗi ô | Số lượt |
|---|---|---|---:|---:|
| Controlled | N0 D50 D150 D300 J150 L1 L3 L5 | 2, 4, 6 | 6 | 432 |
| Controlled | R F | 4, 6 | 24 | 288 |
| YouTube thật | N0 D150 R F | 2, 4, 6 | 3 | 108 |

Một block có cùng môi trường, N, victim, cấu hình và seed, chạy lần lượt A/B/C theo thứ tự ngẫu nhiên cân bằng. Seed lịch 20261218. Sáu hoán vị mỗi sáu block, ba hoán vị vòng luân phiên chiều cho YouTube. Phân bổ qua ít nhất hai ngày và giữ trọn block trong một ca. TCP thực, thời điểm browser và media bên ngoài không thể tái tạo bit theo seed.

* A là baseline dẫn xuất từ C. Lệnh mới, snapshot ban đầu và khôi phục lệnh lỡ vẫn hoạt động. Heartbeat chỉ giữ liveness. Tắt correction vị trí định kỳ và theo drift. Không yêu cầu phát lại do realign cùng revision.
* B dùng 212b18fd0dce7b91bccb4e18d24344c0927ab26b. C dùng 53fd29167589f73d7454c6d533310193f9094bfb. Chỉ hai module runtime phía client khác nhau giữa hai SHA. Nạp từ archive qua Vite trước compile, giữ nguyên backend C và hợp đồng. Kiểm hash trước probe, sau adapter và sau probe. B–C đo tác động của cả bản sửa. Không quy toàn bộ cho clock.
* Controlled thay riêng API player trong phiên lab. Đồng hồ local, tốc độ lệch từ −100 đến +100 ppm, latency 65–109 ms cố định theo seed và client. Chỉ vào trạng thái mới từ lệnh hoặc callback bất đồng bộ. Không đọc server target để sửa vị trí. Mô hình này cần đối chiếu trace bổ sung trước thu. CUED (5) khác PAUSED (2). REPLACE_VIDEO có thể đúng video và vẫn chưa có bằng chứng PAUSED.
* YouTube thật dùng Chrome headed thông thường với CDP loopback, profile tạm, viewport 1280×900, mic tắt và fake media. Không headless, không tắt chính sách autoplay. Ghi gesture lúc khởi tạo, dropped frames qua HTMLVideoElement nếu đọc được. Video chính M7lc1UVf-VE, thay bằng LXb3EKWsInQ cuối core. Không đổi playback rate. R-03 Soft Sync, periodic correction thuần, chi phí riêng của revision, WAN thật và khả năng mở rộng nhiều máy vẫn **chưa đánh giá**.

## Tái lập trên macOS Apple Silicon

Dùng Node 24.22.3, Chrome 159.0.8154.60, Playwright 1.65.1, Python 3.14.6 và Docker Desktop. Đóng ứng dụng tải nặng nếu cần. Dành 15–25 GiB trống. Chạy tại thư mục này. Cần git objects của B và C. Chỉ dùng thư mục trống ngoài checkout. Không dùng .env, dữ liệu thật hay credential bên ngoài.

~~~sh
export LAB="$(mktemp -d)"
export S7_WORK="$LAB/work"
python3 -m venv "$LAB/venv"
PY="$LAB/venv/bin/python3"
"$PY" -m pip install -r requirements.lock
node prepare-builds.mjs "$S7_WORK"
docker build -t watch-eval-net:1 network
S7_WORK="$S7_WORK" node --test tests/runner.test.mjs
"$PY" -B tests/test_analysis.py
"$PY" -B network/calibrate.py "$LAB/udp"
"$PY" -B tools/check_network.py "$LAB/udp" "$LAB/echo"
node schedule.mjs official > "$LAB/planned.json"
node run.mjs "$S7_WORK" "$LAB/smoke" preflight 3 1
~~~

Chuẩn bị dùng git archive, npm ci --engine-strict và npm run check trong C với DB giả không lắng nghe. Playwright ở prefix tách biệt, kiểm integrity hai tarball và version. PostgreSQL 17 và LiveKit 1.13.11 khóa theo digest. Khi chạy, chỉ nạp SQL archive vào PostgreSQL tmpfs vừa tạo, sau kiểm tra tên DB test, cổng ngẫu nhiên, system identifier qua hai đường và public rỗng. Không truy cập PostgreSQL development. Cần các cổng 3031, 5188, 7890–7892, 15000–15005 rảnh. Gateway tự tạo chỉ có NET_ADMIN trong namespace container. Không chạy nhiều runner cùng lúc. Kiểm tra docker ps nếu máy mất điện hoặc bị kill cứng. Chỉ xử lý đúng container s7- của lượt bị gián đoạn.

Hai số cuối là tối đa bao nhiêu lượt mới và slot bắt đầu của preflight. Slot 1–3 là R2, 4–6 là F4, 7–9 là R6, 10 là F2 YouTube C, 11 là D150 core C2. Đánh giá tài nguyên sau từng nhóm trước khi tăng N. Dừng nếu memory pressure tăng liên tục, thiếu dung lượng hoặc mất timer quá 5%. Không suy từ controlled sang tải giải mã YouTube. Không tự chạy tiếp qua cảnh báo. Mỗi lần resume đọc cùng schedule và hash nguồn. Bỏ qua mọi thư mục attempt đã tồn tại kể cả lượt hỏng. Lượt có attempt nhưng thiếu manifest là interrupted. Giữ cả JSONL dở dang. Lần kiểm tra lại hạ tầng chỉ được lặp cả block tối đa một lần ở thư mục mới sau khi tìm nguyên nhân, liên kết với lượt cũ trong sổ chạy. Không lặp để thay kết quả bất lợi. Chế độ chính thức có khóa riêng và cần phê duyệt trước.

~~~sh
"$PY" -B tools/validate.py "$LAB/smoke"
"$PY" -B tools/analyze.py "$LAB/smoke" "$LAB/tables"
"$PY" -B tools/charts.py "$LAB/tables" "$LAB/plots"
(cd "$LAB/tables" && shasum -a 256 -c SHA256SUMS)
~~~

Tạo thư mục derived mới mỗi lần phân tích. Lưu schedule, attempt, manifest, SHA-256, raw JSONL, CSV, cấu hình, phiên bản code và mọi lỗi bên ngoài repository. CSV raw dùng danh sách cột từ schema/event.json. Giá trị vắng hoặc null để trống, mảng trial là chuỗi JSON. JSONL giữ kiểu gốc. Không lưu email, mật khẩu, socket payload, token, session ID, header, HAR hay URL ký. Các mã p1…p6 chỉ có nghĩa trong một run. Tránh đưa profile trình duyệt vào gói bằng chứng.

## Đường truyền và kịch bản

Dùng TCP relay hai chặng qua loopback Linux. Mỗi client có hai hàng đợi tc netem riêng, seed cộng số lane. Bộ lọc dport cho chiều lên và sport cho chiều xuống. Chỉ WebSocket Watch đi qua gateway. N0 không thêm delay. D50/150/300 thêm 25/75/150 ms mỗi chiều. J150 thêm biến thiên chuẩn 20 ms trên nền 75 ms. L1/3/5 mất gói IP độc lập từng chiều ở nền 75 ms. Đếm gói thực và giọt rơi trên qdisc. TCP có thể truyền lại. Mất gói khác mất message. Gateway cố định một CPU ảo và nhịp đánh thức 0,5 ms giống nhau mọi profile để hạn chế coalescing khi VM nhàn rỗi. Không đổi delay nhắm đích. Kiểm lại ở từng phiên bằng 2.000 datagram mỗi chiều và echo hai chiều độc lập. Dung sai tăng RTT ±max(10 ms, 10% mục tiêu). Đối chiếu loss Wilson 99% và sd jitter 15–25 ms. Không dùng tổng hai median một chiều làm RTT.

* Core khởi động N−1 trong Watch, N trong Voice, warm-up 10 s, PLAY thiết lập, late join, PAUSE, SEEK 20 khi dừng, PLAY, SEEK 120, SEEK 30, reconnect, đổi video. Chờ hơn 10 s sau từng mốc. PLAY thiết lập không tính vào tám cơ hội.
* Một tác động trong mỗi R/F. R đóng WebSocket Watch của một member và trì hoãn phản hồi ứng dụng 3.700 ms trong 8 s giữ FIFO. F tua đến 600 s, giữ player hoặc yêu cầu media của member tối đa 4.800 ms. Ghi callback thực tế. Khi không tạo được tác động, báo no-impact và giữ mẫu số kế hoạch. Theo dõi ≥20 s sau tác động. YouTube R/F thêm 60 s phát trước tác động. Smoke rút warm-up còn 2,2 s, R/F quan sát sau mốc 12,8 s. Không dùng runtime smoke nguyên xi cho đủ 828 lượt.

## Chấm điểm

Đồng hồ riêng dùng performance.timeOrigin + performance.now. Lấy năm vòng CDP/IPC với từng peer trước, giữa và sau mỗi lượt. Chọn vòng có biên nhỏ nhất, ánh xạ theo lần hiệu chuẩn gần nhất. Biên là nửa RTT trừ xử lý, cộng 1 ms cho lượng tử hóa. Gắn cờ trên 25 ms. Đây là ước lượng trên cùng máy. Không chứng nhận độ chính xác UTC hay liên máy. Đo RTT ứng dụng riêng bằng (t3−t0)−(t2−t1), offset server trừ client bằng ((t1−t0)+(t2−t3))/2. Lưu RTT âm, timeout, clock đang chờ và mẫu được chọn.

Dự đoán PLAY bằng base + max(0, t−anchor), PAUSE bằng base, giới hạn theo thời lượng. Drift có dấu bằng vị trí quan sát trừ tham chiếu. Kiểm tra đúng party, revision, video thực và trạng thái. MAE trung bình đều các client có mẫu, báo peerCount. Báo riêng percentile nội suy tuyến tính tại (n−1)p, SD mẫu, phần ổn định và chuyển tiếp. Ghép khung nửa mở rộng 500 ms, chọn gần tâm nhất, không dùng lại. Hai khung liên tiếp đủ N và từng client liên tiếp, PLAY tiến lên, từng sai số tuyệt đối và max−min ≤1.500 ms. Ghi skew, đối chiếu thêm skew ≤100 ms. Mốc xác nhận ở tâm khung thứ hai. ACK, cue và lời gọi seek không tự chứng minh hội tụ.

Thời gian từ server accepted với lệnh, từ marker driver với late join/reconnect và từ release với F. Cần snapshot join mới, reconnect cần generation mới. Chỉ công nhận nếu quan sát đủ cửa sổ 10 s. Không tính timeout thành thành công. Báo thời gian giới hạn 10 s cho timeout thực sự, tách wrong-target, blocked, lỗi player, thiếu bằng chứng và hỏng lab. Tần suất Hard Seek dùng tổng seekTo trong các cửa sổ quan sát đủ chia tổng client-phút của các cửa sổ. Ghi riêng correction theo drift và số từ marker driver. Mọi khoảng mất mẫu vẫn truy được trong raw, kể cả trước rejoin.

* H1 chính kiểm tra C giảm xác suất tua lùi ngoài ý muốn so với B trên member bị R. Trong 10 s, một lời gọi seek/load lùi ≥500 ms cần bằng chứng callback hoặc mẫu trong 2 s sau. Loại correction hợp lệ khi hai mẫu liên tiếp vượt trước đích >1.500 ms và kéo về đúng đích. Thiếu bằng chứng trả về không xác định. Ghi riêng độ nhạy 250/1.000 ms. Báo rejoin thất bại và tình trạng player cùng H1.
* H2 chính kiểm tra C tăng xác suất hội tụ cả nhóm trong 10 s sau release so với A ở F có buffering xác nhận. Báo đồng thời theo tất cả cơ hội và số trường hợp có tác động thật.
* Hai kiểm định McNemar exact hai phía trên cặp có kết cục, Holm trong cùng gia đình 0,05. Hiệu số điểm phần trăm theo N và trọng số 1/2 mỗi tầng 4/6. Bootstrap percentile 95% lấy lại nguyên block trong mỗi tầng 10.000 lần. Không dùng heartbeat, client, cặp vị trí hoặc frame làm lượt độc lập. Báo biên tốt/xấu khi thiếu block. Không kết luận khẳng định nếu thiếu 48 block mỗi giả thuyết, sai nguồn, có lỗi phiên bản, độ nhạy đảo dấu hoặc cải thiện do player ngừng chạy. Mốc thực hành 10 điểm phần trăm. Kiểm tra theo ngày và sai số clock trước kết luận. Không diễn giải CI bootstrap suy biến là chắc chắn. Không kết luận tương đương từ kết quả chưa đủ bằng chứng.

## Vận hành Final Preflight

Đọc [giao thức và kế hoạch phân tích đã khóa](PROTOCOL.md) cùng [manifest bản chạy](release.json). Các lệnh dưới dùng biến môi trường từ phần thiết lập. Giữ LAB và S7_WORK qua mọi lần resume. Trên máy khác cần dựng lại môi trường và kiểm tra phiên bản trước khi dùng. Chỉ chạy từng khối khi tài nguyên đạt yêu cầu. Docker và Chrome phải có đủ thời gian đóng trước khi mở khối sau.

~~~sh
node freeze.mjs verify "$S7_WORK"
node tests/browser-check.mjs "$S7_WORK" integration
node tests/browser-check.mjs "$S7_WORK" faults "$LAB/faults"
node tests/browser-check.mjs "$S7_WORK" overhead "$LAB/probes"
caffeinate -i node run.mjs "$S7_WORK" "$LAB/readiness" readiness 1 1
~~~

| Slot readiness | Mục đích |
|---|---|
| 1 | YouTube C, bốn client phát 910 s sau xác nhận PLAYING, sau đó R |
| 2 | YouTube C, sáu client F sau khi máy vượt kiểm tra 4 client |
| 3–5 | Block R controlled 4 client, toàn bộ thời lượng chính thức, vẫn là tiền kiểm |
| 6–9 | J150, L1, L3, L5 với 2 client controlled, WebSocket thật, SEEK 120, PAUSE và PLAY, đủ ba cửa sổ |
| 10 | YouTube thật N0 2 client, toàn bộ core, kiểm tra CUED |
| 11 | Controlled F 6 client để đối chiếu YouTube |
| 12–13 | Kiểm tra dừng và resume nếu cần |

Hai tham số cuối là số lượt mới tối đa và slot bắt đầu. Ví dụ sau khi kiểm tra tài nguyên, dùng các lệnh riêng cho từng nhóm.

~~~sh
caffeinate -i node run.mjs "$S7_WORK" "$LAB/readiness" readiness 1 2
caffeinate -i node run.mjs "$S7_WORK" "$LAB/readiness" readiness 3 3
caffeinate -i node run.mjs "$S7_WORK" "$LAB/readiness" readiness 4 6
caffeinate -i node run.mjs "$S7_WORK" "$LAB/readiness" readiness 2 10
~~~

Dùng Ctrl+C một lần hoặc SIGTERM đúng PID Node. Chờ runner đóng lab và lưu manifest. Không dùng kill -9 làm cách dừng thường lệ. Chạy lại cùng lệnh và cùng đường dẫn sẽ bỏ qua slot đã có thư mục, kể cả interrupted và failed, rồi tiếp tục slot chưa chạy. Giới hạn đếm lượt mới kể từ lần gọi hiện tại nên cần giảm số lượt còn lại nếu chỉ muốn hoàn tất một block. Nếu thay đổi checksum runner, phải dùng thư mục mới. Không xóa attempt để làm lại. Không xóa container khác hoặc bất kỳ volume demo nào.

Theo dõi bằng cửa sổ Terminal riêng, với cùng giá trị LAB. Xem pressure, swap và tốc độ tăng file. Tìm cờ capacity, scheduler, lỗi player và gói rơi theo từng chiều. RTT ứng dụng lấy từ clock, không thay bằng số ms cấu hình. RetransSegs là delta toàn namespace gateway, gồm cả các chặng relay.

~~~sh
sysctl -n kern.memorystatus_vm_pressure_level
sysctl -n vm.swapusage
docker stats --no-stream
du -sh "$LAB"
find "$LAB/readiness" -name events.jsonl -exec tail -n 1 {} \;
"$PY" -B tools/validate.py "$LAB/readiness"
"$PY" -B tools/analyze.py "$LAB/readiness" "$LAB/qc"
"$PY" -B tools/charts.py "$LAB/qc" "$LAB/qc-figures"
~~~

Chỉ chạy phân tích sau khi runner kết thúc. Khi phân tích lại, chọn thư mục đầu ra chưa tồn tại. Bộ kiểm tra integration tạo DB tạm hoàn toàn mới, đối chiếu cluster qua container và đường host, chạy npm run check và script integration riêng trong archive C rồi gỡ đúng container tạm. Bộ faults chủ động giữ một ACK Play quá timeout 12 s trong khi member Pause, sau đó phát lại dữ liệu cũ vào listener. Bộ overhead so sánh hai lần tối thiểu và hai lần gắn probe theo thứ tự tối thiểu/đầy đủ/đầy đủ/tối thiểu, 15 s mỗi lượt trên C controlled 2 client. Cùng gateway, instrumentation của app gốc, điểm đo CDP và tải PLAY. Ghi TaskDuration, ScriptDuration, CPU driver và vị trí từng client. Đo này không ước lượng chi phí giải mã YouTube, thao tác dày hoặc mọi tải.

### Bảo vệ ma trận chính thức

Lịch official có thể xuất và kiểm tra độc lập bằng node schedule.mjs official. Đây chỉ là tạo lịch. Sau phê duyệt riêng mới dùng chế độ official với thư mục trống hoàn toàn khác, khóa môi trường S7_APPROVED và giới hạn ba lượt mỗi block. Runner đối chiếu release.json trước mỗi lượt chính thức. Analysis đối chiếu lại bản khóa và adapter. Nếu đổi bất kỳ nguồn runner, file schema, công cụ phân tích, test, ma trận hoặc PROTOCOL.md, verification phải thất bại. Không cập nhật khóa giữa chiến dịch. Bản 576 cần một lần phê duyệt và khóa lịch riêng.
