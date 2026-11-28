import type {
  InvitePreview, JoinRequestResponse, JoinServerResponse, MembersResponse, MembershipRole, PendingRequestsResponse
} from "@discord-clone/shared";
import type { RealtimeAccess } from "../messages/realtime-access.js";
import { AppError } from "../../core/errors/app-error.js";
import { generateInviteCode, isInviteCodeUniqueConstraintError, MAX_INVITE_CODE_ATTEMPTS } from "./invite-code.js";
import type { MembershipRepository, MembershipTransaction } from "./membership.repository.js";
import type { LockedServer } from "./server-access.repository.js";

type MemberIdentity = { userId: string; role: MembershipRole };
const roleRank: Record<MembershipRole, number> = { ADMIN: 3, MODERATOR: 2, MEMBER: 1 };
const REAPPLICATION_COOLDOWN_MS = 60_000;

export function canModerate(ownerId: string, actor: MemberIdentity, target: MemberIdentity): boolean {
  if (actor.userId === target.userId || target.userId === ownerId) return false;
  return actor.userId === ownerId || roleRank[actor.role] > roleRank[target.role];
}

function canReview(ownerId: string, actor: MemberIdentity): boolean {
  return actor.userId === ownerId || actor.role === "ADMIN";
}

async function requireMember(tx: MembershipTransaction, serverId: string, userId: string) {
  const actor = await tx.findActor(serverId, userId);
  if (!actor) throw new AppError(404, "Không tìm thấy server");
  return actor;
}

type MemberAccess = Awaited<ReturnType<typeof requireMember>>;

function requireOwner(actor: MemberAccess): void {
  if (actor.server.ownerId !== actor.userId) throw new AppError(403, "Chỉ chủ server có quyền thực hiện");
}

function requireReviewer(actor: MemberAccess): void {
  if (!canReview(actor.server.ownerId, actor)) throw new AppError(403, "Bạn không có quyền duyệt yêu cầu");
}

function invalidInvite(): AppError {
  return new AppError(404, "Mã mời không hợp lệ hoặc đã được thay thế");
}

export class MembershipService {
  constructor(
    private readonly repository: MembershipRepository,
    private readonly inviteCodeFactory: () => string = generateInviteCode,
    private readonly now: () => number = Date.now,
    private readonly realtime?: RealtimeAccess
  ) {}

  private readAsMember<T>(serverId: string, actorId: string, read: (
    tx: MembershipTransaction, actor: MemberAccess
  ) => Promise<T>): Promise<T> {
    return this.repository.withReadSnapshot(async (tx) => read(tx, await requireMember(tx, serverId, actorId)));
  }

  private writeAsMember<T, Authorized>(serverId: string, actorId: string,
    authorize: (actor: MemberAccess, tx: MembershipTransaction) => Authorized | Promise<Authorized>,
    write: (tx: MembershipTransaction, server: LockedServer, authorized: Authorized) => Promise<T>
  ): Promise<T> {
    return this.repository.withTransaction(async (tx) => {
      await authorize(await requireMember(tx, serverId, actorId), tx);
      const server = await tx.lockServer(serverId);
      if (!server) throw new AppError(404, "Không tìm thấy server");
      // Membership, bans and target roles can change while waiting on the server lock.
      const authorized = await authorize(await requireMember(tx, server.id, actorId), tx);
      return write(tx, server, authorized);
    });
  }

  invite(serverId: string, actorId: string): Promise<{ inviteCode: string }> {
    return this.readAsMember(serverId, actorId, async (tx, actor) => {
      requireOwner(actor);
      return tx.findInvite(actor.server.id);
    });
  }

  async regenerate(serverId: string, actorId: string): Promise<{ inviteCode: string }> {
    for (let attempt = 0; attempt < MAX_INVITE_CODE_ATTEMPTS; attempt += 1) {
      try {
        const result = await this.writeAsMember(serverId, actorId, requireOwner, async (tx, server) => {
          const candidate = this.inviteCodeFactory();
          // Updating the same row to its current value does not raise a unique violation.
          return candidate === server.inviteCode ? null : tx.changeInvite(server.id, candidate);
        });
        if (result) return result;
      } catch (error) {
        if (!isInviteCodeUniqueConstraintError(error)) throw error;
      }
    }
    throw new AppError(409, "Không thể tạo mã mời mới. Vui lòng thử lại");
  }

  setApproval(serverId: string, actorId: string, requiresApproval: boolean): Promise<{ requiresApproval: boolean }> {
    return this.writeAsMember(serverId, actorId, requireOwner, (tx, server) => tx.changeApproval(server.id, requiresApproval));
  }

  async previewInvite(actorId: string, inviteCode: string): Promise<InvitePreview> {
    const preview = await this.repository.findInvitePreview(inviteCode, actorId);
    if (!preview) throw invalidInvite();
    return preview;
  }

  join(actorId: string, inviteCode: string): Promise<JoinServerResponse> {
    return this.repository.withTransaction(async (tx) => {
      const match = await tx.findServerByCode(inviteCode);
      if (!match) throw invalidInvite();
      if (!await tx.findUser(actorId)) throw new AppError(401, "Bạn chưa đăng nhập");
      const server = await tx.lockServer(match.id);
      if (!server || server.inviteCode !== inviteCode) throw invalidInvite();
      if (!await tx.findUser(actorId)) throw new AppError(401, "Bạn chưa đăng nhập");
      if (await tx.findBan(server.id, actorId)) throw new AppError(403, "Bạn không thể tham gia server này");
      if (await tx.findMember(server.id, actorId)) return { status: "ALREADY_MEMBER", serverId: server.id };

      let pending = await tx.findPending(server.id, actorId);
      if (!pending && !server.requiresApproval) {
        await tx.addMember(server.id, actorId);
        return { status: "JOINED", serverId: server.id };
      }
      if (!pending) {
        const rejected = await tx.findLatestRejection(server.id, actorId);
        if (rejected?.decidedAt && this.now() - rejected.decidedAt.getTime() < REAPPLICATION_COOLDOWN_MS) {
          throw new AppError(429, "Vui lòng đợi một phút trước khi gửi lại yêu cầu");
        }
        pending = await tx.createRequest(server.id, actorId);
      }
      return { status: "PENDING", requestId: pending.id, server: { name: server.name, imageUrl: server.imageUrl } };
    });
  }

  async ownRequest(requestId: string, actorId: string): Promise<JoinRequestResponse> {
    const request = await this.repository.findOwnRequest(requestId, actorId);
    if (!request) throw new AppError(404, "Không tìm thấy yêu cầu tham gia");
    const { id, name, imageUrl, memberships } = request.server;
    return {
      requestId, status: request.status, server: { name, imageUrl },
      ...(request.status === "APPROVED" && memberships.length ? { serverId: id } : {})
    };
  }

  members(serverId: string, actorId: string): Promise<MembersResponse> {
    return this.readAsMember(serverId, actorId, async (tx, { server, ...actor }) => ({
      viewer: { isOwner: actor.userId === server.ownerId, canReview: canReview(server.ownerId, actor) },
      members: (await tx.listMembers(server.id)).map((target) => ({
        id: target.id, ...target.user, role: target.role,
        isOwner: target.userId === server.ownerId, canModerate: canModerate(server.ownerId, actor, target)
      }))
    }));
  }

  pendingRequests(serverId: string, actorId: string): Promise<PendingRequestsResponse> {
    return this.readAsMember(serverId, actorId, async (tx, actor) => {
      requireReviewer(actor);
      const requests = await tx.listPending(actor.server.id);
      return { requests: requests.map(({ id, createdAt, user }) => ({ id, createdAt: createdAt.toISOString(), ...user })) };
    });
  }

  decideRequest(serverId: string, actorId: string, requestId: string, status: "APPROVED" | "REJECTED") {
    return this.writeAsMember(serverId, actorId, requireReviewer, async (tx, server) => {
      const request = await tx.findRequest(server.id, requestId);
      if (!request) throw new AppError(404, "Không tìm thấy yêu cầu tham gia");
      if (request.status !== "PENDING") throw new AppError(409, "Yêu cầu đã được xử lý");
      if (status === "APPROVED") {
        if (await tx.findBan(server.id, request.userId)) throw new AppError(409, "Người dùng không thể tham gia server");
        if (!await tx.findMember(server.id, request.userId)) await tx.addMember(server.id, request.userId);
      }
      await tx.decide(request.id, status, new Date(this.now()));
      return { status };
    });
  }

  private revokeAfterCommit(serverId: string, remove: () => Promise<string>) {
    const operation = async () => {
      const userId = await remove();
      this.realtime?.onRevoked?.(serverId.toLowerCase(), userId);
      return { ok: true };
    };
    return this.realtime ? this.realtime.runMutation(serverId, operation) : operation();
  }

  leave(serverId: string, actorId: string) {
    return this.revokeAfterCommit(serverId, () => this.writeAsMember(serverId, actorId,
      (actor) => {
        if (actor.userId === actor.server.ownerId) throw new AppError(403, "Chủ server không thể rời server");
        return actor.id;
      },
      async (tx, _server, memberId) => {
        await tx.removeMember(memberId);
        return actorId;
      }));
  }

  remove(serverId: string, actorId: string, memberId: string, ban: boolean) {
    return this.revokeAfterCommit(serverId, () => this.writeAsMember(serverId, actorId,
      async (actor, tx) => {
        const target = await tx.findTarget(actor.server.id, memberId);
        if (!target) throw new AppError(404, "Không tìm thấy thành viên");
        if (!canModerate(actor.server.ownerId, actor, target)) throw new AppError(403, "Bạn không có quyền xử lý thành viên này");
        return target;
      },
      async (tx, server, target) => {
        if (ban) await tx.createBan(server.id, target.userId);
        await tx.removeMember(target.id);
        return target.userId;
      }));
  }
}
