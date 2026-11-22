import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { loadConfig } from "../core/config/env.js";

let prisma: PrismaClient | undefined;

export function getPrismaClient(): PrismaClient {
  if (!prisma) {
    const adapter = new PrismaPg({ connectionString: loadConfig().databaseUrl });
    prisma = new PrismaClient({ adapter });
  }
  return prisma;
}
