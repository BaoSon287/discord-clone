# Discord Clone – Nền tảng giao tiếp thời gian thực

Đây là repository nghiên cứu cho đề tài **“Thiết kế và xây dựng nền tảng giao tiếp thời gian thực”**.

## Trạng thái hiện tại

- Đã có màn hình React cho đăng ký, đăng nhập, server list, wizard tạo Server ba bước, sidebar và route Server detail được bảo vệ.
- Express có health/Auth API và `POST/GET /api/servers`, `GET /api/servers/:serverId` dùng bearer JWT hiện tại.
- Prisma schema và additive migration có `Server`, owner `ServerMembership`, `Category`, `Channel` cùng fixed enums; migration Slice 1 đã được xác minh trên PostgreSQL test riêng và database development local ngày 24/11/2026.
- Backend Auth/Server được tổ chức theo modular monolith: route → controller → schema/service → repository → Prisma.
- Shared workspace chứa DTO/Zod Auth và Server; HTTP/unit/API-client tests bảo vệ contract hiện tại.
- Slice 2 thêm link mời cho Owner, join và duyệt đơn, danh sách thành viên, leave, kick và ban. Xem quy tắc quyền và migration additive trong tài liệu database và roadmap.
- Slice 3 thêm CRUD và sắp xếp Category/Channel theo quyền cố định. Slice 4 đã merge qua PR #68. Migration MEM-2 và CHAT-4 đã chạy trên PostgreSQL test riêng và development local.
- Slice 5 đã merge qua PR #69. Hai migration VOICE-5 đã được xác minh trên development local. LiveKit Cloud acceptance và production migration còn chờ.
- Nhánh Slice 6 triển khai Watch Party cho VOICE Channel. State ở RAM trong một backend instance. Restart kết thúc phiên xem.
- Role assignment, unban, transfer ownership, dynamic permission và edit/delete tin nhắn vẫn được hoãn.
- Realtime có PostgreSQL và Socket.IO integration tests; Playwright E2E vẫn ở backlog. Kết quả kiểm kê cũ nằm tại [biên bản 13/11/2026](docs/testing/verification-2026-11-13.md).

## Công nghệ

- Frontend: React, Vite, TypeScript, Tailwind CSS
- Backend: Node.js, Express, TypeScript
- Database: PostgreSQL, Prisma ORM
- Authentication: bearer JWT, bcrypt
- Shared contract: TypeScript, Zod
- Testing: Vitest, Supertest
- Realtime TEXT chat: Socket.IO
- Voice/video: LiveKit
- Watch Party: Socket.IO và YouTube IFrame Player API
- Dự kiến: Redis

## Tài liệu

- [Trang điều hướng tài liệu NCKH](docs/README.md)
- [Kiến trúc hiện tại và dự kiến](docs/architecture/system-overview.md)
- [Database và migration](docs/database/data-model-plan.md)
- [Báo cáo tiến độ](docs/progress/week-01.md)
- [Kiểm thử và bằng chứng](docs/testing/verification-2026-11-13.md)
- [Phương pháp nghiên cứu đồng bộ YouTube](docs/research/methodology.md)

## Yêu cầu môi trường

- Node.js 24 LTS (`nvm install && nvm use` đọc `.nvmrc`)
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
   npm ci --engine-strict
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

### LiveKit cho VOICE-5

Sau khi đã áp dụng migration VOICE-5 vào database local được phê duyệt, đặt `LIVEKIT_URL=ws://127.0.0.1:7880`, một `LIVEKIT_API_KEY` ngẫu nhiên và `LIVEKIT_API_SECRET` dài ít nhất 32 ký tự trong `server/.env`. Khởi động LiveKit trước Express:

```bash
docker compose --env-file server/.env --profile voice up -d livekit
```

Khi nâng từ bản VOICE-5 đã dùng user UUID làm identity, dừng backend cũ trước khi migrate. Backend mới dọn các phiên cũ và người dùng vào lại để nhận identity riêng của phiên mới.

Profile local publish các cổng media trên loopback và chuyển webhook về Express port 3000. Có thể dùng hai profile trình duyệt trên cùng máy. Khi chuyển sang Cloud, dùng project URL `wss://…livekit.cloud` và credentials của môi trường tương ứng, rồi cấu hình webhook LiveKit trỏ tới `/api/livekit/webhook` qua HTTPS với cùng signing key. Ba biến có thể để trống để chạy Auth, Server và Chat khi chưa có LiveKit.

LiveKit self-host có thể ngắt kết nối đang hoạt động. Token đã phát vẫn có thể được dùng lại trong cửa sổ LiveKit cho phép, kể cả token SDK đã làm mới. Backend chặn cấp token mới khi mất quyền và quét để ngắt kết nối ngoài phiên ứng dụng. Xác minh riêng việc chặn token cũ trên LiveKit Cloud trước nghiệm thu.

### Watch Party cho WATCH-6

Bản demo production hiển thị người bắt đầu lượt phát ngay dưới thanh điều khiển, kể cả khi xem toàn màn hình. Backend ghi `playedBy` (userId, username) từ phiên Socket.IO và thành viên đã xác thực khi PLAY chuyển video sang trạng thái phát. Snapshot dùng chung cho ACK, cập nhật phòng, heartbeat, REST và kết nối lại. Tua, đổi chủ trì hoặc gửi lại lệnh không đổi tên người phát. Tạm dừng, đổi sang video khác hoặc phòng trống xóa thông tin này. Kết thúc phiên hủy trạng thái trong RAM. Bản development giữ nguyên giao diện thí nghiệm.

Kết nối một VOICE Channel trước khi tạo hoặc tham gia phiên xem. Dán URL YouTube cho phép nhúng để tạo phiên. Thành viên đang tham gia có thể phát, tạm dừng và tua chung. Chủ trì có thể đổi video hoặc kết thúc phiên. Trong Vite development, mở **Ghi số liệu thí nghiệm** để lấy mẫu và xuất CSV/JSON trên từng tab. Xem [phương pháp nghiên cứu](docs/research/methodology.md) để thống nhất mã lượt đo.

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

Root ghim `@prisma/config` ở cùng phiên bản Prisma CLI để npm workspaces áp dụng và kiểm tra được override `effect@3.22.1` (GHSA-7589-6fvf-x4pw). Có thể bỏ pin và override khi Prisma cập nhật dependency đã vá.

## Cấu trúc

- `client/`: React frontend
- `server/`: Express modular monolith, Prisma schema và migrations
- `shared/`: DTO và Zod schema dùng chung giữa client/server
- `docs/`: kiến trúc, ADR, database, kiểm thử, tiến độ và phương pháp nghiên cứu
- `.github/workflows/`: backend CI, frontend CI và Gitleaks
