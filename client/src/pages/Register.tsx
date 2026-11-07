import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { register } from "../api/auth";

export default function Register() {
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.SubmitEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      await register(username, email, password);
      navigate("/login", { replace: true });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Đăng ký thất bại"
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#313338] p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg bg-[#2b2d31] p-8 shadow-xl"
      >
        <h1 className="mb-7 text-center text-2xl font-bold">
          Tạo tài khoản
        </h1>

        {error && (
          <p role="alert" className="mb-4 rounded bg-red-500/15 p-3 text-sm text-red-400">
            {error}
          </p>
        )}

        <label className="mb-2 block text-xs font-bold text-[#b5bac1]">
          TÊN NGƯỜI DÙNG
        </label>
        <input
          required
          minLength={3}
          maxLength={32}
          pattern="[A-Za-z0-9_]+"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="mb-5 w-full rounded bg-[#1e1f22] p-3 outline-none focus:ring-2 focus:ring-[#5865f2]"
        />

        <label className="mb-2 block text-xs font-bold text-[#b5bac1]">
          EMAIL
        </label>
        <input
          required
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-5 w-full rounded bg-[#1e1f22] p-3 outline-none focus:ring-2 focus:ring-[#5865f2]"
        />

        <label className="mb-2 block text-xs font-bold text-[#b5bac1]">
          MẬT KHẨU
        </label>
        <input
          required
          type="password"
          minLength={8}
          maxLength={72}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mb-6 w-full rounded bg-[#1e1f22] p-3 outline-none focus:ring-2 focus:ring-[#5865f2]"
        />

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded bg-[#5865f2] p-3 font-semibold text-white hover:bg-[#4752c4] disabled:opacity-50"
        >
          {loading ? "Đang đăng ký..." : "Đăng ký"}
        </button>

        <p className="mt-5 text-sm text-[#b5bac1]">
          Đã có tài khoản?{" "}
          <Link to="/login" className="text-[#00a8fc] hover:underline">
            Đăng nhập
          </Link>
        </p>
      </form>
    </div>
  );
}

