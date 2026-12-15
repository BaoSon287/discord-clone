# Tái lập pilot Slice 7

## Phân tích lại gói đã bàn giao

Chạy từ repository root với Python 3.10 trở lên. Bộ phân tích kiểm tra SHA-256 từng file, so sánh CSV và JSON, ghép mẫu, rồi tính thống kê. Hàng `run-summary` được tạo vào lúc bấm xuất nên hai định dạng có timestamp tổng kết khác nhau. Các trường còn lại được đối chiếu.

Khoảng trước thao tác tối đa 250 ms chỉ dùng để ghép mốc bắt đầu disconnect từ clock đã hiệu chỉnh với mốc đóng socket của driver. Mốc khôi phục và khung hội tụ vẫn phải nằm trong cửa sổ sau đóng socket. Fixture kiểm tra sai số ghép này.

```sh
work="$(mktemp -d)"
evidence=docs/research/experiments/slice-7-pilot
(cd "$evidence" && shasum -a 256 -c SHA256SUMS)
unzip "$evidence/raw-pilot.zip" -d "$work/raw"
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s docs/research/experiments -p 'test_analyze_pilot.py'
python3 docs/research/experiments/analyze-pilot.py "$work/raw" "$work/derived"
python3 -m venv "$work/plots"
"$work/plots/bin/python" -m pip install matplotlib==3.10.9
"$work/plots/bin/python" docs/research/experiments/plot-pilot.py "$work/derived"
for file in summary.csv summary.json per-run.csv actions.csv timeseries.csv pairs.csv; do
  cmp "$evidence/$file" "$work/derived/$file" || exit 1
done
```

`actions.csv` có dòng cho mỗi thao tác theo kế hoạch, kể cả thao tác lỗi hoặc thiếu bằng chứng. `per-run.csv` dùng cùng thống kê nhưng chia theo run, còn `summary.csv` gộp các quan sát hợp lệ theo điều kiện. P95 gộp tính trên các giá trị gốc đã gộp. `summary.json` chứa phân phối theo thao tác và lý do mất mẫu. `timeseries.csv` dùng để vẽ drift. `pairs.csv` giữ mỗi cặp riêng với chênh lệch thời điểm lấy mẫu. Các thống kê thời gian và vị trí trong CSV/JSON dùng mili giây, trừ `clientMinutes` và tần suất Hard Seek. `clientMinutes` tính đủ cửa sổ 10 giây từ mốc driver, trong khi hội tụ Play/Pause/Seek dùng mốc server chấp nhận lệnh. Dữ liệu fixture trong unittest chỉ kiểm tra công thức.

Hai PNG được tái tạo từng byte khi dùng cùng môi trường tạo hình. Trên hệ khác, phiên bản hoặc font dùng để render có thể làm thay đổi byte PNG. Khi đó đối chiếu bảng, nội dung hình và đơn vị. `SHA256SUMS` xác minh các file đã bàn giao.

## Thu một lượt mới

1. Dùng app tại base SHA được ghi trong manifest và Node 24. Chạy `npm run generate` theo README. Xác minh instance PostgreSQL test riêng đã áp dụng đủ migration hiện hành. Pilot tạo tài khoản và server thử nghiệm bằng API.
2. Khởi động LiveKit self-host `v1.13.11` với cổng 7880/7881/7882 trên loopback theo README. Cấu hình credential tạm thông qua environment và webhook local tới `http://host.docker.internal:14306/api/livekit/webhook` nếu dùng Docker Desktop. Tránh tái sử dụng tài khoản LiveKit Cloud.
3. Chạy backend với `PORT=14306`, `CLIENT_ORIGIN=http://localhost:15176`, URL của test DB đã xác minh, JWT secret thử nghiệm và LiveKit local. Khởi động Vite ở chế độ development để hiện recorder.

```sh
VITE_API_URL=http://localhost:14306 npm run dev --workspace client -- --host 127.0.0.1 --port 15176 --strictPort
```

4. Cài Playwright ngoài repository. Runner thu metadata máy bằng lệnh macOS và dùng Chrome theo đường dẫn mặc định hoặc `WATCH_PILOT_CHROME`. Giữ thứ tự và số lần lặp trong [giao thức](slice-7-protocol.md). Giữ nguyên manifest nếu lượt bị gián đoạn hoặc thiếu export.

```sh
tools="$(mktemp -d)"
npm install --prefix "$tools" --save-exact playwright@1.65.1
new_raw="$(mktemp -d)"
WATCH_PILOT_TOOLS="$tools" node docs/research/experiments/run-pilot.mjs "$new_raw" 2 baseline s7-2-b1
```

Các giá trị tương ứng cho tham số mạng là `baseline` và `delay`. Dùng mã lượt mới cho mỗi lần chạy. Sau khi thu mẫu, tắt các tiến trình lab theo quyền đã cấp và giữ nguyên database test.
