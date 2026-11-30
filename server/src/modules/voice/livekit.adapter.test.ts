import { createHash, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { AccessToken, TokenVerifier } from "livekit-server-sdk";
import { afterEach, expect, it, vi } from "vitest";
import { LiveKitAdapter, configuredLiveKit } from "./livekit.adapter.js";

const key = "fixture-key";
const secret = "fixture-secret-only-for-local-unit-tests";
const local = new LiveKitAdapter("ws://localhost:7880", key, secret, false);

afterEach(() => vi.unstubAllGlobals());

it("signs only room-scoped microphone and camera grants with explicit expiry", async () => {
  const input = { room: "fixture-room", identity: `voice-session:${randomUUID()}`, name: "test-user", ttl: 60 };
  const token = await local.issue(input);
  const verified = await new TokenVerifier(key, secret).verify(token);
  const claims = jwt.decode(token) as jwt.JwtPayload;
  expect(verified).toMatchObject({
    name: input.name,
    video: {
      room: input.room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false,
      canPublishSources: ["microphone", "camera"], canUpdateOwnMetadata: false
    }
  });
  expect(verified.video).not.toHaveProperty("roomAdmin");
  expect(verified.video).not.toHaveProperty("roomRecord");
  expect(claims.sub).toBe(input.identity);
  expect(claims).not.toHaveProperty("metadata");
  expect(claims).not.toHaveProperty("userId");
  expect(claims).not.toHaveProperty("sessionId");
  expect(claims.exp! - claims.nbf!).toBe(60);
});

it("verifies the exact raw webhook bytes and rejects altered and unsigned deliveries", async () => {
  const raw = '{ "event": "participant_joined", "room": {"name":"fixture-room"}, "participant":{"identity":"alice"} }';
  const signed = new AccessToken(key, secret, { ttl: 60 });
  signed.sha256 = createHash("sha256").update(raw).digest("base64");
  const token = await signed.toJwt();
  await expect(local.verifyWebhook(raw, token)).resolves.toEqual({ event: "participant_joined", room: "fixture-room", identity: "alice" });
  await expect(local.verifyWebhook(JSON.stringify(JSON.parse(raw)), token)).rejects.toMatchObject({ statusCode: 401 });
  await expect(local.verifyWebhook(raw, "")).rejects.toMatchObject({ statusCode: 401 });
});

it("sends the explicit revocation cutoff only for Cloud", async () => {
  const transport = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response("{}"));
  vi.stubGlobal("fetch", transport);
  const cloud = new LiveKitAdapter("wss://fixture.livekit.cloud", key, secret, true);
  await Promise.all([local.disconnect("fixture-room", "alice"), cloud.disconnect("fixture-room", "alice")]);
  const payloads = transport.mock.calls.map(([url, init]) => ({ url: String(url), json: JSON.parse(String(init?.body)) }));
  expect(payloads.find(({ url }) => url.includes("localhost"))?.json).toEqual({ room: "fixture-room", identity: "alice" });
  expect(payloads.find(({ url }) => url.includes("livekit.cloud"))?.json).toMatchObject({
    room: "fixture-room", identity: "alice", revokeTokenTs: expect.stringMatching(/^\d+$/)
  });
});

it("accepts fully disabled config and rejects partial or credential-bearing URLs", () => {
  expect(configuredLiveKit({})).toBeUndefined();
  expect(() => configuredLiveKit({ LIVEKIT_URL: "ws://localhost:7880" })).toThrow("all three");
  expect(() => configuredLiveKit({
    LIVEKIT_URL: "wss://user:pass@host.example.test", LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret
  })).toThrow("without credentials");
});
