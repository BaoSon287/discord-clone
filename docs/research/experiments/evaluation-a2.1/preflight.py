"""Validate each independent A2 startup/full-core trial. No research statistics."""
import json
from math import floor
from pathlib import Path
import subprocess
import sys

from audit import BUILD as DEST, RELEASE, validator, prior, require, digest


def inspect(plan, base, frozen):
    meta = prior.load(base / "manifest.json")
    validator.validate("manifest", meta)
    require(prior.load(base / "attempt.json") == plan and
            all(meta[k] == v for k, v in plan.items()), "identity")
    require(meta["status"] == "recorded" and meta["step"] == "FINISH" and
            meta.get("review") is None, "status")
    require(meta["image"] == prior.GATEWAY and meta["hashes"] == frozen["adapters"][plan["arm"]]
            and meta["driver"] == frozen["driver"]
            and meta["versions"] == dict(frozen["versions"], releaseSha256=RELEASE), "release")
    source = base / "events.jsonl"
    require(digest(source) == meta["eventHash"], "hash")
    rows = [json.loads(line) for line in source.read_text().splitlines()]
    require(len(rows) == meta["events"], "count")
    for i, row in enumerate(rows, 1):
        validator.validate("event", row)
        require(row["eventId"] == i and row["runId"] == plan["runId"], "sequence")
    n = plan["clients"]
    require(sorted(e["lane"] for e in rows if e["kind"] == "network" and e["packets"] > 0)
            == list(range(2*n)), "lanes")
    require(not any(e["kind"] in {"script-error", "player-error"} for e in rows), "runtime error")
    timers = [e["delayMs"] for e in rows if e["kind"] == "timer"]
    lost = sum(max(0, floor(x/500 + .5)) for x in timers)
    require(timers and meta["loss"] == lost / (len(timers) + lost) <= .05, "scheduler")
    require(any(e.get("point") == "driver-loop" for e in rows), "driver")
    if plan["purpose"] == "full-core":
        require([e["action"] for e in rows if e["kind"] == "marker"] ==
                ["PLAY", "LATE_JOIN", "PAUSE", "SEEK", "PLAY", "SEEK", "SEEK",
                 "RECONNECT", "REPLACE_VIDEO", "FINISH"], "core")
    frames = drops = 0
    for index in range(1, n + 1):
        stream = [e for e in rows if e["peer"] == f"p{index}"]
        points = [e["point"] for e in stream if e["kind"] == "diagnostic"]
        click = "host-click" if index == 1 else "member-click"
        require(points.count(click) == 1 and points.index("connected") < points.index(click)
                < points.index("join-emit") < points.index("join-ack") < points.index("entered"), "order")
        require(next(e for e in stream if e.get("point") == click)["connected"], "socket")
        require(next(e for e in stream if e.get("point") == "join-ack")["ok"], "ack")
        require({"timer-tail", "sample-tail", "timer-startup", "sample-playback"} <= set(points), "coverage")
        require(any(e["kind"] == "ready" for e in stream) and
                any(e["kind"] == "sample" and e["playerState"] == "playing" and
                    e["observedVideoId"] == "M7lc1UVf-VE" for e in stream), "playing")
        quality = [e for e in stream if e["kind"] == "quality"]
        if plan["layer"] == "real-youtube":
            require(any(e["frames"] > 0 and e["decodedMs"] > 0 for e in quality), "decoder")
            frames += quality[-1]["frames"]
            drops += quality[-1]["dropped"]
        else:
            require(not quality, "mixed player")
    return dict(id=plan["runId"], durationMs=round(meta["durationMs"]), loss=meta["loss"],
                frames=frames, dropped=drops, eventHash=meta["eventHash"])


def verify(folder):
    require(digest(DEST / "release.json") == RELEASE, "A2.1")
    frozen = prior.load(DEST / "release.json")
    plan = json.loads(subprocess.check_output(["node", "--input-type=module", "-e",
        'import {trials} from "./trials.mjs";console.log(JSON.stringify(trials()))', 'verify-preflight'], cwd=DEST))
    require(plan == prior.load(folder / "plan.json") and len(plan) == 18, "plan")
    require({p.name for p in folder.iterdir()} == {"plan.json", *(p["runId"] for p in plan)}, "inventory")
    return [inspect(p, folder / p["runId"], frozen) for p in plan]


if __name__ == "__main__":
    print(json.dumps(verify(Path(sys.argv[1])), indent=2))
