const API_URL =
  import.meta.env.VITE_API_URL ?? "http://localhost:3000";

export interface User {
  id: string;
  username: string;
  email: string;
  avatarUrl: string | null;
}

interface AuthResponse {
  message: string;
  accessToken: string;
  user: User;
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message ?? "Có lỗi xảy ra");
  }

  return data as T;
}

export function register(
  username: string,
  email: string,
  password: string
) {
  return request<{ message: string }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username, email, password }),
  });
}

export function login(email: string, password: string) {
  return request<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function getMe(token: string) {
  return request<{ user: User }>("/api/auth/me", {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}
