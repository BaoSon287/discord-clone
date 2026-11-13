# ADR-002 – Authentication bằng bearer JWT và bcrypt

- **Trạng thái:** Implemented ở mức cơ bản; hardening và test đầy đủ còn mở
- **Ngày hình thành:** 06/11/2026 theo commits [`b5b812c`](https://github.com/BaoSon287/discord-clone/commit/b5b812c7cea39195cf6ddbc7a830bc6205d7fb07) và [`61050ae`](https://github.com/BaoSon287/discord-clone/commit/61050aeaaf4a6eac3ffab61a05bd35695d6490f3)
- **Liên quan:** [#2](https://github.com/BaoSon287/discord-clone/issues/2), [#6](https://github.com/BaoSon287/discord-clone/issues/6), [#56](https://github.com/BaoSon287/discord-clone/issues/56)

## Bối cảnh

Ứng dụng cần xác thực trước khi truy cập `/app` và API bảo vệ. Hiện tại dự án là một frontend trình duyệt và một REST API, chưa có session service hoặc hạ tầng thu hồi token.

## Các phương án

1. **Bearer access JWT trong web storage:** triển khai đơn giản và API không cần lưu session, nhưng token có thể bị lấy nếu xảy ra XSS và khó thu hồi trước hạn.
2. **Cookie HttpOnly chứa session/JWT:** giảm khả năng JavaScript đọc token; cần thiết kế SameSite, CSRF, CORS và lifecycle cookie.
3. **Opaque server session:** thu hồi/kiểm soát phiên thuận lợi hơn; cần session store và vận hành state.

## Quyết định đang được triển khai

- Mật khẩu băm bằng bcrypt với cost 12; register chấp nhận 8–72 ký tự.
- Access JWT ký HS256 bằng `JWT_SECRET`, subject là UUID user, hết hạn sau 1 giờ.
- Client lưu token trong `sessionStorage` và gửi `Authorization: Bearer <token>`.
- Middleware chỉ chấp nhận HS256 và yêu cầu `sub` là chuỗi.
- `/api/auth/me` là route được bảo vệ hiện tại; chưa có refresh, revoke, reset password hay email verification.

## Hệ quả và rủi ro

- Phiên mất khi đóng tab/browser theo semantics của `sessionStorage`; reload cùng tab có thể giữ token và được kiểm tra lại qua `/me`.
- Logout hiện chỉ xoá token phía client; token đã phát hành vẫn hợp lệ đến khi hết hạn nếu bị sao chép.
- XSS có thể đọc token. Cần đánh giá CSP, cookie HttpOnly hoặc mô hình session trước production.
- JWT secret phải đủ mạnh, được luân chuyển an toàn; đổi secret làm vô hiệu toàn bộ token hiện có.
- Cần rate limit, validation tập trung, log redaction và kiểm thử phân quyền. Không nên suy ra “production-ready” từ việc build thành công.

## Xác minh và việc tiếp theo

- Source/typecheck/build: SOURCE-VERIFIED và PASS ngày 13/11/2026.
- Thiếu token và token sai định dạng: PASS, đều trả 401.
- Register/login/me thành công, token hết hạn, duplicate, reload và logout E2E: **NOT RUN** trong đợt này.
- Quyết định dài hạn giữa bearer storage, cookie và session: **NEEDS VERIFICATION** sau threat model ở #6/#56.
