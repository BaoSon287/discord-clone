# Discord Clone – Nền tảng giao tiếp thời gian thực

Đây là repository nghiên cứu cho đề tài **“Thiết kế và xây dựng nền tảng giao tiếp thời gian thực”**.

## Trạng thái hiện tại

- Đã có màn hình React cho đăng ký, đăng nhập, server list, wizard tạo Server ba bước, sidebar và route Server detail được bảo vệ.
- Express có health/Auth API và `POST/GET /api/servers`, `GET /api/servers/:serverId` dùng bearer JWT hiện tại.
- Prisma schema và additive migration có `Server`, owner `ServerMembership`, `Category`, `Channel` cùng fixed enums; migration Slice 1 đã được xác minh trên PostgreSQL test riêng và database development local ngày 24/11/2026.
- Backend Auth/Server được tổ chức theo modular monolith: route → controller → schema/service → repository → Prisma.
- Shared workspace chứa DTO/Zod Auth và Server; HTTP/unit/API-client tests bảo vệ contract hiện tại.
- Slice 2 thêm link mời cho Owner, join và duyệt đơn, danh sách thành viên, leave, kick và ban. Xem quy tắc quyền và migration additive trong tài liệu database và roadmap.
- Slice 3 thêm CRUD và sắp xếp Category/Channel theo quyền cố định. Slice 4 thêm TEXT chat Socket.IO, lịch sử PostgreSQL, reconnect và thu hồi quyền realtime. Migration Slice 4 đã chạy trên PostgreSQL test riêng. Production migration còn chờ.
- Role assignment, unban, transfer ownership, dynamic permission, edit/delete tin nhắn, voice/video và đồng bộ YouTube vẫn được hoãn.
- Realtime có PostgreSQL và Socket.IO integration tests; Playwright E2E vẫn ở backlog. Kết quả kiểm kê cũ nằm tại [biên bản 13/11/2026](docs/testing/verification-2026-11-13.md).

## Công nghệ

- Frontend: React, Vite, TypeScript, Tailwind CSS
- Backend: Node.js, Express, TypeScript
- Database: PostgreSQL, Prisma ORM
- Authentication: bearer JWT, bcrypt
- Shared contract: TypeScript, Zod
- Testing: Vitest, Supertest
- Realtime TEXT chat: Socket.IO
- Dự kiến: Redis, LiveKit, YouTube IFrame Player API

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
npm run test:integration --workspace server # cần TEST_DATABASE_URL trỏ đến discord_clone_test đã xác minh
```

Test mặc định dùng repository in-memory và skip PostgreSQL suite khi thiếu `TEST_DATABASE_URL`; chúng không đọc, ghi hoặc reset database development. Chỉ chạy integration test khi target đã được xác minh là database test riêng và migration đã được deploy vào target đó.

## Cấu trúc

- `client/`: React frontend
- `server/`: Express modular monolith, Prisma schema và migrations
- `shared/`: DTO và Zod schema dùng chung giữa client/server
- `docs/`: kiến trúc, ADR, database, kiểm thử, tiến độ và phương pháp nghiên cứu
- `.github/workflows/`: backend CI, frontend CI và Gitleaks
