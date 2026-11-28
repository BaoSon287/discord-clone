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

const channelNameSchema = z.string().trim()
  .min(1, "Tên không được để trống.")
  .refine((name) => [...name].length <= 100, "Tên không được vượt quá 100 ký tự.")
  .refine((name) => !name.includes("\u0000"), "Tên chứa ký tự không hợp lệ.");
const positionSchema = z.number().int().nonnegative();

export const createCategoryRequestSchema = z.strictObject({ name: channelNameSchema });
export const createChannelRequestSchema = createCategoryRequestSchema.extend({ type: channelTypeSchema });
export const updateChannelLayoutRequestSchema = z.strictObject({
  name: channelNameSchema.optional(),
  position: positionSchema.optional()
}).refine(({ name, position }) => name !== undefined || position !== undefined);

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
  position: positionSchema
});

export const categorySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  position: positionSchema
});

export const categorySchema = categorySummarySchema.extend({
  channels: z.array(channelSchema)
});

export const serverDetailSchema = serverSummarySchema.extend({
  categories: z.array(categorySchema)
});

export const serverDetailResponseSchema = z.object({
  server: serverDetailSchema,
  viewer: z.object({ canManageChannels: z.boolean() }).optional()
});

export type ServerTemplate = z.infer<typeof serverTemplateSchema>;
export type ChannelType = z.infer<typeof channelTypeSchema>;
export type CreateServerRequest = z.infer<typeof createServerRequestSchema>;
export type ServerSummary = z.infer<typeof serverSummarySchema>;
export type ChannelDto = z.infer<typeof channelSchema>;
export type CategorySummary = z.infer<typeof categorySummarySchema>;
export type CategoryDto = z.infer<typeof categorySchema>;
export type ServerDetail = z.infer<typeof serverDetailSchema>;
export type ServerDetailResponse = z.infer<typeof serverDetailResponseSchema>;
export type CreateCategoryRequest = z.infer<typeof createCategoryRequestSchema>;
export type CreateChannelRequest = z.infer<typeof createChannelRequestSchema>;
export type UpdateChannelLayoutRequest = z.infer<typeof updateChannelLayoutRequestSchema>;
