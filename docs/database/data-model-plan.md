# Mô hình dữ liệu hiện tại và kế hoạch mở rộng

**Nguồn:** `server/prisma/schema.prisma` và migration `20261106100736_init`, đối chiếu 13/11/2026.

## 1. Mô hình đã triển khai

Database provider là `postgresql`. Prisma Client được sinh vào `server/src/generated/prisma`; runtime dùng `@prisma/adapter-pg` và `DATABASE_URL`.

Chỉ có bảng `User`:

| Cột | Prisma / PostgreSQL | Ràng buộc |
|---|---|---|
| `id` | `String @db.Uuid` / `UUID` | primary key; Prisma tạo UUID |
| `username` | `String` / `TEXT` | NOT NULL, UNIQUE |
| `email` | `String` / `TEXT` | NOT NULL, UNIQUE |
| `passwordHash` | `String` / `TEXT` | NOT NULL |
| `avatarUrl` | `String?` / `TEXT` | nullable |
| `createdAt` | `DateTime` / `TIMESTAMP(3)` | NOT NULL, mặc định thời điểm hiện tại |
| `updatedAt` | `DateTime` / `TIMESTAMP(3)` | NOT NULL; Prisma cập nhật qua `@updatedAt` |

Migration tạo primary key và hai unique index `User_username_key`, `User_email_key`. Schema không khai báo relation, enum hoặc index nào khác.

### Lưu ý tính nhất quán

- Controller chuẩn hoá email thành chữ thường trước khi lưu/tìm; database không tự thực thi lowercase.
- Username không được đổi chữ hoa/thường; unique index theo quy tắc so sánh mặc định của PostgreSQL nên `UserA` và `usera` có thể khác nhau.
- `passwordHash` chứa bcrypt hash cost 12 theo source; không được trả trong response API.
- Chưa chạy truy vấn kiểm tra database live trong đợt tài liệu này. Schema validate PASS; trạng thái migration đã áp dụng và dữ liệu thực tế là **NEEDS VERIFICATION**.

## 2. Hạ tầng local đã khai báo

`docker-compose.yml` khai báo PostgreSQL 17, port host `5432`, volume `postgres_data`. Giá trị trong compose và `.env.example` chỉ là development defaults; tài liệu không sao chép `.env` thật.

Không chạy `prisma migrate deploy/dev/reset`, không reset container và không thay đổi dữ liệu trong đợt kiểm kê.

## 3. Mô hình dự kiến, chưa tồn tại trong schema

| Phạm vi | Issue | Thành phần dự kiến |
|---|---|---|
| Server và kênh | [#3](https://github.com/BaoSon287/discord-clone/issues/3) | `Server`, `ServerMember`, `Channel`, TEXT/VOICE |
| Role và quyền | [#12](https://github.com/BaoSon287/discord-clone/issues/12)–[#17](https://github.com/BaoSon287/discord-clone/issues/17) | role, permission, moderation |
| Tin nhắn | [#20](https://github.com/BaoSon287/discord-clone/issues/20)–[#24](https://github.com/BaoSon287/discord-clone/issues/24) | message, DM, history |
| Watch session | [#38](https://github.com/BaoSon287/discord-clone/issues/38) | trạng thái tạm; Issue nêu không lưu tick tần suất cao vào PostgreSQL |

Các tên trường và relation cụ thể chưa được quyết định, vì vậy không được trình bày như schema hiện hữu.

## 4. Ràng buộc cần quyết định trước khi code

- Unique `(serverId, userId)` cho membership và invariant server luôn có owner.
- Quy tắc xoá/cascade cho server, channel, message và membership.
- Phân biệt owner trực tiếp với role; kiểm tra quyền luôn ở backend.
- Scope mọi truy vấn theo membership để ngăn truy cập chéo server.
- Chính sách ban/invite và race condition khi join/leave.
- Index history, ví dụ `(channelId, createdAt, id)`, chỉ chốt sau khi có access pattern.

## 5. Quy trình migration an toàn đề xuất

1. Cập nhật schema trong branch của Issue và liên kết ADR/ERD.
2. Sinh migration trên database phát triển riêng; review SQL trước khi áp dụng.
3. Chạy `prisma format`, `prisma validate`, `prisma generate` và test constraint/relations.
4. Thử migration với bản sao dữ liệu dev; không dùng `migrate reset` với dữ liệu cần giữ.
5. Lưu lệnh, exit code và kết quả đã khử thông tin nhạy cảm trong `docs/testing/`.
6. Chỉ cập nhật trạng thái Issue sau review; không dùng công cụ GUI để sửa schema ngoài migration.
