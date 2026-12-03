import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { inviteReturnState } from "../server/invite-session";
import { login } from "./auth.api";
import { useAuthFormFeedback } from "./useAuthFormFeedback";

export default function LoginPage() {
  const navigate = useNavigate();
  const returnState = inviteReturnState(useLocation().state);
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
    <div className="flex min-h-screen items-center justify-center bg-[#313338] p-4">
      <form onSubmit={handleSubmit} onInvalid={feedback.reportInvalidField} onChange={feedback.clearEditedField}
        className="w-full max-w-md rounded-lg bg-[#2b2d31] p-8 shadow-xl">
        <h1 className="mb-2 text-center text-2xl font-bold">Chào mừng trở lại!</h1>
        <p className="mb-8 text-center text-[#b5bac1]">Đăng nhập để tiếp tục sử dụng Discord Clone</p>
        <p id={feedback.feedbackId} role="alert"
          className={feedback.message ? "mb-4 rounded bg-red-500/15 p-3 text-sm text-red-400" : undefined}>{feedback.message}</p>
        <label htmlFor="login-email" className="mb-2 block text-xs font-bold uppercase text-[#b5bac1]">Email</label>
        <input id="login-email" name="email" type="email" autoComplete="username" required
          {...feedback.fieldFeedback("email")} value={email} onChange={(event) => setEmail(event.target.value)}
          className="mb-5 w-full rounded bg-[#1e1f22] p-3 text-white outline-none focus:ring-2 focus:ring-[#5865f2]" />
        <label htmlFor="login-password" className="mb-2 block text-xs font-bold uppercase text-[#b5bac1]">Mật khẩu</label>
        <input id="login-password" name="password" type="password" autoComplete="current-password" required
          {...feedback.fieldFeedback("password")} value={password} onChange={(event) => setPassword(event.target.value)}
          className="mb-6 w-full rounded bg-[#1e1f22] p-3 text-white outline-none focus:ring-2 focus:ring-[#5865f2]" />
        <button type="submit" disabled={loading} className="w-full rounded bg-[#5865f2] p-3 font-semibold text-white hover:bg-[#4752c4] disabled:opacity-50">
          {loading ? "Đang đăng nhập..." : "Đăng nhập"}
        </button>
        <p className="mt-5 text-sm text-[#b5bac1]">Chưa có tài khoản? <Link to="/register" state={returnState} className="text-[#00a8fc] hover:underline">Đăng ký</Link></p>
      </form>
    </div>
  );
}
