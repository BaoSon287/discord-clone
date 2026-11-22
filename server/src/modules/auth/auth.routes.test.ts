import type { UserDto } from "@discord-clone/shared";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import type {
  AuthRepository,
  AuthUser,
  CreateUserInput
} from "./auth.repository.js";

class InMemoryAuthRepository implements AuthRepository {
  private readonly users: AuthUser[] = [];

  async findByUsernameOrEmail(username: string, email: string) {
    return this.users.find((user) => user.username === username || user.email === email) ?? null;
  }

  async findByEmail(email: string) {
    return this.users.find((user) => user.email === email) ?? null;
  }

  async findById(id: string) {
    return this.users.find((user) => user.id === id) ?? null;
  }

  async create(input: CreateUserInput) {
    const user: AuthUser = {
      id: `user-${this.users.length + 1}`,
      ...input,
      avatarUrl: null,
      createdAt: new Date("2026-11-22T00:00:00.000Z")
    };
    this.users.push(user);
    return user;
  }
}

describe("auth HTTP contract", () => {
  const app = createApp({ authRepository: new InMemoryAuthRepository() });
  let token: string;

  beforeAll(() => {
    process.env.JWT_SECRET = "test-secret-that-is-only-used-by-vitest";
  });

  it("registers a normalized user without exposing passwordHash", async () => {
    const response = await request(app).post("/api/auth/register").send({
      username: "  test_user  ",
      email: "  TEST@Example.com  ",
      password: "password123"
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      message: "Đăng ký thành công",
      user: { id: "user-1", username: "test_user", email: "test@example.com" }
    });
    expect(response.body.user).not.toHaveProperty("passwordHash");
    expect(response.body.user).not.toHaveProperty("avatarUrl");
  });

  it("rejects duplicate users with the existing response contract", async () => {
    const response = await request(app).post("/api/auth/register").send({
      username: "test_user",
      email: "another@example.com",
      password: "password123"
    });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ message: "Username hoặc email đã được sử dụng" });
  });

  it("logs in and returns a bearer access token", async () => {
    const response = await request(app).post("/api/auth/login").send({
      email: "TEST@example.com",
      password: "password123"
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      message: "Đăng nhập thành công",
      tokenType: "Bearer",
      user: { id: "user-1", username: "test_user", email: "test@example.com", avatarUrl: null }
    });
    expect(response.body.accessToken).toEqual(expect.any(String));
    token = response.body.accessToken as string;
  });

  it("returns the current user for a valid token", async () => {
    const response = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject<UserDto>({
      id: "user-1",
      username: "test_user",
      email: "test@example.com",
      avatarUrl: null
    });
    expect(response.body.user).toHaveProperty("createdAt");
    expect(response.body.user).not.toHaveProperty("passwordHash");
  });

  it("preserves authentication error responses", async () => {
    const missing = await request(app).get("/api/auth/me");
    const invalid = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer invalid-token");

    expect(missing.status).toBe(401);
    expect(missing.body).toEqual({ message: "Bạn chưa đăng nhập" });
    expect(invalid.status).toBe(401);
    expect(invalid.body).toEqual({ message: "Token không hợp lệ hoặc đã hết hạn" });
  });
});
