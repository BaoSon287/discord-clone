# ADR-001 – Dùng PostgreSQL thay cho MySQL

- **Trạng thái:** Accepted và đã hiện diện trong code
- **Ngày quyết định:** NEEDS VERIFICATION; commit đầu tiên có schema PostgreSQL là [`b5b812c`, 06/11/2026](https://github.com/BaoSon287/discord-clone/commit/b5b812c7cea39195cf6ddbc7a830bc6205d7fb07)
- **Liên quan:** [Issue #3](https://github.com/BaoSon287/discord-clone/issues/3)

## Bối cảnh

Theo thông tin chủ dự án cung cấp, đề xuất ban đầu chọn MySQL. Tệp đề xuất gốc không có trong repo nên chi tiết này chưa thể kiểm chứng tại chỗ. Mã nguồn thực tế cấu hình Prisma provider `postgresql`, adapter `pg`, Docker image PostgreSQL 17 và một migration PostgreSQL.

## Các phương án đã xem xét

1. **MySQL + Prisma:** phù hợp với dữ liệu quan hệ của MVP và khớp đề xuất ban đầu, nhưng không phải cấu hình đang được triển khai.
2. **PostgreSQL + Prisma:** cũng đáp ứng transaction, constraint và index; khớp code, migration và môi trường local hiện tại.
3. **CSDL tài liệu:** không được chọn vì phần cốt lõi dự kiến có nhiều quan hệ và invariant; chưa có bằng chứng cho thấy lợi ích vượt chi phí đổi mô hình.

## Quyết định

Duy trì PostgreSQL làm CSDL quan hệ, Prisma quản lý schema/migration và `@prisma/adapter-pg` làm adapter runtime. Docker Compose chỉ phục vụ môi trường phát triển local.

## Hệ quả và rủi ro

- Tài liệu, triển khai và công cụ vận hành phải dùng PostgreSQL; không giữ ví dụ MySQL như trạng thái hiện tại.
- Mọi thay đổi schema đi qua migration được review; tránh chỉnh tay bằng GUI.
- Cần kế hoạch backup/restore, migration production và connection pooling trước triển khai thật.
- Việc chọn PostgreSQL không chứng minh hệ thống nhanh hơn MySQL; hiệu năng phải được đo bằng workload cụ thể.
- Các khả năng như JSONB chưa được dùng và không phải lý do để tuyên bố lợi thế hiện tại.

## Xác minh

- `prisma validate` PASS ngày 13/11/2026.
- Migration live/data integrity: **NOT RUN** để tránh thay đổi dữ liệu.
- Nguồn: schema, migration, Prisma config, `docker-compose.yml`, package dependencies.
