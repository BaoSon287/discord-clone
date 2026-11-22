import {
  loginRequestSchema,
  registerRequestSchema,
  type LoginRequest,
  type RegisterRequest
} from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";

export function parseRegisterRequest(input: unknown): RegisterRequest {
  if (!input || typeof input !== "object") {
    throw new AppError(400, "Dữ liệu đăng ký không hợp lệ");
  }

  const data = input as Record<string, unknown>;
  if (
    typeof data.username !== "string" ||
    typeof data.email !== "string" ||
    typeof data.password !== "string"
  ) {
    throw new AppError(400, "Dữ liệu đăng ký không hợp lệ");
  }

  const parsed = registerRequestSchema.safeParse(data);
  if (!parsed.success) {
    throw new AppError(400, "Username, email hoặc mật khẩu không hợp lệ");
  }
  return parsed.data;
}

export function parseLoginRequest(input: unknown): LoginRequest {
  const parsed = loginRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(400, "Email và mật khẩu không hợp lệ");
  }
  return parsed.data;
}
