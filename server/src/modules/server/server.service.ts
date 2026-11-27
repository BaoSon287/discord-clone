import type { CreateServerRequest, ServerDetail, ServerSummary } from "@discord-clone/shared";
import { randomBytes } from "node:crypto";
import { AppError } from "../../core/errors/app-error.js";
import type { ServerRepository } from "./server.repository.js";
import { serverTemplates } from "./server.templates.js";

const MAX_INVITE_CODE_ATTEMPTS = 5;

export function generateInviteCode(): string {
  return randomBytes(9).toString("base64url");
}

function isInviteCodeUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "P2002") {
    return false;
  }

  const meta = "meta" in error && typeof error.meta === "object" && error.meta !== null
    ? error.meta as Record<string, unknown>
    : undefined;
  const target = meta?.target;
  if (Array.isArray(target)) return target.includes("inviteCode");
  if (typeof target === "string") return target.includes("inviteCode");
  return meta ? JSON.stringify(meta).includes("inviteCode") : false;
}

export class ServerService {
  constructor(
    private readonly repository: ServerRepository,
    private readonly inviteCodeFactory: () => string = generateInviteCode
  ) {}

  async create(userId: string, input: CreateServerRequest): Promise<ServerDetail> {
    const template = serverTemplates[input.templateKey];

    for (let attempt = 1; attempt <= MAX_INVITE_CODE_ATTEMPTS; attempt += 1) {
      try {
        const inviteCode = this.inviteCodeFactory();
        return await this.repository.withTransaction(async (transaction) => {
          const server = await transaction.createServer({
            name: input.name,
            ownerId: userId,
            templateKey: input.templateKey,
            inviteCode
          });
          await transaction.createOwnerMembership(server.id, userId);

          const textCategory = await transaction.createCategory(server.id, "Text Channels", 0);
          const voiceCategory = await transaction.createCategory(server.id, "Voice Channels", 1);

          await transaction.createChannels([
            ...template.textChannels.map((channel) => ({
              ...channel,
              serverId: server.id,
              categoryId: textCategory.id
            })),
            ...template.voiceChannels.map((channel) => ({
              ...channel,
              serverId: server.id,
              categoryId: voiceCategory.id
            }))
          ]);

          return transaction.findCreatedDetail(server.id);
        });
      } catch (error) {
        if (attempt < MAX_INVITE_CODE_ATTEMPTS && isInviteCodeUniqueConstraintError(error)) continue;
        throw error;
      }
    }

    throw new AppError(500, "Không thể tạo mã mời duy nhất");
  }

  list(userId: string): Promise<ServerSummary[]> {
    return this.repository.listForUser(userId);
  }

  async getDetail(serverId: string, userId: string): Promise<ServerDetail> {
    const server = await this.repository.findDetailForMember(serverId, userId);
    if (!server) throw new AppError(404, "Không tìm thấy server");
    return server;
  }
}
