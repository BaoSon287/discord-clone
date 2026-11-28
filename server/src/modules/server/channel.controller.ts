import { createCategoryRequestSchema, createChannelRequestSchema, updateChannelLayoutRequestSchema } from "@discord-clone/shared";
import type { Request, RequestHandler } from "express";
import { z } from "zod";
import { AppError } from "../../core/errors/app-error.js";
import type { ChannelService } from "./channel.service.js";
import { membershipActor } from "./membership.controller.js";
import { parseServerId } from "./server.schema.js";

const uuid = z.uuid().transform((id) => id.toLowerCase());
const emptyBody = z.strictObject({}).optional();

function parse<T>(schema: z.ZodType<T>, input: unknown, message: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400, message);
  return result.data;
}

function categoryId(req: Request) {
  return parse(uuid, req.params.categoryId, "ID danh mục không hợp lệ");
}

function channelId(req: Request) {
  return parse(uuid, req.params.channelId, "ID kênh không hợp lệ");
}

function handler(status: number, run: (req: Request, serverId: string, userId: string) => Promise<unknown>): RequestHandler {
  return async (req, res, next) => {
    try {
      res.status(status).json(await run(req, parseServerId(req.params.serverId), membershipActor(res)));
    } catch (error) {
      next(error);
    }
  };
}

export class ChannelController {
  constructor(private readonly service: ChannelService) {}

  createCategory = handler(201, async (req, serverId, userId) => ({
    category: await this.service.createCategory(
      serverId, userId, parse(createCategoryRequestSchema, req.body, "Dữ liệu danh mục không hợp lệ")
    )
  }));

  updateCategory = handler(200, async (req, serverId, userId) => ({
    category: await this.service.updateCategory(
      serverId, userId, categoryId(req), parse(updateChannelLayoutRequestSchema, req.body, "Dữ liệu danh mục không hợp lệ")
    )
  }));

  deleteCategory = handler(200, async (req, serverId, userId) => {
    parse(emptyBody, req.body, "Dữ liệu xóa danh mục không hợp lệ");
    await this.service.deleteCategory(serverId, userId, categoryId(req));
    return { ok: true };
  });

  createChannel = handler(201, async (req, serverId, userId) => ({
    channel: await this.service.createChannel(
      serverId, userId, categoryId(req), parse(createChannelRequestSchema, req.body, "Dữ liệu kênh không hợp lệ")
    )
  }));

  updateChannel = handler(200, async (req, serverId, userId) => ({
    channel: await this.service.updateChannel(
      serverId, userId, categoryId(req), channelId(req), parse(updateChannelLayoutRequestSchema, req.body, "Dữ liệu kênh không hợp lệ")
    )
  }));

  deleteChannel = handler(200, async (req, serverId, userId) => {
    parse(emptyBody, req.body, "Dữ liệu xóa kênh không hợp lệ");
    await this.service.deleteChannel(serverId, userId, categoryId(req), channelId(req));
    return { ok: true };
  });
}
