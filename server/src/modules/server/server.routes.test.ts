import type { ServerDetail, ServerSummary, ServerTemplate } from "@discord-clone/shared";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createAccessToken } from "../../core/security/jwt.js";
import type { AuthRepository } from "../auth/auth.repository.js";
import type {
  CreateChannelRecordInput,
  CreateServerRecordInput,
  MemberServerDetail,
  ServerRepository,
  ServerTransactionRepository
} from "./server.repository.js";

interface StoredServer {
  id: string;
  ownerId: string;
  name: string;
  templateKey: ServerTemplate;
  inviteCode: string;
  imageUrl: null;
  requiresApproval: false;
}

interface StoredMembership {
  serverId: string;
  userId: string;
  role: "ADMIN";
}

interface StoredCategory {
  id: string;
  serverId: string;
  name: string;
  position: number;
}

interface InMemoryState {
  servers: StoredServer[];
  memberships: StoredMembership[];
  categories: StoredCategory[];
  channels: Array<CreateChannelRecordInput & { id: string }>;
  sequence: number;
}

function uuid(sequence: number): string {
  return `00000000-0000-4000-8000-${sequence.toString().padStart(12, "0")}`;
}

class InMemoryServerRepository implements ServerRepository {
  private state: InMemoryState = {
    servers: [],
    memberships: [],
    categories: [],
    channels: [],
    sequence: 1
  };

  failChannelCreation = false;

  async withTransaction<T>(operation: (transaction: ServerTransactionRepository) => Promise<T>): Promise<T> {
    const draft = structuredClone(this.state);
    const nextId = () => uuid(draft.sequence++);
    const transaction: ServerTransactionRepository = {
      createServer: async (input: CreateServerRecordInput) => {
        if (draft.servers.some((server) => server.inviteCode === input.inviteCode)) {
          throw { code: "P2002", meta: { target: ["inviteCode"] } };
        }
        const server: StoredServer = {
          id: nextId(),
          ...input,
          imageUrl: null,
          requiresApproval: false
        };
        draft.servers.push(server);
        return { id: server.id };
      },
      createOwnerMembership: async (serverId, userId) => {
        draft.memberships.push({ serverId, userId, role: "ADMIN" });
      },
      createCategory: async (serverId, name, position) => {
        const category = { id: nextId(), serverId, name, position };
        draft.categories.push(category);
        return { id: category.id };
      },
      createChannels: async (inputs) => {
        if (this.failChannelCreation) throw new Error("forced channel failure");
        draft.channels.push(...inputs.map((input) => ({ ...input, id: nextId() })));
      },
      findCreatedDetail: async (serverId) => this.toDetail(draft, serverId)
    };

    const result = await operation(transaction);
    this.state = draft;
    return result;
  }

  async listForUser(userId: string): Promise<ServerSummary[]> {
    const memberships = new Set(
      this.state.memberships.filter((membership) => membership.userId === userId)
        .map((membership) => membership.serverId)
    );
    return this.state.servers.filter((server) => memberships.has(server.id)).map((server) => ({
      id: server.id,
      name: server.name,
      templateKey: server.templateKey,
      imageUrl: server.imageUrl,
      requiresApproval: server.requiresApproval
    }));
  }

  async findDetailForMember(serverId: string, userId: string): Promise<MemberServerDetail | null> {
    const membership = this.state.memberships.find(
      (membership) => membership.serverId === serverId && membership.userId === userId
    );
    const server = this.state.servers.find((item) => item.id === serverId);
    return membership && server ? { server: this.toDetail(this.state, serverId), ownerId: server.ownerId, role: membership.role } : null;
  }

  get memberships(): StoredMembership[] {
    return this.state.memberships;
  }

  get serverCount(): number {
    return this.state.servers.length;
  }

  private toDetail(state: InMemoryState, serverId: string): ServerDetail {
    const server = state.servers.find((item) => item.id === serverId);
    if (!server) throw new Error("missing in-memory server");
    return {
      id: server.id,
      name: server.name,
      templateKey: server.templateKey,
      imageUrl: server.imageUrl,
      requiresApproval: server.requiresApproval,
      categories: state.categories.filter((category) => category.serverId === serverId)
        .sort((left, right) => left.position - right.position)
        .map((category) => ({
          id: category.id,
          name: category.name,
          position: category.position,
          channels: state.channels.filter((channel) => channel.categoryId === category.id)
            .sort((left, right) => left.position - right.position)
            .map((channel) => ({
              id: channel.id,
              name: channel.name,
              type: channel.type,
              position: channel.position
            }))
        }))
    };
  }
}

const unusedAuthRepository: AuthRepository = {
  findByUsernameOrEmail: async () => null,
  findByEmail: async () => null,
  findById: async () => null,
  create: async () => { throw new Error("unused"); }
};

describe("server HTTP contract", () => {
  const repository = new InMemoryServerRepository();
  const app = createApp({ authRepository: unusedAuthRepository, serverRepository: repository });
  let ownerToken: string;
  let otherToken: string;
  let serverId: string;

  beforeAll(() => {
    process.env.JWT_SECRET = "test-secret-that-is-only-used-by-vitest";
    ownerToken = createAccessToken("user-1");
    otherToken = createAccessToken("user-2");
  });

  it("requires authentication for create, list, and detail", async () => {
    const create = await request(app).post("/api/servers").send({
      templateKey: "GAMING",
      name: "My Server"
    });
    const list = await request(app).get("/api/servers");
    const detail = await request(app).get("/api/servers/00000000-0000-4000-8000-000000000001");

    expect(create.status).toBe(401);
    expect(list.status).toBe(401);
    expect(detail.status).toBe(401);
  });

  it("strictly validates the create request", async () => {
    const response = await request(app)
      .post("/api/servers")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ templateKey: "GAMING", name: "Server", ownerId: "user-2" });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ message: "Dữ liệu tạo server không hợp lệ" });
  });

  it("creates the complete template and owner membership without exposing internal fields", async () => {
    const response = await request(app)
      .post("/api/servers")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ templateKey: "GAMING", name: "  Máy chủ tiếng Việt  " });

    expect(response.status).toBe(201);
    expect(response.body.server).toMatchObject({
      name: "Máy chủ tiếng Việt",
      templateKey: "GAMING",
      imageUrl: null,
      requiresApproval: false,
      categories: [
        {
          name: "Text Channels",
          position: 0,
          channels: [
            { name: "general", type: "TEXT", position: 0 },
            { name: "game-chat", type: "TEXT", position: 1 },
            { name: "clips", type: "TEXT", position: 2 }
          ]
        },
        {
          name: "Voice Channels",
          position: 1,
          channels: [
            { name: "General Voice", type: "VOICE", position: 0 },
            { name: "Team 1", type: "VOICE", position: 1 },
            { name: "Team 2", type: "VOICE", position: 2 }
          ]
        }
      ]
    });
    expect(response.body.server).not.toHaveProperty("inviteCode");
    expect(response.body.server).not.toHaveProperty("ownerId");
    expect(repository.memberships).toContainEqual(expect.objectContaining({
      userId: "user-1",
      role: "ADMIN"
    }));
    serverId = response.body.server.id as string;
  });

  it("scopes list and detail by membership without revealing private servers", async () => {
    const ownerList = await request(app)
      .get("/api/servers")
      .set("Authorization", `Bearer ${ownerToken}`);
    const otherList = await request(app)
      .get("/api/servers")
      .set("Authorization", `Bearer ${otherToken}`);
    const ownerDetail = await request(app)
      .get(`/api/servers/${serverId}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    const otherDetail = await request(app)
      .get(`/api/servers/${serverId}`)
      .set("Authorization", `Bearer ${otherToken}`);

    expect(ownerList.body.servers).toHaveLength(1);
    expect(ownerList.body.servers[0]).not.toHaveProperty("inviteCode");
    expect(otherList.body.servers).toEqual([]);
    expect(ownerDetail.status).toBe(200);
    expect(ownerDetail.body.viewer).toEqual({ canManageChannels: true });
    expect(ownerDetail.body.server.categories.map((category: { position: number }) => category.position))
      .toEqual([0, 1]);
    expect(otherDetail.status).toBe(404);
    expect(otherDetail.body).toEqual({ message: "Không tìm thấy server" });
  });

  it("rolls back the in-memory transaction contract when a later write fails", async () => {
    const serverCountBeforeFailure = repository.serverCount;
    repository.failChannelCreation = true;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await request(app)
      .post("/api/servers")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ templateKey: "CREATE_MY_OWN", name: "Rollback" });

    expect(response.status).toBe(500);
    expect(repository.serverCount).toBe(serverCountBeforeFailure);
    repository.failChannelCreation = false;
    consoleError.mockRestore();
  });
});
