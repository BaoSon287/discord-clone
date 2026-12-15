export const watchRunSources = ["fake", "simulated", "real-youtube", "benchmark"] as const;
export type WatchRunSource = (typeof watchRunSources)[number];
export const watchRunIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const playbackSampleMs = 500;
export const localEpochMs = () => performance.timeOrigin + performance.now();
const payloadFields = [
  "kind", "partyId", "revision", "currentRevision", "commandId", "action", "deliverySource", "receivedServerMs",
  "acceptedServerMs", "clientSendMs", "clientReceiveMs", "ackLatencyMs", "clientTargetMs", "clientSampleMs",
  "clientObservedMs", "rttMs", "offsetMs", "expectedPositionMs", "observedPositionMs", "driftMs", "targetVideoId",
  "observedVideoId", "playerState", "buffering", "autoplayBlocked", "playerReactionMs", "recoveryMs", "reason",
  "code", "error", "gapDurationMs", "dropped", "playbackSampleMs", "endReason"
] as const;
const columns = ["runId", "clientId", "source", "clientMonotonicMs", ...payloadFields] as const;
type Value = string | number | boolean;
type WatchSample = Partial<Record<(typeof payloadFields)[number], Value>>;
type ExportRow = Partial<Record<(typeof columns)[number], Value>>;
type Gap = "disconnected" | "buffering" | "not-ready" | "autoplay-blocked" | "player-error" | "tab-suspension" | "unmount";
type GapContext = Pick<WatchSample, "partyId" | "revision">;

export class WatchTelemetry {
  private runId = "";
  private clientId = "";
  private source: WatchRunSource = "real-youtube";
  private rows: ExportRow[] = [];
  private recording = false;
  private dropped = 0;
  private readonly gaps = new Map<Gap, { started: number; context: GapContext }>();
  private lastTick?: number;
  private endReason?: "manual" | "unmount";

  get hasRun() { return this.runId !== ""; }
  get isRecording() { return this.recording; }

  start(runId: string, source: WatchRunSource) {
    if (!watchRunIdPattern.test(runId) || !watchRunSources.includes(source)) return;
    this.runId = runId;
    this.source = source;
    this.clientId = crypto.randomUUID();
    this.rows = [];
    this.dropped = 0;
    this.gaps.clear();
    this.lastTick = undefined;
    this.endReason = undefined;
    this.recording = true;
  }

  stop(reason: "manual" | "unmount" = "manual") {
    if (!this.recording) return;
    for (const gap of this.gaps.keys()) this.gap(gap, false);
    if (reason === "unmount") this.gap("unmount", true);
    this.endReason = reason;
    this.recording = false;
  }

  record(fields: WatchSample) {
    this.recordAt(fields, performance.now());
  }

  gap(reason: Gap, open: boolean, context: GapContext = {}) {
    if (!this.recording) return;
    const previous = this.gaps.get(reason);
    const now = performance.now();
    if (open && !previous) {
      this.gaps.set(reason, { started: now, context });
      this.recordAt({ ...context, kind: "gap-start", reason }, now);
    } else if (!open && previous) {
      this.gaps.delete(reason);
      this.recordAt({ ...previous.context, kind: "gap-end", reason, gapDurationMs: now - previous.started }, now);
    }
  }

  tick(context: GapContext) {
    if (!this.recording) return;
    const now = performance.now();
    if (this.lastTick !== undefined && now - this.lastTick > 2 * playbackSampleMs) {
      const missedAt = this.lastTick + playbackSampleMs;
      this.recordAt({ ...context, kind: "gap-start", reason: "tab-suspension" }, missedAt);
      this.recordAt({ ...context, kind: "gap-end", reason: "tab-suspension", gapDurationMs: now - missedAt }, now);
    }
    this.lastTick = now;
  }

  stopSampling() {
    this.lastTick = undefined;
    for (const reason of ["not-ready", "buffering", "autoplay-blocked", "player-error"] as const) this.gap(reason, false);
  }

  private recordAt(fields: WatchSample, clientMonotonicMs: number) {
    if (!this.recording) return;
    if (this.rows.length >= 6_000) {
      this.dropped += 1;
      return;
    }
    const row: ExportRow = { runId: this.runId, clientId: this.clientId, source: this.source, clientMonotonicMs };
    for (const field of payloadFields) {
      if (fields[field] !== undefined) row[field] = fields[field];
    }
    this.rows.push(row);
  }

  export(format: "json" | "csv") {
    const rows: ExportRow[] = [...this.rows, {
      runId: this.runId, clientId: this.clientId, source: this.source, clientMonotonicMs: performance.now(),
      kind: "run-summary", dropped: this.dropped, playbackSampleMs, endReason: this.endReason
    }];
    if (format === "json") return JSON.stringify(rows, null, 2);
    const escape = (value?: Value) => {
      const safe = typeof value === "string" && /^[=+@-]/.test(value) ? "'" + value : value;
      return '"' + String(safe ?? "").replaceAll('"', '""') + '"';
    };
    return [columns.join(","), ...rows.map((row) => columns.map((column) => escape(row[column])).join(","))].join("\r\n");
  }
}

// A development capture survives navigation within the tab so an interrupted run can still be exported.
export const watchTelemetry = new WatchTelemetry();
