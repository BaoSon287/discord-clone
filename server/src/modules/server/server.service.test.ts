import type { ServerDetail, ServerSummary } from "@discord-clone/shared";
import { describe, expect, it, vi } from "vitest";
import type {
  CreateChannelRecordInput,
  CreateServerRecordInput,
  MemberServerDetail,
  ServerRepository,
  ServerTransactionRepository
} from "./server.repository.js";
import { generateInviteCode } from "./invite-code.js";
import { ServerService } from "./server.service.js";

const createdDetail: ServerDetail = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "My Server",
  templateKey: "CREATE_MY_OWN",
  imageUrl: null,
  requiresApproval: false,
  categories: []
};

class RecordingTransaction implements ServerTransactionRepository {
  serverInput?: CreateServerRecordInput;
  membership?: { serverId: string; userId: string };
  categories: Array<{ id: string; serverId: string; name: string; position: number }> = [];
  channels: CreateChannelRecordInput[] = [];

  async createServer(input: CreateServerRecordInput) {
    this.serverInput = input;
    return { id: createdDetail.id };
  }

  async createOwnerMembership(serverId: string, userId: string) {
    this.membership = { serverId, userId };
  }

  async createCategory(serverId: string, name: string, position: number) {
    const category = {
      id: `00000000-0000-4000-8000-00000000000${position + 2}`,
      serverId,
      name,
      position
    };
    this.categories.push(category);
    return { id: category.id };
  }

  async createChannels(inputs: CreateChannelRecordInput[]) {
    this.channels = inputs;
  }

  async findCreatedDetail() {
    return createdDetail;
  }
}

class RecordingRepository implements ServerRepository {
  readonly transaction = new RecordingTransaction();
  transactionAttempts = 0;
  failures: unknown[] = [];

  async withTransaction<T>(operation: (transaction: ServerTransactionRepository) => Promise<T>): Promise<T> {
    this.transactionAttempts += 1;
    const failure = this.failures.shift();
    if (failure) throw failure;
    return operation(this.transaction);
  }

  async listForUser(): Promise<ServerSummary[]> {
    return [];
  }

  async findDetailForMember(): Promise<MemberServerDetail | null> {
    return null;
  }
}

describe("ServerService", () => {
  it("creates the owner membership and exact template categories/channels", async () => {
    const repository = new RecordingRepository();
    const service = new ServerService(repository, () => "abcdefghijkl");

    await service.create("user-1", { templateKey: "GAMING", name: "My Server" });

    expect(repository.transaction.serverInput).toEqual({
      name: "My Server",
      ownerId: "user-1",
      templateKey: "GAMING",
      inviteCode: "abcdefghijkl"
    });
    expect(repository.transaction.membership).toEqual({ serverId: createdDetail.id, userId: "user-1" });
    expect(repository.transaction.categories.map(({ name, position }) => ({ name, position }))).toEqual([
      { name: "Text Channels", position: 0 },
      { name: "Voice Channels", position: 1 }
    ]);
    expect(repository.transaction.channels.map(({ name, type, position, categoryId }) => ({
      name,
      type,
      position,
      categoryId
    }))).toEqual([
      { name: "general", type: "TEXT", position: 0, categoryId: repository.transaction.categories[0]?.id },
      { name: "game-chat", type: "TEXT", position: 1, categoryId: repository.transaction.categories[0]?.id },
      { name: "clips", type: "TEXT", position: 2, categoryId: repository.transaction.categories[0]?.id },
      { name: "General Voice", type: "VOICE", position: 0, categoryId: repository.transaction.categories[1]?.id },
      { name: "Team 1", type: "VOICE", position: 1, categoryId: repository.transaction.categories[1]?.id },
      { name: "Team 2", type: "VOICE", position: 2, categoryId: repository.transaction.categories[1]?.id }
    ]);
  });

  it("generates secure URL-safe invite codes with exactly 12 characters", () => {
    for (let index = 0; index < 20; index += 1) {
      expect(generateInviteCode()).toMatch(/^[A-Za-z0-9_-]{12}$/);
    }
  });

  it("retries only inviteCode P2002 collisions and stops after at most five attempts", async () => {
    const repository = new RecordingRepository();
    repository.failures.push(
      { code: "P2002", meta: { target: ["inviteCode"] } },
      { code: "P2002", meta: { constraint: { fields: ["inviteCode"] } } }
    );
    const factory = vi.fn()
      .mockReturnValueOnce("collision001")
      .mockReturnValueOnce("collision002")
      .mockReturnValue("unique-code1");
    const service = new ServerService(repository, factory);

    await service.create("user-1", { templateKey: "CREATE_MY_OWN", name: "My Server" });

    expect(repository.transactionAttempts).toBe(3);
    expect(factory).toHaveBeenCalledTimes(3);

    const exhausted = new RecordingRepository();
    exhausted.failures.push(...Array.from({ length: 5 }, () => ({
      code: "P2002",
      meta: { target: ["inviteCode"] }
    })));
    await expect(new ServerService(exhausted, () => "collision003").create(
      "user-1",
      { templateKey: "CREATE_MY_OWN", name: "My Server" }
    )).rejects.toMatchObject({ code: "P2002" });
    expect(exhausted.transactionAttempts).toBe(5);

    const differentConstraint = new RecordingRepository();
    differentConstraint.failures.push({ code: "P2002", meta: { target: ["name"] } });
    await expect(new ServerService(differentConstraint).create(
      "user-1",
      { templateKey: "CREATE_MY_OWN", name: "My Server" }
    )).rejects.toMatchObject({ code: "P2002" });
    expect(differentConstraint.transactionAttempts).toBe(1);
  });
});
