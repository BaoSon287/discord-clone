# Kiến trúc hệ thống: hiện tại và dự kiến

**Trạng thái:** SRV-1 đến CHAT-4 đã merge vào `main` qua PR #65–#68. Migration MEM-2 và CHAT-4 đã áp dụng trên PostgreSQL test riêng và development local. VOICE-5 đang ở nhánh feature, chờ nghiệm thu Cloud.

## 1. Phần đã có trong mã nguồn

```mermaid
flowchart LR
    U[Trình duyệt] -->|React Router| F[React 19 + Vite]
    F -->|fetch REST/JSON| A[Express 5]
    F <-->|Socket.IO| S[Socket.IO cùng HTTP server]
    S -->|Prisma Client| P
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
| điều hướng | `/servers/:serverId` | `ProtectedRoute` → `ServerDetailPage` | SOURCE-VERIFIED |
| điều hướng | `/invite#<code>` | `JoinServerPage` tách fragment trước login/join | SOURCE-VERIFIED |
| điều hướng | `/invite/requests/:requestId` | `ProtectedRoute` → trạng thái đơn của người gửi | SOURCE-VERIFIED |
| điều hướng | path khác | chuyển về `/` | SOURCE-VERIFIED |

- Đăng nhập lưu `accessToken` trong `sessionStorage`. `ProtectedRoute` gọi `/api/auth/me` trước khi render route bảo vệ. Logout xoá token và mã mời tạm của tab. Luồng login từ invite chỉ quay lại route nội bộ `/invite`.
- UI có server list, wizard tạo Server ba bước, server bar, Channel sidebar, chat cho TEXT Channel và LiveKit cho VOICE Channel trên nhánh VOICE-5. YouTube ở trạng thái kế hoạch.
- Component test dùng Vitest và React Testing Library cho wizard, chuyển trang sau khi tạo, trạng thái danh sách và thứ tự Category/Channel.

### Backend

- Express nhận JSON tối đa `20kb`, CORS chỉ cho một origin từ `CLIENT_ORIGIN` (mặc định `http://localhost:5173`).
- Route thực tế:

| Method | Path | Bảo vệ | Hành vi chính |
|---|---|---|---|
| GET | `/api/health` | không | trả trạng thái API |
| POST | `/api/auth/register` | không | chuẩn hoá email, kiểm tra input, bcrypt cost 12, tạo `User` |
| POST | `/api/auth/login` | không | kiểm tra bcrypt, phát access token |
| GET | `/api/auth/me` | Bearer JWT | đọc user theo `sub` |
| POST | `/api/servers` | Bearer JWT | strict-validate template/name; transaction tạo Server + owner membership + Category/Channel seed |
| GET | `/api/servers` | Bearer JWT | liệt kê Server theo membership của `sub` |
| GET | `/api/servers/:serverId` | Bearer JWT | trả Category/Channel có thứ tự nếu `sub` là member; non-member/not-found cùng 404 |
| GET | `/api/servers/:serverId/channels/:channelId/messages` | Bearer JWT | lịch sử TEXT theo membership; mặc định 50, tối đa 100, cursor `before` hoặc `after`, `through` là mốc đồng bộ bao gồm chính nó |

- JWT dùng HS256, `sub = user.id`, thời hạn cố định `1h`; `JWT_SECRET` bắt buộc lúc server khởi động. Chưa có refresh token, cookie, revoke/denylist, hay session table. MEM-2 giới hạn tốc độ join theo process.
- Prisma 7 dùng `@prisma/adapter-pg`. Schema source có `User`, `Server`, `ServerMembership`, `Category`, `Channel` và ba enum Slice 1; migration additive đã chạy thành công trên PostgreSQL test riêng và development local.
- Không có route `/`; `GET /` sẽ không phải health check. Health check đúng là `/api/health`.

Backend hiện dùng modular monolith theo domain. Luồng auth và Server là:

```text
auth.routes → auth.controller → auth.service → auth.repository → Prisma → PostgreSQL
server.routes → server.controller → server.schema → server.service → server.repository → Prisma transaction → PostgreSQL
```

- `app.ts` lắp REST và vẫn có thể dùng riêng trong HTTP tests. `server.ts` gắn Socket.IO lên cùng HTTP server với Express.
- `core/` chứa cấu hình, JWT và error handling dùng chung; `db/` quản lý Prisma client.
- `modules/auth/` và `modules/server/` giữ route, controller, schema, service, repository và test gần domain.
- HTTP/unit tests dùng repository in-memory. PostgreSQL integration suite có guard `TEST_DATABASE_URL` và đã PASS 7/7, SKIP 0 trên database `discord_clone_test` riêng ngày 24/11/2026.
- Slice 2 mở endpoint `/api/servers/:serverId/invite` và `/invite/regenerate` dưới Server cho Owner. Join dùng `POST /api/servers/join`. Backend thực thi quyền roster, leave, kick, ban và duyệt trong module Server. DTO create/list/detail giữ nguyên.

### Shared contract

- Workspace `shared/` chứa request/response DTO và Zod schema Auth/Server được client/server dùng chung.
- Shared chat contract định nghĩa `channel:subscribe`, `channel:unsubscribe`, `message:send`, `message:created`, `channel:accessRevoked` và cấu trúc ack. Subscribe trả `latestSequence`, send trả tin đã lưu.
- Socket xác thực JWT qua handshake và ngắt khi hết hạn. Kiểm tra membership và ban khi subscribe, gửi và trước khi phát tới người nhận. Leave, kick và ban thu hồi tất cả tab đang theo dõi kênh của Server sau commit. Packet đã xếp hàng có thể đến muộn.
- Mỗi Server nhận tối đa 16 tác vụ subscribe/gửi đang chạy hoặc chờ. Khi đầy, ACK trả `CHAT_BUSY`. Leave/kick/ban và xóa Channel chạy trước các tác vụ chat đang chờ sau khi tác vụ hiện tại kết thúc.
- Tab đang xem TEXT Channel và còn kết nối tải bù một trang lịch sử mỗi 10 giây từ sequence liên tục cuối cùng. REST kiểm tra lại quyền trong từng lần đọc.

### Scripts hiện có

| Ứng dụng | Script | Lệnh thực thi |
|---|---|---|
| root | `check` | lint, typecheck, test và build toàn workspace |
| server | `dev` | `tsx watch src/server.ts` |
| server | `build` | `tsc` |
| server | `typecheck` | `tsc --noEmit` |
| server | `test` | `vitest run` |
| server | `test:integration` | PostgreSQL integration test cho Server; cần `TEST_DATABASE_URL` riêng |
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
| shared | `test` | `vitest run src` |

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

| Hạng mục | Backlog | Trạng thái xác minh 24/11/2026 |
|---|---|---|
| Server, owner membership, Category/Channel seed | Issues #3–#11 | IMPLEMENTED; PostgreSQL test/development runtime VERIFIED 24/11/2026 |
| Invite, join và member lifecycle | #12–#17 | MERGED vào main qua PR #66, dùng fixed MembershipRole |
| Dynamic permission, role assignment, unban, transfer ownership | #12–#17 | PLANNED ngoài MEM-2 |
| Socket.IO và TEXT chat | PR #68 | MERGED, single instance |
| Presence, DM và message editing | #18–#27 | DEFERRED |
| LiveKit voice/video | VOICE-5 | Có source trên nhánh feature, chờ nghiệm thu Cloud |
| YouTube Watch Together | #37–#45 | PLANNED; chưa có IFrame integration/protocol |
| Redis | hướng thiết kế trong #38 | PLANNED; chưa có dependency/config |
| Đánh giá NCKH | #46–#52 | PLANNED; mới có phương pháp và mẫu dữ liệu |

## 4. Giới hạn và rủi ro đã biết

Express VOICE-5 cấp ticket LiveKit cho một phòng từ cặp Server/Channel UUID. Hai route bearer JWT là `POST /api/servers/:serverId/channels/:channelId/voice/session` và `DELETE /api/voice/sessions/:sessionId`. `POST /api/livekit/webhook` kiểm tra chữ ký trên raw body. Webhook kích hoạt đối chiếu identity với dữ liệu phiên và RoomService. Mỗi user có một phiên logic và mỗi phiên có một LiveKit identity ngẫu nhiên riêng. Reconnect dùng lại identity của phiên hiện hành. Tab được backend xử lý sau thay phiên trước. SDK LiveKit vận chuyển media và cung cấp danh sách participant trong phòng.

Backend cấp ticket ban đầu tối đa 60 giây và kiểm tra hạn JWT ứng dụng khi cấp lại. Hết hạn JWT hoặc mất membership làm phiên bị thu hồi khi reconciliation chạy. Cloud dùng cutoff thu hồi tường minh. Self-host có cửa sổ tái vào bằng token đã phát. Sau lỗi RoomService, backend giữ trạng thái chờ thu hồi trong PostgreSQL và thử lại. Watch Party sẽ có state và events riêng trên Socket.IO.

- Browser walkthrough local ngày 24/11/2026 PASS với cả sáu template, sidebar, chuyển server và membership scope. Chưa có Playwright E2E.
- Frontend lưu bearer token trong JavaScript storage, nên hậu quả XSS có thể gồm đánh cắp token; chưa có CSP và cơ chế thu hồi.
- Login chưa áp dụng cùng giới hạn độ dài như register; validation hiện được tách trong `modules/auth/auth.schema.ts` nhưng policy giới hạn login vẫn cần được quyết định trước khi thay đổi contract.
- Lỗi server được `console.error`; cần rà soát logging trước production để tránh lộ dữ liệu ngữ cảnh.
- CORS hiện chỉ nhận một origin; cấu hình production chưa có.
- Migration và constraint chỉ được xác minh trên database test riêng và development local; production database chưa được truy cập hoặc thay đổi.
- Đồng bộ YouTube, latency và voice/video chưa thể đo vì tính năng chưa được triển khai.
