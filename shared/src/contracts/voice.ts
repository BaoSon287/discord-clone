import { z } from "zod";
export const voiceSessionIdSchema = z.uuid().transform((value) => value.toLowerCase());
export const voiceChannelSchema = z.strictObject({ serverId: voiceSessionIdSchema, channelId: voiceSessionIdSchema });
export const voiceJoinSchema = z.strictObject({ resumeSessionId: voiceSessionIdSchema.optional() });
export const voiceTicketSchema = z.object({
  sessionId: voiceSessionIdSchema,
  url: z.url({ protocol: /^wss?$/ }),
  token: z.string().min(1),
  expiresAt: z.iso.datetime()
});

export type VoiceChannel = z.infer<typeof voiceChannelSchema>;
export type VoiceTicket = z.infer<typeof voiceTicketSchema>;
