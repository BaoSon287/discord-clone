import type { ServerDetail, ServerSummary, ServerTemplate } from "@discord-clone/shared";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../../generated/prisma/client.js";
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
  if (!databaseName.includes("test")) {
    throw new Error("TEST_DATABASE_URL must point to a database whose name contains 'test'");
  }
}

describeWithPostgres("server PostgreSQL integration", () => {
  let prisma: PrismaClient;
  let repository: PrismaServerRepository;
  let ownerId: string;
  let otherUserId: string;

  beforeAll(() => {
    assertDedicatedTestDatabase(testDatabaseUrl as string);
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: testDatabaseUrl as string })
    });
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
});
