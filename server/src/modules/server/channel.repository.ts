import type { CreateChannelRequest } from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";
import { getPrismaClient } from "../../db/prisma.js";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { findServerActor, lockServer } from "./server-access.repository.js";

export const byPosition = [{ position: "asc" }, { id: "asc" }] as const;
const categoryFields = { id: true, name: true, position: true } as const;
const channelFields = { ...categoryFields, type: true } as const;
type LayoutData = { name?: string; position?: number };

function isLockTimeout(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2010") return false;
  const adapter = error.meta?.driverAdapterError;
  if (typeof adapter !== "object" || adapter === null || !("cause" in adapter)) return false;
  const { cause } = adapter;
  return typeof cause === "object" && cause !== null && "kind" in cause && cause.kind === "postgres"
    && "originalCode" in cause && cause.originalCode === "55P03";
}

export class ChannelTransaction {
  constructor(private readonly db: Prisma.TransactionClient) {}

  async lockServer(id: string) {
    // Let PostgreSQL report lock contention before Prisma's broader transaction timeout.
    await this.db.$executeRaw`SET LOCAL lock_timeout = '1500ms'`;
    return lockServer(this.db, id);
  }

  findActor(serverId: string, userId: string) {
    return findServerActor(this.db, serverId, userId);
  }

  listCategories(serverId: string) {
    return this.db.category.findMany({ where: { serverId }, select: categoryFields, orderBy: [...byPosition] });
  }

  findCategory(serverId: string, id: string) {
    return this.db.category.findUnique({ where: { id, serverId }, select: { id: true } });
  }

  createCategory(serverId: string, name: string, position: number) {
    return this.db.category.create({ data: { serverId, name, position }, select: categoryFields });
  }

  updateCategory(serverId: string, id: string, data: LayoutData) {
    return this.db.category.update({ where: { id, serverId }, data, select: categoryFields });
  }

  deleteCategory(serverId: string, id: string) {
    return this.db.category.delete({ where: { id, serverId }, select: { id: true } });
  }

  findAnyChannel(serverId: string, categoryId: string) {
    return this.db.channel.findFirst({ where: { serverId, categoryId }, select: { id: true } });
  }

  listChannels(serverId: string, categoryId: string) {
    return this.db.channel.findMany({ where: { serverId, categoryId }, select: channelFields, orderBy: [...byPosition] });
  }

  createChannel(serverId: string, categoryId: string, input: CreateChannelRequest, position: number) {
    return this.db.channel.create({
      data: { serverId, categoryId, name: input.name, type: input.type, position },
      select: channelFields
    });
  }

  updateChannel(serverId: string, categoryId: string, id: string, data: LayoutData) {
    return this.db.channel.update({ where: { id, serverId, categoryId }, data, select: channelFields });
  }

  findAnyMessage(channelId: string) {
    return this.db.message.findFirst({ where: { channelId }, select: { id: true } });
  }

  deleteChannel(serverId: string, categoryId: string, id: string) {
    return this.db.channel.delete({ where: { id, serverId, categoryId }, select: { id: true } });
  }
}

export class ChannelRepository {
  constructor(private readonly injectedPrisma?: PrismaClient) {}

  async withTransaction<T>(operation: (tx: ChannelTransaction) => Promise<T>): Promise<T> {
    const db = this.injectedPrisma ?? getPrismaClient();
    try {
      return await db.$transaction((tx) => operation(new ChannelTransaction(tx)), { isolationLevel: "ReadCommitted" });
    } catch (error) {
      if (isLockTimeout(error)) {
        throw new AppError(503, "Server đang được cập nhật. Vui lòng thử lại.", "CHANNEL_LAYOUT_BUSY");
      }
      throw error;
    }
  }
}
