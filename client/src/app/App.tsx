import { Navigate, Route, Routes } from "react-router";
import DashboardPage from "../features/dashboard/DashboardPage";
import LoginPage from "../features/auth/LoginPage";
import ProtectedRoute from "../features/auth/ProtectedRoute";
import RegisterPage from "../features/auth/RegisterPage";
import JoinRequestPage from "../features/server/JoinRequestPage";
import JoinServerPage from "../features/server/JoinServerPage";
import ServerDetailPage from "../features/server/ServerDetailPage";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/app" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/invite" element={<JoinServerPage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/app" element={<DashboardPage />} />
        <Route path="/servers/:serverId" element={<ServerDetailPage />} />
        <Route path="/invite/requests/:requestId" element={<JoinRequestPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
