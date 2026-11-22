import { z } from "zod";

export const registerRequestSchema = z.object({
  username: z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9_]+$/),
  email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/),
  password: z.string().min(8).max(72)
});

export const loginRequestSchema = z.object({
  email: z.string().trim().min(1),
  password: z.string().min(1)
});

export const userSchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable()
});

export const authResponseSchema = z.object({
  message: z.string(),
  accessToken: z.string(),
  tokenType: z.literal("Bearer"),
  user: userSchema
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type UserDto = z.infer<typeof userSchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;
