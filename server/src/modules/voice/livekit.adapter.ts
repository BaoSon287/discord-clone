import {
  AccessToken, ParticipantInfo_State, RoomServiceClient, ServerError, TrackSource, WebhookReceiver,
  type ParticipantInfo
} from "livekit-server-sdk";
import { AppError } from "../../core/errors/app-error.js";

type TicketInput = { room: string; identity: string; name: string; ttl: number };
type Participant = { identity: string; active: boolean };

export interface VoiceProvider {
  readonly url: string;
  issue(input: TicketInput): Promise<string>;
  disconnect(room: string, identity: string): Promise<void>;
  participant(room: string, identity: string): Promise<Participant | undefined>;
  rooms(): Promise<string[]>;
  participants(room: string): Promise<Participant[]>;
  verifyWebhook(body: string, authorization: string): Promise<{ event: string; room?: string; identity?: string }>;
}

const isMissing = (error: unknown) => error instanceof ServerError && error.code === "not_found";
const participant = (info: ParticipantInfo): Participant => ({
  identity: info.identity, active: info.state === ParticipantInfo_State.ACTIVE
});

export class LiveKitAdapter implements VoiceProvider {
  private readonly client: RoomServiceClient;
  private readonly receiver: WebhookReceiver;

  constructor(readonly url: string, private readonly key: string, private readonly secret: string, private readonly cloud: boolean) {
    const httpUrl = new URL(url);
    httpUrl.protocol = httpUrl.protocol === "wss:" ? "https:" : "http:";
    this.client = new RoomServiceClient(httpUrl.toString(), key, secret, { requestTimeout: 3, failover: false });
    this.receiver = new WebhookReceiver(key, secret);
  }

  issue({ room, identity, name, ttl }: TicketInput) {
    const token = new AccessToken(this.key, this.secret, { identity, name, ttl });
    token.addGrant({
      room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false,
      canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA], canUpdateOwnMetadata: false
    });
    return token.toJwt();
  }

  async disconnect(room: string, identity: string) {
    // The cutoff affects only this identity. A replacement session signs with a different one.
    const cutoff = Math.floor(Date.now() / 1000) + 1;
    try {
      await this.client.removeParticipant(room, identity, this.cloud ? { revokeTokenTs: BigInt(cutoff) } : undefined);
    } catch (error) {
      if (this.cloud || !isMissing(error)) throw error;
    }
  }

  async participant(room: string, identity: string) {
    try {
      return participant(await this.client.getParticipant(room, identity));
    } catch (error) {
      if (!isMissing(error)) throw error;
      return undefined;
    }
  }

  async rooms() {
    return (await this.client.listRooms()).map(({ name }) => name);
  }

  async participants(room: string) {
    try {
      return (await this.client.listParticipants(room)).map(participant);
    } catch (error) {
      if (!isMissing(error)) throw error;
      return [];
    }
  }

  async verifyWebhook(body: string, authorization: string) {
    try {
      const event = await this.receiver.receive(body, authorization);
      return { event: event.event, room: event.room?.name, identity: event.participant?.identity };
    } catch {
      throw new AppError(401, "Chữ ký webhook không hợp lệ.", "INVALID_WEBHOOK");
    }
  }
}

export function configuredLiveKit(env = process.env) {
  const url = env.LIVEKIT_URL?.trim();
  const key = env.LIVEKIT_API_KEY?.trim();
  const secret = env.LIVEKIT_API_SECRET?.trim();
  if (!url && !key && !secret) return undefined;
  if (!url || !key || !secret) throw new Error("Set all three LiveKit configuration values");
  const invalidUrl = () => new Error("LIVEKIT_URL must be a WebSocket URL without credentials");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw invalidUrl();
  }
  if (!["ws:", "wss:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw invalidUrl();
  const cloud = parsed.hostname.endsWith(".livekit.cloud");
  if (cloud && parsed.protocol !== "wss:") throw new Error("LiveKit Cloud requires wss");
  return new LiveKitAdapter(url, key, secret, cloud);
}
