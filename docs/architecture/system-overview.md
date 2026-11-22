# Kiến trúc hệ thống: hiện tại và dự kiến

**Đối chiếu mã nguồn:** cập nhật 22/11/2026 trên nhánh `refactor/modular-architecture`.

## 1. Phần đã có trong mã nguồn

```mermaid
flowchart LR
    U[Trình duyệt] -->|React Router| F[React 19 + Vite]
    F -->|fetch REST/JSON| A[Express 5]
    A -->|Prisma Client + adapter-pg| P[(PostgreSQL 17 local)]
```

### Frontend

- React 19, Vite 8, TypeScript; Tailwind CSS 4 được nạp qua Vite.
- `VITE_API_URL` chọn API base URL; mặc định `http://localhost:3000`.
- Route hiện có:

| Method phía trình duyệt | Path | Thành phần | Trạng thái |
|---|---|---|---|
| điều hướng | `/` | chuyển sang `/app` | SOURCE-VERIFIED |
| điều hướng | `/login` | `Login` | SOURCE-VERIFIED |
| điều hướng | `/register` | `Register` | SOURCE-VERIFIED |
| điều hướng | `/app` | `ProtectedRoute` → `Dashboard` | SOURCE-VERIFIED |
| điều hướng | path khác | chuyển về `/` | SOURCE-VERIFIED |

- Đăng nhập lưu `accessToken` trong `sessionStorage`. `ProtectedRoute` gọi `/api/auth/me` trước khi render `/app`; logout xoá token. Token lỗi trong `ProtectedRoute` chỉ đổi trạng thái và chuyển trang, còn `Dashboard` xoá token khi lời gọi `getMe` thất bại.
- UI hiện chỉ là màn hình auth và dashboard rỗng; chưa có UI server/channel/chat/voice/video/YouTube.

### Backend

- Express nhận JSON tối đa `20kb`, CORS chỉ cho một origin từ `CLIENT_ORIGIN` (mặc định `http://localhost:5173`).
- Route thực tế:

| Method | Path | Bảo vệ | Hành vi chính |
|---|---|---|---|
| GET | `/api/health` | không | trả trạng thái API |
| POST | `/api/auth/register` | không | chuẩn hoá email, kiểm tra input, bcrypt cost 12, tạo `User` |
| POST | `/api/auth/login` | không | kiểm tra bcrypt, phát access token |
| GET | `/api/auth/me` | Bearer JWT | đọc user theo `sub` |

- JWT dùng HS256, `sub = user.id`, thời hạn cố định `1h`; `JWT_SECRET` bắt buộc lúc server khởi động. Chưa có refresh token, cookie, revoke/denylist, session table hay rate limiting.
- Prisma 7 dùng `@prisma/adapter-pg`. Kết nối được lấy từ `DATABASE_URL`; chỉ model `User` tồn tại.
- Không có route `/`; `GET /` sẽ không phải health check. Health check đúng là `/api/health`.

Backend hiện dùng modular monolith theo domain. Luồng auth là:

```text
auth.routes → auth.controller → auth.service → auth.repository → Prisma → PostgreSQL
```

- `app.ts` lắp middleware, health route và module auth; `server.ts` chỉ nạp cấu hình và listen.
- `core/` chứa cấu hình, JWT và error handling dùng chung; `db/` quản lý Prisma client.
- `modules/auth/` giữ route, controller, schema, service, repository, middleware và test gần nhau.
- HTTP tests dùng repository in-memory để bảo vệ contract mà không tác động database thật.

### Shared contract

- Workspace `shared/` chứa request/response DTO và Zod schema auth được client/server dùng chung.
- Chưa khai báo Socket.IO event contract vì realtime chưa được triển khai.

### Scripts hiện có

| Ứng dụng | Script | Lệnh thực thi |
|---|---|---|
| root | `check` | lint, typecheck, test và build toàn workspace |
| server | `dev` | `tsx watch src/server.ts` |
| server | `build` | `tsc` |
| server | `typecheck` | `tsc --noEmit` |
| server | `test` | `vitest run` |
| server | `start` | `node dist/server.js` |
| server | `prisma:generate` | `prisma generate` |
| server | `prisma:validate` | `prisma validate` |
| client | `dev` | `vite` |
| client | `build` | `tsc -b && vite build` |
| client | `typecheck` | `tsc -b --pretty false` |
| client | `lint` | `eslint .` |
| client | `test` | `vitest run` |
| client | `preview` | `vite preview` |
| shared | `build` | `tsc -p tsconfig.json` |
| shared | `typecheck` | `tsc -p tsconfig.json --noEmit` |

Root `package.json` quản lý npm workspaces và cung cấp các lệnh thống nhất `lint`, `typecheck`, `test`, `build`, `check`.

## 2. Luồng authentication hiện tại

```mermaid
sequenceDiagram
    participant B as Trình duyệt
    participant E as Express
    participant D as PostgreSQL
    B->>E: POST /api/auth/login
    E->>D: tìm User theo email
    E-->>B: accessToken HS256, hết hạn 1 giờ
    Note over B: lưu sessionStorage
    B->>E: GET /api/auth/me + Bearer token
    E->>D: tìm User theo JWT sub
    E-->>B: hồ sơ không có passwordHash
```

Đây là xác nhận cấu trúc từ source, không phải bằng chứng mọi luồng đã chạy. Hai trường hợp 401 đã chạy được ghi tại [ma trận auth](../testing/auth-tests.md).

## 3. Phần mới ở trạng thái dự kiến

```mermaid
flowchart LR
    F[React] -->|REST| A[Express]
    F <-->|Socket.IO| S[Realtime service]
    A --> P[(PostgreSQL)]
    S -.-> R[(Redis: trạng thái tạm)]
    F <-->|WebRTC SDK| L[LiveKit]
    F -->|IFrame API| Y[YouTube]
```

| Hạng mục | Backlog | Trạng thái code 13/11/2026 |
|---|---|---|
| Server, membership, channel | Issues #3–#11 | PLANNED; chưa có model/route |
| Role và quyền | #12–#17 | PLANNED |
| Socket.IO, chat, presence, DM | #18–#27 | PLANNED; chưa có dependency Socket.IO |
| LiveKit voice/video | #28–#36 | PLANNED; chưa có dependency LiveKit |
| YouTube Watch Together | #37–#45 | PLANNED; chưa có IFrame integration/protocol |
| Redis | hướng thiết kế trong #38 | PLANNED; chưa có dependency/config |
| Đánh giá NCKH | #46–#52 | PLANNED; mới có phương pháp và mẫu dữ liệu |

## 4. Giới hạn và rủi ro đã biết

- Chưa có integration test chạy với PostgreSQL test riêng và chưa có Playwright E2E; CI hiện chạy test auth bằng repository in-memory.
- Frontend lưu bearer token trong JavaScript storage, nên hậu quả XSS có thể gồm đánh cắp token; chưa có CSP và cơ chế thu hồi.
- Login chưa áp dụng cùng giới hạn độ dài như register; validation hiện được tách trong `modules/auth/auth.schema.ts` nhưng policy giới hạn login vẫn cần được quyết định trước khi thay đổi contract.
- Lỗi server được `console.error`; cần rà soát logging trước production để tránh lộ dữ liệu ngữ cảnh.
- CORS hiện chỉ nhận một origin; cấu hình production chưa có.
- Database không được kiểm tra dữ liệu hay migration live trong đợt này; không chạy lệnh thay đổi dữ liệu.
- Đồng bộ YouTube, latency và voice/video chưa thể đo vì tính năng chưa được triển khai.
