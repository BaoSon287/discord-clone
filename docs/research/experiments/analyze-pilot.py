#!/usr/bin/env python3
"""Analyze Slice 7 raw exports without changing any input file."""

import argparse
import csv
import hashlib
import json
import math
import statistics
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path

COMMANDS = {"PLAY", "PAUSE", "SEEK"}
ACTIONS = ["PLAY", "PAUSE", "SEEK", "LATE_JOIN", "RECONNECT"]
SAMPLE_MS = 500
THRESHOLD_MS = 1500


def percentile(values, quantile):
    if not values:
        return None
    order = sorted(values)
    index = (len(order) - 1) * quantile
    lower = math.floor(index)
    upper = math.ceil(index)
    return order[lower] + (order[upper] - order[lower]) * (index - lower)


def describe(values):
    return {
        "count": len(values),
        "mean": statistics.fmean(values) if values else None,
        "p50": percentile(values, 0.50),
        "p95": percentile(values, 0.95),
        "max": max(values) if values else None,
    }


def canonical_csv(value):
    if isinstance(value, str) and value.startswith(("=", "+", "@", "-")):
        return "'" + value
    return str(value).lower() if isinstance(value, bool) else str(value)


def comparable_export_row(row):
    # Each download appends a summary timestamp at export time.
    if row["kind"] == "run-summary":
        return {key: value for key, value in row.items() if key != "clientMonotonicMs"}
    return row


def read_export(directory, client):
    exports = {}
    for fmt in ("json", "csv"):
        location = directory / client[fmt]["file"]
        content = location.read_bytes()
        if hashlib.sha256(content).hexdigest() != client[fmt]["sha256"]:
            raise ValueError(f"Checksum mismatch for {location}")
        exports[fmt] = location
    rows = json.loads(exports["json"].read_text())
    with exports["csv"].open(newline="") as handle:
        table = csv.DictReader(handle)
        csv_rows = [comparable_export_row({key: value for key, value in row.items() if value != ""}) for row in table]
    expected = [comparable_export_row({key: canonical_csv(value) for key, value in row.items() if value != ""}) for row in rows]
    if csv_rows != expected or len(rows) != client["rows"] or any(row["clientId"] != client["clientId"] for row in rows):
        raise ValueError(f"CSV/JSON disagree in {directory} for client {client['index']}")
    return rows


def playback_samples(rows):
    samples = []
    playback = (row for row in rows if row["kind"] == "playback-sample")
    for ordinal, row in enumerate(playback):
        needed = {"offsetMs", "clientSampleMs", "driftMs", "observedPositionMs", "expectedPositionMs"}
        if not needed <= row.keys() or not all(math.isfinite(row[key]) for key in needed):
            continue
        if (row.get("buffering") or row.get("autoplayBlocked") or row.get("observedVideoId") != row["targetVideoId"]
                or row.get("playerState") not in {"playing", "paused"}):
            continue
        difference = row["observedPositionMs"] - row["expectedPositionMs"]
        if not math.isclose(difference, row["driftMs"], abs_tol=0.001):
            raise ValueError("Exported drift disagrees with observed minus expected")
        samples.append(dict(
            row, serverSampleMs=row["clientSampleMs"] + row["offsetMs"], signedDriftMs=difference, sampleOrdinal=ordinal
        ))
    return sorted(samples, key=lambda row: row["serverSampleMs"])


def playback_context(row):
    return row["partyId"], row["revision"], row["observedVideoId"], row["playerState"]


def aligned_frames(samples, start, end, expected_clients, video, wanted_state, command=None):
    by_frame = defaultdict(dict)
    for client, rows in samples.items():
        for row in rows:
            stamp = row["serverSampleMs"]
            if not start <= stamp < end or row["targetVideoId"] != video:
                continue
            if command is not None and (row.get("commandId"), row["revision"]) != command:
                continue
            nearest = math.floor((stamp - start + SAMPLE_MS / 2) / SAMPLE_MS)
            center = start + nearest * SAMPLE_MS
            if center >= end:
                continue
            distance = abs(stamp - center)
            current = by_frame[center].get(client)
            if current is None or distance < current[0]:
                by_frame[center][client] = (distance, row)
    frames = []
    for offset in range(0, math.ceil(end - start), SAMPLE_MS):
        selection = {client: row for client, (_, row) in by_frame[start + offset].items()}
        context = {playback_context(row) for row in selection.values()}
        valid = len(selection) == expected_clients and len(context) == 1 and next(iter(context))[3] == wanted_state
        pair = None
        if valid:
            positions = [row["observedPositionMs"] for row in selection.values()]
            pair = max(positions) - min(positions)
        within = valid and pair <= THRESHOLD_MS and all(abs(row["signedDriftMs"]) <= THRESHOLD_MS for row in selection.values())
        frames.append((offset, pair, within, selection))
    return frames


def first_convergence(frames):
    previous = None
    for offset, _, within, current in frames:
        if not within:
            previous = None
            continue
        if previous is not None and offset - previous[0] == SAMPLE_MS and all(
            playback_context(row) == playback_context(previous[1][client])
            and row["sampleOrdinal"] == previous[1][client]["sampleOrdinal"] + 1
            for client, row in current.items()
        ):
            return offset
        previous = offset, current
    return None


def observed_events(rows):
    # Estimate the local epoch origin from timestamps recorded in the same callback.
    origins = [
        row["clientSampleMs"] - row["clientMonotonicMs"]
        for row in rows if row["kind"] == "playback-sample"
    ]
    if not origins:
        return []
    origin = statistics.median(origins)
    # Event rows omit epoch. Use their client monotonic time plus the latest clock offset.
    clock_rows = [row for row in rows if row["kind"] == "clock"]
    if not clock_rows:
        return []
    clock_rows.sort(key=lambda row: row["clientMonotonicMs"])
    events = []
    for row in rows:
        if row["kind"] not in {"hard-seek", "alignment-cue", "recovery", "gap-start", "gap-end"}:
            continue
        mark = row["clientMonotonicMs"]
        reference = next((clock for clock in reversed(clock_rows) if clock["clientMonotonicMs"] <= mark), clock_rows[0])
        events.append((origin + mark + reference["offsetMs"], row))
    return events


def command_evidence(marker, exports, duration):
    sent = [
        row for row in exports.get(marker["actor"], []) if row["kind"] == "command-send"
        and row["action"] == marker["name"] and marker["localEpochMs"] <= row["clientSendMs"] < marker["localEpochMs"] + duration
    ]
    if len(sent) != 1:
        return None
    matches = [
        row for rows in exports.values() for row in rows if row["kind"] in {"state-delivery", "snapshot-received"}
        and row.get("commandId") == sent[0]["commandId"] and "acceptedServerMs" in row
    ]
    if not matches:
        return None
    if len({(row["acceptedServerMs"], row["revision"]) for row in matches}) != 1:
        raise ValueError("Conflicting command acceptance evidence")
    return matches[0]


def verified_lifecycle(marker, exports, events, end):
    actor = marker["actor"]
    start = marker["localEpochMs"]
    if marker["name"] == "LATE_JOIN":
        stamps = [
            row["clientReceiveMs"] + row["offsetMs"]
            for row in exports.get(actor, []) if row["kind"] == "snapshot-received" and row.get("deliverySource") == "join"
            and "offsetMs" in row
        ]
        return next((stamp for stamp in stamps if start <= stamp < end), None)
    disconnect_seen = False
    for stamp, row in events.get(actor, []):
        if row.get("reason") != "disconnected":
            continue
        if start - SAMPLE_MS / 2 <= stamp < end and row["kind"] == "gap-start":
            # A corrected player timestamp can precede the same-host driver
            # mark by a few ms. Only the gap onset gets the matching margin.
            disconnect_seen = True
        elif row["kind"] == "gap-end" and disconnect_seen:
            if start <= stamp < end:
                return stamp
            disconnect_seen = False
    return None


def analyze_run(manifest, exports):
    rtt = [row["rttMs"] for rows in exports.values() for row in rows if row["kind"] == "clock"]
    offsets = [row["offsetMs"] for rows in exports.values() for row in rows if row["kind"] == "clock"]
    events = {client: observed_events(rows) for client, rows in exports.items()}
    samples = {client: playback_samples(rows) for client, rows in exports.items()}
    action_metrics, series, pair_series = [], [], []
    action_names = {marker["name"] for marker in manifest["actions"]}
    all_rows = [row for rows in exports.values() for row in rows]
    for marker in manifest["actions"]:
        name = marker["name"]
        duration = manifest["windowMs"]
        evidence = command_evidence(marker, exports, duration) if name in COMMANDS else None
        accepted = evidence is not None
        start = evidence["acceptedServerMs"] if accepted else marker["localEpochMs"]
        # The driver starts the 10 s window before the action is sent. Do not
        # extend the observation into setup for the next action.
        end = marker["localEpochMs"] + duration
        command = (evidence["commandId"], evidence["revision"]) if accepted else None
        expected_state = "paused" if name in {"PAUSE", "SEEK"} else "playing"
        frames = aligned_frames(samples, start, end, manifest["clientsExpected"], manifest["video"], expected_state, command)
        lifecycle = verified_lifecycle(marker, exports, events, end) if name not in COMMANDS else None
        evidence_present = accepted if name in COMMANDS else lifecycle is not None
        comparable = marker["status"] == "dispatched" and evidence_present
        if not comparable:
            frames = [(offset, None, False, {}) for offset, _, _, _ in frames]
        elif lifecycle is not None:
            frames = [(offset, pair, within, present)
                      if marker["actor"] in present and present[marker["actor"]]["serverSampleMs"] >= lifecycle
                      else (offset, None, False, present) for offset, pair, within, present in frames]
        result = first_convergence(frames)
        if marker["status"] != "dispatched":
            status = "driver-error"
        elif name in COMMANDS and not accepted:
            status = "missing-command-evidence"
        elif name not in COMMANDS and lifecycle is None:
            status = "missing-lifecycle-evidence"
        elif result is not None:
            status = "converged"
        elif not any(pair is not None for _, pair, _, _ in frames):
            status = "no-comparable-frames"
        else:
            status = "censored"
        window_samples = [
            row for rows in samples.values() for row in rows
            if start <= row["serverSampleMs"] < end and row["targetVideoId"] == manifest["video"]
            and (command is None or (row.get("commandId"), row["revision"]) == command)
        ]
        window_events = [
            row for client, rows in events.items() for stamp, row in rows if marker["localEpochMs"] <= stamp < end
            and (row["kind"] != "recovery" or client == marker["actor"])
        ]
        for offset, pair, _, selection in frames:
            if pair is not None:
                for (first, left), (second, right) in combinations(sorted(selection.items()), 2):
                    pair_series.append({
                        "runId": manifest["runId"], "action": name, "offsetMs": offset, "revision": left["revision"],
                        "clientA": first, "clientB": second,
                        "pairDriftMs": abs(left["observedPositionMs"] - right["observedPositionMs"]),
                        "sampleSkewMs": abs(left["serverSampleMs"] - right["serverSampleMs"]),
                    })
            for index in range(1, manifest["clientsExpected"] + 1):
                row = selection.get(index)
                series.append({
                    "runId": manifest["runId"], "action": name, "offsetMs": offset, "client": index,
                    "driftMs": row["signedDriftMs"] if row else None, "pairwiseMs": pair if index == 1 else None
                })
        action_metrics.append({
            "name": name, "status": status, "driverReason": marker.get("reason"),
            "convergenceMs": result, "acceptedServerMs": evidence["acceptedServerMs"] if accepted else None,
            "commandId": evidence["commandId"] if accepted else None,
            "pairwise": [pair for _, pair, _, _ in frames if pair is not None],
            "drift": [abs(row["signedDriftMs"]) for row in window_samples] if comparable else [],
            "measuredFrameCount": sum(pair is not None for _, pair, _, _ in frames),
            "expectedFrameCount": len(frames),
            "hardSeeks": sum(row["kind"] == "hard-seek" for row in window_events),
            "driftHardSeeks": sum(row["kind"] == "hard-seek" and row.get("reason") == "drift" for row in window_events),
            "alignmentCues": sum(row["kind"] == "alignment-cue" for row in window_events),
            "clientMinutes": duration * manifest["clientsExpected"] / 60000,
            "recoveries": [row["recoveryMs"] for row in window_events if row["kind"] == "recovery"] if name == "RECONNECT" else [],
        })
    action_metrics.extend({"name": name, "status": "not-run"} for name in ACTIONS if name not in action_names)
    return {
        "runId": manifest["runId"], "condition": manifest["condition"], "count": manifest["clientsExpected"],
        "disposition": manifest["disposition"], "failure": manifest.get("failure"),
        "exports": len(exports), "rawRows": len(all_rows), "rtt": rtt, "offsets": offsets, "actions": action_metrics,
        "gapStarts": dict(Counter(row["reason"] for row in all_rows if row["kind"] == "gap-start")),
        "gapEnds": dict(Counter(row["reason"] for row in all_rows if row["kind"] == "gap-end")),
        "gapDurationMs": {reason: sum(row["gapDurationMs"] for row in all_rows if row["kind"] == "gap-end" and row["reason"] == reason)
                          for reason in sorted({row["reason"] for row in all_rows if row["kind"] == "gap-end"})},
        "playerErrors": sum(row["kind"] == "player-error" for row in all_rows),
        "commandTimeouts": sum(row["kind"] == "command-timeout" for row in all_rows),
        "commandAckErrors": dict(Counter(row["error"] for row in all_rows if row["kind"] == "command-ack" and "error" in row)),
        "playbackSamples": sum(row["kind"] == "playback-sample" for row in all_rows),
        "eligiblePlaybackSamples": sum(len(rows) for rows in samples.values()),
        "dropped": sum(row["dropped"] for row in all_rows if row["kind"] == "run-summary"),
    }, series, pair_series


def summarize(runs):
    buckets = defaultdict(list)
    for run in runs:
        buckets[run["count"], run["condition"]].append(run)
    summary = []
    for (count, condition), group in sorted(buckets.items()):
        actions = [action for run in group for action in run["actions"]]
        measured = [action for action in actions if action["status"] != "not-run"]
        duration = sum(action["clientMinutes"] for action in measured)
        seeks = sum(action["hardSeeks"] for action in measured)
        summary.append({
            "clients": count, "condition": condition, "runs": len(group),
            "runsWithAllExports": sum(run["exports"] == count for run in group),
            "rawRows": sum(run["rawRows"] for run in group),
            "rtt": describe([value for run in group for value in run["rtt"]]),
            "offset": describe([value for run in group for value in run["offsets"]]),
            "drift": describe([value for action in measured for value in action["drift"]]),
            "pairwise": describe([value for action in measured for value in action["pairwise"]]),
            "convergence": describe([action["convergenceMs"] for action in measured if action["convergenceMs"] is not None]),
            "status": dict(Counter(action["status"] for action in actions)),
            "byAction": {name: {
                "status": dict(Counter(action["status"] for action in actions if action["name"] == name)),
                "convergence": describe([action["convergenceMs"] for action in measured
                                         if action["name"] == name and action["convergenceMs"] is not None]),
            } for name in ACTIONS},
            "hardSeeks": seeks, "clientMinutes": duration,
            "hardSeeksPerClientMinute": seeks / duration if duration else None,
            "driftHardSeeks": sum(action["driftHardSeeks"] for action in measured),
            "alignmentCues": sum(action["alignmentCues"] for action in measured),
            "recovery": describe([value for action in measured for value in action["recoveries"]]),
            "expectedFrames": sum(action["expectedFrameCount"] for action in measured),
            "comparableFrames": sum(action["measuredFrameCount"] for action in measured),
            **{field: dict(sum((Counter(run[field]) for run in group), Counter())) for field in ("gapStarts", "gapEnds", "gapDurationMs", "commandAckErrors")},
            **{field: sum(run[field] for run in group) for field in ("dropped", "playbackSamples", "eligiblePlaybackSamples", "playerErrors", "commandTimeouts")},
        })
    return summary


def write_csv(path, rows):
    if not rows:
        return
    with path.open("w", newline="") as handle:
        table = csv.DictWriter(handle, fieldnames=list(rows[0]), lineterminator="\n")
        table.writeheader()
        table.writerows(rows)


def summary_row(group):
    metrics = ["rtt", "offset", "drift", "pairwise", "convergence", "recovery"]
    fields = ["clients", "condition", "runs", "runsWithAllExports", "rawRows", "comparableFrames", "expectedFrames",
              "hardSeeks", "hardSeeksPerClientMinute", "driftHardSeeks", "clientMinutes", "alignmentCues", "dropped"]
    return {
        **{field: group[field] for field in fields},
        "unmatchedFrames": group["expectedFrames"] - group["comparableFrames"],
        "convergedActions": group["status"].get("converged", 0),
        "plannedActions": sum(group["status"].values()),
        "bufferingEpisodes": group["gapStarts"].get("buffering", 0),
        "bufferingDurationMs": group["gapDurationMs"].get("buffering", 0),
        **{metric + "_" + statistic: value for metric in metrics for statistic, value in group[metric].items()},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("raw", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    runs, series, pair_series = [], [], []
    for manifest_path in sorted(args.raw.glob("*/manifest.json")):
        manifest = json.loads(manifest_path.read_text())
        if (manifest["source"], manifest["player"]) != ("benchmark", "real-youtube"):
            raise ValueError(f"Unsupported inputs in {manifest_path}")
        exports = {client["index"]: read_export(manifest_path.parent, client)
                   for client in manifest["clients"] if client["status"] == "exported"}
        for rows in exports.values():
            if any(row["source"] != "benchmark" or row["runId"] != manifest["runId"] for row in rows):
                raise ValueError(f"Run/source mismatch in {manifest_path}")
        result, frames, pairs = analyze_run(manifest, exports)
        runs.append(result)
        series.extend(frames)
        pair_series.extend(pairs)
    if not runs:
        parser.error("No raw manifests")
    summary = summarize(runs)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    (args.out / "runs.json").write_text(json.dumps(runs, indent=2) + "\n")
    write_csv(args.out / "timeseries.csv", series)
    write_csv(args.out / "pairs.csv", pair_series)
    action_fields = ["name", "status", "driverReason", "convergenceMs", "acceptedServerMs", "commandId",
                     "expectedFrameCount", "measuredFrameCount", "hardSeeks", "driftHardSeeks", "alignmentCues", "clientMinutes"]
    write_csv(args.out / "actions.csv", [
        {"runId": run["runId"], "clients": run["count"], "condition": run["condition"],
         **{field: action.get(field) for field in action_fields}}
        for run in runs for action in run["actions"]
    ])
    write_csv(args.out / "summary.csv", [summary_row(group) for group in summary])
    write_csv(args.out / "per-run.csv", [
        {"runId": run["runId"], **summary_row(summarize([run])[0])} for run in runs
    ])


if __name__ == "__main__":
    main()
