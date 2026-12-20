import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { AuthShell, authInput, authLabel } from "../../components/AuthShell";
import { inviteReturnState } from "../server/invite-session";
import { login } from "./auth.api";
import { useAuthFormFeedback } from "./useAuthFormFeedback";

export default function LoginPage() {
  const navigate = useNavigate();
  const returnState = inviteReturnState(useLocation().state);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const feedback = useAuthFormFeedback(error);

  async function handleSubmit(event: React.SubmitEvent) {
    event.preventDefault();
    feedback.reset();
    setError("");
    setLoading(true);
    try {
      const data = await login(email, password);
      sessionStorage.setItem("accessToken", data.accessToken);
      navigate(returnState ? "/invite" : "/app", { replace: true, state: returnState });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Đăng nhập thất bại");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell title="Chào mừng trở lại!" subtitle="Rất vui được gặp lại bạn.">
      <form onSubmit={handleSubmit} onInvalid={feedback.reportInvalidField} onChange={feedback.clearEditedField}>
        <p id={feedback.feedbackId} role="alert"
          className={feedback.message ? "mb-4 rounded bg-red-500/10 p-3 text-sm text-red-300" : undefined}>{feedback.message}</p>
        <label htmlFor="login-email" className={authLabel}>Email</label>
        <input id="login-email" name="email" type="email" autoComplete="username" required
          {...feedback.fieldFeedback("email")} value={email} onChange={(event) => setEmail(event.target.value)}
          className={authInput} />
        <label htmlFor="login-password" className={authLabel}>Mật khẩu</label>
        <div className="relative">
        <input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required
          {...feedback.fieldFeedback("password")} value={password} onChange={(event) => setPassword(event.target.value)}
          className={authInput + " pr-20"} />
        <button type="button" aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"} aria-pressed={showPassword}
          onClick={() => setShowPassword(!showPassword)} className="absolute right-2 top-1 flex h-9 min-w-14 items-center justify-center rounded-lg px-2 text-sm font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-high)]">
          {showPassword ? "Ẩn" : "Hiện"}
        </button>
        </div>
        <button type="submit" disabled={loading} className="primary-button mt-1 w-full">
          {loading ? "Đang đăng nhập..." : "Đăng nhập"}
        </button>
        <p className="mt-4 text-sm text-[var(--text-muted)]">Chưa có tài khoản? <Link to="/register" state={returnState} className="auth-link text-[#00a8fc] hover:underline">Đăng ký</Link></p>
      </form>
    </AuthShell>
  );
}
