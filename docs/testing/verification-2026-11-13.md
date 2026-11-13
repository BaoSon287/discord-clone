# Biên bản xác minh kỹ thuật – 13/11/2026

## Phạm vi và môi trường

- Thời gian chạy: 21:33:12–21:33:40, 13/11/2026 (UTC+7).
- Branch lúc chạy: `docs/research-audit-2026-11-13`; commit code nền `123dd6b`.
- macOS 27.0.1 (build 26A434), Node.js v26.4.0, npm 11.17.0.
- Dependencies cục bộ đã tồn tại trong `client/node_modules` và `server/node_modules`; đợt này không chạy `npm ci`.
- `server/.env` và `client/.env` tồn tại nhưng không đọc/ghi giá trị vào tài liệu.
- Docker 29.6.1, Docker Compose v5.3.0; không khởi động/reset/migrate database.

## Kết quả script

| Thời gian | Lệnh | Exit | Kết quả |
|---|---|---:|---|
| 21:33:12 | `npm --prefix server run prisma:validate` | 0 | PASS; Prisma schema hợp lệ |
| 21:33:13 | `npm --prefix server run typecheck` | 0 | PASS; `tsc --noEmit` không báo lỗi |
| 21:33:13 | `npm --prefix server run build` | 0 | PASS; `tsc` hoàn tất |
| 21:33:13 | `npm --prefix client run typecheck` | 0 | PASS; `tsc -b --pretty false` không báo lỗi |
| 21:33:14 | `npm --prefix client run lint` | 0 | PASS; `eslint .` không báo lỗi |
| 21:33:15 | `npm --prefix client run build` | 0 | PASS; Vite 8.3.6 build 98 modules |

Client build tạo `dist/index.html` và assets; output lớn nhất được báo là JavaScript 263.72 kB (gzip 83.51 kB). `dist/` đã được ignore và không đưa vào commit.

## Smoke test API

Server được khởi động tạm bằng `npm --prefix server start` sau build và dừng bằng Ctrl+C.

| Thời gian | Lệnh rút gọn | Exit | HTTP | Kết quả đã khử nhạy cảm |
|---|---|---:|---:|---|
| 21:33:27 | `curl ... http://localhost:3000/api/health` | 0 | 200 | PASS; JSON có `status: ok` |
| 21:33:40 | `curl ... http://localhost:3000/api/auth/me` | 0 | 401 | PASS; báo chưa đăng nhập |
| 21:33:40 | `curl ... -H 'Authorization: Bearer not-a-jwt' .../api/auth/me` | 0 | 401 | PASS; báo token không hợp lệ/hết hạn |

Chuỗi `not-a-jwt` là dữ liệu giả cố định, không phải credential. Không ghi access token thật.

## Kiểm tra không chạy

| Hạng mục | Trạng thái | Lý do |
|---|---|---|
| Unit/integration/component/E2E tests | NOT RUN | Không có script `test`, dependency test runner hoặc test file trong repo |
| Register/login/me với user thật | NOT RUN | Tránh tạo/đổi dữ liệu; cần fixture/database thử nghiệm và log redaction |
| Prisma migration deploy/dev/reset | NOT RUN | Ngoài phạm vi và có thể thay đổi dữ liệu; `reset` bị cấm |
| Kiểm tra migration đã áp dụng/data live | NEEDS VERIFICATION | Không truy vấn database trong đợt tài liệu |
| UI browser E2E | NOT RUN | Không có harness; cần thực hiện theo ma trận auth |
| YouTube/Socket.IO/LiveKit/Redis benchmark | NOT RUN | Chưa có code/dependency tương ứng |

## Giới hạn kết luận

Exit 0 của typecheck/lint/build chỉ xác nhận mã hiện tại vượt qua các công cụ tương ứng trong môi trường trên; không chứng minh correctness, security, browser compatibility hoặc production readiness.
