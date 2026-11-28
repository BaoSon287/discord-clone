import { z } from "zod";

const uuid = z.uuid().transform((value) => value.toLowerCase());
export const messageSequenceSchema = z.string().regex(/^(0|[1-9]\d{0,18})$/)
  .refine((value) => /^\d{1,19}$/.test(value) && BigInt(value) <= 9223372036854775807n);
export const messageBodySchema = z.string().refine(
  (value) => value.trim().length > 0 && [...value].length <= 2000 && !value.includes("\u0000") && !/[\uD800-\uDFFF]/u.test(value),
  "Tin nhắn phải có nội dung và tối đa 2.000 ký tự."
);
export const messageChannelSchema = z.strictObject({ serverId: uuid, channelId: uuid });
export const sendMessageSchema = messageChannelSchema.extend({ clientMessageId: uuid, body: messageBodySchema });
export const messageHistoryQuerySchema = z.strictObject({
  limit: z.string().regex(/^[1-9][0-9]{0,2}$/).transform(Number).pipe(z.number().int().max(100)).optional(),
  before: messageSequenceSchema.optional(),
  after: messageSequenceSchema.optional(),
  through: messageSequenceSchema.optional()
}).refine(({ before, after }) => before === undefined || after === undefined);

export type MessageChannel = z.infer<typeof messageChannelSchema>;
export type SendMessage = z.infer<typeof sendMessageSchema>;
export type MessageHistoryQuery = z.infer<typeof messageHistoryQuerySchema>;
export type Message = {
  id: string;
  channelId: string;
  clientMessageId: string;
  author: { id: string; username: string; avatarUrl: string | null };
  body: string;
  sequence: string;
  createdAt: string;
};
export type MessagePage = { messages: Message[]; nextCursor: string | null; hasMore: boolean };
export type MessageAck<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
export interface ChatClientEvents {
  "channel:subscribe": (channel: MessageChannel, ack: (result: MessageAck<{ latestSequence: string }>) => void) => void;
  "channel:unsubscribe": (channel: MessageChannel, ack?: (result: MessageAck<null>) => void) => void;
  "message:send": (input: SendMessage, ack: (result: MessageAck<Message>) => void) => void;
}
export interface ChatServerEvents {
  "message:created": (message: Message) => void;
  "channel:accessRevoked": (channel: MessageChannel) => void;
}
