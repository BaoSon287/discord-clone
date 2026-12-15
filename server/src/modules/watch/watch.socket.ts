import { WATCH_HEARTBEAT_MS, watchCommandSchema, watchJoinSchema, watchLeaveSchema, type WatchAck, type WatchJoin } from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";
import type { attachMessageSocket } from "../messages/message.socket.js";
import { WatchConflict, watchNow, type WatchPeer, type WatchService } from "./watch.service.js";

const invalid = () => new AppError(400, "Dữ liệu xem chung không hợp lệ.", "INVALID_PAYLOAD");
const unavailable = () => new AppError(503, "Chức năng xem chung chưa sẵn sàng.", "WATCH_VOICE_UNAVAILABLE");
function failure(error: unknown): WatchAck<never> {
  if (error instanceof WatchConflict) {
    return { ok: false, error: { code: "WATCH_STALE", message: error.message }, snapshot: error.snapshot };
  }
  if (error instanceof AppError && error.code) return { ok: false, error: { code: error.code, message: error.message } };
  console.error("Watch Party operation failed");
  return { ok: false, error: { code: "INTERNAL_ERROR", message: "Không thể hoàn tất thao tác xem chung." } };
}

export function attachWatchSocket(io: ReturnType<typeof attachMessageSocket>, service?: WatchService) {
  if (service) {
    const timer = setInterval(() => void service.pulse(), WATCH_HEARTBEAT_MS);
    timer.unref();
    io.engine.once("close", () => clearInterval(timer));
    io.httpServer.once("close", () => clearInterval(timer));
  }
  io.on("connection", (socket) => {
    let joining: { input: WatchJoin; cancelled: boolean } | undefined;
    let busy = false;
    let lastClock = -Infinity;
    function verify() {
      if (!socket.connected || socket.data.expiresAt <= Date.now()) {
        throw new AppError(401, "Phiên đăng nhập đã hết hạn.", "AUTH_REQUIRED");
      }
    }
    const peer: WatchPeer = {
      id: socket.id, userId: socket.data.actorId, verify,
      state: (snapshot) => socket.emit("watch:state", snapshot),
      heartbeat: (snapshot) => socket.volatile.emit("watch:heartbeat", snapshot),
      ended: (event) => socket.emit("watch:ended", event),
      revoked: (reason) => socket.emit("watch:accessRevoked", reason)
    };

    async function handle<T>(ack: (result: WatchAck<T>) => void, work: (instance: WatchService) => Promise<T>) {
      if (typeof ack !== "function") return;
      if (busy) {
        ack(failure(new AppError(503, "Thao tác trước đang xử lý.", "WATCH_BUSY")));
        return;
      }
      busy = true;
      try {
        verify();
        if (!service) throw unavailable();
        ack({ ok: true, data: await work(service) });
      } catch (error) {
        ack(failure(error));
      } finally {
        busy = false;
      }
    }

    socket.on("watch:join", (input, ack) => {
      void handle(ack, async (watch) => {
        const parsed = watchJoinSchema.safeParse(input);
        if (!parsed.success) throw invalid();
        const attempt = { input: parsed.data, cancelled: false };
        joining = attempt;
        try {
          return await watch.join(peer, attempt.input, () => {
            verify();
            if (attempt.cancelled) throw new AppError(409, "Yêu cầu tham gia đã được hủy.", "WATCH_UNAVAILABLE");
          });
        } finally {
          joining = undefined;
        }
      });
    });
    socket.on("watch:command", (input, ack) => {
      const received = service?.time() ?? watchNow();
      void handle(ack, (watch) => {
        const parsed = watchCommandSchema.safeParse(input);
        if (!parsed.success) throw invalid();
        return watch.command(peer, parsed.data, received);
      });
    });
    socket.on("watch:sync", (ack) => void handle(ack, (watch) => watch.sync(peer)));
    socket.on("watch:leave", (input, ack) => {
      if (typeof ack !== "function") return;
      const parsed = watchLeaveSchema.safeParse(input);
      if (!parsed.success) { ack(failure(invalid())); return; }
      try {
        verify();
        const { partyId, voiceSessionId } = parsed.data;
        if (joining && joining.input.resumePartyId === partyId && joining.input.voiceSessionId === voiceSessionId) {
          joining.cancelled = true;
          service?.cancelResume(peer, joining.input, partyId);
        }
        service?.leave(socket.id, false, parsed.data);
        ack({ ok: true, data: null });
      } catch (error) {
        ack(failure(error));
      }
    });
    socket.on("watch:clock", (ack) => {
      if (typeof ack !== "function") return;
      const receivedServerMs = service?.time() ?? watchNow();
      try {
        verify();
        if (receivedServerMs - lastClock < 100) throw new AppError(429, "Đang lấy mẫu thời gian.", "WATCH_BUSY");
        lastClock = receivedServerMs;
        ack({ ok: true, data: { receivedServerMs, sentServerMs: service?.time() ?? watchNow() } });
      } catch (error) {
        ack(failure(error));
      }
    });
    socket.once("disconnect", () => {
      if (joining) joining.cancelled = true;
      service?.leave(socket.id, true);
    });
  });
}
