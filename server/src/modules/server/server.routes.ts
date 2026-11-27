import { Router } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import type { ServerController } from "./server.controller.js";

export function createServerRouter(controller: ServerController): Router {
  const router = Router();
  router.use(requireAuth);
  router.post("/", controller.create);
  router.get("/", controller.list);
  router.get("/:serverId", controller.detail);
  return router;
}
