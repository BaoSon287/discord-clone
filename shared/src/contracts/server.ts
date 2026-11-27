import { z } from "zod";

export const serverTemplateSchema = z.enum([
  "GAMING",
  "FRIENDS",
  "STUDY_GROUP",
  "COMMUNITY",
  "CREATOR",
  "CREATE_MY_OWN"
]);

export const channelTypeSchema = z.enum(["TEXT", "VOICE"]);

export const createServerRequestSchema = z.strictObject({
  templateKey: serverTemplateSchema,
  name: z.string().trim().min(2).max(100)
});

export const serverSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  templateKey: serverTemplateSchema,
  imageUrl: z.string().nullable(),
  requiresApproval: z.boolean()
});

export const channelSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: channelTypeSchema,
  position: z.number().int().nonnegative()
});

export const categorySchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number().int().nonnegative(),
  channels: z.array(channelSchema)
});

export const serverDetailSchema = serverSummarySchema.extend({
  categories: z.array(categorySchema)
});

export type ServerTemplate = z.infer<typeof serverTemplateSchema>;
export type ChannelType = z.infer<typeof channelTypeSchema>;
export type CreateServerRequest = z.infer<typeof createServerRequestSchema>;
export type ServerSummary = z.infer<typeof serverSummarySchema>;
export type ChannelDto = z.infer<typeof channelSchema>;
export type CategoryDto = z.infer<typeof categorySchema>;
export type ServerDetail = z.infer<typeof serverDetailSchema>;
