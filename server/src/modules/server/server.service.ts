import type { CreateServerRequest, ServerDetail, ServerDetailResponse, ServerSummary } from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";
import { canManageChannels } from "./channel.service.js";
import { generateInviteCode, isInviteCodeUniqueConstraintError, MAX_INVITE_CODE_ATTEMPTS } from "./invite-code.js";
import type { ServerRepository } from "./server.repository.js";
import { serverTemplates } from "./server.templates.js";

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

  async getDetail(serverId: string, userId: string): Promise<ServerDetailResponse> {
    const detail = await this.repository.findDetailForMember(serverId, userId);
    if (!detail) throw new AppError(404, "Không tìm thấy server");
    return { server: detail.server, viewer: { canManageChannels: canManageChannels(detail.ownerId, userId, detail.role) } };
  }
}
