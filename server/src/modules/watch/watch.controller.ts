import { watchTargetSchema } from "@discord-clone/shared";
import type { RequestHandler } from "express";
import { AppError } from "../../core/errors/app-error.js";
import { membershipActor } from "../server/membership.controller.js";
import type { WatchService } from "./watch.service.js";

export const readWatchParty = (service?: WatchService): RequestHandler => async (req, res) => {
  const target = watchTargetSchema.safeParse({ ...req.params, voiceSessionId: req.query.voiceSessionId });
  if (!target.success) throw new AppError(400, "Yêu cầu xem chung không hợp lệ.", "INVALID_PAYLOAD");
  if (!service) throw new AppError(503, "Xem chung chưa được cấu hình.", "WATCH_VOICE_UNAVAILABLE");
  const expiresAt = res.locals.authExpiresAt as number | undefined;
  const verify = () => {
    if (!expiresAt || expiresAt <= Date.now()) throw new AppError(401, "Phiên đăng nhập đã hết hạn.", "AUTH_REQUIRED");
  };
  const snapshot = await service.read(membershipActor(res).toLowerCase(), target.data, verify);
  res.set("Cache-Control", "private, no-store").json({ snapshot });
};
