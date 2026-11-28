import type { MessageChannel } from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";

type ServerQueue = {
  chat: Array<() => void>;
  mutations: Array<() => void>;
  chatCount: number;
  running: boolean;
};

/** Orders local publication and revocation across tabs in the single-process MVP. */
export class RealtimeAccess {
  private readonly queues = new Map<string, ServerQueue>();
  onRevoked?: (serverId: string, userId: string) => void;
  onChannelDeleted?: (channel: MessageChannel) => void;

  constructor(private readonly chatLimit = 16) {}

  runChat<T>(serverId: string, work: () => Promise<T>): Promise<T> {
    return this.enqueue(serverId, work, true);
  }

  runMutation<T>(serverId: string, work: () => Promise<T>): Promise<T> {
    return this.enqueue(serverId, work, false);
  }

  private async enqueue<T>(serverId: string, work: () => Promise<T>, chat: boolean): Promise<T> {
    const key = serverId.toLowerCase();
    const queue = this.queues.get(key) ?? { chat: [], mutations: [], chatCount: 0, running: false };
    if (chat && queue.chatCount >= this.chatLimit) {
      throw new AppError(503, "Kênh chat đang bận. Vui lòng thử lại.", "CHAT_BUSY");
    }
    this.queues.set(key, queue);
    if (chat) queue.chatCount += 1;
    const pending = chat ? queue.chat : queue.mutations;

    return new Promise<T>((resolve, reject) => {
      pending.push(() => {
        void Promise.resolve().then(work).then(resolve, reject).finally(() => {
          if (chat) queue.chatCount -= 1;
          queue.running = false;
          this.advance(key, queue);
        });
      });
      this.advance(key, queue);
    });
  }

  private advance(key: string, queue: ServerQueue): void {
    if (queue.running) return;
    // Keep the running task exclusive, then let HTTP mutations progress ahead of queued chat.
    const next = queue.mutations.shift() ?? queue.chat.shift();
    if (!next) {
      this.queues.delete(key);
      return;
    }
    queue.running = true;
    next();
  }
}
