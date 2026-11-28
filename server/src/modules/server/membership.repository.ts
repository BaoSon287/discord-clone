import { getPrismaClient } from "../../db/prisma.js";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";

export interface LockedServer {
  id: string;
  name: string;
  imageUrl: string | null;
  inviteCode: string;
  requiresApproval: boolean;
}

const profile = { select: { username: true, avatarUrl: true } } as const;

export class MembershipTransaction {
  constructor(private readonly db: Prisma.TransactionClient) {}

  findServerByCode(inviteCode: string) {
    return this.db.server.findUnique({ where: { inviteCode }, select: { id: true } });
  }

  async lockServer(id: string): Promise<LockedServer | undefined> {
    const [server] = await this.db.$queryRaw<LockedServer[]>`
      SELECT id, name, "imageUrl", "inviteCode", "requiresApproval"
      FROM "Server" WHERE id = ${id}::uuid FOR UPDATE
    `;
    return server;
  }

  findUser(id: string) {
    return this.db.user.findUnique({ where: { id }, select: { id: true } });
  }

  findMember(serverId: string, userId: string) {
    return this.db.serverMembership.findUnique({ where: { serverId_userId: { serverId, userId } } });
  }

  findActor(serverId: string, userId: string) {
    return this.db.serverMembership.findUnique({
      where: { serverId_userId: { serverId, userId }, server: { bans: { none: { userId } } } },
      select: { id: true, userId: true, role: true, server: { select: { id: true, ownerId: true } } }
    });
  }

  findInvite(serverId: string) {
    return this.db.server.findUniqueOrThrow({ where: { id: serverId }, select: { inviteCode: true } });
  }

  findTarget(serverId: string, id: string) {
    return this.db.serverMembership.findFirst({ where: { id, serverId } });
  }

  listMembers(serverId: string) {
    return this.db.serverMembership.findMany({
      where: { serverId },
      orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
      select: { id: true, userId: true, role: true, user: profile }
    });
  }

  findBan(serverId: string, userId: string) {
    return this.db.serverBan.findUnique({ where: { serverId_userId: { serverId, userId } } });
  }

  createBan(serverId: string, userId: string) {
    return this.db.serverBan.create({ data: { serverId, userId } });
  }

  addMember(serverId: string, userId: string) {
    return this.db.serverMembership.create({ data: { serverId, userId, role: "MEMBER" } });
  }

  removeMember(id: string) {
    return this.db.serverMembership.delete({ where: { id } });
  }

  findPending(serverId: string, userId: string) {
    return this.db.serverJoinRequest.findFirst({ where: { serverId, userId, status: "PENDING" } });
  }

  findLatestRejection(serverId: string, userId: string) {
    return this.db.serverJoinRequest.findFirst({
      where: { serverId, userId, status: "REJECTED" },
      orderBy: { decidedAt: "desc" },
      select: { decidedAt: true }
    });
  }

  createRequest(serverId: string, userId: string) {
    return this.db.serverJoinRequest.create({ data: { serverId, userId } });
  }

  findRequest(serverId: string, id: string) {
    return this.db.serverJoinRequest.findFirst({ where: { id, serverId } });
  }

  listPending(serverId: string) {
    return this.db.serverJoinRequest.findMany({
      where: { serverId, status: "PENDING" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, createdAt: true, user: profile }
    });
  }

  decide(id: string, status: "APPROVED" | "REJECTED", decidedAt: Date) {
    return this.db.serverJoinRequest.update({ where: { id }, data: { status, decidedAt } });
  }

  changeInvite(id: string, inviteCode: string) {
    return this.db.server.update({ where: { id }, data: { inviteCode }, select: { inviteCode: true } });
  }

  changeApproval(id: string, requiresApproval: boolean) {
    return this.db.server.update({ where: { id }, data: { requiresApproval }, select: { requiresApproval: true } });
  }
}

export class MembershipRepository {
  constructor(private readonly injectedPrisma?: PrismaClient) {}

  private get db(): PrismaClient {
    return this.injectedPrisma ?? getPrismaClient();
  }

  withTransaction<T>(operation: (transaction: MembershipTransaction) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => operation(new MembershipTransaction(tx)), { isolationLevel: "ReadCommitted" });
  }

  withReadSnapshot<T>(operation: (transaction: MembershipTransaction) => Promise<T>): Promise<T> {
    // Use the same snapshot for authorization and the returned data without taking a write lock.
    return this.db.$transaction((tx) => operation(new MembershipTransaction(tx)), { isolationLevel: "RepeatableRead" });
  }

  findInvitePreview(inviteCode: string, userId: string) {
    return this.db.server.findUnique({
      where: { inviteCode, bans: { none: { userId } } },
      select: { name: true, imageUrl: true, requiresApproval: true }
    });
  }

  findOwnRequest(id: string, userId: string) {
    return this.db.serverJoinRequest.findFirst({
      where: { id, userId, server: { bans: { none: { userId } } } },
      select: {
        id: true, status: true,
        server: { select: {
          id: true, name: true, imageUrl: true,
          memberships: { where: { userId }, select: { id: true } }
        } }
      }
    });
  }
}
