import { joinServerRequestSchema, joinSettingsSchema } from "@discord-clone/shared";
import type { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { AppError } from "../../core/errors/app-error.js";
import { parseServerId } from "./server.schema.js";
import type { MembershipService } from "./membership.service.js";

const uuid = z.uuid();

function parseInviteCode(body: unknown): string {
  const parsed = joinServerRequestSchema.safeParse(body);
  if (!parsed.success) throw new AppError(400, "Mã mời không hợp lệ");
  return parsed.data.inviteCode;
}

export function membershipActor(res: Response): string {
  const parsed = uuid.safeParse(res.locals.userId);
  if (!parsed.success) throw new AppError(401, "Bạn chưa đăng nhập");
  return parsed.data;
}

function identifier(value: unknown): string {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw new AppError(400, "ID không hợp lệ");
  return parsed.data;
}

function handler(operation: (req: Request, res: Response, actorId: string) => Promise<unknown>): RequestHandler {
  return async (req, res, next) => {
    try {
      res.json(await operation(req, res, membershipActor(res)));
    } catch (error) {
      next(error);
    }
  };
}

export class MembershipController {
  constructor(private readonly service: MembershipService) {}

  join = handler(async (req, _res, actor) => this.service.join(actor, parseInviteCode(req.body)));

  preview = handler(async (req, res, actor) => {
    res.set("Cache-Control", "no-store");
    return this.service.previewInvite(actor, parseInviteCode(req.body));
  });

  invite = handler(async (req, res, actor) => {
    res.set("Cache-Control", "no-store");
    return this.service.invite(parseServerId(req.params.serverId), actor);
  });

  regenerate = handler(async (req, res, actor) => {
    res.set("Cache-Control", "no-store");
    return this.service.regenerate(parseServerId(req.params.serverId), actor);
  });

  setApproval = handler(async (req, _res, actor) => {
    const parsed = joinSettingsSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "Cài đặt duyệt không hợp lệ");
    return this.service.setApproval(parseServerId(req.params.serverId), actor, parsed.data.requiresApproval);
  });

  ownRequest = handler(async (req, _res, actor) => this.service.ownRequest(identifier(req.params.requestId), actor));
  members = handler(async (req, _res, actor) => this.service.members(parseServerId(req.params.serverId), actor));
  pending = handler(async (req, _res, actor) => this.service.pendingRequests(parseServerId(req.params.serverId), actor));
  leave = handler(async (req, _res, actor) => this.service.leave(parseServerId(req.params.serverId), actor));
  kick = handler(async (req, _res, actor) => this.service.remove(
    parseServerId(req.params.serverId), actor, identifier(req.params.memberId), false
  ));
  ban = handler(async (req, _res, actor) => this.service.remove(
    parseServerId(req.params.serverId), actor, identifier(req.params.memberId), true
  ));
  approve = handler(async (req, _res, actor) => this.service.decideRequest(
    parseServerId(req.params.serverId), actor, identifier(req.params.requestId), "APPROVED"
  ));
  reject = handler(async (req, _res, actor) => this.service.decideRequest(
    parseServerId(req.params.serverId), actor, identifier(req.params.requestId), "REJECTED"
  ));
}
