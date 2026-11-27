import type {
  ChannelType,
  ServerDetail,
  ServerSummary,
  ServerTemplate
} from "@discord-clone/shared";
import { getPrismaClient } from "../../db/prisma.js";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";

export interface CreateServerRecordInput {
  name: string;
  ownerId: string;
  templateKey: ServerTemplate;
  inviteCode: string;
}

export interface CreateChannelRecordInput {
  serverId: string;
  categoryId: string;
  name: string;
  type: ChannelType;
  position: number;
}

export interface ServerTransactionRepository {
  createServer(input: CreateServerRecordInput): Promise<{ id: string }>;
  createOwnerMembership(serverId: string, userId: string): Promise<void>;
  createCategory(serverId: string, name: string, position: number): Promise<{ id: string }>;
  createChannels(inputs: CreateChannelRecordInput[]): Promise<void>;
  findCreatedDetail(serverId: string): Promise<ServerDetail>;
}

export interface ServerRepository {
  withTransaction<T>(operation: (transaction: ServerTransactionRepository) => Promise<T>): Promise<T>;
  listForUser(userId: string): Promise<ServerSummary[]>;
  findDetailForMember(serverId: string, userId: string): Promise<ServerDetail | null>;
}

const summarySelect = {
  id: true,
  name: true,
  templateKey: true,
  imageUrl: true,
  requiresApproval: true
} satisfies Prisma.ServerSelect;

const detailSelect = {
  ...summarySelect,
  categories: {
    orderBy: { position: "asc" },
    select: {
      id: true,
      name: true,
      position: true,
      channels: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          name: true,
          type: true,
          position: true
        }
      }
    }
  }
} satisfies Prisma.ServerSelect;

function toServerSummary(record: Prisma.ServerGetPayload<{ select: typeof summarySelect }>): ServerSummary {
  return record;
}

function toServerDetail(record: Prisma.ServerGetPayload<{ select: typeof detailSelect }>): ServerDetail {
  return record;
}

class PrismaServerTransactionRepository implements ServerTransactionRepository {
  constructor(private readonly transaction: Prisma.TransactionClient) {}

  createServer(input: CreateServerRecordInput): Promise<{ id: string }> {
    return this.transaction.server.create({ data: input, select: { id: true } });
  }

  async createOwnerMembership(serverId: string, userId: string): Promise<void> {
    await this.transaction.serverMembership.create({
      data: { serverId, userId, role: "ADMIN" }
    });
  }

  createCategory(serverId: string, name: string, position: number): Promise<{ id: string }> {
    return this.transaction.category.create({
      data: { serverId, name, position },
      select: { id: true }
    });
  }

  async createChannels(inputs: CreateChannelRecordInput[]): Promise<void> {
    await this.transaction.channel.createMany({ data: inputs });
  }

  async findCreatedDetail(serverId: string): Promise<ServerDetail> {
    const server = await this.transaction.server.findUniqueOrThrow({
      where: { id: serverId },
      select: detailSelect
    });
    return toServerDetail(server);
  }
}

export class PrismaServerRepository implements ServerRepository {
  constructor(private readonly injectedPrisma?: PrismaClient) {}

  private get prisma(): PrismaClient {
    return this.injectedPrisma ?? getPrismaClient();
  }

  withTransaction<T>(operation: (transaction: ServerTransactionRepository) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((transaction) =>
      operation(new PrismaServerTransactionRepository(transaction))
    );
  }

  async listForUser(userId: string): Promise<ServerSummary[]> {
    const servers = await this.prisma.server.findMany({
      where: { memberships: { some: { userId } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: summarySelect
    });
    return servers.map(toServerSummary);
  }

  async findDetailForMember(serverId: string, userId: string): Promise<ServerDetail | null> {
    const server = await this.prisma.server.findFirst({
      where: { id: serverId, memberships: { some: { userId } } },
      select: detailSelect
    });
    return server ? toServerDetail(server) : null;
  }
}
