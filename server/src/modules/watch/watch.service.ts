import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import {
  WATCH_HEARTBEAT_MS, watchPositionAt, type WatchCommand, type WatchJoin, type WatchLeave, type WatchServerEvents, type WatchSnapshot,
  type WatchTarget
} from "@discord-clone/shared";
import { AppError } from "../../core/errors/app-error.js";
import type { RealtimeAccess } from "../messages/realtime-access.js";
import { watchUnavailable, type WatchAccess } from "./watch-access.js";

export const watchNow = () => Math.floor(performance.timeOrigin + performance.now());
const hostGrace = 30_000;
const emptyLifetime = 5 * 60_000;
const commandHistory = 256;
const presenceFreshness = 2 * WATCH_HEARTBEAT_MS;
type Actor = Awaited<ReturnType<WatchAccess["current"]>>;
type Presence = { version: number; at: number };
type Peer = {
  id: string;
  userId: string;
  verify: () => void;
  state: WatchServerEvents["watch:state"];
  heartbeat: WatchServerEvents["watch:heartbeat"];
  ended: WatchServerEvents["watch:ended"];
  revoked: WatchServerEvents["watch:accessRevoked"];
};
type Participant = {
  target: WatchTarget;
  actor: Actor;
  order: number;
  presence: Presence;
  peer?: Peer;
  until?: number;
};
type Party = {
  serverId: string;
  state: Omit<WatchSnapshot, "serverNowMs" | "hostName">;
  people: Map<string, Participant>;
  commands: Map<string, string>;
  order: number;
  deadline?: { at: number; timer: ReturnType<typeof setTimeout> };
};
type Binding = { party: Party; participant: Participant };

export class WatchConflict extends AppError {
  constructor(readonly snapshot: WatchSnapshot | null) {
    super(409, "Phiên xem chung đã thay đổi. Đã tải trạng thái mới nhất.", "WATCH_STALE");
  }
}

export class WatchService {
  private readonly parties = new Map<string, Party>();
  private readonly bindings = new Map<string, Binding>();
  private readonly polling = new Set<Party>();
  private presenceVersion = 0;
  private sweepOffset = 0;

  constructor(
    private readonly access: Pick<WatchAccess, "current" | "active" | "activeIdentities">,
    private readonly ordering: Pick<RealtimeAccess, "runWatch">,
    private readonly now = watchNow
  ) {}

  time() { return this.now(); }

  private snapshot(party: Party): WatchSnapshot {
    const hostId = party.state.hostId;
    return { ...party.state, hostName: hostId ? party.people.get(hostId)?.actor.username ?? null : null, serverNowMs: this.now() };
  }

  private publish(party: Party, heartbeat = false) {
    const snapshot = this.snapshot(party);
    for (const { peer, presence } of party.people.values()) {
      if (!peer || snapshot.serverNowMs - presence.at > presenceFreshness) continue;
      try { peer.verify(); } catch { continue; }
      if (heartbeat) peer.heartbeat(snapshot);
      else peer.state(snapshot);
    }
  }

  private reconcile(party: Party) {
    const now = this.now();
    for (const [id, participant] of party.people) {
      if (!participant.peer && participant.until !== undefined && participant.until <= now) party.people.delete(id);
    }

    const active = [...party.people.entries()].filter(([, participant]) => participant.peer);
    const host = party.state.hostId && party.people.get(party.state.hostId);
    let nextHost = party.state.hostId;
    if (!host) {
      active.sort(([, a], [, b]) => Number(b.actor.role === "MODERATOR") -
        Number(a.actor.role === "MODERATOR") || a.order - b.order);
      nextHost = active.find(([, participant]) => now - participant.presence.at <= presenceFreshness)?.[0] ?? null;
    }

    const empty = active.length === 0;
    const becameEmpty = empty && party.state.emptySince === null;
    const emptySince = empty ? party.state.emptySince ?? now : null;
    if (emptySince !== null && now - emptySince >= emptyLifetime) {
      this.closeParty(party, true);
      return;
    }
    if (becameEmpty) {
      party.state.positionMs = watchPositionAt(party.state, now);
      party.state.anchorServerMs = now;
      party.state.isPlaying = false;
      party.state.playedBy = null;
    }
    if (nextHost !== party.state.hostId || emptySince !== party.state.emptySince) {
      party.state.hostId = nextHost;
      party.state.emptySince = emptySince;
      party.state.revision += 1;
      this.publish(party);
    }
    const next = Math.min(emptySince === null ? Infinity : emptySince + emptyLifetime,
      ...[...party.people.values()].map(({ until }) => until ?? Infinity));
    if (party.deadline?.at === next) return;
    clearTimeout(party.deadline?.timer);
    party.deadline = undefined;
    if (Number.isFinite(next)) {
      const timer = setTimeout(() => {
        party.deadline = undefined;
        if (this.parties.get(party.state.channelId) === party) this.reconcile(party);
      }, Math.max(1, next - now));
      timer.unref();
      party.deadline = { at: next, timer };
    }
  }

  private find(target: WatchTarget) {
    const party = this.parties.get(target.channelId);
    if (party?.serverId !== target.serverId) return undefined;
    this.reconcile(party);
    return this.parties.get(target.channelId);
  }

  private async authorized<T>(
    userId: string, target: WatchTarget, verify: () => void, apply: (actor: Actor, presence: Presence) => T
  ) {
    verify();
    let version = 0;
    const identity = await this.access.active(userId, target, () => {
      verify();
      version = ++this.presenceVersion;
    });
    const presence = { version, at: this.now() };
    verify();
    // Provider I/O is finished before entering the ordering queue shared with kick/ban/delete.
    return this.ordering.runWatch(target.serverId, async () => {
      verify();
      const actor = await this.access.current(userId, target);
      verify();
      if (actor.identity !== identity) throw watchUnavailable();
      if (this.now() - presence.at >= WATCH_HEARTBEAT_MS) {
        throw new AppError(503, "Trạng thái thoại đã cũ. Hãy thử lại.", "WATCH_VOICE_UNAVAILABLE");
      }
      return apply(actor, presence);
    });
  }

  read(userId: string, target: WatchTarget, verify: () => void) {
    return this.authorized(userId, target, verify, () => {
      const party = this.find(target);
      return party ? this.snapshot(party) : null;
    });
  }

  join(peer: Peer, input: WatchJoin, verify = peer.verify) {
    const { serverId, channelId, voiceSessionId } = input;
    const target = { serverId, channelId, voiceSessionId };
    return this.authorized(peer.userId, target, verify, (actor, presence) => {
      let party = this.find(target);
      if (input.resumePartyId && party?.state.partyId !== input.resumePartyId) throw new WatchConflict(null);
      if (!party && !input.videoId) return null;
      const current = this.bindings.get(peer.id);
      if (current && current.party !== party) this.leave(peer.id);
      if (!party && input.videoId) {
        party = {
          serverId, people: new Map(), commands: new Map(), order: 0,
          state: {
            partyId: randomUUID(), channelId, videoId: input.videoId, positionMs: 0, isPlaying: false,
            anchorServerMs: this.now(), revision: 0, hostId: peer.userId, playedBy: null, emptySince: null, lastCommand: null
          }
        };
        this.parties.set(channelId, party);
      }
      if (!party) return null;
      const previous = party.people.get(peer.userId);
      const sameSession = previous?.target.voiceSessionId === voiceSessionId;
      if (sameSession && previous.presence.version > presence.version) {
        throw new AppError(503, "Trạng thái thoại đã thay đổi. Hãy thử lại.", "WATCH_VOICE_UNAVAILABLE");
      }
      if (previous?.peer && previous.peer.id !== peer.id) {
        this.bindings.delete(previous.peer.id);
        previous.peer.revoked({ partyId: party.state.partyId, code: "WATCH_SESSION_REPLACED" });
      }
      const participant: Participant = {
        actor, target, peer, presence, order: sameSession ? previous.order : ++party.order
      };
      party.people.set(peer.userId, participant);
      this.bindings.set(peer.id, { party, participant });
      this.reconcile(party);
      return this.snapshot(party);
    });
  }

  private binding(peer: Peer) {
    const binding = this.bindings.get(peer.id);
    if (!binding) throw watchUnavailable();
    return binding;
  }

  sync(peer: Peer) {
    const { party, participant } = this.binding(peer);
    return this.authorized(peer.userId, participant.target, peer.verify, (_actor, presence) => {
      if (this.binding(peer).participant !== participant) throw watchUnavailable();
      if (presence.version > participant.presence.version) participant.presence = presence;
      return this.snapshot(party);
    });
  }

  command(peer: Peer, input: WatchCommand, receivedServerMs = this.now()) {
    const { party, participant } = this.binding(peer);
    return this.authorized(peer.userId, participant.target, peer.verify, (actor, presence) => {
      if (this.binding(peer).participant !== participant) throw watchUnavailable();
      if (presence.version > participant.presence.version) participant.presence = presence;
      if (input.partyId !== party.state.partyId) throw new WatchConflict(this.snapshot(party));
      const key = `${peer.userId}:${input.commandId}`;
      const payload = JSON.stringify(input);
      const previous = party.commands.get(key);
      if (previous === payload) return this.snapshot(party);
      if (previous !== undefined || input.expectedRevision !== party.state.revision) throw new WatchConflict(this.snapshot(party));
      if ((input.action === "REPLACE_VIDEO" || input.action === "END_PARTY") && peer.userId !== party.state.hostId) {
        throw new AppError(403, "Chỉ người chủ trì có thể thực hiện thao tác này.", "WATCH_HOST_REQUIRED");
      }
      if (input.action === "END_PARTY") {
        const final = this.snapshot(party);
        this.closeParty(party, true);
        return final;
      }
      const now = this.now();
      const state = party.state;
      const replacement = input.action === "REPLACE_VIDEO" && input.videoId !== state.videoId;
      const playing = input.action === "PLAY" || (input.action !== "PAUSE" && !replacement && state.isPlaying);
      const position = input.action === "SEEK" ? input.positionMs : replacement ? 0 : watchPositionAt(state, now);
      const changed = replacement || playing !== state.isPlaying || (input.action === "SEEK" && position !== watchPositionAt(state, now));
      if (changed) {
        if (replacement && input.action === "REPLACE_VIDEO") state.videoId = input.videoId;
        state.positionMs = position;
        state.isPlaying = playing;
        if (input.action === "PLAY") state.playedBy = { userId: peer.userId, username: actor.username };
        else if (input.action === "PAUSE" || replacement) state.playedBy = null;
        state.anchorServerMs = now;
        state.revision += 1;
        state.lastCommand = { commandId: input.commandId, action: input.action, receivedServerMs, acceptedServerMs: now };
      }
      party.commands.set(key, payload);
      if (party.commands.size > commandHistory) {
        const oldest = party.commands.keys().next().value;
        if (oldest) party.commands.delete(oldest);
      }
      if (changed) this.publish(party);
      return this.snapshot(party);
    });
  }

  private detach(party: Party, userId: string, participant: Participant, temporary: boolean, reason?: string, reconcile = true) {
    if (party.people.get(userId) !== participant) return;
    const peer = participant.peer;
    if (peer) this.bindings.delete(peer.id);
    if (temporary) {
      participant.peer = undefined;
      participant.until ??= this.now() + hostGrace;
    } else {
      party.people.delete(userId);
    }
    if (reason) peer?.revoked({ partyId: party.state.partyId, code: reason });
    if (reconcile) this.reconcile(party);
  }

  leave(peerId: string, temporary = false, scope?: WatchLeave) {
    const binding = this.bindings.get(peerId);
    if (!binding?.participant.peer || (scope && (binding.party.state.partyId !== scope.partyId ||
      binding.participant.target.voiceSessionId !== scope.voiceSessionId))) return;
    this.detach(binding.party, binding.participant.peer.userId, binding.participant, temporary);
  }

  cancelResume(peer: Peer, target: WatchTarget, partyId: string) {
    const party = this.parties.get(target.channelId);
    const participant = party?.people.get(peer.userId);
    if (party?.state.partyId === partyId && party.serverId === target.serverId && participant &&
      !participant.peer && participant.target.voiceSessionId === target.voiceSessionId) {
      this.detach(party, peer.userId, participant, false);
    }
  }

  revokeUser(serverId: string, userId: string) {
    for (const party of this.parties.values()) {
      const participant = party.people.get(userId);
      if (party.serverId === serverId && participant) this.detach(party, userId, participant, false, "WATCH_UNAVAILABLE");
    }
  }

  endVoice(userId: string, sessionId: string) {
    for (const party of this.parties.values()) {
      const participant = party.people.get(userId);
      if (participant?.target.voiceSessionId === sessionId) this.detach(party, userId, participant, false, "WATCH_UNAVAILABLE");
    }
  }

  deleteChannel(channelId: string) {
    const party = this.parties.get(channelId);
    if (party) this.closeParty(party, false);
  }

  private closeParty(party: Party, ended: boolean) {
    clearTimeout(party.deadline?.timer);
    this.parties.delete(party.state.channelId);
    for (const { peer } of party.people.values()) {
      if (!peer) continue;
      this.bindings.delete(peer.id);
      if (ended) peer.ended({ partyId: party.state.partyId });
      else peer.revoked({ partyId: party.state.partyId, code: "WATCH_UNAVAILABLE" });
    }
  }

  async pulse() {
    const parties = [...this.parties.values()];
    if (!parties.length) return;
    this.sweepOffset = (this.sweepOffset + 1) % parties.length;
    // Rotate which parties get the first provider slots when multiple rooms are active.
    const ordered = [...parties.slice(this.sweepOffset), ...parties.slice(0, this.sweepOffset)];
    await Promise.all(ordered.map(async (party) => {
      this.reconcile(party);
      if (this.parties.get(party.state.channelId) !== party || this.polling.has(party)) return;
      const active = [...party.people.entries()].filter(([, participant]) => participant.peer);
      if (!active.length) return;
      this.polling.add(party);
      try {
        let version = 0;
        const identities = await this.access.activeIdentities(active[0][1].target, () => {
          version = ++this.presenceVersion;
        });
        const presence = { version, at: this.now() };
        for (const [userId, participant] of active) {
          if (this.parties.get(party.state.channelId) !== party) return;
          if (this.now() - presence.at >= presenceFreshness) break;
          let actor: Actor;
          try {
            actor = await this.access.current(userId, participant.target);
          } catch (error) {
            if (this.parties.get(party.state.channelId) !== party) return;
            if (error instanceof AppError && error.code === "WATCH_UNAVAILABLE") {
              this.detach(party, userId, participant, false, "WATCH_UNAVAILABLE", false);
            }
            continue;
          }
          if (this.parties.get(party.state.channelId) !== party) return;
          if (!participant.peer || party.people.get(userId) !== participant ||
            participant.presence.version >= version || this.now() - presence.at >= presenceFreshness) continue;
          participant.presence = presence;
          if (identities.has(actor.identity)) {
            participant.actor = actor;
          } else this.detach(party, userId, participant, true, "WATCH_VOICE_INACTIVE", false);
        }
        this.reconcile(party);
        if (this.parties.get(party.state.channelId) === party) this.publish(party, true);
      } catch {
        // Unknown provider state does not extend a grace deadline or elect a replacement.
      } finally {
        this.polling.delete(party);
      }
    }));
  }
}

export type WatchPeer = Peer;
