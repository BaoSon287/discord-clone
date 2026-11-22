import type { UserDto } from "@discord-clone/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { getPrismaClient } from "../../db/prisma.js";

export interface AuthUser extends UserDto {
  passwordHash: string;
  createdAt: Date;
}

export interface CreateUserInput {
  username: string;
  email: string;
  passwordHash: string;
}

export interface AuthRepository {
  findByUsernameOrEmail(username: string, email: string): Promise<AuthUser | null>;
  findByEmail(email: string): Promise<AuthUser | null>;
  findById(id: string): Promise<AuthUser | null>;
  create(input: CreateUserInput): Promise<AuthUser>;
}

const userSelect = {
  id: true,
  username: true,
  email: true,
  passwordHash: true,
  avatarUrl: true,
  createdAt: true
} as const;

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  findByUsernameOrEmail(username: string, email: string): Promise<AuthUser | null> {
    return this.prisma.user.findFirst({
      where: { OR: [{ username }, { email }] },
      select: userSelect
    });
  }

  findByEmail(email: string): Promise<AuthUser | null> {
    return this.prisma.user.findUnique({ where: { email }, select: userSelect });
  }

  findById(id: string): Promise<AuthUser | null> {
    return this.prisma.user.findUnique({ where: { id }, select: userSelect });
  }

  create(input: CreateUserInput): Promise<AuthUser> {
    return this.prisma.user.create({ data: input, select: userSelect });
  }
}
