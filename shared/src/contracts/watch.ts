import { z } from "zod";
import { voiceChannelSchema, voiceSessionIdSchema } from "./voice.js";

export const WATCH_HEARTBEAT_MS = 3_000;
export const WATCH_DRIFT_MS = 1_500;
export const youtubeVideoIdSchema = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
export const watchTargetSchema = voiceChannelSchema.extend({ voiceSessionId: voiceSessionIdSchema });
export const watchJoinSchema = watchTargetSchema.extend({
  videoId: youtubeVideoIdSchema.optional(),
  resumePartyId: voiceSessionIdSchema.optional()
}).refine(({ videoId, resumePartyId }) => !videoId || !resumePartyId);
export const watchLeaveSchema = z.strictObject({ partyId: voiceSessionIdSchema, voiceSessionId: voiceSessionIdSchema });
const position = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const command = {
  partyId: voiceSessionIdSchema,
  commandId: voiceSessionIdSchema,
  expectedRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
};
export const watchCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({ ...command, action: z.literal("PLAY") }),
  z.strictObject({ ...command, action: z.literal("PAUSE") }),
  z.strictObject({ ...command, action: z.literal("SEEK"), positionMs: position }),
  z.strictObject({ ...command, action: z.literal("REPLACE_VIDEO"), videoId: youtubeVideoIdSchema }),
  z.strictObject({ ...command, action: z.literal("END_PARTY") })
]);

export type WatchTarget = z.infer<typeof watchTargetSchema>;
export type WatchJoin = z.infer<typeof watchJoinSchema>;
export type WatchLeave = z.infer<typeof watchLeaveSchema>;
export type WatchCommand = z.infer<typeof watchCommandSchema>;
export type WatchCommandTrace = {
  commandId: string;
  action: WatchCommand["action"];
  receivedServerMs: number;
  acceptedServerMs: number;
};
export type WatchSnapshot = {
  partyId: string;
  channelId: string;
  videoId: string;
  positionMs: number;
  isPlaying: boolean;
  anchorServerMs: number;
  revision: number;
  hostId: string | null;
  hostName: string | null;
  // Omitted by older servers during a rolling deployment. Never part of a command.
  playedBy?: { userId: string; username: string } | null;
  emptySince: number | null;
  serverNowMs: number;
  lastCommand: WatchCommandTrace | null;
};
export type WatchClock = { receivedServerMs: number; sentServerMs: number };
export type WatchAck<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string }; snapshot?: WatchSnapshot | null };
export interface WatchClientEvents {
  "watch:join": (input: WatchJoin, ack: (result: WatchAck<WatchSnapshot | null>) => void) => void;
  "watch:leave": (input: WatchLeave, ack: (result: WatchAck<null>) => void) => void;
  "watch:command": (input: WatchCommand, ack: (result: WatchAck<WatchSnapshot>) => void) => void;
  "watch:sync": (ack: (result: WatchAck<WatchSnapshot>) => void) => void;
  "watch:clock": (ack: (result: WatchAck<WatchClock>) => void) => void;
}
export interface WatchServerEvents {
  "watch:state": (snapshot: WatchSnapshot) => void;
  "watch:heartbeat": (snapshot: WatchSnapshot) => void;
  "watch:ended": (event: { partyId: string }) => void;
  "watch:accessRevoked": (reason: { partyId: string; code: string }) => void;
}

export function watchPositionAt(state: Pick<WatchSnapshot, "positionMs" | "isPlaying" | "anchorServerMs">, nowMs: number) {
  return Math.min(Number.MAX_SAFE_INTEGER, state.positionMs +
    (state.isPlaying ? Math.max(0, nowMs - state.anchorServerMs) : 0));
}
