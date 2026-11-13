# Frontend React

Frontend hiện dùng React 19, Vite 8, TypeScript, React Router và Tailwind CSS. Phạm vi đã có gồm `/login`, `/register`, `/app` được bảo vệ và dashboard tối thiểu; chưa có giao diện server/channel/chat/voice/video/YouTube.

## Lệnh

```bash
npm ci
npm run dev
npm run typecheck
npm run lint
npm run build
```

`VITE_API_URL` có thể đặt trong `.env`; nếu không đặt, client dùng `http://localhost:3000`. Không commit `.env`, token hoặc thông tin tài khoản thử nghiệm.

Xem [kiến trúc](../docs/architecture/system-overview.md) và [ma trận kiểm thử auth](../docs/testing/auth-tests.md) để biết luồng và giới hạn hiện tại.
