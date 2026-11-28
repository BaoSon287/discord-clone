import { Router } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import type { ChannelController } from "./channel.controller.js";
import { createJoinRateLimit } from "./join-rate-limit.js";
import type { MembershipController } from "./membership.controller.js";
import type { ServerController } from "./server.controller.js";

export function createServerRouter(controller: ServerController, membership: MembershipController, channels: ChannelController): Router {
  const router = Router();
  router.use(requireAuth);
  router.post("/", controller.create);
  router.get("/", controller.list);
  router.post("/join", createJoinRateLimit(), membership.join);
  router.post("/invite/preview", createJoinRateLimit(), membership.preview);
  router.get("/join-requests/:requestId", membership.ownRequest);
  router.get("/:serverId/invite", membership.invite);
  router.post("/:serverId/invite/regenerate", membership.regenerate);
  router.patch("/:serverId/join-settings", membership.setApproval);
  router.get("/:serverId/members", membership.members);
  router.delete("/:serverId/members/me", membership.leave);
  router.delete("/:serverId/members/:memberId", membership.kick);
  router.post("/:serverId/members/:memberId/ban", membership.ban);
  router.get("/:serverId/join-requests", membership.pending);
  router.post("/:serverId/join-requests/:requestId/approve", membership.approve);
  router.post("/:serverId/join-requests/:requestId/reject", membership.reject);
  router.post("/:serverId/categories", channels.createCategory);
  router.patch("/:serverId/categories/:categoryId", channels.updateCategory);
  router.delete("/:serverId/categories/:categoryId", channels.deleteCategory);
  router.post("/:serverId/categories/:categoryId/channels", channels.createChannel);
  router.patch("/:serverId/categories/:categoryId/channels/:channelId", channels.updateChannel);
  router.delete("/:serverId/categories/:categoryId/channels/:channelId", channels.deleteChannel);
  router.get("/:serverId", controller.detail);
  return router;
}
