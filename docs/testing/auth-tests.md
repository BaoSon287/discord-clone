# Ma trận kiểm thử authentication và bằng chứng

**Cập nhật:** 13/11/2026 (UTC+7).

**API contract:** SOURCE-VERIFIED từ routes/controllers/middleware; kết quả runtime chỉ theo từng ca đã chạy.

| ID | Kịch bản | Kỳ vọng theo source/contract | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| AUTH-01 | Register hợp lệ | 201; tạo user; không trả `passwordHash` | Chưa chạy trong đợt này | NOT RUN |
| AUTH-02 | Login hợp lệ | 200; bearer access token và user | Chưa chạy trong đợt này | NOT RUN |
| AUTH-03 | `/me` với token hợp lệ | 200; user theo `sub` | Chưa chạy trong đợt này | NOT RUN |
| AUTH-04 | `/me` không có Authorization | 401 | 401, thông báo chưa đăng nhập | **PASS 13/11/2026** |
| AUTH-05 | Login sai mật khẩu/email không tồn tại | 401; cùng một thông báo | Chưa chạy | NOT RUN |
| AUTH-06 | Username/email trùng | 409 | Chưa chạy | NOT RUN |
| AUTH-07A | Bearer token sai định dạng | 401 | 401, thông báo token không hợp lệ/hết hạn | **PASS 13/11/2026** |
| AUTH-07B | Token HS256 đã hết hạn | 401 | Chưa chạy | NOT RUN |
| AUTH-07C | Token ký thuật toán khác/sai secret | 401 | Chưa chạy | NOT RUN |
| AUTH-08 | Reload `/app` với token hợp lệ | xác minh lại `/me`, vẫn vào app | Chưa chạy browser | NOT RUN |
| AUTH-09 | Logout | xoá `sessionStorage`, chuyển `/login` | Chưa chạy browser | NOT RUN |
| AUTH-10 | Register input thiếu/sai kiểu/quá giới hạn | 400, không tạo user | Chưa chạy | NOT RUN |
| AUTH-11 | JSON hỏng hoặc body >20kb | 4xx ổn định, không lộ stack trace | Chưa chạy | NOT RUN |
| AUTH-12 | Database không sẵn sàng | lỗi an toàn, không lộ secret | Chưa chạy | NOT RUN |
| AUTH-13 | CORS origin không được phép | browser không truy cập response | Chưa chạy browser | NOT RUN |
| AUTH-14 | Thử nhiều lần/rate limit | bị giới hạn theo policy | Chưa có rate limiting trong source | SOURCE-VERIFIED: chưa có; test NOT RUN |

`AUTH-14` là thiếu sót xác nhận từ source, không phải kết quả load test. Các quan sát thủ công trước đây không có log đã khử dữ liệu nên không được chuyển thành PASS.

## Bằng chứng hai ca đã chạy

Môi trường và cách khởi động ghi tại [verification-2026-11-13.md](verification-2026-11-13.md). Các lệnh an toàn:

```bash
curl --silent --show-error --write-out '\nHTTP_STATUS=%{http_code}\n' \
  http://localhost:3000/api/auth/me

curl --silent --show-error --write-out '\nHTTP_STATUS=%{http_code}\n' \
  -H 'Authorization: Bearer not-a-jwt' \
  http://localhost:3000/api/auth/me
```

Không dùng token thật. Cả hai lệnh `curl` exit 0 và nhận HTTP 401.

## Cách chạy an toàn các ca còn lại

1. Dùng database/fixture thử nghiệm riêng, email giả thuộc miền dành cho ví dụ; không dùng tài khoản thật.
2. Không bật shell tracing và không đưa password/token vào command history hoặc tài liệu. Truyền secret qua biến tạm/runner được che và chỉ ghi status/message đã khử nhạy cảm.
3. Ghi precondition và dọn dữ liệu qua fixture có kiểm soát; không reset database đang dùng.
4. Với token hết hạn, tạo token test có TTL ngắn bằng harness; không sao chép JWT vào report.
5. Với UI, kiểm tra reload, đóng tab, logout, network error và token invalid/expired trên browser đã ghi phiên bản.

## Tiêu chí security cần theo dõi

- Response không chứa `passwordHash`, JWT secret, stack trace hoặc thông tin xác định tài khoản nhiều hơn contract.
- Login sai email và sai password phải có response tương đương để giảm user enumeration.
- Kiểm tra giới hạn username 3–32 ký tự, `[A-Za-z0-9_]`; email tối đa 254; password 8–72 khi register.
- Đánh giá rate limit, CSP, token revocation và lựa chọn cookie/session ở Issues #6/#56.
