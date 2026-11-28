import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createAccessToken } from "../../core/security/jwt.js";
import type { AuthRepository } from "../auth/auth.repository.js";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { ChannelRepository } from "./channel.repository.js";
import { canManageChannels } from "./channel.service.js";

it("allows Owner and ADMIN to manage channels and keeps MODERATOR and MEMBER read-only", () => {
  expect(canManageChannels("owner", "owner", "ADMIN")).toBe(true);
  expect(canManageChannels("owner", "admin", "ADMIN")).toBe(true);
  expect(canManageChannels("owner", "mod", "MODERATOR")).toBe(false);
  expect(canManageChannels("owner", "member", "MEMBER")).toBe(false);
});

it.each([
  { code: "P2028", sqlState: undefined },
  { code: "P2010", sqlState: "23505" },
  { code: "P2002", sqlState: undefined }
])("preserves unrelated Prisma errors ($code $sqlState) without retrying", async ({ code, sqlState }) => {
  const error = new Prisma.PrismaClientKnownRequestError("database failure", {
    code,
    clientVersion: "test",
    meta: sqlState ? { driverAdapterError: { cause: { kind: "postgres", originalCode: sqlState } } } : undefined
  });
  const transaction = vi.fn().mockRejectedValue(error);
  const repository = new ChannelRepository({ $transaction: transaction } as unknown as PrismaClient);

  await expect(repository.withTransaction(async () => null)).rejects.toBe(error);
  expect(transaction).toHaveBeenCalledOnce();
});

describe("channel HTTP boundary", () => {
  const authRepository: AuthRepository = {
    findByUsernameOrEmail: async () => null,
    findByEmail: async () => null,
    findById: async () => null,
    create: async () => { throw new Error("Not used by channel HTTP boundary tests"); }
  };
  const app = createApp({ authRepository });
  const categories = `/api/servers/${randomUUID()}/categories`;
  const category = `${categories}/${randomUUID()}`;
  const channels = `${category}/channels`;
  const channel = `${channels}/${randomUUID()}`;
  const actorId = randomUUID();
  const auth = () => `Bearer ${createAccessToken(actorId)}`;

  beforeAll(() => { vi.stubEnv("JWT_SECRET", "test-secret-that-is-only-used-by-vitest"); });
  afterAll(() => { vi.unstubAllEnvs(); });

  it("requires JWT on all six routes", async () => {
    const agent = request(app);
    await Promise.all([
      agent.post(categories), agent.patch(category), agent.delete(category),
      agent.post(channels), agent.patch(channel), agent.delete(channel)
    ].map((call) => call.expect(401)));
  });

  it("rejects bad IDs, empty patches, unauthorized fields, invalid positions and unsupported types", async () => {
    const agent = request(app);
    await Promise.all([
      agent.post("/api/servers/not-a-uuid/categories").send({ name: "Kênh" }),
      agent.patch(`${categories}/bad`).send({ name: "Chủ đề" }),
      agent.delete(`${channels}/bad`),
      agent.post(categories).send({ name: " ", serverId: randomUUID() }),
      agent.patch(category).send({}),
      agent.patch(category).send({ position: 1.5 }),
      agent.delete(category).send({ ownerId: actorId }),
      agent.post(channels).send({ name: "Test", type: "STAGE" }),
      agent.post(channels).send({ name: "Test", type: "TEXT", categoryId: randomUUID() }),
      agent.patch(channel).send({ type: "VOICE" }),
      agent.patch(channel).send({ position: -1 })
    ].map((call) => call.set("Authorization", auth()).expect(400)));
  });
});
