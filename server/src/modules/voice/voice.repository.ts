import type { VoiceChannel } from "@discord-clone/shared";
import { getPrismaClient } from "../../db/prisma.js";
import type { Prisma, PrismaClient, VoiceSession } from "../../generated/prisma/client.js";
import { findServerActor, lockServer } from "../server/server-access.repository.js";

export type VoiceSessionRow = VoiceSession & { channel: { serverId: string } | null };
const withServer = { channel: { select: { serverId: true } } } as const;

export class VoiceRepository {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  find(userId: string) {
    return this.db.voiceSession.findUnique({ where: { userId }, include: withServer });
  }

  findByIdentity(participantIdentity: string) {
    return this.db.voiceSession.findUnique({ where: { participantIdentity }, include: withServer });
  }

  async userIds() {
    const sessions = await this.db.voiceSession.findMany({ select: { userId: true } });
    return sessions.map(({ userId }) => userId);
  }

  async membership({ serverId, channelId }: VoiceChannel, userId: string, db: Prisma.TransactionClient = this.db) {
    const channel = await db.channel.findFirst({ where: { id: channelId, serverId, type: "VOICE" }, select: { id: true } });
    if (!channel) return null;
    const membership = await findServerActor(db, serverId, userId);
    if (!membership) return null;
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { username: true } });
    return { id: membership.id, role: membership.role, username: user.username };
  }

  withServerLock<T>(serverId: string, work: (db: Prisma.TransactionClient, exists: boolean) => Promise<T>) {
    return this.db.$transaction(async (db) => work(db, Boolean(await lockServer(db, serverId))));
  }

  create(db: Prisma.TransactionClient, data: Prisma.VoiceSessionUncheckedCreateInput) {
    return db.voiceSession.create({ data });
  }

  update(id: string, data: Prisma.VoiceSessionUpdateManyMutationInput, db: Prisma.TransactionClient = this.db) {
    return db.voiceSession.updateMany({ where: { id }, data });
  }

  delete(id: string) {
    return this.db.voiceSession.deleteMany({ where: { id } });
  }
}
