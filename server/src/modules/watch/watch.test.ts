import type { WatchClientEvents, WatchServerEvents, WatchSnapshot } from "@discord-clone/shared";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAccessToken } from "../../core/security/jwt.js";
import { createApp } from "../../app.js";
import { MessageRepository } from "../messages/message.repository.js";
import { attachMessageSocket } from "../messages/message.socket.js";
import { RealtimeAccess } from "../messages/realtime-access.js";
import { voiceRoomName } from "../voice/voice.service.js";
import { WatchAccess } from "./watch-access.js";
import { WatchService, type WatchPeer } from "./watch.service.js";
import { attachWatchSocket } from "./watch.socket.js";

const firstVideo = "M7lc1UVf-VE";
const secondVideo = "dQw4w9WgXcQ";
const channel = { serverId: randomUUID(), channelId: randomUUID() };

function fixture() {
  let now = 100_000;
  const ordering = new RealtimeAccess();
  const users = new Map<string, ReturnType<typeof participant>>();
  const member = vi.fn(async (_target, userId: string) => users.get(userId)?.membership ?? null);
  const provider = {
    participant: vi.fn(async (_room, identity: string) => [...users.values()]
      .filter((user) => user.session.participantIdentity === identity)
      .map((user) => ({ identity, active: user.active }))[0]),
    participants: vi.fn(async () => [...users.values()].map((user) => ({ identity: user.session.participantIdentity, active: user.active })))
  };
  const find = vi.fn(async (userId: string) => users.get(userId)?.session ?? null);
  const access = new WatchAccess({ find, membership: member }, provider, () => now);
  const watch = new WatchService(access, ordering, () => now);
  function participant(role: "ADMIN" | "MODERATOR" | "MEMBER") {
    const userId = randomUUID();
    const voiceSessionId = randomUUID();
    const target = { ...channel, voiceSessionId };
    const membership = { id: randomUUID(), role, username: role };
    const peer = (): WatchPeer => ({
      id: randomUUID(), userId, verify: () => {}, state: vi.fn(), heartbeat: vi.fn(), ended: vi.fn(), revoked: vi.fn()
    });
    return { userId, peer, target, membership, active: true, session: {
      id: voiceSessionId, userId, channelId: channel.channelId, channel: { serverId: channel.serverId },
      participantIdentity: "voice-session:" + randomUUID(), membershipId: membership.id, roomName: voiceRoomName(channel),
      lastSeenAt: new Date(now), connectedAt: new Date(now), authExpiresAt: new Date(now + 3_600_000), revokedAt: null, reconnectUntil: null
    } };
  }
  return {
    watch, ordering, provider, member, find,
    advance: (duration: number) => { now += duration; },
    add: (role: Parameters<typeof participant>[0] = "MEMBER") => {
      const user = participant(role);
      users.set(user.userId, user);
      return user;
    }
  };
}

const command = (state: WatchSnapshot) => ({ commandId: randomUUID(), expectedRevision: state.revision, partyId: state.partyId });
const present = (state: WatchSnapshot | null) => {
  if (!state) throw new Error("Expected a party");
  return state;
};

describe("Watch Party service with fake clock", () => {
  it("attributes only a new PLAY transition, independent of host, seeks, stale commands and retries", async () => {
    const { watch, add } = fixture();
    const a = add("ADMIN"), b = add(), late = add();
    const host = a.peer(), member = b.peer();
    const initial = present(await watch.join(host, { ...a.target, videoId: firstVideo }));
    expect(initial.playedBy).toBeNull();
    await watch.join(member, b.target);
    const play = { ...command(initial), action: "PLAY" as const };
    const playing = await watch.command(member, play);
    const byMember = { userId: b.userId, username: b.membership.username };
    expect(playing.playedBy).toEqual(byMember);
    expect(host.state).toHaveBeenCalledWith(expect.objectContaining({ playedBy: byMember }));
    const seek = await watch.command(host, { ...command(playing), action: "SEEK", positionMs: 25_000 });
    expect(seek.playedBy).toEqual(byMember);
    expect(await watch.command(host, { ...command(seek), action: "PLAY" }))
      .toMatchObject({ playedBy: byMember, revision: seek.revision });
    const viewer = late.peer();
    expect((await watch.join(viewer, late.target))?.playedBy).toEqual(byMember);
    await watch.pulse();
    expect(viewer.heartbeat).toHaveBeenCalledWith(expect.objectContaining({ playedBy: byMember }));
    const paused = await watch.command(member, { ...command(seek), action: "PAUSE" });
    expect(paused.playedBy).toBeNull();
    const resumed = await watch.command(host, { ...command(paused), action: "PLAY" });
    const byHost = { userId: a.userId, username: a.membership.username };
    expect(resumed.playedBy).toEqual(byHost);
    expect(await watch.command(member, play)).toEqual(resumed);
    await expect(watch.command(member, { ...command(paused), action: "PLAY" }))
      .rejects.toMatchObject({ code: "WATCH_STALE", snapshot: { playedBy: byHost } });
    const changed = await watch.command(host, { ...command(resumed), action: "REPLACE_VIDEO", videoId: secondVideo });
    expect(changed).toMatchObject({ isPlaying: false, playedBy: null });
    await watch.command(host, { ...command(changed), action: "PLAY" });
    watch.leave(host.id);
    expect((await watch.sync(member)).playedBy).toEqual(byHost);
    watch.leave(viewer.id);
    watch.leave(member.id);
    const back = present(await watch.join(member, b.target));
    expect(back).toMatchObject({ isPlaying: false, playedBy: null });
    const active = await watch.command(member, { ...command(back), action: "PLAY" });
    await watch.command(member, { ...command(active), action: "END_PARTY" });
    expect(member.ended).toHaveBeenCalled();
    expect((await watch.join(member, { ...b.target, videoId: firstVideo }))?.playedBy).toBeNull();
  });

  it("anchors playback, deduplicates retries and serializes conflicting updates", async () => {
    const { watch, add, advance } = fixture();
    const a = add(), b = add();
    const host = a.peer(), viewer = b.peer();
    const [created, joined] = await Promise.all([
      watch.join(host, { ...a.target, videoId: firstVideo }),
      watch.join(viewer, { ...b.target, videoId: secondVideo })
    ]);
    const initial = present(created);
    expect(joined?.partyId).toBe(initial.partyId);
    expect(initial.hostId).toBe(a.userId);
    const play = { ...command(initial), action: "PLAY" as const };
    const playing = await watch.command(viewer, play);
    advance(4_000);
    expect(await watch.command(viewer, play)).toMatchObject({ revision: playing.revision, positionMs: 0 });
    const updates = await Promise.allSettled([
      watch.command(host, { ...command(playing), action: "PAUSE" }),
      watch.command(viewer, { ...command(playing), action: "SEEK", positionMs: 12_000 }),
      watch.command(host, { ...command(playing), action: "PLAY" })
    ]);
    expect(updates.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(updates.filter((result) => result.status === "rejected")).toMatchObject([
      { reason: { code: "WATCH_STALE" } }, { reason: { code: "WATCH_STALE" } }
    ]);
    expect(await watch.sync(host)).toMatchObject({ revision: playing.revision + 1 });
    if (updates[0].status === "fulfilled") expect(updates[0].value).toMatchObject({ positionMs: 4_000, isPlaying: false });
  });

  it("elects the earliest moderator before admins, and ends a paused empty party after five minutes", async () => {
    const { watch, add, advance } = fixture();
    const host = add(), admin = add("ADMIN"), firstModerator = add("MODERATOR"), laterModerator = add("MODERATOR");
    const a = host.peer(), b = admin.peer(), c = firstModerator.peer(), d = laterModerator.peer();
    const initial = present(await watch.join(a, { ...host.target, videoId: firstVideo }));
    await watch.join(b, admin.target);
    await watch.join(c, firstModerator.target);
    await watch.join(d, laterModerator.target);
    const playing = await watch.command(b, { ...command(initial), action: "PLAY" });
    advance(1_000);
    watch.revokeUser(channel.serverId, host.userId);
    expect((await watch.sync(c)).hostId).toBe(firstModerator.userId);
    watch.leave(c.id);
    expect((await watch.sync(d)).hostId).toBe(laterModerator.userId);
    watch.leave(d.id);
    expect((await watch.sync(b)).hostId).toBe(admin.userId);
    watch.leave(b.id);
    advance(299_999);
    expect(await watch.read(admin.userId, admin.target, b.verify)).toMatchObject({ isPlaying: false, positionMs: 1_000 });
    advance(1);
    expect(await watch.read(admin.userId, admin.target, b.verify)).toBeNull();
    const replacement = present(await watch.join(b, { ...admin.target, videoId: secondVideo }));
    expect(replacement.partyId).not.toBe(initial.partyId);
    await expect(watch.command(b, { ...command(playing), action: "PAUSE" })).rejects.toMatchObject({ code: "WATCH_STALE" });
  });

  it("retains a reconnecting host for at most 30 seconds and rejects lost voice presence", async () => {
    const { watch, add, advance } = fixture();
    const a = add(), b = add(), host = a.peer(), viewer = b.peer();
    const initial = present(await watch.join(host, { ...a.target, videoId: firstVideo }));
    await watch.join(viewer, b.target);
    a.active = false;
    await expect(watch.command(host, { ...command(initial), action: "PLAY" })).rejects.toMatchObject({ code: "WATCH_VOICE_INACTIVE" });
    await expect(watch.read(a.userId, a.target, host.verify)).rejects.toMatchObject({ code: "WATCH_VOICE_INACTIVE" });
    await watch.pulse();
    expect(host.revoked).toHaveBeenCalledWith(expect.objectContaining({ code: "WATCH_VOICE_INACTIVE" }));
    expect(viewer.heartbeat).toHaveBeenCalledWith(expect.objectContaining({ partyId: initial.partyId, hostId: a.userId }));
    advance(29_999);
    expect((await watch.sync(viewer)).hostId).toBe(a.userId);
    advance(1);
    await watch.pulse();
    expect((await watch.sync(viewer)).hostId).toBe(b.userId);
    a.active = true;
    expect((await watch.join(a.peer(), a.target))?.hostId).toBe(b.userId);
  });

  it("fails closed on provider timeout/failure, stale session and lost membership", async () => {
    const { watch, add, provider, member } = fixture();
    const user = add(), peer = user.peer();
    const initial = present(await watch.join(peer, { ...user.target, videoId: firstVideo }));
    provider.participant.mockRejectedValueOnce(new Error("RoomService unavailable"));
    await expect(watch.command(peer, { ...command(initial), action: "PLAY" })).rejects.toMatchObject({ code: "WATCH_VOICE_UNAVAILABLE" });
    expect((await watch.sync(peer)).revision).toBe(initial.revision);
    await expect(watch.join(user.peer(), { ...user.target, voiceSessionId: randomUUID() })).rejects.toMatchObject({ code: "WATCH_UNAVAILABLE" });
    member.mockResolvedValueOnce(null);
    await expect(watch.sync(peer)).rejects.toMatchObject({ code: "WATCH_UNAVAILABLE" });
    vi.useFakeTimers();
    try {
      provider.participant.mockReturnValueOnce(new Promise(() => {}));
      const pending = expect(watch.sync(peer)).rejects.toMatchObject({ code: "WATCH_VOICE_UNAVAILABLE" });
      await vi.advanceTimersByTimeAsync(3_500);
      await pending;
    } finally { vi.useRealTimers(); }
  });

  it("rejects an ACTIVE observation that goes stale while waiting for a server mutation", async () => {
    const { watch, add, advance, ordering, provider } = fixture();
    const user = add();
    let release!: () => void;
    const holding = ordering.runMutation(channel.serverId, () => new Promise<void>((done) => { release = done; }));
    const pending = expect(watch.join(user.peer(), { ...user.target, videoId: firstVideo }))
      .rejects.toMatchObject({ code: "WATCH_VOICE_UNAVAILABLE" });
    await vi.waitFor(() => expect(provider.participant).toHaveBeenCalledOnce());
    advance(3_000);
    release();
    await holding;
    await pending;
  });

  it("allows only the host to replace video or end the party and discards previous parties on restart", async () => {
    const { watch, add, provider, member } = fixture();
    const a = add(), b = add(), host = a.peer(), viewer = b.peer();
    const first = present(await watch.join(host, { ...a.target, videoId: firstVideo }));
    await watch.join(viewer, b.target);
    await expect(watch.command(viewer, { ...command(first), action: "REPLACE_VIDEO", videoId: secondVideo }))
      .rejects.toMatchObject({ code: "WATCH_HOST_REQUIRED" });
    await expect(watch.command(viewer, { ...command(first), action: "END_PARTY" }))
      .rejects.toMatchObject({ code: "WATCH_HOST_REQUIRED" });
    const replaced = await watch.command(host, { ...command(first), action: "REPLACE_VIDEO", videoId: secondVideo });
    expect(replaced).toMatchObject({ videoId: secondVideo, isPlaying: false, positionMs: 0, revision: first.revision + 1 });
    await watch.command(host, { ...command(replaced), action: "END_PARTY" });
    expect(viewer.ended).toHaveBeenCalledExactlyOnceWith({ partyId: first.partyId });
    expect(await watch.read(a.userId, a.target, host.verify)).toBeNull();
    const fresh = present(await watch.join(host, { ...a.target, videoId: firstVideo }));
    watch.leave(host.id, false, { partyId: first.partyId, voiceSessionId: a.target.voiceSessionId });
    await expect(watch.join(viewer, { ...b.target, resumePartyId: first.partyId })).rejects.toMatchObject({ snapshot: null });
    await expect(watch.command(host, { ...command(first), action: "END_PARTY" })).rejects.toMatchObject({ code: "WATCH_STALE" });
    expect((await watch.sync(host)).partyId).toBe(fresh.partyId);

    const access = new WatchAccess({ find: async () => a.session, membership: member }, provider, () => 100_000);
    const restarted = new WatchService(access, new RealtimeAccess(), () => 100_000);
    await expect(restarted.join(host, { ...a.target, resumePartyId: fresh.partyId })).rejects.toMatchObject({ snapshot: null });
    expect(await restarted.read(a.userId, a.target, host.verify)).toBeNull();
  });

  it("does not let a stale RoomService result or Voice cleanup mutate the replacement watch session", async () => {
    const { watch, add, provider } = fixture();
    const a = add(), oldPeer = a.peer(), newPeer = a.peer();
    const first = present(await watch.join(oldPeer, { ...a.target, videoId: firstVideo }));
    const oldIdentity = a.session.participantIdentity;
    const oldSessionId = a.target.voiceSessionId;
    let release!: () => void;
    provider.participant.mockImplementationOnce(() => new Promise((resolve) => {
      release = () => resolve({ active: true, identity: oldIdentity });
    }));
    const stale = expect(watch.command(oldPeer, { ...command(first), action: "PLAY" }))
      .rejects.toMatchObject({ code: "WATCH_UNAVAILABLE" });
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    a.target.voiceSessionId = a.session.id = randomUUID();
    a.session.participantIdentity = "voice-session:" + randomUUID();
    const replacement = await watch.join(newPeer, a.target);
    watch.endVoice(a.userId, oldSessionId);
    release();
    await stale;
    expect(newPeer.revoked).not.toHaveBeenCalled();
    expect(await watch.sync(newPeer)).toMatchObject({ partyId: replacement?.partyId, isPlaying: false });
  });

  it("skips recipients whose LiveKit observation expired and resumes snapshots after recovery", async () => {
    const { watch, add, advance, provider } = fixture();
    const a = add(), b = add(), host = a.peer(), viewer = b.peer();
    const first = present(await watch.join(host, { ...a.target, videoId: firstVideo }));
    await watch.join(viewer, b.target);
    advance(6_001);
    provider.participants.mockRejectedValueOnce(new Error("RoomService unavailable"));
    await watch.pulse();
    const update = await watch.command(host, { ...command(first), action: "PLAY" });
    expect(viewer.state).not.toHaveBeenCalled();
    expect(viewer.heartbeat).not.toHaveBeenCalled();
    await watch.pulse();
    expect(viewer.heartbeat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ revision: update.revision, isPlaying: true }));
  });

  it("ignores an older INACTIVE heartbeat after PLAY, but applies a newer INACTIVE observation", async () => {
    const { watch, add, provider } = fixture();
    const user = add(), host = user.peer();
    const initial = present(await watch.join(host, { ...user.target, videoId: firstVideo }));
    const started = Promise.withResolvers<void>();
    const older = Promise.withResolvers<Awaited<ReturnType<typeof provider.participants>>>();
    provider.participants.mockImplementationOnce(() => { started.resolve(); return older.promise; });
    const sweep = watch.pulse();
    await started.promise;
    const playing = await watch.command(host, { ...command(initial), action: "PLAY" });
    older.resolve([]);
    await sweep;
    expect(host.revoked).not.toHaveBeenCalled();
    expect(await watch.sync(host)).toMatchObject({ revision: playing.revision, isPlaying: true, emptySince: null, hostId: user.userId });

    provider.participants.mockResolvedValueOnce([]);
    await watch.pulse();
    expect(host.revoked).toHaveBeenCalledExactlyOnceWith({ partyId: initial.partyId, code: "WATCH_VOICE_INACTIVE" });
    await expect(Promise.resolve().then(() => watch.sync(host))).rejects.toMatchObject({ code: "WATCH_UNAVAILABLE" });
    expect(await watch.read(user.userId, user.target, host.verify)).toMatchObject({ isPlaying: false, emptySince: expect.any(Number) });
  });

  it("ignores a timed-out sweep and a late result after switching VoiceSession generation", async () => {
    vi.useFakeTimers();
    try {
      const { watch, add, provider } = fixture();
      const user = add(), older = user.peer(), replacement = user.peer();
      const initial = present(await watch.join(older, { ...user.target, videoId: firstVideo }));
      const blocked = Promise.withResolvers<Awaited<ReturnType<typeof provider.participants>>>();
      provider.participants.mockReturnValueOnce(blocked.promise);
      const sweep = watch.pulse();
      const previousSessionId = user.target.voiceSessionId;
      user.target.voiceSessionId = user.session.id = randomUUID();
      user.session.participantIdentity = "voice-session:" + randomUUID();
      const joined = present(await watch.join(replacement, user.target));
      await watch.command(replacement, { ...command(joined), action: "PLAY" });
      await vi.advanceTimersByTimeAsync(3_500);
      await sweep;
      blocked.resolve([]);
      watch.endVoice(user.userId, previousSessionId);
      expect(replacement.revoked).not.toHaveBeenCalled();
      expect(await watch.sync(replacement)).toMatchObject({ partyId: initial.partyId, isPlaying: true });
    } finally { vi.useRealTimers(); }
  });

  it("bounds underlying DB work until both queries settle, even after callers time out", async () => {
    vi.useFakeTimers();
    try {
      const { watch, add, find, member, provider } = fixture();
      const user = add(), peer = user.peer();
      const db = Promise.withResolvers<typeof user.session>();
      find.mockReturnValue(db.promise);
      member.mockRejectedValueOnce(new Error("DB query failed early"));
      const read = () => watch.read(user.userId, user.target, peer.verify);
      const pending = Array.from({ length: 4 }, () => expect(read()).rejects.toMatchObject({ code: "WATCH_ACCESS_UNAVAILABLE" }));
      await expect(read()).rejects.toMatchObject({ code: "WATCH_BUSY" });
      await vi.advanceTimersByTimeAsync(3_500);
      await Promise.all(pending);
      await expect(read()).rejects.toMatchObject({ code: "WATCH_BUSY" });
      expect(find).toHaveBeenCalledTimes(4);
      expect(provider.participant).not.toHaveBeenCalled();
      db.resolve(user.session);
      await vi.advanceTimersByTimeAsync(0);
      await expect(read()).resolves.toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

type Client = Socket<WatchServerEvents, WatchClientEvents>;
const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
});
async function openWatchServer({ watch, ordering }: ReturnType<typeof fixture>) {
  vi.stubEnv("JWT_SECRET", "isolated-watch-test-signing-key");
  // createApp builds its unused Prisma dependencies lazily; Watch uses the injected voice repository.
  vi.stubEnv("DATABASE_URL", "postgresql://127.0.0.1:1/watch_in_memory");
  const app = createApp({ watch });
  const http = createServer(app);
  const messages = new MessageRepository();
  const transport = attachMessageSocket(http, messages, ordering, "http://localhost:5173");
  attachWatchSocket(transport, watch);
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => transport.close().then(() => undefined));
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  async function connect(userId: string) {
    const socket: Client = io(url, {
      auth: { token: createAccessToken(userId) }, reconnection: false, transports: ["websocket"], timeout: 1_000
    });
    cleanup.push(() => { socket.disconnect(); });
    await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("connect_error", reject); });
    return socket.timeout(2_000);
  }
  return { app, connect, transport };
}

it("uses real Socket.IO acknowledgements, REST authorization, reconnect snapshots and revocation", async () => {
  const fixtures = fixture();
  const { watch, add } = fixtures;
  const { app, connect } = await openWatchServer(fixtures);
  const host = add(), follower = add();
  const a = await connect(host.userId);
  const initial = await a.emitWithAck("watch:join", { ...host.target, videoId: firstVideo });
  if (!initial.ok || !initial.data) throw new Error("Watch Party was not created");
  const b = await connect(follower.userId);
  expect(await b.emitWithAck("watch:join", follower.target)).toMatchObject({ ok: true, data: { partyId: initial.data.partyId } });
  const playedBy = { userId: host.userId, username: host.membership.username };
  const forged = { ...command(initial.data), action: "PLAY" as const, playedBy };
  expect(await b.emitWithAck("watch:command", forged)).toMatchObject({ ok: false, error: { code: "INVALID_PAYLOAD" } });
  const state = new Promise<WatchSnapshot>((resolve) => b.once("watch:state", resolve));
  const ack = await a.emitWithAck("watch:command", { ...command(initial.data), action: "PLAY" });
  expect(ack).toMatchObject({ ok: true, data: { isPlaying: true, playedBy } });
  expect(await state).toMatchObject({ revision: initial.data.revision + 1, isPlaying: true, playedBy });
  b.disconnect();
  const reconnected = await connect(follower.userId);
  expect(await reconnected.emitWithAck("watch:join", follower.target)).toMatchObject({ ok: true, data: { isPlaying: true, playedBy } });

  const path = `/api/servers/${channel.serverId}/channels/${channel.channelId}/watch-party?voiceSessionId=${follower.target.voiceSessionId}`;
  const response = await request(app).get(path).set("Authorization", "Bearer " + createAccessToken(follower.userId));
  expect(response.status).toBe(200);
  expect(response.headers["cache-control"]).toContain("no-store");
  expect(response.body.snapshot.partyId).toBe(initial.data.partyId);
  expect(response.body.snapshot.playedBy).toEqual(playedBy);
  expect((await request(app).get(path).set("Authorization", "Bearer " + createAccessToken(randomUUID()))).status).toBe(404);
  const revoked = new Promise((resolve) => reconnected.once("watch:accessRevoked", resolve));
  watch.revokeUser(channel.serverId, follower.userId);
  await expect(revoked).resolves.toMatchObject({ code: "WATCH_UNAVAILABLE" });
  expect(await reconnected.emitWithAck("watch:sync")).toMatchObject({ ok: false, error: { code: "WATCH_UNAVAILABLE" } });
});

it("cancels a blocked resume on matching Leave and ignores an old Party ID during new creation", async () => {
  const fixtures = fixture();
  const { add, provider } = fixtures;
  const { connect, transport } = await openWatchServer(fixtures);
  const host = add(), follower = add("MODERATOR");
  const first = await connect(host.userId), viewer = await connect(follower.userId);
  const created = await first.emitWithAck("watch:join", { ...host.target, videoId: firstVideo });
  if (!created.ok || !created.data) throw new Error("Expected a party");
  const state = created.data;
  await viewer.emitWithAck("watch:join", follower.target);
  const oldServerSocket = transport.sockets.sockets.get(first.id!)!;
  const disconnected = new Promise<void>((resolve) => oldServerSocket.once("disconnect", () => resolve()));
  first.disconnect();
  await disconnected;

  const next = await connect(host.userId);
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<Awaited<ReturnType<typeof provider.participant>>>();
  provider.participant.mockImplementationOnce(() => { started.resolve(); return gate.promise; });
  const resume = next.emitWithAck("watch:join", { ...host.target, resumePartyId: state.partyId });
  await started.promise;
  const leave = { partyId: state.partyId, voiceSessionId: host.target.voiceSessionId };
  expect(await next.emitWithAck("watch:leave", leave)).toMatchObject({ ok: true });
  gate.resolve({ identity: host.session.participantIdentity, active: true });
  expect(await resume).toMatchObject({ ok: false, error: { code: "WATCH_UNAVAILABLE" } });
  expect(await next.emitWithAck("watch:sync")).toMatchObject({ ok: false, error: { code: "WATCH_UNAVAILABLE" } });
  const afterLeave = await viewer.emitWithAck("watch:sync");
  if (!afterLeave.ok) throw new Error("Expected the viewer to remain subscribed");
  expect(afterLeave.data.hostId).toBe(follower.userId);
  await viewer.emitWithAck("watch:command", { ...command(afterLeave.data), action: "END_PARTY" });

  const creating = Promise.withResolvers<void>();
  const createGate = Promise.withResolvers<Awaited<ReturnType<typeof provider.participant>>>();
  provider.participant.mockImplementationOnce(() => { creating.resolve(); return createGate.promise; });
  const create = next.emitWithAck("watch:join", { ...host.target, videoId: secondVideo });
  await creating.promise;
  expect(await next.emitWithAck("watch:leave", leave)).toMatchObject({ ok: true });
  createGate.resolve({ identity: host.session.participantIdentity, active: true });
  const newParty = await create;
  expect(newParty).toMatchObject({ ok: true, data: { videoId: secondVideo } });
  if (!newParty.ok || !newParty.data) throw new Error("Expected a new party");
  expect(newParty.data.partyId).not.toBe(state.partyId);
  expect(await next.emitWithAck("watch:leave", {
    partyId: newParty.data.partyId, voiceSessionId: randomUUID()
  })).toMatchObject({ ok: true });
  expect(await next.emitWithAck("watch:sync")).toMatchObject({ ok: true, data: { partyId: newParty.data.partyId } });
});

it("shares pre-queue RoomService capacity across Socket.IO and REST without delaying revocation", async () => {
  const fixtures = fixture();
  const { add, provider, watch, ordering } = fixtures;
  const { app, connect } = await openWatchServer(fixtures);
  const user = add(), socket = await connect(user.userId);
  expect(await socket.emitWithAck("watch:join", { ...user.target, videoId: firstVideo })).toMatchObject({ ok: true });
  const path = `/api/servers/${channel.serverId}/channels/${channel.channelId}/watch-party?voiceSessionId=${user.target.voiceSessionId}`;
  const token = "Bearer " + createAccessToken(user.userId);
  const roomService = Promise.withResolvers<Awaited<ReturnType<typeof provider.participant>>>();
  provider.participant.mockClear().mockReturnValue(roomService.promise);
  const syncing = socket.emitWithAck("watch:sync");
  await vi.waitFor(() => expect(provider.participant).toHaveBeenCalledOnce());
  // Start each HTTP request after the previous one reaches the provider, isolating the provider cap from the DB cap.
  const requests: PromiseLike<unknown>[] = [];
  for (let count = 2; count <= 8; count += 1) {
    requests.push(request(app).get(path).set("Authorization", token).then((response) => response));
    await vi.waitFor(() => expect(provider.participant).toHaveBeenCalledTimes(count));
  }
  const busy = await request(app).get(path).set("Authorization", token).expect(503);
  expect(busy.body).toMatchObject({ code: "WATCH_BUSY" });
  const other = await connect(user.userId);
  expect(await other.emitWithAck("watch:join", user.target)).toMatchObject({ ok: false, error: { code: "WATCH_BUSY" } });
  const revoked = new Promise((resolve) => socket.once("watch:accessRevoked", resolve));
  await ordering.runMutation(channel.serverId, async () => watch.revokeUser(channel.serverId, user.userId));
  await expect(revoked).resolves.toMatchObject({ code: "WATCH_UNAVAILABLE" });
  roomService.resolve({ identity: user.session.participantIdentity, active: true });
  expect(await syncing).toMatchObject({ ok: false, error: { code: "WATCH_UNAVAILABLE" } });
  await Promise.all(requests);
  expect(await other.emitWithAck("watch:join", user.target)).toMatchObject({ ok: true });
});
