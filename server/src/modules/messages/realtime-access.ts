import type { MessageChannel } from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";

type ServerQueue = {
  realtime: Array<() => void>;
  mutations: Array<() => void>;
  chatCount: number;
  watchCount: number;
  running: boolean;
};

/** Orders local publication and revocation across tabs in the single-process MVP. */
export class RealtimeAccess {
  private readonly queues = new Map<string, ServerQueue>();
  onRevoked?: (serverId: string, userId: string) => void;
  onChannelDeleted?: (channel: MessageChannel) => void;

  constructor(private readonly chatLimit = 16) {}

  runChat<T>(serverId: string, work: () => Promise<T>): Promise<T> {
    return this.enqueue(serverId, work, "chat");
  }

  runWatch<T>(serverId: string, work: () => Promise<T>): Promise<T> {
    return this.enqueue(serverId, work, "watch");
  }

  runMutation<T>(serverId: string, work: () => Promise<T>): Promise<T> {
    return this.enqueue(serverId, work, "mutation");
  }

  private async enqueue<T>(serverId: string, work: () => Promise<T>, kind: "chat" | "watch" | "mutation"): Promise<T> {
    const key = serverId.toLowerCase();
    const queue = this.queues.get(key) ?? { realtime: [], mutations: [], chatCount: 0, watchCount: 0, running: false };
    if (kind === "chat" && queue.chatCount >= this.chatLimit) {
      throw new AppError(503, "Kênh chat đang bận. Vui lòng thử lại.", "CHAT_BUSY");
    }
    if (kind === "watch" && queue.watchCount >= 16) {
      throw new AppError(503, "Phiên xem chung đang bận. Vui lòng thử lại.", "WATCH_BUSY");
    }
    this.queues.set(key, queue);
    if (kind === "chat") queue.chatCount += 1;
    if (kind === "watch") queue.watchCount += 1;
    const pending = kind === "mutation" ? queue.mutations : queue.realtime;

    return new Promise<T>((resolve, reject) => {
      pending.push(() => {
        void Promise.resolve().then(work).then(resolve, reject).finally(() => {
          if (kind === "chat") queue.chatCount -= 1;
          if (kind === "watch") queue.watchCount -= 1;
          queue.running = false;
          this.advance(key, queue);
        });
      });
      this.advance(key, queue);
    });
  }

  private advance(key: string, queue: ServerQueue): void {
    if (queue.running) return;
    // Keep the running task exclusive, then prioritize membership/channel mutations.
    const next = queue.mutations.shift() ?? queue.realtime.shift();
    if (!next) {
      this.queues.delete(key);
      return;
    }
    queue.running = true;
    next();
  }
}
