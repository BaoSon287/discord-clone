import type { Message, MessageChannel, MessageHistoryQuery, MessagePage, SendMessage } from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";
import { getPrismaClient } from "../../db/prisma.js";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { findServerActor, lockServer } from "../server/server-access.repository.js";

const messageFields = {
  id: true, channelId: true, clientMessageId: true, body: true, sequence: true, createdAt: true,
  author: { select: { id: true, username: true, avatarUrl: true } }
} as const;
type MessageRow = Prisma.MessageGetPayload<{ select: typeof messageFields }>;

function toMessage(row: MessageRow): Message {
  return { ...row, sequence: row.sequence.toString(), createdAt: row.createdAt.toISOString() };
}

function unavailable(): AppError {
  return new AppError(404, "Không thể truy cập kênh văn bản.", "CHANNEL_UNAVAILABLE");
}

async function requireTextAccess(tx: Prisma.TransactionClient, actorId: string, { serverId, channelId }: MessageChannel) {
  if (!await findServerActor(tx, serverId, actorId)) throw unavailable();
  const channel = await tx.channel.findFirst({
    where: { id: channelId, serverId, type: "TEXT" }, select: { nextMessageSequence: true }
  });
  if (!channel) throw unavailable();
  return channel;
}

function findDuplicate(tx: Prisma.TransactionClient, authorId: string, { channelId, clientMessageId }: SendMessage) {
  return tx.message.findUnique({
    where: { channelId_authorId_clientMessageId: { channelId, authorId, clientMessageId } },
    select: messageFields
  });
}

function deduplicated(row: MessageRow, body: string) {
  if (row.body !== body) throw new AppError(409, "Mã gửi đã được dùng cho nội dung khác.", "IDEMPOTENCY_CONFLICT");
  return { message: toMessage(row), isNew: false };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined;
}

function isDuplicateConstraint(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const cause = record(record(error.meta?.driverAdapterError)?.cause);
  const constraint = record(cause?.constraint);
  const fields = ["channelId", "authorId", "clientMessageId"];
  return [error.meta?.target, constraint?.fields, constraint?.index].some((target) =>
    target === "Message_channelId_authorId_clientMessageId_key"
    || (Array.isArray(target) && target.length === fields.length && fields.every((field) => target.includes(field))));
}

export class MessageRepository {
  constructor(private readonly injectedPrisma?: PrismaClient) {}

  private get db() {
    return this.injectedPrisma ?? getPrismaClient();
  }

  latest(actorId: string, channel: MessageChannel) {
    return this.db.$transaction(async (tx) => {
      const { nextMessageSequence } = await requireTextAccess(tx, actorId, channel);
      return { latestSequence: (nextMessageSequence - 1n).toString() };
    }, { isolationLevel: "RepeatableRead" });
  }

  history(actorId: string, channel: MessageChannel, { limit = 50, before, after, through }: MessageHistoryQuery): Promise<MessagePage> {
    return this.db.$transaction(async (tx) => {
      await requireTextAccess(tx, actorId, channel);
      const ascending = after !== undefined;
      const rows = await tx.message.findMany({
        where: { channelId: channel.channelId, sequence: {
          lt: before === undefined ? undefined : BigInt(before),
          gt: after === undefined ? undefined : BigInt(after),
          lte: through === undefined ? undefined : BigInt(through)
        } },
        orderBy: { sequence: ascending ? "asc" : "desc" },
        take: limit + 1,
        select: messageFields
      });
      const hasMore = rows.length > limit;
      const messages = rows.slice(0, limit).map(toMessage);
      const nextCursor = hasMore ? messages.at(-1)!.sequence : null;
      if (!ascending) messages.reverse();
      return { messages, hasMore, nextCursor };
    }, { isolationLevel: "RepeatableRead" });
  }

  async send(actorId: string, input: SendMessage, checkToken: () => void) {
    try {
      return await this.db.$transaction(async (tx) => {
        await requireTextAccess(tx, actorId, input);
        // Same first row lock as membership writes and channel deletion. No socket work in this transaction.
        if (!await lockServer(tx, input.serverId)) throw unavailable();
        await requireTextAccess(tx, actorId, input);
        checkToken();
        const existing = await findDuplicate(tx, actorId, input);
        if (existing) return deduplicated(existing, input.body);
        const { nextMessageSequence } = await tx.channel.update({
          where: { id: input.channelId },
          data: { nextMessageSequence: { increment: 1 } },
          select: { nextMessageSequence: true }
        });
        const message = await tx.message.create({
          data: {
            channelId: input.channelId, authorId: actorId, clientMessageId: input.clientMessageId,
            body: input.body, sequence: nextMessageSequence - 1n
          },
          select: messageFields
        });
        checkToken();
        return { message: toMessage(message), isNew: true };
      }, { isolationLevel: "ReadCommitted" });
    } catch (error) {
      if (!isDuplicateConstraint(error)) throw error;
      return this.db.$transaction(async (tx) => {
        await requireTextAccess(tx, actorId, input);
        checkToken();
        const existing = await findDuplicate(tx, actorId, input);
        if (!existing) throw error;
        return deduplicated(existing, input.body);
      }, { isolationLevel: "RepeatableRead" });
    }
  }

  async recipients(serverId: string, userIds: string[]) {
    return this.db.$transaction(async (tx) => {
      const [members, bans] = await Promise.all([
        tx.serverMembership.findMany({ where: { serverId, userId: { in: userIds } }, select: { userId: true } }),
        tx.serverBan.findMany({ where: { serverId, userId: { in: userIds } }, select: { userId: true } })
      ]);
      const banned = new Set(bans.map(({ userId }) => userId));
      return new Set(members.map(({ userId }) => userId).filter((id) => !banned.has(id)));
    }, { isolationLevel: "RepeatableRead" });
  }
}
