import { randomUUID } from "node:crypto";
import { voiceSessionIdSchema, type VoiceChannel, type VoiceTicket } from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";
import type { RealtimeAccess } from "../messages/realtime-access.js";
import type { VoiceProvider } from "./livekit.adapter.js";
import type { VoiceRepository, VoiceSessionRow } from "./voice.repository.js";

const graceMs = 30_000;
const reconnectDeadline = (session: VoiceSessionRow) => session.reconnectUntil?.getTime() ?? session.lastSeenAt.getTime() + graceMs;
export const voiceRoomName = ({ serverId, channelId }: VoiceChannel) => `discord-voice:${serverId}:${channelId}`;
const managedRoom = /^discord-voice:[a-f0-9-]{36}:[a-f0-9-]{36}$/;
const identityPrefix = "voice-session:";
function managedIdentity(identity: string) {
  // Bare UUID identities from the previous generation are cleanup targets only.
  const suffix = identity.startsWith(identityPrefix) ? identity.slice(identityPrefix.length) : identity;
  return suffix === suffix.toLowerCase() && voiceSessionIdSchema.safeParse(suffix).success;
}
const unavailable = () => new AppError(404, "Không thể truy cập kênh thoại.", "VOICE_CHANNEL_UNAVAILABLE");
const providerUnavailable = () => new AppError(503, "Dịch vụ thoại tạm thời không khả dụng.", "VOICE_UNAVAILABLE");

export class VoiceService {
  private readonly operations = new Map<string, Promise<unknown>>();
  private sweep?: Promise<void>;
  onSessionEnded?: (userId: string, sessionId: string) => void;

  constructor(
    private readonly repository: VoiceRepository,
    private readonly provider: VoiceProvider,
    private readonly now = Date.now,
    private readonly ordering?: Pick<RealtimeAccess, "runMutation">
  ) {}

  /** Serializes voice lifecycle operations across tabs on this application's single instance. */
  private async forUser<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const next = (this.operations.get(userId) ?? Promise.resolve()).catch(() => undefined).then(operation);
    this.operations.set(userId, next);
    try {
      return await next;
    } finally {
      if (this.operations.get(userId) === next) this.operations.delete(userId);
    }
  }

  private async end(session: VoiceSessionRow) {
    const revoke = async () => {
      if (!session.revokedAt) await this.repository.update(session.id, { revokedAt: new Date(this.now()) });
      this.onSessionEnded?.(session.userId, session.id);
    };
    if (this.ordering && session.channel) await this.ordering.runMutation(session.channel.serverId, revoke);
    else await revoke();
    try {
      await this.provider.disconnect(session.roomName, session.participantIdentity);
    } catch {
      // Keep the revocation pending in PostgreSQL for retry, including after an API restart.
      throw providerUnavailable();
    }
    await this.repository.delete(session.id);
  }

  join(userId: string, authExpiresAt: number, channel: VoiceChannel, resumeId?: string): Promise<VoiceTicket> {
    return this.forUser(userId, async () => {
      if (authExpiresAt <= this.now()) throw new AppError(401, "Phiên đăng nhập đã hết hạn.");
      if (!await this.repository.membership(channel, userId)) throw unavailable();
      const previous = await this.repository.find(userId);
      const room = voiceRoomName(channel);
      const resume = resumeId && previous?.id === resumeId ? previous : undefined;
      if (resumeId) {
        if (!resume || resume.roomName !== room || resume.revokedAt ||
          reconnectDeadline(resume) <= this.now()) {
          throw new AppError(409, "Phiên thoại đã kết thúc. Hãy tham gia lại.", "VOICE_SESSION_ENDED");
        }
      } else if (previous) {
        await this.end(previous);
      }

      return this.repository.withServerLock(channel.serverId, async (db, exists) => {
        const membership = exists && await this.repository.membership(channel, userId, db);
        if (!membership || (resume && membership.id !== resume.membershipId)) throw unavailable();

        const now = this.now();
        const ttl = Math.min(60, Math.floor(authExpiresAt / 1000) - Math.floor(now / 1000));
        if (ttl <= 0 || !Number.isFinite(ttl)) throw new AppError(401, "Phiên đăng nhập đã hết hạn.");
        const id = resume?.id ?? randomUUID();
        const identity = resume?.participantIdentity ?? `${identityPrefix}${randomUUID()}`;
        // Token signing is local. RoomService calls are outside the SQL transaction.
        const token = await this.provider.issue({ room, identity, name: membership.username, ttl });
        if (resume) {
          await this.repository.update(id, { authExpiresAt: new Date(authExpiresAt) }, db);
        } else {
          await this.repository.create(db, {
            id, userId, channelId: channel.channelId, membershipId: membership.id, roomName: room, participantIdentity: identity,
            lastSeenAt: new Date(now), reconnectUntil: new Date(now + graceMs), authExpiresAt: new Date(authExpiresAt)
          });
        }
        return { sessionId: id, url: this.provider.url, token, expiresAt: new Date((Math.floor(now / 1000) + ttl) * 1000).toISOString() };
      });
    });
  }

  leave(userId: string, sessionId: string) {
    return this.forUser(userId, async () => {
      const session = await this.repository.find(userId);
      if (session?.id === sessionId) await this.end(session);
    });
  }

  private async eligible(session: VoiceSessionRow) {
    if (!session.channel || !session.channelId || session.revokedAt || session.authExpiresAt.getTime() <= this.now()) return false;
    const actor = await this.repository.membership({ serverId: session.channel.serverId, channelId: session.channelId }, session.userId);
    return actor?.id === session.membershipId;
  }

  private async reconcileUser(userId: string) {
    await this.forUser(userId, async () => {
      const session = await this.repository.find(userId);
      if (session) await this.reconcileSession(session);
    });
  }

  private async reconcileSession(session: VoiceSessionRow) {
    if (!await this.eligible(session)) return this.end(session);
    const deadline = reconnectDeadline(session);
    let current: Awaited<ReturnType<VoiceProvider["participant"]>>;
    try {
      current = await this.provider.participant(session.roomName, session.participantIdentity);
    } catch (error) {
      if (this.now() >= deadline) return this.end(session);
      throw error;
    }
    const now = this.now();
    if (current?.identity === session.participantIdentity && current.active && (!session.reconnectUntil || now < deadline)) {
      const seen = new Date(now);
      await this.repository.update(session.id, { connectedAt: session.connectedAt ?? seen, lastSeenAt: seen, reconnectUntil: null });
      return;
    }
    if (now >= deadline) await this.end(session);
    else if (session.reconnectUntil === null) await this.repository.update(session.id, { reconnectUntil: new Date(deadline) });
  }

  private async removeOrphan(room: string, identity: string) {
    // An issued identity is never assigned to another VoiceSession, even in the same room.
    if (await this.provider.participant(room, identity)) await this.provider.disconnect(room, identity);
  }

  private async reconcileParticipant(room: string, identity: string) {
    const session = await this.repository.findByIdentity(identity);
    if (!session || session.roomName !== room) return this.removeOrphan(room, identity);
    await this.forUser(session.userId, async () => {
      const current = await this.repository.findByIdentity(identity);
      if (current?.roomName === room) await this.reconcileSession(current);
      else await this.removeOrphan(room, identity);
    });
  }

  notifyUser(userId: string) {
    void this.reconcileUser(userId).catch(() => console.warn("Voice reconciliation will retry"));
  }

  async webhook(raw: string, authorization: string) {
    const { event, identity, room } = await this.provider.verifyWebhook(raw, authorization);
    if (identity && managedIdentity(identity) && room && managedRoom.test(room) &&
      ["participant_joined", "participant_left", "participant_connection_aborted"].includes(event)) {
      // Webhooks only trigger a read of current provider state. Delayed events do not write session state.
      void this.reconcileParticipant(room, identity).catch(() => console.warn("Voice reconciliation will retry"));
    }
  }

  reconcile(): Promise<void> {
    if (this.sweep) return this.sweep;
    this.sweep = this.scan().finally(() => { this.sweep = undefined; });
    return this.sweep;
  }

  private async scan() {
    const users = await this.repository.userIds();
    for (const userId of users) {
      await this.reconcileUser(userId).catch(() => console.warn("Voice session cleanup will retry"));
    }
    // Catch missing webhooks and provider connections without a corresponding application session.
    for (const room of (await this.provider.rooms()).filter((name) => managedRoom.test(name))) {
      for (const { identity } of await this.provider.participants(room)) {
        if (!managedIdentity(identity)) continue;
        try {
          const session = await this.repository.findByIdentity(identity);
          if (session?.roomName !== room) await this.removeOrphan(room, identity);
        } catch {
          console.warn("Voice room cleanup will retry");
        }
      }
    }
  }
}
