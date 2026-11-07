import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { getMe, type User } from "../api/auth";

export default function Dashboard() {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    const token = sessionStorage.getItem("accessToken");

    if (!token) return;

    getMe(token).then((data) => {
      setUser(data.user);
    }).catch(() => {
      sessionStorage.removeItem("accessToken");
      navigate("/login", { replace: true });
    });
  }, [navigate]);

  function handleLogout() {
    sessionStorage.removeItem("accessToken");
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex min-h-screen bg-[#313338] text-white">
      <aside className="flex w-20 flex-col items-center gap-4 bg-[#1e1f22] p-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5865f2] text-xl font-bold">
          D
        </div>
      </aside>

      <aside className="w-60 bg-[#2b2d31] p-5">
        <h2 className="border-b border-[#404249] pb-4 font-bold">
          Discord Clone
        </h2>
        <p className="mt-6 text-sm text-[#949ba4]">
          CHƯA CÓ SERVER
        </p>
      </aside>

      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
        <h1 className="text-3xl font-bold">
          Chào mừng đến Discord Clone!
        </h1>

        <p className="text-[#b5bac1]">
          Xin chào, {user?.username ?? "người dùng"}!
        </p>

        <p className="text-center text-sm text-[#949ba4]">
          Bạn đã đăng nhập thành công. Chức năng tạo server sẽ được phát triển tiếp theo.
        </p>

        <button
          onClick={handleLogout}
          className="rounded bg-red-500 px-6 py-3 font-semibold hover:bg-red-600"
        >
          Đăng xuất
        </button>
      </main>
    </div>
  );
}

