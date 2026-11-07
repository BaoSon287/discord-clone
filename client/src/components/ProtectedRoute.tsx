import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router";
import { getMe } from "../api/auth";

type AuthStatus = "checking" | "authenticated" | "unauthenticated";

export default function ProtectedRoute() {
  const [status, setStatus] = useState<AuthStatus>("checking");

  useEffect(() => {
    let active = true;
    const token = sessionStorage.getItem("accessToken");

    if (!token) {
      return;
    }

    getMe(token)
      .then(() => {
        if (active) setStatus("authenticated");
      })
      .catch(() => {
        if (active) setStatus("unauthenticated");
      });

    return () => {
      active = false;
    };
  }, []);

  const token = sessionStorage.getItem("accessToken");

  if (!token || status === "unauthenticated") {
    return <Navigate to="/login" replace />;
  }

  if (status === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#313338] text-white">
        Đang xác thực...
      </div>
    );
  }

  return <Outlet />;
}
