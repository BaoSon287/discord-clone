import { createServerRequestSchema, type CreateServerRequest } from "@discord-clone/shared";
import { z } from "zod";
import { AppError } from "../../core/errors/app-error.js";

const serverIdSchema = z.uuid();

export function parseCreateServerRequest(input: unknown): CreateServerRequest {
  const parsed = createServerRequestSchema.safeParse(input);
  if (!parsed.success) throw new AppError(400, "Dữ liệu tạo server không hợp lệ");
  return parsed.data;
}

export function parseServerId(input: unknown): string {
  const parsed = serverIdSchema.safeParse(input);
  if (!parsed.success) throw new AppError(400, "Server ID không hợp lệ");
  return parsed.data;
}
