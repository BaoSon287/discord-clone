# Mô hình dữ liệu hiện tại và kế hoạch phát triển

**Nguồn thiết kế database chính:** file này là nguồn duy nhất cho schema hiện tại và thay đổi đã duyệt.

**Đối chiếu source:** `server/prisma/schema.prisma` và các migration trong `server/prisma/migrations`, gồm hai migration VOICE-5 `20261130150000_add_voice_sessions` và `20261130160000_scope_voice_participant_identity`.

**Trạng thái:** SRV-1 đến CHAT-4 đã merge vào `main` qua PR #65–#68. MEM-2 và CHAT-4 đã áp dụng trên PostgreSQL test riêng và development local. Migration VOICE-5 đã áp dụng trên PostgreSQL test riêng. Development còn ở 4 migration.

**Xác minh:** Ngày 24/11/2026, SRV-1 đã xác minh migration trên test riêng và development local, integration PASS 7/7, SKIP 0 và browser walkthrough PASS với cả sáu template. Ngày 28/11/2026, MEM-2 đã xác minh migration trên `discord_clone_test`, integration PASS 15/15, SKIP 0.

**Mốc CHAN-3:** PostgreSQL integration trên `discord_clone_test` PASS 21/21 trước khi bổ sung test regression cho lock timeout và PASS 22/22 sau khi bổ sung, SKIP 0 ở cả hai lượt.

**Xác minh CHAT-4:** Prisma validate, migrate deploy/status và schema diff đã chạy trên `127.0.0.1:5433/discord_clone_test`. PostgreSQL integration gồm Socket.IO, regression Slice 1–3, mất fan-out và ưu tiên thu hồi khi backlog đầy PASS 36/36, SKIP 0.

## 1. Mô hình đã triển khai — SOURCE-VERIFIED

Database provider là `postgresql`. Prisma Client được sinh vào `server/src/generated/prisma`; runtime dùng `@prisma/adapter-pg` và `DATABASE_URL`.

Baseline migration init chỉ tạo bảng `User`:

| Cột | Prisma / PostgreSQL | Ràng buộc |
|---|---|---|
| `id` | `String @db.Uuid` / `UUID` | primary key; Prisma tạo UUID |
| `username` | `String` / `TEXT` | NOT NULL, UNIQUE |
| `email` | `String` / `TEXT` | NOT NULL, UNIQUE |
| `passwordHash` | `String` / `TEXT` | NOT NULL |
| `avatarUrl` | `String?` / `TEXT` | nullable |
| `createdAt` | `DateTime` / `TIMESTAMP(3)` | NOT NULL, mặc định thời điểm hiện tại |
| `updatedAt` | `DateTime` / `TIMESTAMP(3)` | NOT NULL; Prisma cập nhật qua `@updatedAt` |

Migration init tạo primary key và hai unique index `User_username_key`, `User_email_key`. Schema source đã bổ sung relation và model Slice 1 qua migration additive; migration này đã được áp dụng trên database test riêng và development local.

### Lưu ý tính nhất quán

- Auth chuẩn hoá email thành chữ thường trước khi lưu/tìm; database không tự cưỡng chế lowercase.
- Username dùng so sánh mặc định của PostgreSQL nên `UserA` và `usera` có thể khác nhau.
- `passwordHash` chứa bcrypt hash cost 12 theo source và không được trả trong API.
- JWT dùng HS256, `sub = User.id`, thời hạn một giờ. Slice 1 tái sử dụng `sub` làm owner ID và không thay đổi Auth contract.
- Migration init và Slice 1 đã được áp dụng trên `discord_clone_test` riêng và database development local tách biệt. Production database chưa được truy cập hoặc thay đổi.

## 2. Hạ tầng và nguyên tắc migration

`docker-compose.yml` khai báo PostgreSQL 17, port host `5432`, volume `postgres_data`. Giá trị compose và `.env.example` chỉ là development defaults; không sao chép `.env` thật vào tài liệu.

- PostgreSQL là database duy nhất và Prisma là ORM duy nhất.
- Không sửa/xoá migration `20261106100736_init`.
- Thay đổi Slice 1 phải dùng một migration additive mới và review SQL trước khi chạy.
- Không dùng `prisma db push` thay migration; không chạy reset hoặc thao tác phá dữ liệu.
- Integration tests kiểm tra constraint và transaction chỉ chạy trên PostgreSQL test riêng đã xác minh qua `TEST_DATABASE_URL` hoặc cơ chế tương đương.

## 3. Ranh giới Slice 1 đã duyệt

Slice 1 thêm nền tảng Server Management, không thêm dynamic permission system:

- Tạo Server và liệt kê Server của user hiện tại.
- Owner lấy từ JWT, đồng thời có một ServerMembership role ADMIN; owner có quyền cao hơn ADMIN thông thường.
- Fixed role enum `ADMIN | MODERATOR | MEMBER`; không có bảng `Role` hoặc `MemberRole` trong MVP.
- Sáu static template nằm trong TypeScript config, không có bảng Template.
- Mỗi template tạo hai Category bắt buộc và các TEXT/VOICE Channel được duyệt.
- Một `Server.inviteCode` unique, ngẫu nhiên bảo mật, URL-safe, dài đúng 12 ký tự.
- Server, inviteCode, owner membership, Category và Channel được tạo trong một Prisma transaction.

Ngoài Slice 1: join/approval/kick/ban, upload ảnh, edit/delete/soft-delete Server, regenerate invite, drag/drop, messaging, realtime voice, dynamic roles, multiple roles, permission bitfields/advanced overwrites, advanced Channel types và Community onboarding.

## 4. Model registry

| Model/concept | Trạng thái | Fields chính | Ghi chú |
|---|---|---|---|
| `User` | IMPLEMENTED | schema giữ nguyên | Thêm relation Prisma khi triển khai nhưng không đổi Auth fields/contract |
| `Server` | IMPLEMENTED; DB VERIFIED | UUID id, name, ownerId, templateKey, inviteCode, imageUrl?, requiresApproval, timestamps | ownerId từ JWT; create API không nhận imageUrl |
| `ServerMembership` | IMPLEMENTED; DB VERIFIED | UUID id, serverId, userId, role, joinedAt | unique một membership/user/server |
| `Category` | IMPLEMENTED; DB VERIFIED | UUID id, serverId, name, position | model riêng; hai seed bắt buộc mỗi template |
| `Channel` | IMPLEMENTED; DB VERIFIED | UUID id, serverId, categoryId, name, type, position | type chỉ TEXT/VOICE; composite FK bảo đảm cùng Server |
| `ServerInvite`, `Role`, `MemberRole`, `PermissionOverwrite` | KHÔNG THUỘC MVP | không tạo | Long-term behavior được giữ ở requirements/Phase 2, không scaffold sớm |
| `ServerJoinRequest` | IMPLEMENTED; TEST DB VERIFIED | UUID id, serverId, userId, status, createdAt, decidedAt | Một đơn `PENDING` trên mỗi cặp server/user |
| `ServerBan` | IMPLEMENTED; TEST DB VERIFIED | serverId, userId, createdAt | Khóa chính theo cặp server/user |
| `Message` | IMPLEMENTED CHAT-4 | UUID id, channelId, authorId, clientMessageId, body, BigInt sequence, createdAt | Unique sequence theo kênh, unique nonce theo kênh và tác giả |
| `VoiceSession` | VOICE-5 trên nhánh feature | UUID id, userId, channelId?, membershipId, participantIdentity, roomName, connectedAt?, lastSeenAt, reconnectUntil?, authExpiresAt, revokedAt? | Một row mỗi user, gồm cả phiên đang chờ thu hồi. Identity LiveKit unique |
| Watch-party models | LATER SLICE | thiết kế trong slice tương ứng | Chưa triển khai |

### 4.1 Enum đã duyệt

```prisma
enum MembershipRole {
  ADMIN
  MODERATOR
  MEMBER
}

enum ChannelType {
  TEXT
  VOICE
}

enum ServerTemplate {
  GAMING
  FRIENDS
  STUDY_GROUP
  COMMUNITY
  CREATOR
  CREATE_MY_OWN
}
```

### 4.2 Server

| Field | Thiết kế Slice 1 | Constraint/hành vi |
|---|---|---|
| `id` | `String @id @default(uuid()) @db.Uuid` | theo convention User hiện có |
| `name` | `String` | trim; Unicode; 2–100 ký tự sau trim; không unique |
| `ownerId` | `String @db.Uuid` | NOT NULL FK → User; luôn lấy từ JWT |
| `templateKey` | `ServerTemplate` | Prisma enum và shared Zod cùng giới hạn sáu key |
| `inviteCode` | `String @unique` | đúng 12 ký tự URL-safe, secure random, unique toàn cục |
| `imageUrl` | `String?` | field dự phòng; create API Slice 1 không nhận và UI không upload |
| `requiresApproval` | `Boolean @default(false)` | MEM-2 dùng khi join; chỉ Owner đổi được |
| `createdAt` | `DateTime @default(now())` | theo convention hiện tại |
| `updatedAt` | `DateTime @updatedAt` | theo convention hiện tại |

Owner invariant gồm hai phần: `Server.ownerId` trỏ tới User và cùng transaction tạo ServerMembership `(serverId, ownerId, ADMIN)`. FK owner không tự chứng minh owner có membership; invariant này được bảo vệ bởi service transaction và PostgreSQL integration test. Không thêm trigger phức tạp trong Slice 1 nếu chưa có yêu cầu cưỡng chế tuyệt đối ở database.

### 4.3 ServerMembership

Fields đã duyệt: `serverId`, `userId`, `role`, `joinedAt`. Owner nhận ADMIN. Người dùng tham gia trực tiếp hoặc được duyệt trong MEM-2 nhận MEMBER.

Phương án đã triển khai là UUID `id` cùng `@@unique([serverId, userId])`. Thiết kế giữ index bắt đầu bằng `userId` cho query “my servers” và FK tới Server/User. Unique index bắt đầu bằng `serverId` đã hỗ trợ member lookup theo Server nên không thêm index `serverId` trùng lặp.

### 4.4 Category và Channel

Quan hệ đã duyệt:

```text
Server 1 ── * Category 1 ── * Channel
```

`Category` và `Channel` đều có `position: Int`. Position Category là 0/1 theo seed; position Channel bắt đầu từ 0 trong từng Category.

Thiết kế PostgreSQL/Prisma được khuyến nghị để cưỡng chế Category và Channel cùng Server:

1. `Category` có FK `serverId → Server.id` và compound unique `@@unique([serverId, id])`.
2. `Channel` giữ cả `serverId` và `categoryId`.
3. Quan hệ Category của Channel dùng composite FK:

```text
Channel(serverId, categoryId)
  → Category(serverId, id)
```

Trong Prisma, relation dự kiến dùng `fields: [serverId, categoryId]` và `references: [serverId, id]`. Cách này khiến PostgreSQL từ chối một Channel của Server A trỏ tới Category của Server B, không phụ thuộc frontend hoặc service validation. Compound unique trên Category có vẻ dư so với UUID `id`, nhưng cần làm target cho composite FK và biểu diễn invariant cùng-server rõ ràng.

Validation/service vẫn kiểm tra type/name/template, nhưng không thay thế database constraint. Source/migration dùng RESTRICT cho FK tới User và CASCADE cho Server-owned Membership/Category/Channel; hành vi runtime đã được xác minh trên test/development, còn tác động tới soft-delete và production vẫn thuộc review của slice sở hữu.

CHAN-3 giữ schema và FK hiện có. Detail đọc theo `position ASC, id ASC`. Các thao tác ghi lấy cùng khóa hàng Server như MEM-2, kiểm tra lại quyền Owner/ADMIN và phạm vi dữ liệu, rồi ghi vị trí liên tục từ 0 trong từng danh sách. API chỉ xóa Category rỗng và trả `409` nếu còn Channel. Quan hệ Server → Channel vẫn khai báo CASCADE. Từ CHAT-4, FK Message → Channel chặn đường xóa này nếu còn tin nhắn.

CHAN-3 đặt `lock_timeout` cục bộ trong transaction ở mức 1,5 giây. PostgreSQL `55P03` từ truy vấn lấy khóa qua Prisma `P2010` trả HTTP `503` với mã `CHANNEL_LAYOUT_BUSY` sau rollback. API không tự gửi lại mutation.

## 5. Relationship, unique constraint và index

| Model | Constraint/index dự kiến | Mục đích |
|---|---|---|
| `Server` | FK ownerId → User; `@unique(inviteCode)`; `@@index([ownerId])` | ownership lookup và invite uniqueness |
| `ServerMembership` | PK theo OPEN-11; unique `(serverId,userId)` khi dùng UUID; `@@index([userId])` | chống membership trùng và list Server theo user |
| `Category` | FK serverId → Server; `@@unique([serverId,id])`; `@@index([serverId,position])` | composite FK target và ordered sidebar |
| `Channel` | composite FK `(serverId,categoryId)`; `@@index([serverId,categoryId,position])` | cùng-server integrity và ordered Channel query |

Không tạo unique constraint trên Server name, Category name, Channel name hoặc position khi chưa có quyết định cấm trùng/tái sắp xếp. Không tạo index cho access pattern chưa tồn tại.

## 6. Static template catalog

Template catalog là typed TypeScript configuration trong module Server. Không lưu template definition trong PostgreSQL.

Tất cả template tạo:

- `Text Channels`, Category position 0.
- `Voice Channels`, Category position 1.

| Template | TEXT Channels theo position | VOICE Channels theo position |
|---|---|---|
| `GAMING` | 0 `general`; 1 `game-chat`; 2 `clips` | 0 `General Voice`; 1 `Team 1`; 2 `Team 2` |
| `FRIENDS` | 0 `general`; 1 `media` | 0 `Hangout`; 1 `Watch Together` |
| `STUDY_GROUP` | 0 `general`; 1 `questions`; 2 `resources` | 0 `Study Room`; 1 `Discussion` |
| `COMMUNITY` | 0 `rules`; 1 `announcements`; 2 `general`; 3 `introductions` | 0 `General Voice` |
| `CREATOR` | 0 `announcements`; 1 `general`; 2 `feedback` | 0 `Community Lounge` |
| `CREATE_MY_OWN` | 0 `general` | 0 `General Voice` |

Các tên `announcements`, `resources`, `media`, `clips` vẫn có `ChannelType.TEXT`. Slice 1 không thêm ANNOUNCEMENT, FORUM, MEDIA hoặc STAGE type và không seed role đặc thù như Gamer/Student/Creator.

## 7. Create Server transaction

Input chỉ gồm `templateKey` và `name`. Không nhận `imageUrl`, `ownerId`, `inviteCode`, `role`, Category hoặc Channel seed từ client.

```text
requireAuth → userId từ JWT sub
  → Zod validate templateKey + trim/validate name
  → resolve static template config
  → generate secure 12-character URL-safe inviteCode
  → prisma.$transaction:
      create Server(ownerId=userId, inviteCode, ...)
      create ServerMembership(serverId, userId, role=ADMIN)
      create Category("Text Channels", position=0)
      create Category("Voice Channels", position=1)
      create all TEXT Channels under Text Channels
      create all VOICE Channels under Voice Channels
    COMMIT
  → return public Server detail needed for navigation/sidebar
```

Mọi write dùng cùng transaction client. Bất kỳ lỗi nào rollback toàn bộ. Invite code được tạo bằng cryptographic runtime, không dùng timestamp/counter/Math.random. Khi gặp unique collision (`P2002` đúng trên inviteCode), service retry toàn transaction/code tối đa năm attempts; lỗi khác được throw ngay. Hết retry, error middleware không làm lộ chi tiết database.

## 8. API/read model dự kiến

- `POST /api/servers`: bắt buộc Auth; tạo aggregate và trả Server public data cùng Category/Channel đã seed để frontend chuyển ngay vào Server mới.
- `GET /api/servers`: bắt buộc Auth; chỉ query qua membership của user hiện tại; ưu tiên trả Server summary để tránh payload tăng theo số Channel.
- `GET /api/servers/:serverId`: tải sidebar detail cho member; server không tồn tại và server không có membership đều trả 404 để không lộ server riêng tư.

Response loại trừ passwordHash, owner credentials, internal error và dữ liệu của Server ngoài membership. Slice 1 tạo và lưu `inviteCode` trong PostgreSQL. Các response create/list/detail đều loại trừ mã. Phạm vi Slice 2 đã duyệt gồm Owner xem, sao chép và tạo lại mã, cùng luồng tham gia qua `/invite#<code>`.

## 8.1 MEM-2 — Invitation và Membership

- Tái sử dụng `Server.inviteCode`, `Server.requiresApproval`, `ServerMembership` và `MembershipRole`. Chỉ endpoint invite dành cho Owner trả mã. Tạo lại dùng bộ sinh hiện tại, tối đa năm lần khi trùng đúng unique constraint, và từ chối mã trùng giá trị hiện hành. Không lưu lịch sử mã.
- `ServerBan` dùng khóa chính `(serverId, userId)` và `createdAt`. `ServerJoinRequest` có UUID, `serverId`, `userId`, `status`, `createdAt` và `decidedAt` nullable. Trạng thái là `PENDING`, `APPROVED`, `REJECTED`. Partial unique index trên `(serverId,userId)` chỉ áp dụng cho `PENDING`, cho phép lưu lần nộp đã xử lý.
- FK đến Server dùng CASCADE. FK đến User dùng RESTRICT như membership. Migration chỉ thêm bảng, enum và index mới. Giữ migration Slice 1 nguyên vẹn.
- Các lượt đọc invite, roster và danh sách đơn dùng cùng snapshot PostgreSQL cho quyền và dữ liệu, không khóa ghi hàng Server. Các thao tác ghi kiểm tra quyền ban đầu rồi lấy khóa hàng Server và kiểm tra lại membership, quyền và trạng thái liên quan trước khi ghi. Join kiểm tra lại mã hiện hành, tài khoản, ban và membership sau khóa. Approve và ban cập nhật trạng thái cùng membership trong một transaction.
- Join giới hạn 12 lần cho mỗi tài khoản trong mọi cửa sổ trượt 60 giây trên từng API process. Mỗi process giữ lịch sử lượt thử trong bộ nhớ, dọn mục hết hạn khi xử lý join và bắt đầu lại quota khi restart. Nộp lại sau reject có cooldown 60 giây theo cặp server/user dựa trên thời điểm quyết định lưu trong PostgreSQL. Các đơn pending vẫn chờ quyết định sau rotate hoặc tắt yêu cầu duyệt.

## 9. Migration và test protocol

1. Review FK delete actions trước khi deploy migration lên database.
2. Cập nhật `server/prisma/schema.prisma`; chạy format/validate/generate qua script dự án.
3. Sinh migration additive có tên rõ nghĩa; không chỉnh migration lịch sử.
4. Review SQL cho enum, UUID, NOT NULL, FK, composite FK, unique và index; xác nhận không có DROP/destructive alteration ngoài ý muốn.
5. Xác minh migration và chạy integration trên PostgreSQL test riêng. Mọi migration môi trường khác cần xác minh target và quyền thực hiện riêng. Không reset dữ liệu cần giữ.
6. Unit/contract tests: sáu template, name normalization, secure invite format, collision retry/exhaustion và field allowlist.
7. HTTP tests qua `createApp`: auth required, validation/error contract, create/list/detail, không nhận ownerId/inviteCode/role/imageUrl từ client.
8. PostgreSQL integration tests tối thiểu:
   - tạo thành công đúng aggregate cho từng template;
   - owner membership ADMIN và membership uniqueness;
   - forced failure rollback không để lại row một phần;
   - invite uniqueness và collision retry;
   - composite FK từ chối Channel/Category khác Server;
   - list/detail chỉ thấy Server có membership;
   - FK/delete behavior đúng REVIEW-13.
9. Chạy Auth regression, Prisma validate/generate, focused tests và `npm run check`; báo PASS/FAIL/NOT RUN theo lệnh thực tế.

In-memory repository tests không chứng minh PostgreSQL transaction, FK hoặc migration hoạt động; các boundary trên cần integration test thật.

## 10. Quyết định triển khai Slice 1 và điểm cần review

| ID | Quyết định/trạng thái | Ảnh hưởng |
|---|---|---|
| RESOLVED-11 | UUID membership PK + unique `(serverId,userId)` | schema/migration |
| RESOLVED-12 | Prisma `ServerTemplate` enum + shared Zod enum | contract/schema |
| REVIEW-13 | RESTRICT User references; CASCADE Server → Membership/Category → Channel | runtime test/development VERIFIED; review lại trước production và soft-delete slice |
| RESOLVED-14 | `imageUrl` nullable trong DB nhưng không thuộc create request | API/UI Slice 1 |
| RESOLVED-15 | Có `GET /api/servers/:serverId` membership-scoped | refresh/deep-link/sidebar |
| RESOLVED-16 | Tối đa 5 attempts; chỉ retry P2002 đúng inviteCode | service/test contract |

Các quyết định Community nâng cao, channel move/sync, soft-delete retention, attachment storage, Watch Party và research metrics vẫn OPEN ở slice sở hữu nhưng không chặn Slice 1.


## CHAT-4 — Lịch sử tin nhắn văn bản

- Migration additive tạo `Message` và thêm `Channel.nextMessageSequence BIGINT NOT NULL DEFAULT 1`. Hai unique index bảo vệ `(channelId, sequence)` và `(channelId, authorId, clientMessageId)`. FK đến Channel và User dùng `ON DELETE RESTRICT`. Rời, kick và ban chỉ xóa membership, nên giữ tác giả và lịch sử.
- Transaction gửi kiểm tra membership, ban và loại Channel, lấy cùng khóa hàng Server với ghi membership và xóa Channel, rồi xác minh lại quyền. Cấp sequence bằng cập nhật hàng Channel và chèn Message trong cùng transaction. Retry trùng nonce kiểm tra trước khi cấp sequence. Rollback cả bộ đếm và tin nhắn nếu ghi lỗi.
- Khóa Server giữ thứ tự **Server → Channel** đã dùng cho các thao tác cạnh tranh. Ghi ở các Channel cùng Server phải tuần tự. Server khác có thể xử lý song song. Lịch sử và subscribe dùng snapshot đọc. Kiểm tra người nhận và phát Socket.IO diễn ra sau commit.
- Hard delete Channel có tin nhắn trả `409 CHANNEL_HAS_MESSAGES`. Xóa Channel rỗng giữ hành vi CHAN-3. Client nhận sequence dưới dạng chuỗi thập phân và phân trang bằng cursor loại trừ chính nó.
- Socket.IO dùng một instance với bộ điều phối theo Server để sắp thứ tự publish và revoke đối với leave, kick và ban. Giới hạn 16 tác vụ chat đang chạy hoặc chờ theo Server. Mutation thu hồi quyền chạy trước chat đang chờ sau khi tác vụ hiện tại hoàn thành. Client dùng lịch sử REST để kiểm tra tin thiếu mỗi 10 giây khi đang xem TEXT Channel và còn kết nối. Triển khai nhiều instance cần thiết kế lại cơ chế phối hợp này.

## VOICE-5 — Phiên thoại ứng dụng

- Migration additive `20261130150000_add_voice_sessions` thêm bảng mới, unique `userId`, FK User RESTRICT và FK Channel SET NULL. Khi kênh bị xóa, row còn giữ `roomName` và `userId` để RoomService xử lý sau commit, rồi được dọn. `membershipId` là dấu phiên bản quyền. Backend đối chiếu với membership hiện hành để phiên đã mất quyền vẫn bị thu hồi kể cả khi user đã vào lại Server.
- Join dùng hàng đợi trong một Express process theo user và cùng khóa hàng Server với MEM-2/CHAN-3 khi kiểm tra quyền cuối. RoomService chạy ngoài transaction. Pending revoke giữ lại row để retry sau khi restart và chặn cấp ticket cho lần switch chưa ngắt được phòng cũ.
- `participantIdentity` do server sinh ngẫu nhiên cho mỗi phiên mới và chỉ được dùng lại khi resume đúng phiên. Ticket LiveKit dùng identity này làm subject. App giữ user ID và session ID ngoài metadata LiveKit.
- Webhook đã xác minh đối chiếu theo identity và phòng. Cleanup và retry truyền chính identity của kết nối cũ tới RoomService. Điều này giữ nguyên mục tiêu ngắt khi một tab khác xuất hiện giữa lần đọc và lần ghi. Grace 30 giây tính từ lần backend quan sát media còn hoạt động hoặc lúc phát ticket đầu tiên.
- Migration bổ sung identity giữ lại user UUID làm mục tiêu cleanup cho các row từ bản cũ và đánh dấu chúng chờ thu hồi. Người dùng vào lại để nhận phiên mới. Áp dụng lần nâng này khi backend voice cũ đã dừng.
