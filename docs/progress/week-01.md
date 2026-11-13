# Báo cáo tiến độ khởi tạo – đến 13/11/2026

**Giai đoạn code được đối chiếu:** 06/11/2026–13/11/2026.

**Commit nền:** [`123dd6b`](https://github.com/BaoSon287/discord-clone/commit/123dd6b1e54b7e8701777d584b2e3599ce654177), đồng nhất với `origin/main` sau khi fetch.

## 1. Kết quả đã xác minh

| Nội dung | Bằng chứng | Trạng thái chính xác |
|---|---|---|
| Khởi tạo React/Vite/TypeScript/Tailwind và Express/TypeScript | source, package/lockfiles; commits [`a467d20`](https://github.com/BaoSon287/discord-clone/commit/a467d2014b5a0bbb6ff70e195c2c448fdf50e93a), [`47f5c3d`](https://github.com/BaoSon287/discord-clone/commit/47f5c3de680640cfeeb80cc437a88a003c6f4fd7) | SOURCE-VERIFIED; build PASS |
| PostgreSQL + Prisma, bảng `User` | schema, migration; [`b5b812c`](https://github.com/BaoSon287/discord-clone/commit/b5b812c7cea39195cf6ddbc7a830bc6205d7fb07) | SOURCE-VERIFIED; schema validate PASS; DB live NEEDS VERIFICATION |
| API register/login/me và JWT | routes/controllers; [`61050ae`](https://github.com/BaoSon287/discord-clone/commit/61050aeaaf4a6eac3ffab61a05bd35695d6490f3) | SOURCE-VERIFIED; luồng thành công NOT RUN trong đợt này |
| Login/Register/ProtectedRoute/Dashboard | source; [`b0301a2`](https://github.com/BaoSon287/discord-clone/commit/b0301a282c87a43a134b044eaf5cef45ad1d475b) | SOURCE-VERIFIED, build PASS; chưa có test UI/E2E |
| Audit setup | [PR #5](https://github.com/BaoSon287/discord-clone/pull/5), merge commit [`123dd6b`](https://github.com/BaoSon287/discord-clone/commit/123dd6b1e54b7e8701777d584b2e3599ce654177) | PR MERGED; Issue #1 vẫn OPEN |

Chi tiết lệnh và exit code ở [verification-2026-11-13.md](../testing/verification-2026-11-13.md).

## 2. GitHub backlog tại thời điểm kiểm kê

Truy vấn trực tiếp bằng GitHub CLI/API ngày 13/11/2026:

- 61 Issues: **61 OPEN, 0 CLOSED**.
- 8 milestones: **8 OPEN**, tổng 61 open issues, không milestone nào có due date.
- [Project #2](https://github.com/users/BaoSon287/projects/2): 61 items, tất cả ở trạng thái **Backlog**.
- Pull Requests: chỉ có [PR #5](https://github.com/BaoSon287/discord-clone/pull/5), trạng thái **MERGED** lúc 20:59:06 UTC+7 ngày 13/11/2026; không có status check/review được ghi trong API.

| Milestone | Open | Closed |
|---|---:|---:|
| M1 – Foundation & Authentication | 3 | 0 |
| M2 – Server & Channel Management | 7 | 0 |
| M3 – Roles & Permissions | 6 | 0 |
| M4 – Realtime Messaging | 10 | 0 |
| M5 – Voice & Video | 9 | 0 |
| M6 – YouTube Watch Together | 9 | 0 |
| M7 – Research & Evaluation | 7 | 0 |
| M8 – Deployment & Final Report | 10 | 0 |

### Các Issue gần nhất cần hiểu đúng

- [#1](https://github.com/BaoSon287/discord-clone/issues/1) OPEN/Backlog. PR #5 đã merge nhưng không khai báo closing issue; không tự xem Issue là hoàn tất.
- [#2](https://github.com/BaoSon287/discord-clone/issues/2) OPEN/Backlog. Source có UI/flow cơ bản, nhưng acceptance criteria và test chưa được xác nhận đầy đủ.
- [#6](https://github.com/BaoSon287/discord-clone/issues/6) OPEN/Backlog. Một phần validation đã có; security hardening/test suite chưa hoàn tất.
- [#3](https://github.com/BaoSon287/discord-clone/issues/3), [#4](https://github.com/BaoSon287/discord-clone/issues/4), [#7](https://github.com/BaoSon287/discord-clone/issues/7) đều OPEN/Backlog và chưa có code model/API tương ứng.
- [#46](https://github.com/BaoSon287/discord-clone/issues/46)–[#52](https://github.com/BaoSon287/discord-clone/issues/52) đều OPEN/Backlog; chưa có benchmark thực nghiệm.

## 3. Vấn đề và cách xử lý có bằng chứng

1. **Tóm tắt cũ có nguy cơ đồng nhất PR merge với Issue hoàn tất.** GitHub cho thấy PR #5 merged nhưng Issue #1 vẫn open. Tài liệu tách hai trạng thái và không đóng Issue.
2. **Đề xuất ban đầu nói MySQL, code dùng PostgreSQL.** Schema, migration, adapter và compose đều xác nhận PostgreSQL; ADR-001 ghi thay đổi và không tuyên bố lợi thế hiệu năng chưa đo.
3. **Mức kiểm thử auth bị mô tả quá rộng.** Chỉ hai ca 401 được chạy lại trong đợt này; những ca chủ dự án từng quan sát nhưng không có log được giữ ở NEEDS VERIFICATION/NOT RUN.
4. **`GET /` không phải endpoint kiểm tra.** Source chỉ khai báo `GET /api/health`; smoke test đúng endpoint trả HTTP 200.
5. **Chưa có test framework/scripts.** Không suy diễn build/typecheck thành unit/integration test; backlog #53–#55 vẫn mở.

## 4. Kế hoạch 1–3 tuần tiếp theo

1. Review PR tài liệu và thống nhất bằng chứng để cập nhật/đóng #1; không đóng tự động.
2. Nghiệm thu #2 bằng ma trận UI/auth, ưu tiên token hết hạn, reload, logout và lỗi mạng.
3. Thực hiện #6: validation thống nhất, rate limiting/threat model và test API; cập nhật ADR-002 nếu đổi cơ chế token.
4. Chỉ sau đó thiết kế #3 và review migration không phá huỷ dữ liệu trước #4/#7.
5. Chốt định nghĩa metrics #46 và pilot protocol #47 trước khi thu thập số liệu #48–#51.

## 5. Phạm vi chưa hoàn thành

Không có bằng chứng cho thấy Server/Channel, role, realtime chat, voice/video, Redis, LiveKit hoặc YouTube synchronization đã được triển khai. Không có số đo latency/drift nào để báo cáo.
