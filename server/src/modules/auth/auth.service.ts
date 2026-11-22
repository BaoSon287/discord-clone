import type { AuthResponse, LoginRequest, RegisterRequest, UserDto } from "@discord-clone/shared";
import bcrypt from "bcrypt";
import { AppError } from "../../core/errors/app-error.js";
import { createAccessToken } from "../../core/security/jwt.js";
import type { AuthRepository, AuthUser } from "./auth.repository.js";

function toUserDto(user: AuthUser): UserDto {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    avatarUrl: user.avatarUrl
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export class AuthService {
  constructor(private readonly repository: AuthRepository) {}

  async register(input: RegisterRequest): Promise<{
    message: string;
    user: Pick<UserDto, "id" | "username" | "email"> & { createdAt: Date };
  }> {
    const existingUser = await this.repository.findByUsernameOrEmail(input.username, input.email);
    if (existingUser) throw new AppError(409, "Username hoặc email đã được sử dụng");

    try {
      const user = await this.repository.create({
        username: input.username,
        email: input.email,
        passwordHash: await bcrypt.hash(input.password, 12)
      });
      return {
        message: "Đăng ký thành công",
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          createdAt: user.createdAt
        }
      };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(409, "Username hoặc email đã được sử dụng");
      }
      throw error;
    }
  }

  async login(input: LoginRequest): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const user = await this.repository.findByEmail(email);
    const validPassword = user ? await bcrypt.compare(input.password, user.passwordHash) : false;
    if (!user || !validPassword) throw new AppError(401, "Email hoặc mật khẩu không chính xác");

    return {
      message: "Đăng nhập thành công",
      accessToken: createAccessToken(user.id),
      tokenType: "Bearer",
      user: toUserDto(user)
    };
  }

  async getMe(userId: string): Promise<UserDto & { createdAt: Date }> {
    const user = await this.repository.findById(userId);
    if (!user) throw new AppError(401, "Tài khoản không tồn tại");
    return { ...toUserDto(user), createdAt: user.createdAt };
  }
}
