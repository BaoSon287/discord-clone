import { afterEach, describe, expect, it, vi } from "vitest";
import { getMe, login, register } from "./auth.api";

describe("auth API client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the existing register endpoint and payload", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Đăng ký thành công" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await register("test_user", "test@example.com", "password123");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/api/auth/register",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ username: "test_user", email: "test@example.com", password: "password123" })
      })
    );
  });

  it("keeps login and current-user authorization behavior", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ accessToken: "token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ user: { id: "1" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await login("test@example.com", "password123");
    await getMe("token");

    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:3000/api/auth/login");
    expect(fetchMock.mock.calls[1]?.[1]).toEqual(expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer token" })
    }));
  });
});
