import { messageChannelSchema, messageHistoryQuerySchema } from "@discord-clone/shared";
import { AppError } from "./core/errors/app-error.js";
import { requireAuth } from "./modules/auth/auth.middleware.js";
import { MessageRepository } from "./modules/messages/message.repository.js";
import type { RealtimeAccess } from "./modules/messages/realtime-access.js";
import cors from "cors";
import express from "express";
import { errorHandler } from "./core/errors/error-handler.js";
import { AuthController } from "./modules/auth/auth.controller.js";
import { PrismaAuthRepository, type AuthRepository } from "./modules/auth/auth.repository.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { ChannelController } from "./modules/server/channel.controller.js";
import { ChannelRepository } from "./modules/server/channel.repository.js";
import { ChannelService } from "./modules/server/channel.service.js";
import { MembershipController, membershipActor } from "./modules/server/membership.controller.js";
import { MembershipRepository } from "./modules/server/membership.repository.js";
import { MembershipService } from "./modules/server/membership.service.js";
import { ServerController } from "./modules/server/server.controller.js";
import { PrismaServerRepository, type ServerRepository } from "./modules/server/server.repository.js";
import { createServerRouter } from "./modules/server/server.routes.js";
import { ServerService } from "./modules/server/server.service.js";
import { VoiceController } from "./modules/voice/voice.controller.js";
import type { VoiceService } from "./modules/voice/voice.service.js";
import { readWatchParty } from "./modules/watch/watch.controller.js";
import type { WatchService } from "./modules/watch/watch.service.js";

export interface AppDependencies {
  authRepository?: AuthRepository;
  serverRepository?: ServerRepository;
  membershipService?: MembershipService;
  channelService?: ChannelService;
  clientOrigin?: string;
  messages?: MessageRepository;
  realtimeAccess?: RealtimeAccess;
  voice?: VoiceService;
  watch?: WatchService;
}

export function createApp(dependencies: AppDependencies = {}) {
  const app = express();
  const repository = dependencies.authRepository ?? new PrismaAuthRepository();
  const authController = new AuthController(new AuthService(repository));
  const serverRepository = dependencies.serverRepository ?? new PrismaServerRepository();
  const serverController = new ServerController(new ServerService(serverRepository));
  const membership = new MembershipController(dependencies.membershipService ?? new MembershipService(new MembershipRepository(), undefined, undefined, dependencies.realtimeAccess));
  const channels = new ChannelController(dependencies.channelService ?? new ChannelService(new ChannelRepository(), dependencies.realtimeAccess));

  app.use(cors({ origin: dependencies.clientOrigin ?? process.env.CLIENT_ORIGIN ?? "http://localhost:5173" }));
  const voice = new VoiceController(dependencies.voice);
  app.post("/api/livekit/webhook", express.raw({ type: "application/webhook+json", limit: "64kb" }), voice.webhook);
  app.use(express.json({ limit: "20kb" }));
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", message: "Discord Clone API is running" });
  });
  app.use("/api/auth", createAuthRouter(authController));
  app.post("/api/servers/:serverId/channels/:channelId/voice/session", requireAuth, voice.join);
  app.delete("/api/voice/sessions/:sessionId", requireAuth, voice.leave);
  app.get("/api/servers/:serverId/channels/:channelId/watch-party", requireAuth, readWatchParty(dependencies.watch));
  const messages = dependencies.messages ?? new MessageRepository();
  app.get("/api/servers/:serverId/channels/:channelId/messages", requireAuth, async (req, res) => {
    const channel = messageChannelSchema.safeParse(req.params);
    const query = messageHistoryQuerySchema.safeParse(req.query);
    if (!channel.success || !query.success) throw new AppError(400, "Tham số lịch sử chat không hợp lệ.", "INVALID_PAYLOAD");
    res.set("Cache-Control", "private, no-store").json(await messages.history(membershipActor(res), channel.data, query.data));
  });
  app.use("/api/servers", createServerRouter(serverController, membership, channels));
  app.use(errorHandler);
  return app;
}
