import type { UserDto } from "@discord-clone/shared";
import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router";
import { getMe } from "./auth.api";

type AuthStatus = "checking" | UserDto | "unauthenticated";

export default function ProtectedRoute() {
  const [status, setStatus] = useState<AuthStatus>("checking");
  const token = sessionStorage.getItem("accessToken");

  useEffect(() => {
    let active = true;
    if (!token) return;

    getMe(token)
      .then(({ user }) => {
        if (active) setStatus(user);
      })
      .catch(() => {
        if (active) setStatus("unauthenticated");
      });

    return () => {
      active = false;
    };
  }, [token]);

  if (!token || status === "unauthenticated") return <Navigate to="/login" replace />;
  if (status === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#313338] text-white">
        Đang xác thực...
      </div>
    );
  }
  return <Outlet context={status} />;
}
