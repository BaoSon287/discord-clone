import type { Prisma } from "../../generated/prisma/client.js";

export interface LockedServer {
  id: string;
  name: string;
  imageUrl: string | null;
  inviteCode: string;
  requiresApproval: boolean;
}

export async function lockServer(db: Prisma.TransactionClient, id: string): Promise<LockedServer | undefined> {
  const [server] = await db.$queryRaw<LockedServer[]>`
    SELECT id, name, "imageUrl", "inviteCode", "requiresApproval"
    FROM "Server" WHERE id = ${id}::uuid FOR UPDATE
  `;
  return server;
}

export function findServerActor(db: Prisma.TransactionClient, serverId: string, userId: string) {
  return db.serverMembership.findUnique({
    where: { serverId_userId: { serverId, userId }, server: { bans: { none: { userId } } } },
    select: { id: true, userId: true, role: true, server: { select: { id: true, ownerId: true } } }
  });
}
