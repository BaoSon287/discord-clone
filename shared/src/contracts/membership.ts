import { z } from "zod";

export const inviteCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{12}$/);
export const joinServerRequestSchema = z.strictObject({ inviteCode: inviteCodeSchema });
export const joinSettingsSchema = z.strictObject({ requiresApproval: z.boolean() });
export const membershipRoleSchema = z.enum(["ADMIN", "MODERATOR", "MEMBER"]);
export const joinRequestStatusSchema = z.enum(["PENDING", "APPROVED", "REJECTED"]);

const serverPreviewSchema = z.object({ name: z.string(), imageUrl: z.string().nullable() });
export const invitePreviewSchema = serverPreviewSchema.extend({ requiresApproval: z.boolean() });
export const joinServerResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("JOINED"), serverId: z.uuid() }),
  z.object({ status: z.literal("ALREADY_MEMBER"), serverId: z.uuid() }),
  z.object({ status: z.literal("PENDING"), requestId: z.uuid(), server: serverPreviewSchema })
]);
export const inviteResponseSchema = z.object({ inviteCode: inviteCodeSchema });
export const joinRequestResponseSchema = z.object({
  requestId: z.uuid(),
  status: joinRequestStatusSchema,
  server: serverPreviewSchema,
  serverId: z.uuid().optional()
});

const memberProfileSchema = z.object({ username: z.string(), avatarUrl: z.string().nullable() });
export const membersResponseSchema = z.object({
  members: z.array(memberProfileSchema.extend({
    id: z.uuid(), role: membershipRoleSchema, isOwner: z.boolean(), canModerate: z.boolean()
  })),
  viewer: z.object({ isOwner: z.boolean(), canReview: z.boolean() })
});
export const pendingRequestsResponseSchema = z.object({
  requests: z.array(memberProfileSchema.extend({ id: z.uuid(), createdAt: z.iso.datetime() }))
});

export type JoinServerResponse = z.infer<typeof joinServerResponseSchema>;
export type InvitePreview = z.infer<typeof invitePreviewSchema>;
export type JoinRequestResponse = z.infer<typeof joinRequestResponseSchema>;
export type MembersResponse = z.infer<typeof membersResponseSchema>;
export type PendingRequestsResponse = z.infer<typeof pendingRequestsResponseSchema>;
export type MembershipRole = z.infer<typeof membershipRoleSchema>;
