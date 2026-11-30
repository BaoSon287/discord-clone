import { voiceChannelSchema, voiceJoinSchema, voiceSessionIdSchema } from "@discord-clone/shared";
import type { RequestHandler } from "express";
import { AppError } from "../../core/errors/app-error.js";
import { membershipActor } from "../server/membership.controller.js";
import type { VoiceService } from "./voice.service.js";

export class VoiceController {
  constructor(private readonly service?: VoiceService) {}

  private enabled() {
    if (!this.service) throw new AppError(503, "Dịch vụ thoại chưa được cấu hình.", "VOICE_UNAVAILABLE");
    return this.service;
  }

  join: RequestHandler = async (req, res) => {
    const actor = membershipActor(res).toLowerCase();
    const expires = res.locals.authExpiresAt as number | undefined;
    if (!expires || expires <= Date.now()) throw new AppError(401, "Phiên đăng nhập đã hết hạn.");
    const channel = voiceChannelSchema.safeParse(req.params);
    const input = voiceJoinSchema.safeParse(req.body ?? {});
    if (!channel.success || !input.success) throw new AppError(400, "Yêu cầu tham gia kênh thoại không hợp lệ.");
    const ticket = await this.enabled().join(actor, expires, channel.data, input.data.resumeSessionId);
    res.set("Cache-Control", "private, no-store").json(ticket);
  };

  leave: RequestHandler = async (req, res) => {
    const id = voiceSessionIdSchema.safeParse(req.params.sessionId);
    if (!id.success) throw new AppError(400, "ID phiên thoại không hợp lệ.");
    await this.enabled().leave(membershipActor(res).toLowerCase(), id.data);
    res.json({ ok: true });
  };

  webhook: RequestHandler = async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new AppError(415, "Định dạng webhook không hợp lệ.");
    await this.enabled().webhook(req.body.toString("utf8"), req.get("Authorization") ?? "");
    res.sendStatus(204);
  };
}
