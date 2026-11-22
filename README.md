# Discord Clone – Nền tảng giao tiếp thời gian thực

Đây là repository nghiên cứu cho đề tài **“Thiết kế và xây dựng nền tảng giao tiếp thời gian thực”**.

## Trạng thái hiện tại

- Đã có màn hình React cho đăng ký, đăng nhập, route `/app` được bảo vệ và logout cơ bản.
- Đã có Express API `register`, `login`, `me` và health check.
- Đã cấu hình PostgreSQL + Prisma với migration đầu tiên chỉ tạo bảng `User`.
- Backend auth đã được tổ chức theo modular monolith: route → controller → service → repository → Prisma.
- Frontend auth đã được tổ chức theo feature; DTO auth dùng chung nằm trong workspace `shared/` và được kiểm tra bằng Zod.
- Đã có characterization tests cho HTTP auth và API client; GitHub Actions kiểm tra backend, frontend và secret.
- Server/channel, role, realtime messaging, voice/video và đồng bộ YouTube **chưa được triển khai**.
- Các chức năng realtime vẫn chưa có E2E test; kết quả kiểm kê cũ nằm tại [biên bản 13/11/2026](docs/testing/verification-2026-11-13.md).

## Công nghệ

- Frontend: React, Vite, TypeScript, Tailwind CSS
- Backend: Node.js, Express, TypeScript
- Database: PostgreSQL, Prisma ORM
- Authentication: bearer JWT, bcrypt
- Shared contract: TypeScript, Zod
- Testing: Vitest, Supertest
- Dự kiến: Socket.IO, Redis, LiveKit, YouTube IFrame Player API

## Tài liệu

- [Trang điều hướng tài liệu NCKH](docs/README.md)
- [Kiến trúc hiện tại và dự kiến](docs/architecture/system-overview.md)
- [Database và migration](docs/database/data-model-plan.md)
- [Báo cáo tiến độ](docs/progress/week-01.md)
- [Kiểm thử và bằng chứng](docs/testing/verification-2026-11-13.md)
- [Phương pháp nghiên cứu đồng bộ YouTube](docs/research/methodology.md)

## Yêu cầu môi trường

- Node.js `20.19.x`, `22.12.x` hoặc `24+`
- npm
- Docker với Docker Compose, hoặc một PostgreSQL instance riêng

## Cài đặt local

1. Khởi động PostgreSQL:

   ```bash
   docker compose up -d postgres
   ```

2. Tạo cấu hình API. Chỉ lưu credential và secret thật trong `server/.env` đã được ignore:

   ```bash
   cp server/.env.example server/.env
   ```

   Thay `JWT_SECRET` bằng giá trị dài, ngẫu nhiên. Sửa `DATABASE_URL` nếu không dùng Compose đi kèm.

3. Cài dependency tại workspace root và sinh Prisma Client:

   ```bash
   npm ci
   npm --prefix server run prisma:generate
   ```

4. Review SQL trước khi áp dụng migration đã commit vào database phát triển:

   ```bash
   cd server
   npx prisma migrate deploy
   cd ..
   ```

   Lệnh này thay đổi schema database. Không chạy trên database cần giữ dữ liệu nếu chưa có backup/review; không dùng `prisma migrate reset`.

5. Có thể tạo `client/.env` từ mẫu để đổi API URL:

   ```bash
   cp client/.env.example client/.env
   ```

6. Chạy API và frontend ở hai terminal:

   ```bash
   npm --prefix server run dev
   npm --prefix client run dev
   ```

Frontend mặc định ở `http://localhost:5173`, API ở `http://localhost:3000`; health endpoint là `GET /api/health`. Không có route health tại `/`.

## Xác minh không thay đổi dữ liệu

```bash
npm --prefix server run prisma:validate
npm --prefix server run typecheck
npm --prefix server run build
npm --prefix client run typecheck
npm --prefix client run lint
npm --prefix client run build
npm run generate
npm test
npm run check
```

Các test HTTP hiện dùng repository in-memory nên không đọc, ghi hoặc reset PostgreSQL. Chỉ chạy test database thật khi có `TEST_DATABASE_URL` trỏ tới database test riêng.

## Cấu trúc

- `client/`: React frontend
- `server/`: Express modular monolith, Prisma schema và migrations
- `shared/`: DTO và Zod schema dùng chung giữa client/server
- `docs/`: kiến trúc, ADR, database, kiểm thử, tiến độ và phương pháp nghiên cứu
- `.github/workflows/`: backend CI, frontend CI và Gitleaks
