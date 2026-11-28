import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createAccessToken } from "../../core/security/jwt.js";
import type { AuthRepository } from "../auth/auth.repository.js";
import { isInviteCodeUniqueConstraintError } from "./invite-code.js";
import { createJoinRateLimit } from "./join-rate-limit.js";
import { canModerate } from "./membership.service.js";

const owner = { userId: "owner", role: "ADMIN" } as const;
const admin = { userId: "admin", role: "ADMIN" } as const;
const mod = { userId: "mod", role: "MODERATOR" } as const;
const member = { userId: "member", role: "MEMBER" } as const;

it("enforces the entire fixed hierarchy for kick and ban, including peer and self denials", () => {
  const actors = [owner, admin, mod, member];
  const targets = [...actors, { ...admin, userId: "peer-admin" }, { ...mod, userId: "peer-mod" }, { ...member, userId: "peer-member" }];
  expect(actors.map((actor) => targets.map((target) => canModerate(owner.userId, actor, target)))).toEqual([
    [false, true, true, true, true, true, true],
    [false, false, true, true, false, true, true],
    [false, false, false, true, false, false, true],
    [false, false, false, false, false, false, false]
  ]);
});

it("matches the exact invite unique constraint, ignoring unrelated metadata and compound collisions", () => {
  expect(isInviteCodeUniqueConstraintError({ code: "P2002", meta: { target: "Server_inviteCode_key" } })).toBe(true);
  expect(isInviteCodeUniqueConstraintError({ code: "P2002", meta: { target: ["inviteCode", "name"] } })).toBe(false);
  expect(isInviteCodeUniqueConstraintError({ code: "P2002", meta: { message: "inviteCode" } })).toBe(false);
  expect(isInviteCodeUniqueConstraintError({ code: "P2003", meta: { target: ["inviteCode"] } })).toBe(false);
});

function limiterProbe() {
  let time = 0;
  const limit = createJoinRateLimit(() => time);
  return (userId: string, at: number) => {
    time = at;
    const headers: Record<string, string> = {};
    const res = { locals: { userId }, set: (name: string, value: string) => { headers[name] = value; } };
    const next = vi.fn();
    limit({} as Request, res as unknown as Response, next);
    expect(next).toHaveBeenCalledOnce();
    return { error: next.mock.calls[0]?.[0], retryAfter: headers["Retry-After"] };
  };
}

it("limits the sliding window across the old global boundary and expires each attempt independently", () => {
  const attempt = limiterProbe();
  const alice = randomUUID();
  const bob = randomUUID();
  expect(attempt(bob, 0).error).toBeUndefined();
  for (let i = 0; i < 11; i += 1) expect(attempt(alice, 59_999).error).toBeUndefined();
  expect(attempt(alice, 60_000).error).toBeUndefined();
  expect(attempt(alice, 60_000).error).toMatchObject({ statusCode: 429 });
  expect(attempt(bob, 60_000).error).toBeUndefined();

  expect(attempt(alice, 119_998)).toMatchObject({ error: { statusCode: 429 }, retryAfter: "1" });
  for (let i = 0; i < 11; i += 1) expect(attempt(alice, 119_999).error).toBeUndefined();
  expect(attempt(alice, 119_999)).toMatchObject({ error: { statusCode: 429 }, retryAfter: "1" });
  expect(attempt(alice, 120_000).error).toBeUndefined();
});

it("reclaims idle accounts at expiration when the limiter is at capacity", () => {
  const attempt = limiterProbe();
  for (let i = 0; i < 10_000; i += 1) {
    const account = `a4692119-54b3-4a47-8ffd-${i.toString(16).padStart(12, "0")}`;
    expect(attempt(account, 0).error).toBeUndefined();
  }
  const newAccount = randomUUID();
  expect(attempt(newAccount, 59_999)).toMatchObject({ error: { statusCode: 429 }, retryAfter: "1" });
  expect(attempt(newAccount, 60_000).error).toBeUndefined();
});

describe("membership HTTP boundary", () => {
  const authRepository: AuthRepository = {
    findByUsernameOrEmail: async () => null,
    findByEmail: async () => null,
    findById: async () => null,
    create: async () => { throw new Error("Not used by membership HTTP boundary tests"); }
  };
  const app = createApp({ authRepository });
  const server = `/api/servers/${randomUUID()}`;
  const testerId = randomUUID();
  const token = () => `Bearer ${createAccessToken(testerId)}`;

  beforeAll(() => { vi.stubEnv("JWT_SECRET", "test-secret-that-is-only-used-by-vitest"); });
  afterAll(() => { vi.unstubAllEnvs(); });

  it("requires authentication for every new endpoint", async () => {
    const identifier = randomUUID();
    const anonymous = request(app);
    const responses = await Promise.all([
      anonymous.get(`${server}/invite`), anonymous.post(`${server}/invite/regenerate`),
      anonymous.post("/api/servers/invite/preview"),
      anonymous.post("/api/servers/join"), anonymous.get(`/api/servers/join-requests/${identifier}`),
      anonymous.patch(`${server}/join-settings`), anonymous.get(`${server}/members`),
      anonymous.delete(`${server}/members/me`), anonymous.delete(`${server}/members/${identifier}`),
      anonymous.post(`${server}/members/${identifier}/ban`), anonymous.get(`${server}/join-requests`),
      anonymous.post(`${server}/join-requests/${identifier}/approve`), anonymous.post(`${server}/join-requests/${identifier}/reject`)
    ]);
    expect(responses.map((res) => res.status)).toEqual(Array(13).fill(401));
  });

  it("rejects a forged body identity and non-UUID JWT subject before touching PostgreSQL", async () => {
    const forged = await request(app).post("/api/servers/join").set("Authorization", token())
      .send({ inviteCode: "Abcdef123_-Z", userId: randomUUID(), role: "ADMIN" });
    expect(forged.status).toBe(400);
    expect(forged.body).toEqual({ message: "Mã mời không hợp lệ" });
    await request(app).get(`${server}/invite`).set("Authorization", `Bearer ${createAccessToken("not-a-uuid")}`).expect(401);
  });

  it("throttles join submissions by JWT user without sharing quota across accounts", async () => {
    const agent = request(createApp({ authRepository }));
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await agent.post("/api/servers/join").set("Authorization", token()).send({}).expect(400);
    }
    const limited = await agent.post("/api/servers/join").set("Authorization", token()).send({}).expect(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    await agent.post("/api/servers/join").set("Authorization", `Bearer ${createAccessToken(randomUUID())}`).send({}).expect(400);
  });

  it("throttles previews separately from join submissions and requires an invite code", async () => {
    const agent = request(createApp({ authRepository }));
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await agent.post("/api/servers/invite/preview").set("Authorization", token()).send({ serverId: randomUUID() }).expect(400);
    }
    await agent.post("/api/servers/invite/preview").set("Authorization", token()).send({}).expect(429);
    await agent.post("/api/servers/join").set("Authorization", token()).send({}).expect(400);
  });

  it.each(["/join", "/invite/preview"])("does not write malformed invite payloads to logs for %s", async (path) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await request(app).post(`/api/servers${path}`).set("Authorization", token())
        .set("Content-Type", "application/json").send('{"inviteCode":"Abcdef123_-Z"').expect(400);
      expect(log).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });
});
