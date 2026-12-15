import type { ChatClientEvents, ChatServerEvents, Message, MessageChannel, WatchClientEvents, WatchServerEvents } from "@discord-clone/shared";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import { io, type Socket } from "socket.io-client";
import { getJwtSecret } from "../../core/config/env.js";
import { MessageRepository } from "../messages/message.repository.js";
import { attachMessageSocket } from "../messages/message.socket.js";
import { RealtimeAccess } from "../messages/realtime-access.js";
import type { VoiceProvider } from "../voice/livekit.adapter.js";
import { VoiceRepository } from "../voice/voice.repository.js";
import { VoiceService } from "../voice/voice.service.js";
import { WatchAccess } from "../watch/watch-access.js";
import { WatchService } from "../watch/watch.service.js";
import { attachWatchSocket } from "../watch/watch.socket.js";
import type { ServerSummary, ServerTemplate } from "@discord-clone/shared";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createAccessToken } from "../../core/security/jwt.js";
import { PrismaClient } from "../../generated/prisma/client.js";
import { ChannelRepository } from "./channel.repository.js";
import { ChannelService } from "./channel.service.js";
import { MembershipRepository } from "./membership.repository.js";
import { MembershipService } from "./membership.service.js";
import type {
  ServerRepository,
  ServerTransactionRepository
} from "./server.repository.js";
import { PrismaServerRepository } from "./server.repository.js";
import { ServerService } from "./server.service.js";
import { serverTemplates } from "./server.templates.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithPostgres = testDatabaseUrl ? describe : describe.skip;

function assertDedicatedTestDatabase(connectionString: string): void {
  const databaseName = decodeURIComponent(new URL(connectionString).pathname.slice(1)).toLowerCase();
  if (databaseName !== "discord_clone_test") {
    throw new Error("TEST_DATABASE_URL must point to the dedicated discord_clone_test database");
  }
}

describeWithPostgres("server PostgreSQL integration", () => {
  let prisma: PrismaClient;
  let repository: PrismaServerRepository;
  let ownerId: string;
  let otherUserId: string;

  beforeAll(async () => {
    assertDedicatedTestDatabase(testDatabaseUrl as string);
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: testDatabaseUrl as string })
    });
    const [database] = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    if (database?.name !== "discord_clone_test") throw new Error("Connected database is not discord_clone_test");
    repository = new PrismaServerRepository(prisma);
  });

  beforeEach(async () => {
    await prisma.voiceSession.deleteMany();
    await prisma.message.deleteMany();
    await prisma.channel.deleteMany();
    await prisma.category.deleteMany();
    await prisma.serverMembership.deleteMany();
    await prisma.server.deleteMany();
    await prisma.user.deleteMany();

    const owner = await prisma.user.create({
      data: {
        username: "integration_owner",
        email: "integration-owner@example.test",
        passwordHash: "not-a-real-password-hash"
      }
    });
    const otherUser = await prisma.user.create({
      data: {
        username: "integration_other",
        email: "integration-other@example.test",
        passwordHash: "not-a-real-password-hash"
      }
    });
    ownerId = owner.id;
    otherUserId = otherUser.id;
  });

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
  });

  it("persists the complete ordered aggregate and scopes list/detail by membership", async () => {
    const service = new ServerService(repository, () => "UniqueCode01");
    const created = await service.create(ownerId, { templateKey: "GAMING", name: "Gaming Hub" });

    expect(created.categories.map((category) => category.position)).toEqual([0, 1]);
    expect(created.categories[0]?.channels.map((channel) => channel.name))
      .toEqual(["general", "game-chat", "clips"]);
    expect(created.categories[1]?.channels.map((channel) => channel.name))
      .toEqual(["General Voice", "Team 1", "Team 2"]);

    const membership = await prisma.serverMembership.findUnique({
      where: { serverId_userId: { serverId: created.id, userId: ownerId } }
    });
    expect(membership?.role).toBe("ADMIN");

    expect(await service.list(ownerId)).toHaveLength(1);
    expect(await service.list(otherUserId)).toEqual([]);
    await expect(service.getDetail(created.id, otherUserId)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("persists the exact ordered seeds for all six templates", async () => {
    const templateKeys = Object.keys(serverTemplates) as ServerTemplate[];

    for (const [index, templateKey] of templateKeys.entries()) {
      const inviteCode = `Template${String(index + 1).padStart(4, "0")}`;
      const created = await new ServerService(repository, () => inviteCode).create(
        ownerId,
        { templateKey, name: `${templateKey} Server` }
      );
      const template = serverTemplates[templateKey];

      expect(created.categories).toEqual([
        expect.objectContaining({
          name: "Text Channels",
          position: 0,
          channels: template.textChannels.map((channel) => expect.objectContaining(channel))
        }),
        expect.objectContaining({
          name: "Voice Channels",
          position: 1,
          channels: template.voiceChannels.map((channel) => expect.objectContaining(channel))
        })
      ]);
    }

    expect(await prisma.server.count()).toBe(6);
    expect(await prisma.serverMembership.count()).toBe(6);
    expect(await prisma.category.count()).toBe(12);
  });

  it("enforces unique membership for each Server and User pair", async () => {
    const created = await new ServerService(repository, () => "Membership01").create(
      ownerId,
      { templateKey: "CREATE_MY_OWN", name: "Membership" }
    );

    await expect(prisma.serverMembership.create({
      data: { serverId: created.id, userId: ownerId, role: "ADMIN" }
    })).rejects.toMatchObject({ code: "P2002" });
    expect(await prisma.serverMembership.count({
      where: { serverId: created.id, userId: ownerId }
    })).toBe(1);
  });

  it("retries only inviteCode P2002 collisions and keeps invite codes unique", async () => {
    await new ServerService(repository, () => "Duplicate001").create(
      ownerId,
      { templateKey: "CREATE_MY_OWN", name: "First" }
    );
    const codes = ["Duplicate001", "UniqueCode02"];
    const inviteCodeFactory = vi.fn(() => codes.shift() as string);
    await new ServerService(repository, inviteCodeFactory).create(
      ownerId,
      { templateKey: "FRIENDS", name: "Second" }
    );

    const storedCodes = await prisma.server.findMany({ select: { inviteCode: true } });
    expect(new Set(storedCodes.map((item) => item.inviteCode)).size).toBe(2);
    expect(inviteCodeFactory).toHaveBeenCalledTimes(2);

    const differentConstraintRepository: ServerRepository = {
      withTransaction: async <T>(): Promise<T> => {
        await prisma.user.create({
          data: {
            username: "integration_owner",
            email: "another-owner@example.test",
            passwordHash: "not-a-real-password-hash"
          }
        });
        throw new Error("duplicate username should have failed");
      },
      listForUser: (userId: string): Promise<ServerSummary[]> => repository.listForUser(userId),
      findDetailForMember: (serverId, userId) =>
        repository.findDetailForMember(serverId, userId)
    };
    const nonInviteFactory = vi.fn(() => "NotRetried01");

    await expect(new ServerService(differentConstraintRepository, nonInviteFactory).create(
      ownerId,
      { templateKey: "CREATE_MY_OWN", name: "No Retry" }
    )).rejects.toMatchObject({ code: "P2002" });
    expect(nonInviteFactory).toHaveBeenCalledTimes(1);
  });

  it("rolls back all writes when channel creation fails", async () => {
    const failingRepository: ServerRepository = {
      withTransaction: <T>(operation: (transaction: ServerTransactionRepository) => Promise<T>) =>
        repository.withTransaction((transaction) => operation({
          ...transaction,
          createServer: transaction.createServer.bind(transaction),
          createOwnerMembership: transaction.createOwnerMembership.bind(transaction),
          createCategory: transaction.createCategory.bind(transaction),
          findCreatedDetail: transaction.findCreatedDetail.bind(transaction),
          createChannels: async () => { throw new Error("forced channel failure"); }
        })),
      listForUser: (userId: string): Promise<ServerSummary[]> => repository.listForUser(userId),
      findDetailForMember: (serverId, userId) =>
        repository.findDetailForMember(serverId, userId)
    };

    await expect(new ServerService(failingRepository, () => "Rollback0001").create(
      ownerId,
      { templateKey: "CREATE_MY_OWN", name: "Rollback" }
    )).rejects.toThrow("forced channel failure");

    expect(await prisma.server.count()).toBe(0);
    expect(await prisma.serverMembership.count()).toBe(0);
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.channel.count()).toBe(0);
  });

  it("rejects a Channel that references a Category from another Server", async () => {
    const service = new ServerService(repository, () => "Constraint01");
    const first = await service.create(ownerId, { templateKey: "CREATE_MY_OWN", name: "First" });
    const second = await new ServerService(repository, () => "Constraint02").create(
      ownerId,
      { templateKey: "CREATE_MY_OWN", name: "Second" }
    );

    await expect(prisma.channel.create({
      data: {
        serverId: first.id,
        categoryId: second.categories[0]?.id as string,
        name: "cross-server",
        type: "TEXT",
        position: 99
      }
    })).rejects.toMatchObject({ code: "P2003" });
  });

  it("enforces User RESTRICT policies and cascades Server-owned records", async () => {
    const created = await new ServerService(repository, () => "DeleteRules1").create(
      ownerId,
      { templateKey: "GAMING", name: "Delete Rules" }
    );
    await prisma.serverMembership.create({
      data: { serverId: created.id, userId: otherUserId, role: "MEMBER" }
    });

    await expect(prisma.user.delete({ where: { id: otherUserId } }))
      .rejects.toMatchObject({ code: "P2003" });

    await prisma.serverMembership.delete({
      where: { serverId_userId: { serverId: created.id, userId: ownerId } }
    });
    await expect(prisma.user.delete({ where: { id: ownerId } }))
      .rejects.toMatchObject({ code: "P2003" });

    await prisma.server.delete({ where: { id: created.id } });

    expect(await prisma.serverMembership.count({ where: { serverId: created.id } })).toBe(0);
    expect(await prisma.category.count({ where: { serverId: created.id } })).toBe(0);
    expect(await prisma.channel.count({ where: { serverId: created.id } })).toBe(0);
  });

  describe("CHAN-3", () => {
    let serverId: string;
    let categoryId: string;
    let channelRepository: ChannelRepository;
    let channelService: ChannelService;
    let app: ReturnType<typeof createApp>;
    const auth = (id: string) => `Bearer ${createAccessToken(id)}`;
    const resources = () => `/api/servers/${serverId}/categories`;
    const channels = (id = categoryId) => `${resources()}/${id}/channels`;
    const categoryOrder = () => prisma.category.findMany({ where: { serverId }, orderBy: [{ position: "asc" }, { id: "asc" }] });
    const channelOrder = () => prisma.channel.findMany({ where: { serverId, categoryId }, orderBy: [{ position: "asc" }, { id: "asc" }] });

    beforeAll(() => { vi.stubEnv("JWT_SECRET", "test-secret-that-is-only-used-by-vitest"); });
    afterAll(() => { vi.unstubAllEnvs(); });
    beforeEach(async () => {
      const server = await new ServerService(repository).create(ownerId, { name: "Channel test", templateKey: "GAMING" });
      serverId = server.id;
      categoryId = server.categories[0]!.id;
      channelRepository = new ChannelRepository(prisma);
      channelService = new ChannelService(channelRepository);
      app = createApp({ channelService, serverRepository: repository });
    });

    it("creates, renames, reorders and deletes categories and TEXT/VOICE channels with contiguous positions", async () => {
      const agent = request(app);
      const token = auth(ownerId);
      const original = (await channelOrder())[0]!;
      const added = await agent.post(resources()).set("Authorization", token).send({ name: "  Cộng đồng  " }).expect(201);
      const newCategoryId = added.body.category.id as string;
      expect(added.body.category).toEqual({ id: newCategoryId, name: "Cộng đồng", position: 2 });
      await agent.patch(`${resources()}/${newCategoryId.toUpperCase()}`).set("Authorization", token)
        .send({ name: "Cộng đồng mới", position: 0 }).expect(200, { category: { id: newCategoryId, name: "Cộng đồng mới", position: 0 } });
      expect((await categoryOrder()).map(({ position }) => position)).toEqual([0, 1, 2]);
      await agent.patch(`${resources()}/${categoryId}`).set("Authorization", token).send({ position: 3 }).expect(400);
      await agent.delete(`${resources()}/${categoryId}`).set("Authorization", token).expect(409);
      const voice = await agent.post(channels()).set("Authorization", token).send({ name: "general", type: "VOICE" }).expect(201);
      const newChannelId = voice.body.channel.id as string;
      expect(voice.body.channel).toEqual({ id: newChannelId, name: "general", type: "VOICE", position: 3 });
      await agent.patch(`${channels()}/${newChannelId.toUpperCase()}`).set("Authorization", token)
        .send({ name: "Phòng thoại", position: 0 }).expect(200, { channel: { id: newChannelId, name: "Phòng thoại", type: "VOICE", position: 0 } });
      await agent.patch(`${channels()}/${newChannelId}`).set("Authorization", token).send({ position: 4 }).expect(400);
      expect((await channelOrder()).map(({ position }) => position)).toEqual([0, 1, 2, 3]);
      const text = await agent.post(channels(newCategoryId)).set("Authorization", token).send({ name: "A", type: "TEXT" }).expect(201);
      expect(text.body.channel).toMatchObject({ type: "TEXT", position: 0 });
      await agent.delete(`${channels(newCategoryId)}/${text.body.channel.id}`).set("Authorization", token).expect(200, { ok: true });
      await agent.delete(`${channels()}/${newChannelId}`).set("Authorization", token).expect(200, { ok: true });
      await agent.delete(`${resources()}/${newCategoryId}`).set("Authorization", token).expect(200, { ok: true });
      expect((await categoryOrder()).map(({ position }) => position)).toEqual([0, 1]);
      const remaining = await channelOrder();
      expect(remaining.map(({ position }) => position)).toEqual([0, 1, 2]);
      expect(remaining[0]).toEqual(original);
    });

    it("enforces current membership, fixed management roles and resource scoping", async () => {
      const agent = request(app);
      const otherToken = auth(otherUserId);
      const serverPath = `/api/servers/${serverId}`;
      const channelId = (await channelOrder())[0]!.id;
      await agent.post(resources()).set("Authorization", otherToken).send({ name: "Denied" }).expect(404);
      await agent.get(serverPath).set("Authorization", otherToken).expect(404);
      const membership = await prisma.serverMembership.create({ data: { serverId, userId: otherUserId, role: "MEMBER" } });
      for (const role of ["MEMBER", "MODERATOR"] as const) {
        await prisma.serverMembership.update({ where: { id: membership.id }, data: { role } });
        const detail = await agent.get(serverPath).set("Authorization", otherToken).expect(200);
        expect(detail.body.viewer).toEqual({ canManageChannels: false });
        expect(detail.body.server.categories[0].channels[0]).toMatchObject({ id: channelId });
        await agent.post(resources()).set("Authorization", otherToken).send({ name: "Denied" }).expect(403);
        await agent.patch(`${channels()}/${channelId}`).set("Authorization", otherToken).send({ name: "Denied" }).expect(403);
        await agent.delete(`${channels()}/${channelId}`).set("Authorization", otherToken).expect(403);
      }
      await prisma.serverMembership.update({ where: { id: membership.id }, data: { role: "ADMIN" } });
      const detail = await agent.get(serverPath).set("Authorization", otherToken).expect(200);
      expect(detail.body.viewer).toEqual({ canManageChannels: true });
      expect(detail.body.server).not.toHaveProperty("ownerId");
      await agent.post(resources()).set("Authorization", otherToken).send({ name: "Admin category" }).expect(201);
      const foreign = await new ServerService(repository).create(ownerId, { name: "Other server", templateKey: "GAMING" });
      const foreignCategory = foreign.categories[0]!;
      const sameServerOther = (await categoryOrder())[1]!.id;
      await agent.patch(`${resources()}/${foreignCategory.id}`).set("Authorization", otherToken).send({ position: 0 }).expect(404);
      await agent.post(channels(foreignCategory.id)).set("Authorization", otherToken).send({ name: "Denied", type: "TEXT" }).expect(404);
      await agent.delete(`${channels(sameServerOther)}/${channelId}`).set("Authorization", otherToken).expect(404);
      await agent.patch(`${channels()}/${foreignCategory.channels[0]!.id}`).set("Authorization", otherToken).send({ name: "Denied" }).expect(404);
      expect((await channelOrder())[0]?.id).toBe(channelId);
    });

    it("rolls back all position updates if the final rename fails", async () => {
      const before = await channelOrder();
      const transaction = channelRepository.withTransaction.bind(channelRepository);
      const failure = vi.spyOn(channelRepository, "withTransaction").mockImplementationOnce((operation) => transaction(async (tx) => {
        const update = tx.updateChannel.bind(tx);
        vi.spyOn(tx, "updateChannel").mockImplementation((...args) => {
          if (args[3].name) throw new Error("forced channel rename failure");
          return update(...args);
        });
        return operation(tx);
      }));
      try {
        await expect(channelService.updateChannel(serverId, ownerId, categoryId, before[0]!.id, { position: 2, name: "New name" }))
          .rejects.toThrow("forced channel rename failure");
      } finally { failure.mockRestore(); }
      expect(await channelOrder()).toEqual(before);
    });

    it("serializes concurrent reorders with the same server lock", async () => {
      const [first, second, third] = await channelOrder();
      const agent = request(app);
      const token = auth(ownerId);
      await Promise.all([
        agent.patch(`${channels()}/${first!.id}`).set("Authorization", token).send({ position: 2 }).expect(200),
        agent.patch(`${channels()}/${third!.id}`).set("Authorization", token).send({ position: 0 }).expect(200)
      ]);
      expect((await channelOrder()).map(({ id, position }) => [id, position]))
        .toEqual([[third!.id, 0], [second!.id, 1], [first!.id, 2]]);
    });

    it("returns a retryable 503 without partial writes when PostgreSQL times out waiting for the server lock", async () => {
      const before = await categoryOrder();
      const category = before[0]!;
      const path = `${resources()}/${category.id}`;
      const token = auth(ownerId);
      const update = { name: "Rename after lock", position: 1 };
      const agent = request(app);

      // Keep the lock until the response arrives so the contender must hit the PostgreSQL timeout.
      await new MembershipRepository(prisma).withTransaction(async (holder) => {
        expect(await holder.lockServer(serverId)).toBeDefined();
        await agent.patch(path).set("Authorization", token).send(update).timeout(4_000).expect(503, {
          code: "CHANNEL_LAYOUT_BUSY",
          message: "Server đang được cập nhật. Vui lòng thử lại."
        });
      });
      expect(await categoryOrder()).toEqual(before);

      await agent.patch(path).set("Authorization", token).send(update).expect(200, {
        category: { id: category.id, ...update }
      });
      expect((await categoryOrder()).map(({ id, position }) => [id, position])).toEqual([[before[1]!.id, 0], [category.id, 1]]);
    });

    it("preserves a successful channel create when it races a category delete", async () => {
      const empty = await channelService.createCategory(serverId, ownerId, { name: "Empty" });
      const agent = request(app);
      const token = auth(ownerId);
      const [created, deleted] = await Promise.all([
        agent.post(channels(empty.id)).set("Authorization", token).send({ name: "Racing channel", type: "TEXT" }),
        agent.delete(`${resources()}/${empty.id}`).set("Authorization", token)
      ]);
      expect([[201, 409], [404, 200]]).toContainEqual([created.status, deleted.status]);
      const category = await prisma.category.findUnique({ where: { id: empty.id }, include: { channels: true } });
      if (created.status === 201) {
        expect(category?.channels).toMatchObject([{ id: created.body.channel.id, position: 0 }]);
      } else {
        expect(category).toBeNull();
      }
    });

    it("denies a channel mutation when the actor loses membership while waiting for the lock", async () => {
      const membership = await prisma.serverMembership.create({ data: { serverId, userId: otherUserId, role: "ADMIN" } });
      let signalLock = () => {};
      const reachedLock = new Promise<void>((resolve) => { signalLock = resolve; });
      const transaction = channelRepository.withTransaction.bind(channelRepository);
      vi.spyOn(channelRepository, "withTransaction").mockImplementationOnce((operation) => transaction(async (tx) => {
        const lock = tx.lockServer.bind(tx);
        vi.spyOn(tx, "lockServer").mockImplementationOnce((id) => { signalLock(); return lock(id); });
        return operation(tx);
      }));
      let response: Promise<request.Response> | undefined;
      await new MembershipRepository(prisma).withTransaction(async (tx) => {
        await tx.lockServer(serverId);
        response = request(app).post(resources()).set("Authorization", auth(otherUserId)).send({ name: "Revoked" })
          .then((result) => result);
        await Promise.race([
          reachedLock,
          response.then(() => { throw new Error("Expected the request to reach the server lock"); })
        ]);
        await tx.removeMember(membership.id);
      });
      expect((await response)?.status).toBe(404);
      expect(await prisma.category.count({ where: { serverId, name: "Revoked" } })).toBe(0);
    });
  });

  describe("MEM-2", () => {
    const originalCode = "Abcdef123_-Z";
    const nextCode = "NextCode0001";
    const otherCode = "OtherCode001";
    let serverId: string;
    let clock: number;
    let membershipRepository: MembershipRepository;
    let service: MembershipService;
    let app: ReturnType<typeof createApp>;

    beforeAll(() => { vi.stubEnv("JWT_SECRET", "test-secret-that-is-only-used-by-vitest"); });
    afterAll(() => { vi.unstubAllEnvs(); });

    beforeEach(async () => {
      clock = Date.now();
      membershipRepository = new MembershipRepository(prisma);
      service = new MembershipService(membershipRepository, () => nextCode, () => clock);
      app = createApp({ serverRepository: repository, membershipService: service });
      serverId = (await new ServerService(repository, () => originalCode).create(
        ownerId, { templateKey: "GAMING", name: "Membership hub" }
      )).id;
    });

    const auth = (userId: string) => `Bearer ${createAccessToken(userId)}`;
    const resource = (path = "") => `/api/servers/${serverId}${path}`;
    const join = (token: string, inviteCode = originalCode) => request(app).post("/api/servers/join")
      .set("Authorization", token).send({ inviteCode });
    const preview = (token: string, inviteCode = originalCode) => request(app).post("/api/servers/invite/preview")
      .set("Authorization", token).send({ inviteCode });
    const setting = (token: string, requiresApproval: boolean) => request(app).patch(resource("/join-settings"))
      .set("Authorization", token).send({ requiresApproval });
    const member = (userId: string) => prisma.serverMembership.findUnique({ where: { serverId_userId: { serverId, userId } } });
    async function addUser(name: string) {
      return (await prisma.user.create({ data: {
        username: name, email: `${name}@slice2.example.test`, passwordHash: "not-a-real-password-hash"
      } })).id;
    }

    it("requires a current invite to join and only exposes the code to Owner without caching", async () => {
      const ownerToken = auth(ownerId);
      const otherToken = auth(otherUserId);
      const applicantId = await addUser("invited_user");
      const applicantToken = auth(applicantId);
      await prisma.serverMembership.create({ data: { serverId, userId: otherUserId, role: "ADMIN" } });
      await membershipRepository.withTransaction(async (tx) => {
        expect(await tx.lockServer(serverId)).toBeDefined();
        await Promise.all([
          request(app).get(resource("/invite")).set("Authorization", ownerToken).timeout(2_000)
            .expect("Cache-Control", "no-store").expect(200, { inviteCode: originalCode }),
          request(app).get(resource("/members")).set("Authorization", otherToken).timeout(2_000).expect(200),
          request(app).get(resource("/join-requests")).set("Authorization", otherToken).timeout(2_000)
            .expect(200, { requests: [] }),
          setting(otherToken, true).timeout(2_000).expect(403)
        ]);
      });
      await request(app).post("/api/servers/join").set("Authorization", applicantToken).send({ serverId }).expect(400);
      await request(app).post(resource("/join")).set("Authorization", applicantToken).expect(404);
      await join(applicantToken, "Unknown00001").expect(404);
      await preview(applicantToken, "Unknown00001").expect(404);
      const summary = { name: "Membership hub", imageUrl: null, requiresApproval: false };
      await preview(applicantToken).expect("Cache-Control", "no-store").expect(200, summary);
      expect(await member(applicantId)).toBeNull();
      expect(await prisma.serverJoinRequest.count({ where: { serverId, userId: applicantId } })).toBe(0);
      await request(app).get("/api/servers").set("Authorization", applicantToken).expect(200, { servers: [] });
      await request(app).get(resource("/invite")).set("Authorization", otherToken).expect(403);
      await request(app).post(resource("/invite/regenerate")).set("Authorization", otherToken).expect(403);
      await request(app).post(resource("/invite/regenerate")).set("Authorization", ownerToken).expect("Cache-Control", "no-store")
        .expect(200, { inviteCode: nextCode });
      await join(otherToken).expect(404);
      await join(otherToken, nextCode).expect(200, { status: "ALREADY_MEMBER", serverId });
      await preview(applicantToken).expect(404);
      await join(applicantToken).expect(404);
      expect(await member(applicantId)).toBeNull();
      await preview(applicantToken, nextCode).expect(200, summary);
      await join(applicantToken, nextCode).expect(200, { status: "JOINED", serverId });
      expect(await member(applicantId)).toMatchObject({ role: "MEMBER" });
      const oldDetail = await request(app).get(resource()).set("Authorization", ownerToken).expect(200);
      const list = await request(app).get("/api/servers").set("Authorization", ownerToken).expect(200);
      expect(oldDetail.body.server).not.toHaveProperty("inviteCode");
      expect(list.body.servers[0]).not.toHaveProperty("inviteCode");
    });

    it("retries real invite collisions, changes the code and exhausts after at most five attempts", async () => {
      await new ServerService(repository, () => otherCode).create(ownerId, { templateKey: "GAMING", name: "Other server" });
      const factory = vi.fn(() => nextCode).mockReturnValueOnce(originalCode).mockReturnValueOnce(otherCode);
      await expect(new MembershipService(membershipRepository, factory).regenerate(serverId, ownerId))
        .resolves.toEqual({ inviteCode: nextCode });
      expect(factory).toHaveBeenCalledTimes(3);
      const exhausted = vi.fn(() => otherCode);
      await expect(new MembershipService(membershipRepository, exhausted).regenerate(serverId, ownerId))
        .rejects.toMatchObject({ statusCode: 409 });
      expect(exhausted).toHaveBeenCalledTimes(5);
      expect(await service.invite(serverId, ownerId)).toEqual({ inviteCode: nextCode });
    });

    it("serializes simultaneous direct joins and persists exactly one MEMBER", async () => {
      const token = auth(otherUserId);
      const results = await Promise.all([join(token), join(token), join(token)]);
      expect(results.map((res) => res.body.status).sort()).toEqual(["ALREADY_MEMBER", "ALREADY_MEMBER", "JOINED"]);
      expect(await member(otherUserId)).toMatchObject({ role: "MEMBER" });
      expect(await prisma.serverMembership.count({ where: { serverId, userId: otherUserId } })).toBe(1);
    });

    it("uses a PostgreSQL partial index, protects pending data and handles concurrent decisions", async () => {
      const ownerToken = auth(ownerId);
      const applicantToken = auth(otherUserId);
      const reviewerId = await addUser("reviewer");
      const reviewerToken = auth(reviewerId);
      await prisma.serverMembership.create({ data: { serverId, userId: reviewerId, role: "ADMIN" } });
      await setting(ownerToken, true).expect(200, { requiresApproval: true });
      const results = await Promise.all([join(applicantToken), join(applicantToken)]);
      const { requestId } = results[0].body;
      for (const response of results) {
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ status: "PENDING", requestId, server: { name: "Membership hub", imageUrl: null } });
      }
      await expect(prisma.serverJoinRequest.create({ data: { serverId, userId: otherUserId } })).rejects.toMatchObject({ code: "P2002" });
      await request(app).get(resource()).set("Authorization", applicantToken).expect(404);
      await request(app).get(resource("/members")).set("Authorization", applicantToken).expect(404);
      await request(app).get("/api/servers").set("Authorization", applicantToken).expect(200, { servers: [] });
      const ownPath = `/api/servers/join-requests/${requestId}`;
      await request(app).get(ownPath).set("Authorization", reviewerToken).expect(404);
      await request(app).get(ownPath).set("Authorization", applicantToken).expect(200, {
        status: "PENDING", requestId, server: { name: "Membership hub", imageUrl: null }
      });
      const path = resource(`/join-requests/${requestId}/approve`);
      const [ownerDecision, adminDecision, repeatJoin] = await Promise.all([
        request(app).post(path).set("Authorization", ownerToken),
        request(app).post(path).set("Authorization", reviewerToken),
        join(applicantToken)
      ]);
      expect([ownerDecision.status, adminDecision.status].sort()).toEqual([200, 409]);
      expect(repeatJoin.status).toBe(200);
      expect(["PENDING", "ALREADY_MEMBER"]).toContain(repeatJoin.body.status);
      expect(await prisma.serverMembership.count({ where: { serverId, userId: otherUserId } })).toBe(1);
      await request(app).get(ownPath).set("Authorization", applicantToken).expect(200, {
        status: "APPROVED", requestId, server: { name: "Membership hub", imageUrl: null }, serverId
      });
    });

    it("keeps pending requests through rotation and disabling approval, and throttles rejected reapplications", async () => {
      const ownerToken = auth(ownerId);
      const applicantToken = auth(otherUserId);
      await setting(ownerToken, true).expect(200);
      const first = await join(applicantToken).expect(200);
      await request(app).post(resource("/invite/regenerate")).set("Authorization", ownerToken).expect(200);
      await setting(ownerToken, false).expect(200);
      await join(applicantToken, nextCode).expect(200, first.body);
      expect(await member(otherUserId)).toBeNull();
      await request(app).post(resource(`/join-requests/${first.body.requestId}/reject`)).set("Authorization", ownerToken).expect(200);
      await setting(ownerToken, true).expect(200);
      await join(applicantToken, nextCode).expect(429);
      clock += 60_001;
      const second = await join(applicantToken, nextCode).expect(200);
      expect(second.body.status).toBe("PENDING");
      expect(second.body.requestId).not.toBe(first.body.requestId);
      expect(await prisma.serverJoinRequest.count({ where: { serverId, userId: otherUserId } })).toBe(2);
      await request(app).post(resource(`/join-requests/${first.body.requestId}/approve`)).set("Authorization", ownerToken).expect(409);
    });

    it("denies self-removal, protected roles and cross-server targets using current database roles", async () => {
      const modId = await addUser("moderator");
      const adminId = await addUser("admin");
      const admin = await prisma.serverMembership.create({ data: { serverId, userId: adminId, role: "ADMIN" } });
      const mod = await prisma.serverMembership.create({ data: { serverId, userId: modId, role: "MODERATOR" } });
      const ownerToken = auth(ownerId);
      const adminToken = auth(adminId);
      const modToken = auth(modId);
      const owner = (await member(ownerId))!;
      await request(app).delete(resource("/members/me")).set("Authorization", ownerToken).expect(403);
      await request(app).delete(resource(`/members/${owner.id}`)).set("Authorization", adminToken).expect(403);
      await request(app).post(resource(`/members/${owner.id}/ban`)).set("Authorization", modToken).expect(403);
      await request(app).delete(resource(`/members/${admin.id}`)).set("Authorization", modToken).expect(403);
      await request(app).post(resource(`/members/${admin.id}/ban`)).set("Authorization", adminToken).expect(403);
      await request(app).get(resource("/join-requests")).set("Authorization", modToken).expect(403);
      const otherServer = await new ServerService(repository, () => otherCode).create(ownerId, { templateKey: "GAMING", name: "Other server" });
      const foreign = await prisma.serverMembership.create({ data: { serverId: otherServer.id, userId: otherUserId, role: "MEMBER" } });
      await request(app).delete(resource(`/members/${foreign.id}`)).set("Authorization", ownerToken).expect(404);

      const revokedUser = await addUser("revoked_admin");
      const revoked = await prisma.serverMembership.create({ data: { serverId, userId: revokedUser, role: "ADMIN" } });
      const competingRepository = new MembershipRepository(prisma);
      const competingService = new MembershipService(competingRepository);
      let signalLock = () => {};
      const reachedLock = new Promise<void>((resolve) => { signalLock = resolve; });
      const transact = competingRepository.withTransaction.bind(competingRepository);
      vi.spyOn(competingRepository, "withTransaction").mockImplementationOnce((run) => transact(async (tx) => {
        const lock = tx.lockServer.bind(tx);
        vi.spyOn(tx, "lockServer").mockImplementationOnce((id) => {
          signalLock();
          return lock(id);
        });
        return run(tx);
      }));
      let outcome: Promise<unknown> | undefined;
      await membershipRepository.withTransaction(async (tx) => {
        await tx.lockServer(serverId);
        outcome = competingService.remove(serverId, revokedUser, mod.id, true).then(() => null, (error: unknown) => error);
        await Promise.race([
          reachedLock,
          outcome.then(() => { throw new Error("Expected the competing request to reach the server lock"); })
        ]);
        await tx.removeMember(revoked.id);
      });
      expect(await outcome).toMatchObject({ statusCode: 404 });
      expect(await member(modId)).toMatchObject({ id: mod.id });
      expect(await prisma.serverBan.count({ where: { serverId, userId: modId } })).toBe(0);

      await request(app).delete(resource(`/members/${mod.id}`)).set("Authorization", adminToken).expect(200);
      await request(app).get(resource()).set("Authorization", modToken).expect(404);
    });

    it("distinguishes leave, kick and ban while the same JWT remains valid", async () => {
      const otherToken = auth(otherUserId);
      const ownerToken = auth(ownerId);
      await join(otherToken).expect(200);
      await request(app).delete(resource("/members/me")).set("Authorization", otherToken).expect(200);
      await request(app).get(resource()).set("Authorization", otherToken).expect(404);
      await join(otherToken).expect(200);
      await request(app).delete(resource(`/members/${(await member(otherUserId))!.id}`)).set("Authorization", ownerToken).expect(200);
      await request(app).get(resource("/members")).set("Authorization", otherToken).expect(404);
      expect(await prisma.serverBan.count()).toBe(0);
      await join(otherToken).expect(200);
      const id = (await member(otherUserId))!.id;
      const [, banResponse] = await Promise.all([
        join(otherToken), request(app).post(resource(`/members/${id}/ban`)).set("Authorization", ownerToken)
      ]);
      expect(banResponse.status).toBe(200);
      expect(await member(otherUserId)).toBeNull();
      await join(otherToken).expect(403);
      await preview(otherToken).expect(404);
      await request(app).post(resource("/invite/regenerate")).set("Authorization", ownerToken).expect(200);
      await join(otherToken, nextCode).expect(403);
      await preview(otherToken, nextCode).expect(404);
      await request(app).get("/api/servers").set("Authorization", otherToken).expect(200, { servers: [] });
      await request(app).get(resource()).set("Authorization", otherToken).expect(404);
    });

    it("rolls back ban and approval writes when the second operation fails", async () => {
      await service.join(otherUserId, originalCode);
      const otherMember = (await member(otherUserId))!;
      const applicant = await addUser("applicant");
      await service.setApproval(serverId, ownerId, true);
      const pending = await service.join(applicant, originalCode);
      if (pending.status !== "PENDING") throw new Error("Expected pending request");

      const transaction = membershipRepository.withTransaction.bind(membershipRepository);
      const fault = vi.spyOn(membershipRepository, "withTransaction").mockImplementation((run) => transaction(async (tx) => {
        vi.spyOn(tx, "removeMember").mockRejectedValue(new Error("forced removal failure"));
        vi.spyOn(tx, "decide").mockRejectedValue(new Error("forced decision failure"));
        return run(tx);
      }));
      try {
        await expect(service.remove(serverId, ownerId, otherMember.id, true)).rejects.toThrow("forced removal failure");
        await expect(service.decideRequest(serverId, ownerId, pending.requestId, "APPROVED")).rejects.toThrow("forced decision failure");
      } finally { fault.mockRestore(); }
      expect(await member(otherUserId)).toMatchObject({ id: otherMember.id });
      expect(await prisma.serverBan.count()).toBe(0);
      expect(await member(applicant)).toBeNull();
      expect(await prisma.serverJoinRequest.findUnique({ where: { id: pending.requestId } })).toMatchObject({ status: "PENDING" });
    });
  });

  describe("VOICE-5 sessions", () => {
    let service: VoiceService;
    let provider: VoiceProvider;
    let app: ReturnType<typeof createApp>;
    let server: Awaited<ReturnType<ServerService["create"]>>;
    let voiceChannelIds: string[];
    let now: number;
    let expiry: number;
    const headers = (userId: string) => `Bearer ${createAccessToken(userId)}`;
    const channel = (index = 0) => ({ serverId: server.id, channelId: voiceChannelIds[index]! });
    const endpoint = (channelId: string, serverId = server.id) => `/api/servers/${serverId}/channels/${channelId}/voice/session`;
    const session = () => prisma.voiceSession.findUnique({ where: { userId: otherUserId } });

    beforeEach(async () => {
      vi.stubEnv("JWT_SECRET", "isolated-voice-and-watch-integration-signing-key");
      now = Date.now();
      expiry = now + 3_600_000;
      server = await new ServerService(repository, () => "VoiceTest001").create(ownerId, { templateKey: "GAMING", name: "Voice tests" });
      voiceChannelIds = server.categories.flatMap((category) => category.channels.filter((item) => item.type === "VOICE").map(({ id }) => id));
      await prisma.serverMembership.create({ data: { serverId: server.id, userId: otherUserId, role: "MEMBER" } });
      provider = {
        url: "ws://localhost:7880", issue: vi.fn(async () => "test-ticket"),
        disconnect: vi.fn(async () => undefined), participant: vi.fn(async () => undefined),
        rooms: vi.fn(async () => []), participants: vi.fn(async () => []),
        verifyWebhook: vi.fn(async () => ({ event: "participant_left" }))
      };
      service = new VoiceService(new VoiceRepository(prisma), provider, () => now);
      app = createApp({ voice: service });
    });

    afterEach(() => vi.unstubAllEnvs());

    it("scopes JWT, strict payload, membership, Server and VOICE type and disables token caching", async () => {
      const url = endpoint(channel().channelId);
      await request(app).post(url).expect(401);
      const expired = jwt.sign({}, getJwtSecret(), { subject: otherUserId, expiresIn: -1 });
      await request(app).post(url).set("Authorization", `Bearer ${expired}`).expect(401);
      const authorization = headers(otherUserId);
      await request(app).post(url).set("Authorization", authorization).send({ userId: ownerId }).expect(400);
      await request(app).post(url).set("Authorization", authorization)
        .send({ sessionId: randomUUID(), participantIdentity: `voice-session:${randomUUID()}` }).expect(400);
      await request(app).post(endpoint(channel().channelId, randomUUID())).set("Authorization", authorization).expect(404);
      await request(app).post(endpoint(server.categories[0]!.channels[0]!.id)).set("Authorization", authorization).expect(404);
      const joined = await request(app).post(url).set("Authorization", authorization).send({}).expect(200)
        .expect("Cache-Control", "private, no-store");
      expect(joined.body).toMatchObject({ token: "test-ticket", sessionId: (await session())?.id });
      expect(provider.issue).toHaveBeenCalledOnce();
      const leave = `/api/voice/sessions/${joined.body.sessionId}`;
      await request(app).delete(leave).set("Authorization", headers(ownerId)).expect(200);
      expect(await session()).not.toBeNull();
      await request(app).delete(leave).set("Authorization", authorization).expect(200);
      await request(app).delete(leave).set("Authorization", authorization).expect(200);
      expect(await session()).toBeNull();
      await prisma.serverMembership.delete({ where: { serverId_userId: { serverId: server.id, userId: otherUserId } } });
      await request(app).post(url).set("Authorization", authorization).expect(404);
    });

    it.each(["leave", "kick", "ban"] as const)("revokes connected Watch sockets after membership %s", async (action) => {
      const order = new RealtimeAccess();
      const watch = new WatchService(new WatchAccess(new VoiceRepository(prisma), provider, () => now), order, () => now);
      const application = createApp({ voice: service, watch, realtimeAccess: order });
      const http = createServer(application);
      const transport = attachMessageSocket(http, new MessageRepository(), order, "http://localhost:5173");
      attachWatchSocket(transport, watch);
      const revokeChat = order.onRevoked;
      order.onRevoked = (serverId, userId) => {
        revokeChat?.(serverId, userId);
        watch.revokeUser(serverId, userId);
      };
      const ticket = await service.join(otherUserId, expiry, channel());
      const stored = (await session())!;
      const target = { ...channel(), voiceSessionId: ticket.sessionId };
      const path = `/api/servers/${server.id}/channels/${channel().channelId}/watch-party?voiceSessionId=${ticket.sessionId}`;
      await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
      const socket: Socket<WatchServerEvents, WatchClientEvents> = io(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, {
        auth: { token: createAccessToken(otherUserId) }, reconnection: false, transports: ["websocket"], timeout: 1_000
      });
      try {
        await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("connect_error", reject); });
        await request(application).get(path).set("Authorization", headers(otherUserId)).expect(409);
        vi.mocked(provider.participant).mockResolvedValue({ identity: stored.participantIdentity, active: true });
        const joined = await socket.timeout(1_000).emitWithAck("watch:join", { ...target, videoId: "M7lc1UVf-VE" });
        if (!joined.ok || !joined.data) throw new Error("Expected an authorized Watch Party");
        expect(joined.data.hostId).toBe(otherUserId);
        await request(application).get(path).set("Authorization", headers(otherUserId)).expect(200);
        const revoked = vi.fn();
        socket.on("watch:accessRevoked", revoked);
        const memberPath = `/api/servers/${server.id}/members/${stored.membershipId}`;
        const removal = action === "leave" ? request(application).delete(`/api/servers/${server.id}/members/me`)
          : action === "ban" ? request(application).post(`${memberPath}/ban`) : request(application).delete(memberPath);
        await removal.set("Authorization", headers(action === "leave" ? otherUserId : ownerId)).expect(200);
        await vi.waitFor(() => expect(revoked).toHaveBeenCalledWith(expect.objectContaining({ code: "WATCH_UNAVAILABLE" })));
        expect(await socket.timeout(1_000).emitWithAck("watch:command", {
          action: "PLAY", partyId: joined.data.partyId, expectedRevision: joined.data.revision, commandId: randomUUID()
        })).toMatchObject({ ok: false, error: { code: "WATCH_UNAVAILABLE" } });
        await request(application).get(path).set("Authorization", headers(otherUserId)).expect(404);
        if (action !== "ban") {
          await prisma.serverMembership.create({ data: { serverId: server.id, userId: otherUserId, role: "MEMBER" } });
        }
        expect(await socket.timeout(1_000).emitWithAck("watch:join", target))
          .toMatchObject({ ok: false, error: { code: "WATCH_UNAVAILABLE" } });
      } finally {
        socket.disconnect();
        await transport.close();
      }
    });

    it("serializes concurrent tabs, switch and stale leave; checks membership for resumed tickets", async () => {
      const [a, b, c] = await Promise.all([
        service.join(otherUserId, expiry, channel()),
        service.join(otherUserId, expiry, channel()),
        service.join(otherUserId, expiry, channel(1))
      ]);
      expect(new Set([a.sessionId, b.sessionId, c.sessionId]).size).toBe(3);
      const identities = vi.mocked(provider.issue).mock.calls.map(([input]) => input.identity);
      expect(new Set(identities).size).toBe(3);
      expect(identities.every((id) => id.startsWith("voice-session:") && !id.includes(otherUserId))).toBe(true);
      expect(await session()).toMatchObject({ id: c.sessionId, channelId: channel(1).channelId });
      expect((await session())?.participantIdentity).toBe(identities[2]);
      expect(await prisma.voiceSession.count()).toBe(1);
      expect(provider.disconnect).toHaveBeenCalledTimes(2);
      expect(vi.mocked(provider.disconnect).mock.calls.map(([, identity]) => identity)).toEqual(identities.slice(0, 2));
      await service.leave(otherUserId, a.sessionId);
      await expect(service.join(otherUserId, expiry, channel(1), a.sessionId)).rejects.toMatchObject({ statusCode: 409 });
      await expect(service.join(otherUserId, expiry, channel(1), c.sessionId)).resolves.toMatchObject({ sessionId: c.sessionId });
      expect(provider.issue).toHaveBeenLastCalledWith(expect.objectContaining({ identity: identities[2] }));
      await prisma.serverMembership.delete({ where: { serverId_userId: { serverId: server.id, userId: otherUserId } } });
      await prisma.serverMembership.create({ data: { serverId: server.id, userId: otherUserId, role: "MEMBER" } });
      await expect(service.join(otherUserId, expiry, channel(1), c.sessionId)).rejects.toMatchObject({ statusCode: 404 });
      await service.reconcile();
      expect(await session()).toBeNull();
    });

    it("does not hold the Server lock during removal and rechecks permission if ban wins the race", async () => {
      await service.join(otherUserId, expiry, channel());
      let release!: () => void;
      const blocked = new Promise<void>((resolve) => { release = resolve; });
      vi.mocked(provider.disconnect).mockReturnValueOnce(blocked);
      const switched = service.join(otherUserId, expiry, channel(1)).catch((error: unknown) => error);
      try {
        await vi.waitFor(() => expect(provider.disconnect).toHaveBeenCalledOnce());
        const membership = await prisma.serverMembership.findFirstOrThrow({ where: { userId: otherUserId } });
        await request(app).post(`/api/servers/${server.id}/members/${membership.id}/ban`).timeout(1000)
          .set("Authorization", headers(ownerId)).expect(200);
      } finally {
        release();
      }
      expect(await switched).toMatchObject({ statusCode: 404 });
      expect(provider.issue).toHaveBeenCalledOnce();
      expect(await session()).toBeNull();
    });

    it("passes the original signed webhook body and rejects the wrong content type", async () => {
      const raw = '{ "event": "participant_left" }';
      await request(app).post("/api/livekit/webhook").set("Content-Type", "application/json").send(raw).expect(415);
      await request(app).post("/api/livekit/webhook").set("Content-Type", "application/webhook+json")
        .set("Authorization", "fixture-signature").send(raw).expect(204);
      expect(provider.verifyWebhook).toHaveBeenCalledExactlyOnceWith(raw, "fixture-signature");
    });

    it.each(["leave", "kick", "ban"] as const)("revokes voice after membership %s and refuses a new ticket", async (action) => {
      const membership = await prisma.serverMembership.findFirstOrThrow({ where: { userId: otherUserId } });
      const ticket = await service.join(otherUserId, expiry, channel());
      const identity = (await session())!.participantIdentity;
      if (action === "leave") {
        await request(app).delete(`/api/servers/${server.id}/members/me`).set("Authorization", headers(otherUserId)).expect(200);
      } else {
        const path = `/api/servers/${server.id}/members/${membership.id}`;
        const mutation = action === "kick" ? request(app).delete(path) : request(app).post(`${path}/ban`);
        await mutation.set("Authorization", headers(ownerId)).expect(200);
      }
      await expect(service.join(otherUserId, expiry, channel(), ticket.sessionId)).rejects.toMatchObject({ statusCode: 404 });
      await new VoiceService(new VoiceRepository(prisma), provider, () => now).reconcile();
      expect(provider.disconnect).toHaveBeenCalledWith(expect.stringContaining(channel().channelId), identity);
      expect(await session()).toBeNull();
    });

    it("keeps revocation durable across provider failures and channel deletion", async () => {
      const first = await service.join(otherUserId, expiry, channel());
      const target = (await session())!;
      vi.mocked(provider.disconnect).mockRejectedValueOnce(new Error("provider unavailable"));
      await expect(service.join(otherUserId, expiry, channel(1))).rejects.toMatchObject({ statusCode: 503 });
      expect(await session()).toMatchObject({ id: first.sessionId, revokedAt: expect.any(Date) });
      expect(provider.issue).toHaveBeenCalledOnce();
      await expect(service.join(otherUserId, expiry, channel(), first.sessionId)).rejects.toMatchObject({ statusCode: 409 });
      await prisma.channel.delete({ where: { id: channel().channelId } });
      expect(await session()).toMatchObject({ id: first.sessionId, channelId: null, roomName: expect.stringContaining(channel().channelId) });
      await new VoiceService(new VoiceRepository(prisma), provider, () => now).reconcile();
      expect(vi.mocked(provider.disconnect).mock.calls).toEqual([
        [target.roomName, target.participantIdentity], [target.roomName, target.participantIdentity]
      ]);
      expect(await session()).toBeNull();
    });

    it.each([false, true])("cleans only the old identity when a new same-room session appears mid-lookup (timeout=%s)", async (timeout) => {
      const old = await service.join(otherUserId, expiry, channel());
      const previous = (await session())!;
      await service.leave(otherUserId, old.sessionId);
      // A former self-host participant can still be visible after the app row was retired.
      const participants = new Map([[previous.participantIdentity, { identity: previous.participantIdentity, active: true }]]);
      let lookupObserved!: () => void;
      let releaseLookup!: () => void;
      const seen = new Promise<void>((resolve) => { lookupObserved = resolve; });
      const gate = new Promise<void>((resolve) => { releaseLookup = resolve; });
      vi.mocked(provider.rooms).mockResolvedValue([previous.roomName]);
      vi.mocked(provider.participants).mockImplementation(async () => [...participants.values()]);
      vi.mocked(provider.participant).mockImplementation(async (_room, identity) => participants.get(identity));
      vi.mocked(provider.participant).mockImplementationOnce(async (_room, identity) => {
        const observed = participants.get(identity);
        lookupObserved();
        await gate;
        return observed;
      });
      vi.mocked(provider.disconnect).mockClear();
      vi.mocked(provider.disconnect).mockImplementation(async (_room, identity) => { participants.delete(identity); });
      if (timeout) vi.mocked(provider.disconnect).mockRejectedValueOnce(new Error("LiveKit timeout"));

      const pendingCleanup = service.reconcile();
      await seen;
      let newer: Awaited<ReturnType<VoiceService["join"]>>;
      let current: NonNullable<Awaited<ReturnType<typeof session>>>;
      try {
        expect(provider.participant).toHaveBeenCalledExactlyOnceWith(previous.roomName, previous.participantIdentity);
        newer = await service.join(otherUserId, expiry, channel());
        current = (await session())!;
        expect(current.participantIdentity).not.toBe(previous.participantIdentity);
        participants.set(current.participantIdentity, { identity: current.participantIdentity, active: true });
      } finally {
        releaseLookup();
      }
      await pendingCleanup;
      expect(participants.has(previous.participantIdentity)).toBe(timeout);
      expect(participants.has(current.participantIdentity)).toBe(true);

      const restarted = new VoiceService(new VoiceRepository(prisma), provider, () => now);
      await restarted.reconcile();
      expect(vi.mocked(provider.disconnect).mock.calls).toEqual(Array.from({ length: timeout ? 2 : 1 }, () =>
        [previous.roomName, previous.participantIdentity]));
      expect([...participants.keys()]).toEqual([current.participantIdentity]);
      expect(await session()).toMatchObject({ id: newer.sessionId, participantIdentity: current.participantIdentity, revokedAt: null });
      expect(await prisma.voiceSession.count()).toBe(1);

      vi.mocked(provider.verifyWebhook).mockResolvedValue({
        event: "participant_left", room: previous.roomName, identity: previous.participantIdentity
      });
      await restarted.webhook("old participant left", "verified");
      await vi.waitFor(() => expect(provider.participant).toHaveBeenLastCalledWith(previous.roomName, previous.participantIdentity));
      expect(provider.disconnect).toHaveBeenCalledTimes(timeout ? 2 : 1);
      expect((await session())?.id).toBe(newer.sessionId);
    });

    it("retains a disconnected application lease for 30 seconds, ignores stale webhook state and enforces login expiry", async () => {
      await service.join(otherUserId, expiry, channel());
      const latest = await service.join(otherUserId, expiry, channel());
      const row = (await session())!;
      const active = { identity: row.participantIdentity, active: true };
      vi.mocked(provider.participant).mockResolvedValue(active);
      vi.mocked(provider.verifyWebhook).mockResolvedValue({ event: "participant_left", room: row.roomName, identity: row.participantIdentity });
      await service.webhook("participant left before reconnect", "verified");
      await service.reconcile();
      expect(await session()).toMatchObject({ id: latest.sessionId, connectedAt: expect.any(Date), reconnectUntil: null });
      vi.mocked(provider.participant).mockResolvedValue(undefined);
      now += 20_000;
      await service.reconcile();
      expect((await session())?.reconnectUntil?.getTime()).toBe(now + 10_000);
      vi.mocked(provider.participant).mockResolvedValue(active);
      now += 5_000;
      await service.reconcile();
      expect((await session())?.reconnectUntil).toBeNull();
      vi.mocked(provider.participant).mockResolvedValue(undefined);
      now += 30_000;
      await service.reconcile();
      expect(await session()).toBeNull();
      await service.join(otherUserId, now + 5000, channel());
      now += 5000;
      await service.reconcile();
      expect(await session()).toBeNull();
    });
  });

  describe("CHAT-4 messages", () => {
    type ChatClient = Socket<ChatServerEvents, ChatClientEvents>;
    let server: Awaited<ReturnType<ServerService["create"]>>;
    let channel: MessageChannel;
    let voiceId: string;
    let categoryId: string;
    let memberId: string;
    let messages: MessageRepository;
    let access: RealtimeAccess;
    let membership: MembershipService;
    let app: ReturnType<typeof createApp>;
    let sockets: ChatClient[];
    let closeSocketServer: (() => Promise<void>) | undefined;
    const auth = (userId: string) => `Bearer ${createAccessToken(userId)}`;
    const input = (body: string) => ({ ...channel, body, clientMessageId: randomUUID() });
    const historyPath = () => `/api/servers/${channel.serverId}/channels/${channel.channelId}/messages`;
    const membersPath = () => `/api/servers/${channel.serverId}/members`;
    const read = (userId = ownerId) => request(app).get(historyPath()).set("Authorization", auth(userId));

    beforeEach(async () => {
      process.env.JWT_SECRET ??= "test-only-jwt-secret";
      server = await new ServerService(repository, () => "TextChat0001").create(ownerId, { name: "Text chat", templateKey: "GAMING" });
      categoryId = server.categories[0]!.id;
      channel = { serverId: server.id, channelId: server.categories[0]!.channels[0]!.id };
      voiceId = server.categories[1]!.channels[0]!.id;
      const member = await prisma.serverMembership.create({ data: { serverId: server.id, userId: otherUserId, role: "MEMBER" } });
      memberId = member.id;
      messages = new MessageRepository(prisma);
      configureRealtime();
      sockets = [];
    });

    function configureRealtime(chatLimit?: number) {
      access = new RealtimeAccess(chatLimit);
      membership = new MembershipService(new MembershipRepository(prisma), undefined, undefined, access);
      app = createApp({
        messages, realtimeAccess: access, membershipService: membership,
        channelService: new ChannelService(new ChannelRepository(prisma), access)
      });
    }

    afterEach(async () => {
      for (const socket of sockets) socket.disconnect();
      await closeSocketServer?.();
      closeSocketServer = undefined;
    });

    async function listen() {
      const http = createServer(app);
      const realtime = attachMessageSocket(http, messages, access, "http://localhost:5173");
      closeSocketServer = async () => { await realtime.close(); };
      await new Promise<void>((resolve) => { http.listen(0, "127.0.0.1", resolve); });
      return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    }

    function client(url: string, token: string): ChatClient {
      const socket: ChatClient = io(url, { auth: { token }, autoConnect: false, forceNew: true });
      sockets.push(socket);
      return socket;
    }

    async function connect(socket: ChatClient) {
      await new Promise<void>((resolve, reject) => {
        socket.once("connect", () => resolve());
        socket.once("connect_error", reject);
        socket.connect();
      });
    }

    const subscribe = (socket: ChatClient, selection = channel) =>
      socket.timeout(2000).emitWithAck("channel:subscribe", selection);
    const send = (socket: ChatClient, payload = input("Message")) =>
      socket.timeout(2000).emitWithAck("message:send", payload);
    const persist = (payload: ReturnType<typeof input>) => messages.send(ownerId, payload, () => undefined);

    it("validates HTTP cursors and scopes history by JWT, server, TEXT type and membership without a write lock", async () => {
      const foreign = await new ServerService(repository, () => "TextChat0002").create(otherUserId, { name: "Foreign", templateKey: "GAMING" });
      await request(app).get(historyPath()).expect(401);
      await read().query({ before: "1", after: "0" }).expect(400);
      await read().query({ limit: 101 }).expect(400);
      await read().query({ after: "9223372036854775808" }).expect(400);
      await read().query({ userId: ownerId }).expect(400);
      await request(app).get(`/api/servers/${server.id}/channels/${voiceId}/messages`).set("Authorization", auth(ownerId)).expect(404);
      await request(app).get(`/api/servers/${server.id}/channels/${foreign.categories[0]!.channels[0]!.id}/messages`)
        .set("Authorization", auth(ownerId)).expect(404);
      await request(app).get(`/api/servers/${server.id}/channels/no-id/messages`).set("Authorization", auth(ownerId)).expect(400);
      await membership.leave(server.id, otherUserId);
      await read(otherUserId).expect(404);
      await new MembershipRepository(prisma).withTransaction(async (tx) => {
        await tx.lockServer(server.id);
        await read().timeout(1500).expect("Cache-Control", "private, no-store").expect(200, { messages: [], nextCursor: null, hasMore: false });
      });
    });

    it("allocates contiguous sequences under concurrent sends, dedupes only matching input, and paginates in both directions", async () => {
      const first = input("  Xin chào 👋  ");
      const [a, b, ...rest] = await Promise.all([
        persist(first), persist(first), persist(input("Hai")), persist(input("Ba")), persist(input("Bốn"))
      ]);
      expect(a.message).toEqual(b.message);
      expect([a.isNew, b.isNew].sort()).toEqual([false, true]);
      expect(rest.every(({ isNew }) => isNew)).toBe(true);
      await expect(persist({ ...first, body: "different" })).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });

      const latest = await read(otherUserId).query({ limit: 2 }).expect(200);
      expect(latest.body).toMatchObject({ nextCursor: "3", hasMore: true });
      expect(latest.body.messages.map((message: Message) => message.sequence)).toEqual(["3", "4"]);
      const older = await read().query({ limit: 2, before: "3" }).expect(200);
      expect(older.body).toMatchObject({ nextCursor: null, hasMore: false });
      expect(older.body.messages.map((message: Message) => message.sequence)).toEqual(["1", "2"]);
      const forward = await read().query({ limit: 1, after: "0", through: "2" }).expect(200);
      expect(forward.body).toMatchObject({ nextCursor: "1", hasMore: true, messages: [{ sequence: "1" }] });
      const bounded = await read().query({ after: "1", through: "2" }).expect(200);
      expect(bounded.body).toMatchObject({ nextCursor: null, hasMore: false, messages: [{ sequence: "2" }] });
      expect([...older.body.messages, ...latest.body.messages]).toContainEqual(a.message);
      expect(a.message.author).toEqual({ id: ownerId, username: "integration_owner", avatarUrl: null });
      const { channelId, clientMessageId, body, sequence } = a.message;
      const conflicting = { channelId, clientMessageId, body, sequence: BigInt(sequence), authorId: ownerId };
      await expect(prisma.message.create({ data: { ...conflicting, clientMessageId: randomUUID() } })).rejects.toMatchObject({ code: "P2002" });
      await expect(prisma.message.create({ data: { ...conflicting, sequence: 99n } })).rejects.toMatchObject({ code: "P2002" });
      const secondAuthor = await messages.send(otherUserId, first, () => undefined);
      expect(secondAuthor.message.sequence).toBe("5");
    });

    it("rolls back sequence on insert failure and protects nonempty channels at the API and database boundaries", async () => {
      await expect(persist(input("forced invalid PostgreSQL text\u0000"))).rejects.toThrow();
      expect(await prisma.channel.findUnique({ where: { id: channel.channelId } })).toMatchObject({ nextMessageSequence: 1n });
      expect(await prisma.message.count()).toBe(0);
      expect((await persist(input("retained"))).message.sequence).toBe("1");
      const path = `/api/servers/${server.id}/categories/${categoryId}/channels/`;
      await request(app).delete(path + channel.channelId).set("Authorization", auth(ownerId))
        .expect(409).expect(({ body }) => expect(body.code).toBe("CHANNEL_HAS_MESSAGES"));
      await expect(prisma.channel.delete({ where: { id: channel.channelId } })).rejects.toMatchObject({ code: "P2003" });
      await expect(prisma.user.delete({ where: { id: ownerId } })).rejects.toMatchObject({ code: "P2003" });
      const empty = server.categories[0]!.channels[1]!.id;
      await request(app).delete(path + empty).set("Authorization", auth(ownerId)).expect(200, { ok: true });
      const positions = await prisma.channel.findMany({
        where: { categoryId }, orderBy: { position: "asc" }, select: { position: true }
      });
      expect(positions.map(({ position }) => position)).toEqual([0, 1]);
    });

    it("serializes send and deletion so an empty channel is either deleted or protected by its durable first message", async () => {
      const path = `/api/servers/${server.id}/categories/${categoryId}/channels/${channel.channelId}`;
      const [deleted, sent] = await Promise.all([
        request(app).delete(path).set("Authorization", auth(ownerId)),
        persist(input("competing")).then(() => true, (error: { code?: string }) => {
          expect(error.code).toBe("CHANNEL_UNAVAILABLE");
          return false;
        })
      ]);
      expect(deleted.status).toBe(sent ? 409 : 200);
      expect(await prisma.message.count()).toBe(sent ? 1 : 0);
    });

    it("rechecks authorization after a send waits for the shared PostgreSQL server lock", async () => {
      let outcome!: Promise<unknown>;
      await new MembershipRepository(prisma).withTransaction(async (tx) => {
        await tx.lockServer(server.id);
        outcome = messages.send(otherUserId, input("Denied after lock"), () => undefined)
          .then(() => null, (error: unknown) => error);
        await vi.waitFor(async () => {
          const [activity] = await prisma.$queryRaw<{ waiting: boolean }[]>`
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE%'
            ) AS waiting
          `;
          expect(activity?.waiting).toBe(true);
        }, { timeout: 1500 });
        await tx.createBan(server.id, otherUserId);
        await tx.removeMember(memberId);
      });
      expect(await outcome).toMatchObject({ code: "CHANNEL_UNAVAILABLE" });
      expect(await prisma.message.count()).toBe(0);
      expect((await persist(input("First authorized message"))).message.sequence).toBe("1");
    });

    it("exchanges persisted messages, catches up after reconnect and acknowledges duplicate retries without rebroadcast", async () => {
      const url = await listen();
      const owner = client(url, createAccessToken(ownerId));
      const member = client(url, createAccessToken(otherUserId));
      await Promise.all([connect(owner), connect(member)]);
      expect(await subscribe(member, { ...channel, channelId: voiceId })).toMatchObject({ ok: false, error: { code: "CHANNEL_UNAVAILABLE" } });
      await expect(send(owner, { ...input("spoof"), authorId: otherUserId } as ReturnType<typeof input>))
        .resolves.toMatchObject({ ok: false, error: { code: "INVALID_PAYLOAD" } });
      await subscribe(owner);
      await subscribe(member);
      const received = vi.fn<(message: Message) => void>();
      member.on("message:created", received);
      const payload = input("realtime");
      const ack = await send(owner, payload);
      expect(ack).toMatchObject({ ok: true, data: { sequence: "1", author: { id: ownerId } } });
      await vi.waitFor(() => expect(received).toHaveBeenCalledWith(ack.ok && ack.data));
      expect(await send(owner, payload)).toEqual(ack);

      member.disconnect();
      expect(await send(owner, input("missed"))).toMatchObject({ ok: true, data: { sequence: "2" } });
      await connect(member);
      expect(await subscribe(member)).toEqual({ ok: true, data: { latestSequence: "2" } });
      const catchup = await read(otherUserId).query({ after: "1", through: "2" }).expect(200);
      expect(catchup.body.messages).toMatchObject([{ sequence: "2", body: "missed" }]);
      expect(await send(owner, input("after reconnect"))).toMatchObject({ ok: true, data: { sequence: "3" } });
      await vi.waitFor(() => expect(received.mock.calls.map(([message]) => message.sequence)).toEqual(["1", "3"]));
      await member.timeout(2000).emitWithAck("channel:unsubscribe", channel);
      await send(owner, input("Unsubscribed"));
      expect(received).toHaveBeenCalledTimes(2);
    });

    it("keeps the send ACK successful when recipient lookup fails and lets an online recipient recover over REST", async () => {
      const url = await listen();
      const owner = client(url, createAccessToken(ownerId));
      const member = client(url, createAccessToken(otherUserId));
      await Promise.all([connect(owner), connect(member)]);
      expect(await subscribe(member)).toEqual({ ok: true, data: { latestSequence: "0" } });
      const received = vi.fn();
      member.on("message:created", received);
      const failedFanout = vi.spyOn(messages, "recipients").mockRejectedValueOnce(new Error("recipient lookup failed"));
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        const payload = input("Committed without fan-out");
        const ack = await send(owner, payload);
        expect(ack).toMatchObject({ ok: true, data: { sequence: "1", body: payload.body } });
        const recovered = await read(otherUserId).query({ after: "0" }).expect(200);
        expect(recovered.body.messages).toEqual([ack.ok && ack.data]);
        expect(await send(owner, payload)).toEqual(ack);
        expect(await read(otherUserId).query({ after: "1" }).expect(200)).toMatchObject({ body: { messages: [] } });
        expect(member.connected).toBe(true);
        expect(failedFanout).toHaveBeenCalledTimes(1);
        expect(received).not.toHaveBeenCalled();
        expect(await prisma.message.count()).toBe(1);
      } finally {
        failedFanout.mockRestore();
        log.mockRestore();
      }
    });

    it.each(["leave", "kick", "ban"] as const)("limits queued chat and gives %s priority once the active fan-out finishes", async (action) => {
      configureRealtime(2);
      const url = await listen();
      const owner = client(url, createAccessToken(ownerId));
      const member = client(url, createAccessToken(otherUserId));
      await Promise.all([connect(owner), connect(member)]);
      expect((await subscribe(member)).ok).toBe(true);
      const received = vi.fn();
      member.on("message:created", received);
      const revoked = new Promise((resolve) => member.once("channel:accessRevoked", resolve));

      let signalFanout = () => {};
      let releaseFanout = () => {};
      const fanoutStarted = new Promise<void>((resolve) => { signalFanout = resolve; });
      const fanoutGate = new Promise<void>((resolve) => { releaseFanout = resolve; });
      const recipients = messages.recipients.bind(messages);
      vi.spyOn(messages, "recipients").mockImplementationOnce(async (...args) => {
        signalFanout();
        await fanoutGate;
        return recipients(...args);
      });

      let signalChat = () => {};
      const chatQueued = new Promise<void>((resolve) => { signalChat = resolve; });
      let signalMutation = () => {};
      const mutationQueued = new Promise<void>((resolve) => { signalMutation = resolve; });
      const runChat = access.runChat.bind(access);
      const runMutation = access.runMutation.bind(access);
      const original = input("Committed before revocation");
      const deferred = input("Queued member message");
      const retry = input("Busy owner message");

      try {
        const first = send(owner, original);
        await fanoutStarted;
        expect(await prisma.message.count()).toBe(1);

        vi.spyOn(access, "runChat").mockImplementationOnce((id, work) => {
          signalChat();
          return runChat(id, work);
        });
        const waiting = send(member, deferred);
        await chatQueued;
        expect(await send(owner, retry)).toMatchObject({ ok: false, error: { code: "CHAT_BUSY" } });
        expect(await subscribe(owner)).toMatchObject({ ok: false, error: { code: "CHAT_BUSY" } });
        expect(await prisma.message.count()).toBe(1);

        vi.spyOn(access, "runMutation").mockImplementationOnce((id, work) => {
          signalMutation();
          return runMutation(id, work);
        });
        const http = action === "ban" ? request(app).post(`${membersPath()}/${memberId}/ban`)
          : request(app).delete(`${membersPath()}/${action === "leave" ? "me" : memberId}`);
        const removal = http.set("Authorization", auth(action === "leave" ? otherUserId : ownerId))
          .timeout(2000).expect(200).then((response) => response);
        await mutationQueued;
        releaseFanout();

        const [ack, denied] = await Promise.all([first, waiting, removal]);
        expect(ack).toMatchObject({ ok: true, data: { sequence: "1" } });
        expect(denied).toMatchObject({ ok: false, error: { code: "CHANNEL_UNAVAILABLE" } });
        expect(await revoked).toEqual(channel);
        expect(received.mock.calls.map(([message]) => message.body)).toEqual([original.body]);
        await read(otherUserId).expect(404);

        const retried = await send(owner, retry);
        expect(retried).toMatchObject({ ok: true, data: { sequence: "2", body: retry.body, clientMessageId: retry.clientMessageId } });
        expect(await send(owner, retry)).toEqual(retried);
        const stored = await prisma.message.findMany({ orderBy: { sequence: "asc" } });
        expect(stored.map(({ sequence, clientMessageId }) => [sequence, clientMessageId]))
          .toEqual([[1n, original.clientMessageId], [2n, retry.clientMessageId]]);
      } finally {
        releaseFanout();
        vi.restoreAllMocks();
      }
    });

    it.each(["leave", "kick", "ban"] as const)("revokes every tab on %s and serializes with sends", async (action) => {
      const url = await listen();
      const owner = client(url, createAccessToken(ownerId));
      const token = createAccessToken(otherUserId);
      const tabs = [client(url, token), client(url, token)];
      await Promise.all([connect(owner), ...tabs.map(connect)]);
      await Promise.all([subscribe(owner), ...tabs.map((tab) => subscribe(tab))]);
      const revoked = tabs.map((tab) => new Promise((resolve) => tab.once("channel:accessRevoked", resolve)));
      const observed = tabs.map((tab) => {
        const listener = vi.fn();
        tab.on("message:created", listener);
        return listener;
      });
      const prior = input("Durable after removal");
      expect(await send(tabs[0]!, prior)).toMatchObject({ ok: true });
      const authUser = action === "leave" ? otherUserId : ownerId;
      const removal = action === "ban" ? request(app).post(`${membersPath()}/${memberId}/ban`)
        : request(app).delete(`${membersPath()}/${action === "leave" ? "me" : memberId}`);
      const [removalResponse, raced] = await Promise.all([
        removal.set("Authorization", auth(authUser)), send(tabs[0]!, input("Concurrent removal"))
      ]);
      expect(removalResponse.status).toBe(200);
      expect(await Promise.all(revoked)).toEqual([channel, channel]);
      if (!raced.ok) expect(raced.error.code).toBe("CHANNEL_UNAVAILABLE");
      expect(await prisma.message.count()).toBe(raced.ok ? 2 : 1);
      await read(otherUserId).expect(404);
      for (const tab of tabs) {
        expect(await subscribe(tab)).toMatchObject({ ok: false, error: { code: "CHANNEL_UNAVAILABLE" } });
        expect(await send(tab)).toMatchObject({ ok: false, error: { code: "CHANNEL_UNAVAILABLE" } });
      }
      await send(owner, input("After revocation"));
      for (const listener of observed) {
        expect(listener.mock.calls.map(([message]) => message.body)).toEqual(raced.ok
          ? ["Durable after removal", "Concurrent removal"] : ["Durable after removal"]);
      }
      const retained = await read().expect(200);
      expect(retained.body.messages[0]).toMatchObject({ body: prior.body, author: { id: otherUserId } });
      if (action === "ban") await expect(membership.join(otherUserId, "TextChat0001")).rejects.toMatchObject({ statusCode: 403 });
      else {
        await expect(membership.join(otherUserId, "TextChat0001")).resolves.toMatchObject({ status: "JOINED" });
        await read(otherUserId).expect(200, retained.body);
      }
    });

    it("rejects invalid JWTs and disconnects an already subscribed socket at token expiry", async () => {
      const url = await listen();
      const invalid = client(url, "invalid");
      await expect(connect(invalid)).rejects.toMatchObject({ data: { code: "AUTH_REQUIRED" } });
      const token = jwt.sign({}, getJwtSecret(), { algorithm: "HS256", subject: ownerId, expiresIn: 2 });
      const expiring = client(url, token);
      await connect(expiring);
      expect(await subscribe(expiring)).toMatchObject({ ok: true });
      await new Promise((resolve) => expiring.once("disconnect", resolve));
      await expect(connect(expiring)).rejects.toMatchObject({ data: { code: "AUTH_REQUIRED" } });
      await request(app).get(historyPath()).set("Authorization", `Bearer ${token}`).expect(401);
    });
  });
});
