import { voiceTicketSchema, type VoiceChannel } from "@discord-clone/shared";
import { apiRequest } from "../../services/apiClient";

export async function joinVoice(token: string, { serverId, channelId }: VoiceChannel, resumeSessionId?: string) {
  return voiceTicketSchema.parse(await apiRequest<unknown>(`/api/servers/${serverId}/channels/${channelId}/voice/session`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({ resumeSessionId })
  }));
}

export function leaveVoice(token: string, sessionId: string) {
  return apiRequest<{ ok: true }>(`/api/voice/sessions/${sessionId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
    keepalive: true
  });
}
