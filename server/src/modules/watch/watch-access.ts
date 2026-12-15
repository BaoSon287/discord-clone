import type { WatchTarget } from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";
import { voiceRoomName } from "../voice/voice.service.js";
import type { VoiceRepository } from "../voice/voice.repository.js";
import type { VoiceProvider } from "../voice/livekit.adapter.js";

export const watchUnavailable = () => new AppError(404, "Không thể truy cập phòng xem chung.", "WATCH_UNAVAILABLE");
export const voiceInactive = () => new AppError(409, "Hãy kết nối lại kênh thoại.", "WATCH_VOICE_INACTIVE");
const lookupTimeout = 3_500;

class WatchLookups {
  private inFlight = 0;

  constructor(private readonly limit: number) {}

  async run<T>(read: () => Promise<T>, error: AppError): Promise<T> {
    if (this.inFlight >= this.limit) {
      throw new AppError(503, "Đang có quá nhiều lượt xác minh xem chung. Hãy thử lại.", "WATCH_BUSY");
    }
    this.inFlight += 1;
    // Keep the slot until the actual operation settles, including after the caller's timeout.
    const work = Promise.resolve().then(read).catch((cause: unknown) => {
      throw cause instanceof AppError ? cause : error;
    }).finally(() => { this.inFlight -= 1; });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(error), lookupTimeout); })
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }
}

export class WatchAccess {
  // Each DB check uses at most two connections from the shared default ten-connection pool.
  private readonly database = new WatchLookups(4);
  private readonly roomService = new WatchLookups(8);

  constructor(
    private readonly repository: Pick<VoiceRepository, "find" | "membership">,
    private readonly provider: Pick<VoiceProvider, "participant" | "participants">,
    private readonly now = Date.now
  ) {}

  async current(userId: string, target: WatchTarget) {
    const unavailable = new AppError(503, "Không thể xác minh quyền xem chung.", "WATCH_ACCESS_UNAVAILABLE");
    const [session, membership] = await this.database.run(async () => {
      const [sessionResult, memberResult] = await Promise.allSettled([
        this.repository.find(userId), this.repository.membership(target, userId)
      ]);
      if (sessionResult.status === "rejected" || memberResult.status === "rejected") throw unavailable;
      return [sessionResult.value, memberResult.value] as const;
    }, unavailable);
    const room = voiceRoomName(target);
    if (!session || !membership || session.id !== target.voiceSessionId ||
      session.channelId !== target.channelId || session.channel?.serverId !== target.serverId ||
      session.roomName !== room || session.revokedAt || session.membershipId !== membership.id ||
      session.authExpiresAt.getTime() <= this.now() ||
      (session.reconnectUntil && session.reconnectUntil.getTime() <= this.now())) throw watchUnavailable();
    return { ...membership, identity: session.participantIdentity, room };
  }

  async active(userId: string, target: WatchTarget, observing: () => void) {
    const actor = await this.current(userId, target);
    const participant = await this.liveKit(() => {
      observing();
      return this.provider.participant(actor.room, actor.identity);
    });
    if (!participant?.active || participant.identity !== actor.identity) throw voiceInactive();
    return actor.identity;
  }

  async activeIdentities(target: WatchTarget, observing: () => void) {
    const participants = await this.liveKit(() => {
      observing();
      return this.provider.participants(voiceRoomName(target));
    });
    return new Set(participants.filter((participant) => participant.active).map(({ identity }) => identity));
  }

  private liveKit<T>(read: () => Promise<T>) {
    const unavailable = new AppError(503, "Chưa xác minh được kết nối thoại.", "WATCH_VOICE_UNAVAILABLE");
    return this.roomService.run(read, unavailable);
  }
}
