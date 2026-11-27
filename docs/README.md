# Tài liệu NCKH – Discord Clone

**Đề tài:** Thiết kế và xây dựng nền tảng giao tiếp thời gian thực.

**Mốc kiểm kê:** 13/11/2026 (UTC+7), nhánh gốc `main` tại commit
[`123dd6b`](https://github.com/BaoSon287/discord-clone/commit/123dd6b1e54b7e8701777d584b2e3599ce654177).

## Điều hướng

- [Kiến trúc hiện tại và dự kiến](architecture/system-overview.md)
- [Yêu cầu phần mềm v2.1 (baseline Slice 1)](requirements.md)
- [Lộ trình triển khai Slice 1](roadmap.md)
- [Mô hình dữ liệu và migration (nguồn thiết kế database chính)](database/data-model-plan.md)
- [ADR-001: PostgreSQL](decisions/ADR-001-postgresql.md)
- [ADR-002: JWT và bcrypt](decisions/ADR-002-authentication.md)
- [Báo cáo tiến độ](progress/week-01.md)
- [Tóm tắt ngắn gửi giảng viên](reports/bao-cao-ngan-2026-11-13.md)
- [Kết quả kiểm tra kỹ thuật](testing/verification-2026-11-13.md)
- [Ma trận kiểm thử authentication](testing/auth-tests.md)
- [Phương pháp nghiên cứu đồng bộ YouTube](research/methodology.md)
- [Mẫu biên bản thí nghiệm](research/experiments/experiment-template.md)
- [Mẫu dữ liệu quan sát](research/experiments/sync-results-template.csv)
- [Mẫu ma trận lần chạy](research/experiments/run-matrix-template.csv)

## Quy ước bằng chứng

- **PASS / FAIL:** chỉ dùng cho kiểm tra đã chạy, có lệnh, ngày, môi trường và kết quả thực tế.
- **SOURCE-VERIFIED:** xác nhận bằng mã nguồn, schema, migration hoặc lịch sử Git; không đồng nghĩa đã chạy end-to-end.
- **GITHUB-VERIFIED:** lấy trực tiếp từ GitHub CLI/API tại thời điểm kiểm kê.
- **NOT RUN:** có thể kiểm tra nhưng chưa chạy.
- **NEEDS VERIFICATION:** thiếu môi trường, dữ liệu hoặc bằng chứng để kết luận.
- **PLANNED:** mới là backlog/thiết kế, chưa có trong mã nguồn.

Không ghi token, mật khẩu, chuỗi kết nối có thông tin xác thực, `.env`, email thật hoặc dữ liệu cá nhân vào tài liệu và log.

## Nguồn đã đối chiếu

- Mã nguồn `client/src`, `server/src`; `package.json` và lockfile của từng ứng dụng.
- `server/prisma/schema.prisma`, migration `20261106100736_init`, Prisma config và `docker-compose.yml`.
- Git history cục bộ và `origin/main` sau `git fetch --prune`.
- GitHub repo, Issues, milestones, Project #2 và PR #5 qua `gh` ngày 13/11/2026.
- Kết quả lệnh tại [biên bản xác minh](testing/verification-2026-11-13.md).

`plan.pdf` và phản hồi gốc của giảng viên không có trong repository tại thời điểm kiểm kê. Việc đề xuất ban đầu dùng MySQL và yêu cầu báo cáo 1–3 tuần/lần được xem là thông tin do chủ dự án cung cấp, chưa đối chiếu được với tài liệu gốc trong repo.

## Checklist sau mỗi Issue

1. Đồng bộ `main`; ghi Issue, branch, PR và commit có liên quan.
2. Đối chiếu code/schema/routes/scripts; cập nhật phần “đã triển khai” và “dự kiến”.
3. Chạy các lệnh kiểm tra phù hợp; lưu lệnh, môi trường, thời gian, exit code và tóm tắt đã khử dữ liệu nhạy cảm.
4. Chỉ đánh dấu PASS khi đã chạy; giữ `NOT RUN` hoặc `NEEDS VERIFICATION` cho phần còn thiếu.
5. Cập nhật ADR nếu quyết định kỹ thuật hoặc rủi ro thay đổi.
6. Cập nhật báo cáo tuần và dữ liệu nghiên cứu; liên kết ngược đến Issue/PR/commit.
7. Soát secrets/PII và diff trước commit; ưu tiên PR để review, không tự đóng Issue.
