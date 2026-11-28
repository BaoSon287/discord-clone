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
import { MembershipController } from "./modules/server/membership.controller.js";
import { MembershipRepository } from "./modules/server/membership.repository.js";
import { MembershipService } from "./modules/server/membership.service.js";
import { ServerController } from "./modules/server/server.controller.js";
import { PrismaServerRepository, type ServerRepository } from "./modules/server/server.repository.js";
import { createServerRouter } from "./modules/server/server.routes.js";
import { ServerService } from "./modules/server/server.service.js";

export interface AppDependencies {
  authRepository?: AuthRepository;
  serverRepository?: ServerRepository;
  membershipService?: MembershipService;
  channelService?: ChannelService;
  clientOrigin?: string;
}

export function createApp(dependencies: AppDependencies = {}) {
  const app = express();
  const repository = dependencies.authRepository ?? new PrismaAuthRepository();
  const authController = new AuthController(new AuthService(repository));
  const serverRepository = dependencies.serverRepository ?? new PrismaServerRepository();
  const serverController = new ServerController(new ServerService(serverRepository));
  const membership = new MembershipController(dependencies.membershipService ?? new MembershipService(new MembershipRepository()));
  const channels = new ChannelController(dependencies.channelService ?? new ChannelService(new ChannelRepository()));

  app.use(cors({ origin: dependencies.clientOrigin ?? process.env.CLIENT_ORIGIN ?? "http://localhost:5173" }));
  app.use(express.json({ limit: "20kb" }));
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", message: "Discord Clone API is running" });
  });
  app.use("/api/auth", createAuthRouter(authController));
  app.use("/api/servers", createServerRouter(serverController, membership, channels));
  app.use(errorHandler);
  return app;
}
