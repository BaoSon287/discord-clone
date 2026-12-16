import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { AuthShell, authInput, authLabel } from "../../components/AuthShell";
import { inviteReturnState } from "../server/invite-session";
import { register } from "./auth.api";
import { useAuthFormFeedback } from "./useAuthFormFeedback";

export default function RegisterPage() {
  const navigate = useNavigate();
  const returnState = inviteReturnState(useLocation().state);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const feedback = useAuthFormFeedback(error);

  async function handleSubmit(event: React.SubmitEvent) {
    event.preventDefault();
    feedback.reset();
    setError("");
    setLoading(true);
    try {
      await register(username, email, password);
      navigate("/login", { replace: true, state: returnState });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Đăng ký thất bại");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell title="Tạo tài khoản" subtitle="Tham gia không gian trò chuyện của bạn.">
      <form onSubmit={handleSubmit} onInvalid={feedback.reportInvalidField} onChange={feedback.clearEditedField}>
        <p id={feedback.feedbackId} role="alert"
          className={feedback.message ? "mb-4 rounded bg-red-500/10 p-3 text-sm text-red-300" : undefined}>{feedback.message}</p>
        <label htmlFor="register-username" className={authLabel}>Tên người dùng</label>
        <input id="register-username" name="username" autoComplete="username" required minLength={3} maxLength={32}
          {...feedback.fieldFeedback("username")} pattern="[A-Za-z0-9_]+" value={username}
          onChange={(event) => setUsername(event.target.value)}
          className={authInput} />
        <label htmlFor="register-email" className={authLabel}>Email</label>
        <input id="register-email" name="email" type="email" autoComplete="email" required
          {...feedback.fieldFeedback("email")} value={email} onChange={(event) => setEmail(event.target.value)}
          className={authInput} />
        <label htmlFor="register-password" className={authLabel}>Mật khẩu</label>
        <input id="register-password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={72}
          {...feedback.fieldFeedback("password")} value={password} onChange={(event) => setPassword(event.target.value)}
          className={authInput} />
        <button type="submit" disabled={loading} className="primary-button mt-1 w-full">
          {loading ? "Đang đăng ký..." : "Đăng ký"}
        </button>
        <p className="mt-4 text-sm text-[var(--text-muted)]">Đã có tài khoản? <Link to="/login" state={returnState} className="text-[#00a8fc] hover:underline">Đăng nhập</Link></p>
      </form>
    </AuthShell>
  );
}
