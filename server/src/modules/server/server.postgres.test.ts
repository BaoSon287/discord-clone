import type { ServerSummary, ServerTemplate } from "@discord-clone/shared";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
});
