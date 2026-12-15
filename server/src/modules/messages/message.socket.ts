import type { ChatClientEvents, ChatServerEvents, MessageAck, MessageChannel, WatchClientEvents, WatchServerEvents } from "@discord-clone/shared";
import { messageChannelSchema, sendMessageSchema } from "@discord-clone/shared";
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import { AppError } from "../../core/errors/app-error.js";
import { verifyAccessTokenClaims } from "../../core/security/jwt.js";
import type { MessageRepository } from "./message.repository.js";
import type { RealtimeAccess } from "./realtime-access.js";

type SocketData = { actorId: string; expiresAt: number; channel?: MessageChannel };
type ClientEvents = ChatClientEvents & WatchClientEvents;
type ServerEvents = ChatServerEvents & WatchServerEvents;
type ChatSocket = Socket<ClientEvents, ServerEvents, Record<string, never>, SocketData>;
const uuid = z.uuid();
const room = ({ serverId, channelId }: MessageChannel) => `chat:${serverId}:${channelId}`;
const sameChannel = (current: MessageChannel | undefined, channel: MessageChannel) =>
  current?.serverId === channel.serverId && current.channelId === channel.channelId;
const authError = () => new AppError(401, "Phiên đăng nhập đã hết hạn.", "AUTH_REQUIRED");
const invalidPayload = () => new AppError(400, "Dữ liệu chat không hợp lệ.", "INVALID_PAYLOAD");

function failed(error: unknown): MessageAck<never> {
  if (error instanceof AppError && error.code) {
    return { ok: false, error: { code: error.code, message: error.message } };
  }
  console.error("Unhandled chat error");
  return { ok: false, error: { code: "INTERNAL_ERROR", message: "Không thể hoàn tất thao tác chat." } };
}

async function acknowledge<T>(ack: unknown, run: () => Promise<T>) {
  if (typeof ack !== "function") return;
  let result: MessageAck<T>;
  try {
    result = { ok: true, data: await run() };
  } catch (error) {
    result = failed(error);
  }
  ack(result);
}

function checkToken(socket: ChatSocket) {
  if (!socket.connected || socket.data.expiresAt <= Date.now()) throw authError();
}

function revoke(socket: ChatSocket, channel: MessageChannel) {
  if (!sameChannel(socket.data.channel, channel)) return;
  delete socket.data.channel;
  void socket.leave(room(channel));
  socket.emit("channel:accessRevoked", channel);
}

export function attachMessageSocket(http: HttpServer, messages: MessageRepository, access: RealtimeAccess, origin: string) {
  const io = new Server<ClientEvents, ServerEvents, Record<string, never>, SocketData>(http, {
    cors: { origin },
    allowRequest: (request, callback) => callback(null, !request.headers.origin || request.headers.origin === origin),
    maxHttpBufferSize: 24 * 1024
  });

  io.use((socket, next) => {
    try {
      const token: unknown = socket.handshake.auth.token;
      if (typeof token !== "string") throw authError();
      const { sub, exp } = verifyAccessTokenClaims(token);
      socket.data.actorId = uuid.parse(sub).toLowerCase();
      if (typeof exp !== "number" || !Number.isFinite(exp) || exp * 1000 <= Date.now()) throw authError();
      socket.data.expiresAt = exp * 1000;
      next();
    } catch {
      next(Object.assign(new Error("Phiên đăng nhập không hợp lệ."), { data: { code: "AUTH_REQUIRED" } }));
    }
  });

  access.onRevoked = (serverId, userId) => {
    for (const socket of io.sockets.sockets.values()) {
      const channel = socket.data.channel;
      if (channel?.serverId === serverId && socket.data.actorId === userId) revoke(socket, channel);
    }
  };
  access.onChannelDeleted = (channel) => {
    for (const id of io.sockets.adapter.rooms.get(room(channel)) ?? []) {
      const socket = io.sockets.sockets.get(id);
      if (socket) revoke(socket, channel);
    }
  };

  io.on("connection", (socket) => {
    function expire() {
      const remaining = socket.data.expiresAt - Date.now();
      if (remaining <= 0) {
        if (socket.data.channel) revoke(socket, socket.data.channel);
        socket.disconnect(true);
        return;
      }
      timer = setTimeout(expire, Math.min(remaining, 2_147_483_647));
    }
    let timer: ReturnType<typeof setTimeout>;
    expire();
    socket.once("disconnect", () => clearTimeout(timer));

    let subscriptionVersion = 0;
    socket.on("channel:subscribe", (payload, ack) => {
      if (typeof ack !== "function") return;
      const parsed = messageChannelSchema.safeParse(payload);
      if (!parsed.success) {
        ack(failed(invalidPayload()));
        return;
      }
      const channel = parsed.data;
      const version = ++subscriptionVersion;
      void acknowledge(ack, () => access.runChat(channel.serverId, async () => {
        checkToken(socket);
        const latest = await messages.latest(socket.data.actorId, channel);
        checkToken(socket);
        if (version !== subscriptionVersion) throw new AppError(409, "Yêu cầu đăng ký đã thay đổi.", "SUBSCRIPTION_CHANGED");
        if (socket.data.channel) void socket.leave(room(socket.data.channel));
        socket.data.channel = channel;
        void socket.join(room(channel));
        return latest;
      }));
    });

    socket.on("channel:unsubscribe", (payload, ack) => {
      const parsed = messageChannelSchema.safeParse(payload);
      if (!parsed.success) {
        if (typeof ack === "function") ack(failed(invalidPayload()));
        return;
      }
      const channel = parsed.data;
      ++subscriptionVersion;
      void acknowledge(typeof ack === "function" ? ack : () => undefined, async () => {
        checkToken(socket);
        if (sameChannel(socket.data.channel, channel)) {
          delete socket.data.channel;
          void socket.leave(room(channel));
        }
        return null;
      });
    });

    socket.on("message:send", (payload, ack) => {
      void acknowledge(ack, async () => {
        const parsed = sendMessageSchema.safeParse(payload);
        if (!parsed.success) throw invalidPayload();
        const input = parsed.data;
        return access.runChat(input.serverId, async () => {
          checkToken(socket);
          const { message, isNew } = await messages.send(socket.data.actorId, input, () => checkToken(socket));
          if (!isNew) return message;
          const candidates = [...(io.sockets.adapter.rooms.get(room(input)) ?? [])]
            .map((id) => io.sockets.sockets.get(id)).filter((candidate) => candidate !== undefined);
          if (candidates.length === 0) return message;
          try {
            const allowed = await messages.recipients(input.serverId, [...new Set(candidates.map(({ data }) => data.actorId))]);
            for (const candidate of candidates) {
              if (!candidate.connected || candidate.data.expiresAt <= Date.now() || !sameChannel(candidate.data.channel, input)) continue;
              if (allowed.has(candidate.data.actorId)) candidate.emit("message:created", message);
              else revoke(candidate, input);
            }
          } catch {
            // The message is committed. Recipient clients reconcile with PostgreSQL over REST.
            console.error("Unable to publish committed chat message");
          }
          return message;
        });
      });
    });
  });
  return io;
}
