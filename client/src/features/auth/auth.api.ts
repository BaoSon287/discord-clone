import type { AuthResponse, UserDto } from "@discord-clone/shared";
import { apiRequest } from "../../services/apiClient";

export function register(username: string, email: string, password: string) {
  return apiRequest<{ message: string }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username, email, password })
  });
}

export function login(email: string, password: string) {
  return apiRequest<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
}

export function getMe(token: string) {
  return apiRequest<{ user: UserDto }>("/api/auth/me", {
    headers: { Authorization: `Bearer ${token}` }
  });
}
