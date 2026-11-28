import type { ServerDetail, ServerSummary, ServerTemplate } from "@discord-clone/shared";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createAccessToken } from "../../core/security/jwt.js";
import { PrismaClient } from "../../generated/prisma/client.js";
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
      findDetailForMember: (serverId: string, userId: string): Promise<ServerDetail | null> =>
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
      findDetailForMember: (serverId: string, userId: string): Promise<ServerDetail | null> =>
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
