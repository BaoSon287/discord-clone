import type { CreateCategoryRequest, CreateChannelRequest, MembershipRole, UpdateChannelLayoutRequest } from "@discord-clone/shared";
import type { RealtimeAccess } from "../messages/realtime-access.js";
import { AppError } from "../../core/errors/app-error.js";
import type { ChannelRepository, ChannelTransaction } from "./channel.repository.js";

type LayoutItem = { id: string; position: number };

export function canManageChannels(ownerId: string, userId: string, role: MembershipRole): boolean {
  return ownerId === userId || role === "ADMIN";
}

async function requireManager(tx: ChannelTransaction, serverId: string, userId: string): Promise<void> {
  const actor = await tx.findActor(serverId, userId);
  if (!actor) throw new AppError(404, "Không tìm thấy server");
  if (!canManageChannels(actor.server.ownerId, actor.userId, actor.role)) {
    throw new AppError(403, "Bạn không có quyền quản lý kênh");
  }
}

function requireItem<T extends LayoutItem>(items: T[], id: string, message: string): T {
  const item = items.find((value) => value.id === id);
  if (!item) throw new AppError(404, message);
  return item;
}

function moveItem<T extends LayoutItem>(items: T[], item: T, position?: number): T[] {
  if (position === undefined) return items;
  if (position < 0 || position >= items.length) throw new AppError(400, "Vị trí nằm ngoài danh sách");
  const ordered = items.filter(({ id }) => id !== item.id);
  ordered.splice(position, 0, item);
  return ordered;
}

async function compact(items: LayoutItem[], save: (id: string, position: number) => Promise<unknown>) {
  for (const [position, item] of items.entries()) {
    if (item.position !== position) await save(item.id, position);
  }
}

export class ChannelService {
  constructor(private readonly repository: ChannelRepository, private readonly realtime?: RealtimeAccess) {}

  private write<T>(serverId: string, userId: string, operation: (tx: ChannelTransaction, id: string) => Promise<T>): Promise<T> {
    return this.repository.withTransaction(async (tx) => {
      await requireManager(tx, serverId, userId);
      const server = await tx.lockServer(serverId);
      if (!server) throw new AppError(404, "Không tìm thấy server");
      await requireManager(tx, server.id, userId);
      return operation(tx, server.id);
    });
  }

  createCategory(serverId: string, userId: string, input: CreateCategoryRequest) {
    return this.write(serverId, userId, async (tx, id) => {
      const items = await tx.listCategories(id);
      await compact(items, (categoryId, position) => tx.updateCategory(id, categoryId, { position }));
      return tx.createCategory(id, input.name, items.length);
    });
  }

  updateCategory(serverId: string, userId: string, categoryId: string, input: UpdateChannelLayoutRequest) {
    return this.write(serverId, userId, async (tx, id) => {
      const items = await tx.listCategories(id);
      const category = requireItem(items, categoryId, "Không tìm thấy danh mục");
      const ordered = moveItem(items, category, input.position);
      await compact(ordered, (itemId, position) => tx.updateCategory(id, itemId, { position }));
      if (input.name !== undefined) return tx.updateCategory(id, categoryId, { name: input.name });
      return { ...category, position: ordered.indexOf(category) };
    });
  }

  deleteCategory(serverId: string, userId: string, categoryId: string) {
    return this.write(serverId, userId, async (tx, id) => {
      const items = await tx.listCategories(id);
      requireItem(items, categoryId, "Không tìm thấy danh mục");
      if (await tx.findAnyChannel(id, categoryId)) throw new AppError(409, "Hãy xóa các kênh trước khi xóa danh mục");
      await tx.deleteCategory(id, categoryId);
      await compact(items.filter((item) => item.id !== categoryId), (itemId, position) => tx.updateCategory(id, itemId, { position }));
    });
  }

  private writeInCategory<T>(serverId: string, userId: string, categoryId: string, operation: (
    tx: ChannelTransaction, id: string
  ) => Promise<T>): Promise<T> {
    return this.write(serverId, userId, async (tx, id) => {
      if (!await tx.findCategory(id, categoryId)) throw new AppError(404, "Không tìm thấy danh mục");
      return operation(tx, id);
    });
  }

  createChannel(serverId: string, userId: string, categoryId: string, input: CreateChannelRequest) {
    return this.writeInCategory(serverId, userId, categoryId, async (tx, id) => {
      const items = await tx.listChannels(id, categoryId);
      await compact(items, (channelId, position) => tx.updateChannel(id, categoryId, channelId, { position }));
      return tx.createChannel(id, categoryId, input, items.length);
    });
  }

  updateChannel(serverId: string, userId: string, categoryId: string, channelId: string, input: UpdateChannelLayoutRequest) {
    return this.writeInCategory(serverId, userId, categoryId, async (tx, id) => {
      const items = await tx.listChannels(id, categoryId);
      const channel = requireItem(items, channelId, "Không tìm thấy kênh");
      const ordered = moveItem(items, channel, input.position);
      await compact(ordered, (itemId, position) => tx.updateChannel(id, categoryId, itemId, { position }));
      if (input.name !== undefined) return tx.updateChannel(id, categoryId, channelId, { name: input.name });
      return { ...channel, position: ordered.indexOf(channel) };
    });
  }

  deleteChannel(serverId: string, userId: string, categoryId: string, channelId: string) {
    const operation = async () => {
      await this.writeInCategory(serverId, userId, categoryId, async (tx, id) => {
        const items = await tx.listChannels(id, categoryId);
        requireItem(items, channelId, "Không tìm thấy kênh");
        if (await tx.findAnyMessage(channelId)) {
          throw new AppError(409, "Không thể xóa kênh đã có tin nhắn.", "CHANNEL_HAS_MESSAGES");
        }
        await tx.deleteChannel(id, categoryId, channelId);
        await compact(items.filter((item) => item.id !== channelId), (itemId, position) => tx.updateChannel(id, categoryId, itemId, { position }));
      });
      this.realtime?.onChannelDeleted?.({ serverId: serverId.toLowerCase(), channelId });
    };
    return this.realtime ? this.realtime.runMutation(serverId, operation) : operation();
  }
}
