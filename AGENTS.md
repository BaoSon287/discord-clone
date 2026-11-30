# AGENTS.md

## Mục tiêu

Hướng dẫn AI Agent thay đổi repository với phạm vi nhỏ nhất, tái sử dụng cấu trúc hiện có, giữ đúng hợp đồng đã triển khai và cung cấp bằng chứng kiểm tra có thể quan sát được.

Không xem file này là đặc tả sản phẩm. Nếu yêu cầu trực tiếp của người dùng, tài liệu và code mâu thuẫn, phải nêu rõ xung đột thay vì tự chọn một yêu cầu mới.

## Thứ tự ưu tiên và tài liệu bắt buộc

Áp dụng thứ tự sau:

1. Quyết định trực tiếp mới nhất của người dùng.
2. `docs/architecture/system-overview.md` cho kiến trúc, trạng thái IMPLEMENTED/PLANNED và ranh giới module.
3. `docs/decisions/` cho các quyết định đã chốt, đặc biệt PostgreSQL và authentication.
4. `docs/database/data-model-plan.md` cho schema hiện có, ràng buộc và kế hoạch dữ liệu.
5. `README.md` cho stack, cách cài đặt, lệnh chạy và cấu trúc repository.
6. Code, manifest, Prisma schema và migration hiện tại sau khi kiểm tra chúng còn đồng bộ với tài liệu.

Trước khi triển khai tính năng mới, luôn đọc tối thiểu:

- `README.md`;
- `docs/architecture/system-overview.md`;
- ADR và tài liệu database liên quan;
- module hiện có gần nhất với thay đổi;
- `package.json` ở root và workspace bị ảnh hưởng.

Tài liệu kiểm kê cũ trong `docs/testing/`, `docs/progress/` và `docs/reports/` là bằng chứng theo thời điểm. Không trình bày kết quả cũ như trạng thái hiện tại nếu chưa chạy lại.

## Hồ sơ dự án

Stack đã chốt, không thay đổi nếu chưa có quyết định rõ ràng của người dùng:

- Backend: Node.js, Express, TypeScript; kiến trúc Modular Monolith theo domain.
- Frontend: React, Vite, TypeScript; tổ chức theo feature.
- Database chính thức: PostgreSQL với Prisma ORM. Không thêm ORM hoặc database thứ hai.
- Shared contract: TypeScript + Zod trong workspace `shared/`.
- Authentication hiện tại: bearer JWT HS256, `sub = user.id`, thời hạn 1 giờ; bcrypt cho password.
- Realtime: Socket.IO cho TEXT chat trong CHAT-4, một backend instance.
- Voice/Video: LiveKit cho VOICE-5, một backend instance.
- Watch Party/YouTube và Redis: mới ở trạng thái kế hoạch.
- Testing: Vitest; Supertest cho HTTP backend. Playwright chỉ bổ sung khi có luồng E2E cần kiểm tra.

Repository là npm workspaces gồm `client`, `server`, `shared`. Dùng root scripts làm giao diện kiểm tra chính; không tạo lockfile riêng trong từng workspace.

## Trạng thái chức năng

### Đã triển khai

- `GET /api/health`.
- `POST /api/auth/register`.
- `POST /api/auth/login`.
- `GET /api/auth/me` với bearer JWT.
- UI đăng ký, đăng nhập, route `/app` được bảo vệ và logout phía client.
- `POST /api/servers`, `GET /api/servers`, `GET /api/servers/:serverId` với JWT và membership scope.
- UI server list, wizard ba bước, sidebar và ServerDetailPage.
- SRV-1 đã merge vào main qua PR #65. Migration PostgreSQL đã VERIFIED trên database test riêng và development local ngày 24/11/2026. Production migration chưa thực hiện.
- Prisma schema/migration Slice 1 có `Server`, `ServerMembership`, `Category`, `Channel` và fixed enums.
- Shared DTO/Zod schema cho Auth và Server.
- Test contract Auth/Server dùng repository in-memory. Ngày 24/11/2026, PostgreSQL integration SRV-1 trên database test riêng PASS 7/7, SKIP 0 và browser walkthrough PASS với cả sáu template. Component tests dùng Vitest và React Testing Library.
- MEM-2 đã merge vào main qua PR #66. Invite dành cho Owner, join qua `/invite#<code>`, danh sách thành viên, leave, kick, ban và join approval dùng quyền REST theo membership hiện tại. PostgreSQL integration trên `discord_clone_test` PASS 15/15, SKIP 0. Migration MEM-2 đã xác minh trên test riêng, chưa deploy production.
- CHAN-3 đã merge qua PR #67, gồm CRUD và sắp xếp Category/Channel theo quyền cố định.
- CHAT-4 đã merge qua PR #68. Migration MEM-2 và CHAT-4 đã áp dụng trên PostgreSQL test riêng và development local. Production migration chưa thực hiện.
- VOICE-5 có join/leave, microphone/camera và reconnect trong nhánh Slice 5. Xem điều kiện nghiệm thu LiveKit và migration tại tài liệu database và roadmap.

### Đang lên kế hoạch, chưa được xem là đã triển khai

- Dynamic role, role assignment, unban, transfer ownership và advanced permission.
- Message edit/delete, reactions, threads, attachments, direct message, presence và System Admin moderation.
- Multi-instance Socket.IO và Redis.
- YouTube Watch Together.
- Playwright E2E.

Không tạo module, event, schema, migration hoặc thư mục rỗng cho hạng mục PLANNED nếu task hiện tại không triển khai hạng mục đó. Dependency xuất hiện trong kế hoạch không đồng nghĩa được phép cài đặt.

## Kiến trúc backend

Luồng chuẩn:

```text
Route -> Middleware -> Controller -> Schema -> Service -> Repository -> Prisma -> PostgreSQL
```

Một request có thể validate schema trước khi gọi service; sơ đồ trên mô tả trách nhiệm, không bắt buộc mỗi hàm phải có đủ mọi tầng.

### Route

- Khai báo method, path, middleware và controller.
- Không chứa business rule hoặc truy vấn Prisma.
- Giữ endpoint và HTTP contract tương thích trừ khi task yêu cầu thay đổi contract.

### Controller

- Chuyển request thành input đã validate, gọi service và tạo HTTP response.
- Chuyển lỗi qua error middleware; không lặp logic xử lý lỗi ở từng controller.
- Không truy vấn Prisma, hash password hoặc quyết định chính sách nghiệp vụ.

### Schema

- Dùng Zod cho dữ liệu đi qua ranh giới hệ thống.
- Contract dùng chung giữa client/server đặt trong `shared/src/contracts/`.
- Mapping lỗi HTTP hoặc validation chỉ có ý nghĩa phía server đặt gần module backend.
- Không đưa Prisma model, secret hoặc cấu trúc persistence nội bộ vào shared contract.

### Service

- Chứa use case và business rule; không phụ thuộc `Request`/`Response` của Express.
- Điều phối repository, security adapter và transaction.
- Khi có nhiều thao tác ghi liên quan, transaction bắt đầu/kết thúc tại service/use-case boundary.
- Không thêm interface, base class hoặc factory nếu chỉ có một implementation và chưa có nhu cầu kiểm thử/tách adapter rõ ràng.

### Repository

- Chỉ truy vấn và ghi dữ liệu qua Prisma; không chứa HTTP behavior hoặc business policy.
- Chọn rõ field được trả về; không làm lộ `passwordHash`.
- Cho phép dependency injection khi điều đó hỗ trợ test hoặc thay adapter thực tế.
- Không gọi `prisma migrate`, sửa schema hoặc điều khiển vòng đời ứng dụng từ repository.

### Core, DB và composition root

- `server/src/core/`: config, error, security và cross-cutting concern thực sự dùng chung.
- `server/src/db/`: Prisma client và database infrastructure.
- `server/src/app.ts`: lắp middleware, router và dependency; phải có thể tạo app cho test mà không listen port.
- `server/src/server.ts`: nạp config và khởi động HTTP server; không chứa route/business logic.
- Ưu tiên đặt code trong module sở hữu nó. Chỉ chuyển vào `core/` sau khi có nhu cầu dùng chung rõ ràng.

## Kiến trúc frontend

- `client/src/app/`: app shell, router và provider toàn cục.
- `client/src/features/<feature>/`: page, component, hook, API và test thuộc một feature.
- `client/src/components/`: component thật sự dùng chung; không đưa component chỉ dùng một feature vào đây.
- `client/src/services/`: HTTP client và adapter dùng chung.
- Giữ business/security rule ở backend. Route guard frontend chỉ phục vụ UX.
- Không rewrite hàng loạt UI khi có thể di chuyển hoặc chỉnh từng feature.
- Trạng thái loading, error, empty và success phải được xử lý/test khi feature có các trạng thái đó.

## Shared contract

- `shared/` chỉ chứa contract được ít nhất hai workspace sử dụng hoặc contract máy-máy cần một nguồn sự thật.
- Dùng TypeScript type suy ra từ Zod schema khi phù hợp; tránh định nghĩa cùng DTO ở client và server.
- Không thêm Socket.IO event types trước khi realtime được triển khai.
- Khi thay đổi API contract, cập nhật schema, cả hai phía sử dụng, test và tài liệu trong cùng task.
- Không biến `shared/` thành nơi chứa utility ngẫu nhiên hoặc business logic của backend.

## PostgreSQL, Prisma và migration

- PostgreSQL là database duy nhất; Prisma là ORM duy nhất.
- Mọi thay đổi schema phải đi kèm Prisma migration được review. Không sửa hoặc xóa migration đã áp dụng/chia sẻ.
- Không dùng `prisma db push` để thay thế migration trong workflow production.
- Không chạy `prisma migrate reset`, xóa schema/table/volume hoặc thao tác phá dữ liệu nếu người dùng chưa yêu cầu rõ và target chưa được xác minh.
- Trước lệnh thay đổi database, xác nhận database/branch mục tiêu và đọc SQL migration.
- Test database thật chỉ được dùng khi `TEST_DATABASE_URL` trỏ tới PostgreSQL test riêng. Không suy ra rằng URL khác nhau là đủ an toàn nếu chưa xác minh target.
- Test mặc định hiện dùng repository in-memory và không chứng minh migration/database runtime hoạt động.
- Không chỉnh file generated trong `server/src/generated/prisma/` bằng tay; chạy `npm run generate`.
- Không đưa connection string, credential hoặc dữ liệu thật vào code, docs, fixture hay output báo cáo.

## Tái sử dụng và mức abstraction

Trước khi tạo file, dependency hoặc abstraction:

1. Tìm implementation, schema, helper và pattern tương đương trong repository.
2. Ưu tiên mở rộng module sở hữu behavior thay vì tạo tầng dùng chung mới.
3. Chấp nhận kết luận “không cần thay đổi” nếu code hiện tại đã đáp ứng outcome.
4. Chỉ trích xuất abstraction khi có ít nhất một nhu cầu cụ thể: loại bỏ logic lặp có ý nghĩa, tạo test seam, hoặc cô lập integration bên ngoài.
5. Không tạo generic repository, base service, event bus, plugin system hoặc microservice để phục vụ nhu cầu giả định tương lai.
6. Không sao chép cấu trúc `vcraft` máy móc; giữ stack và conventions của `discord-clone`.

## Kiểm thử và bằng chứng

- Viết characterization test trước khi refactor behavior chưa được bảo vệ.
- Logic service/schema: unit test tập trung happy path, boundary và lỗi quan trọng.
- HTTP contract: Supertest với app được tạo từ `createApp`; kiểm tra status và response thực tế.
- Repository, constraint và migration: cần PostgreSQL test riêng; in-memory test không thay thế boundary này.
- Frontend: test behavior/API contract; bổ sung component test khi có interaction hoặc state UI đáng kể.
- Playwright chỉ thêm khi có user journey E2E đủ ổn định và có giá trị.
- Không gọi build/typecheck là unit test hoặc E2E test.
- Chỉ ghi PASS khi lệnh đã chạy thành công trong lượt làm việc hiện tại. Dùng FAIL, NOT RUN hoặc NEEDS VERIFICATION trung thực.
- Không làm yếu assertion, bỏ test hoặc suppress lỗi chỉ để có kết quả xanh.

Các lệnh chuẩn từ repository root:

| Mục đích | Lệnh |
|---|---|
| Kiểm tra đầy đủ | `npm run check` |
| Sinh shared + Prisma client | `npm run generate` |
| Lint server và client | `npm run lint` |
| Typecheck workspaces | `npm run typecheck` |
| Test server và client | `npm test` |
| Build workspaces | `npm run build` |
| Prisma schema validation | `npm run prisma:validate --workspace server` |
| Working tree | `git status --short --branch` |
| Whitespace errors | `git diff --check` |

`npm audit` có thể phát hiện advisory trong toolchain. Không dùng `npm audit fix --force` hoặc downgrade/major-upgrade dependency nếu chưa review tác động và chưa được cho phép.

## Bảo mật

- Validate mọi input ở boundary; không tin user ID, permission, membership hoặc resource ownership từ client.
- Authorization phải được thực thi ở backend, scope truy vấn theo user/membership và từ chối truy cập chéo server.
- Không trả `passwordHash`, secret, token hoặc lỗi nội bộ trong response.
- Không log password, bearer token, JWT secret, database URL hoặc dữ liệu cá nhân nhạy cảm.
- Giữ password hashing bằng bcrypt và JWT algorithm/expiry hiện tại trừ khi task được phê duyệt thay đổi auth contract.
- CORS dùng allowlist cấu hình; không chuyển sang wildcard có credentials.
- CHAT-4 xác thực JWT handshake, kiểm tra membership và ban ở backend khi subscribe, gửi và phân phối. Với LiveKit, yêu cầu áp dụng kiểm tra tương ứng khi triển khai.
- Secret chỉ nằm trong environment/secret manager; `.env.example` chỉ dùng placeholder.

## Git và phạm vi thay đổi

- Luôn kiểm tra `git status` trước khi sửa; bảo toàn mọi thay đổi có sẵn của người dùng.
- Không sửa `vcraft` khi task thuộc `discord-clone`.
- Không tự commit, push, force-push, merge, close Issue/PR hoặc deploy.
- Không đổi branch hoặc tạo branch nếu task không yêu cầu và việc đó có thể làm gián đoạn worktree hiện tại.
- Một thay đổi nên tập trung một outcome; không trộn dependency upgrade, formatting diện rộng hoặc feature ngoài phạm vi.
- Không commit `.env`, credential, generated build output hoặc dữ liệu test thật.
- Nếu được yêu cầu commit, dùng Conventional Commits và review staged diff trước khi commit.

## Workflow triển khai

1. Đọc tài liệu bắt buộc và kiểm tra working tree.
2. Xác định outcome quan sát được, phần IMPLEMENTED liên quan và phần PLANNED không thuộc scope.
3. Tìm code có thể tái sử dụng; xác định layer/module sở hữu thay đổi.
4. Nếu refactor behavior hiện hữu, thêm test bảo vệ trước.
5. Thực hiện thay đổi nhỏ nhất; không tạo trước toàn bộ kiến trúc tương lai.
6. Cập nhật shared contract và tài liệu nếu API/schema/kiến trúc hoặc trạng thái triển khai thay đổi.
7. Chạy focused checks, sau đó `npm run check` khi phù hợp.
8. Review `git diff`, kiểm tra secret, migration và thay đổi ngoài scope.
9. Báo cáo file thay đổi, lệnh đã chạy, kết quả và giới hạn còn lại.

Dừng và hỏi người dùng trước khi:

- thay đổi stack, database provider/ORM hoặc kiến trúc Modular Monolith;
- thay đổi API/auth contract có thể làm client hiện tại không tương thích;
- thêm Socket.IO, LiveKit, Redis hoặc external service mới;
- thiết kế schema/quyền/business rule chưa được tài liệu hay task quyết định;
- chạy migration trên database thật, thao tác phá dữ liệu hoặc deploy;
- thêm dependency lớn hay abstraction ảnh hưởng nhiều module.

## Skills và workflow tái sử dụng

Hiện tại không có `.agents/skills/` ở root do dự án tự định nghĩa. Các Prisma skill/reference được cài dưới `server/.agents/` không phải workflow riêng của sản phẩm. Không tạo hoặc sao chép hàng loạt skill từ repository khác.

Chỉ đề xuất skill khi một workflow đã lặp lại, có input/output và tiêu chí kiểm tra ổn định, đồng thời nội dung đó không thể diễn đạt gọn trong file này hoặc tài liệu kiến trúc. Việc tạo skill phải nằm trong scope được người dùng yêu cầu.

## Cách báo cáo

Kết thúc task bằng báo cáo ngắn:

```text
Đã thay đổi
- <file>: <mục đích>

Kiểm tra
- <command>: PASS/FAIL/NOT RUN — <ghi chú nếu cần>

Lưu ý
- <giới hạn, rủi ro, migration/database hoặc quyết định còn thiếu>
```

Không tuyên bố feature hoàn thành nếu dependency, migration, database runtime, security boundary hoặc test quan trọng vẫn chưa được xác minh.
