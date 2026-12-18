"""Append-only A2.1 inventory used by both the local controller and integration tests."""
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path):
    return json.loads(path.read_text())


def immutable(path, value):
    if path.exists():
        require(not path.is_symlink() and load(path) == value, "changed " + path.name)
        return
    with path.open("x") as f:
        json.dump(value, f, sort_keys=True)
        f.write("\n")
        f.flush()
        os.fsync(f.fileno())


class Ledger:
    def __init__(self, base, plan, verify_manifest, baseline, prior):
        self.base = Path(base)
        self.plan = plan
        self.verify_manifest = verify_manifest
        self.baseline = baseline
        self.prior = prior
        self.raw = self.base / "raw"
        self.seals = self.base / "seals"
        self.checkpoints = self.base / "checkpoints"

    def seal(self, row):
        d = self.raw / row["runId"]
        require(d.is_dir() and not d.is_symlink(), "attempt path")
        files = list(d.iterdir())
        require(all(f.is_file() and not f.is_symlink() and f.name in
                    {"manifest.json", "attempt.json", "events.jsonl"} for f in files), "attempt files")
        require(load(d / "attempt.json") == row, "attempt identity")
        hashes = {p.name: sha(p) for p in files}
        if "manifest.json" in hashes:
            meta = load(d / "manifest.json")
            require(meta["eventHash"] == hashes["events.jsonl"], "event hash")
            require(all(meta[k] == v for k, v in row.items()), "manifest identity")
            self.verify_manifest(meta)
        immutable(self.seals / (d.name + ".json"), hashes)

    def snapshot(self, n):
        require(123 <= n <= len(self.plan), "checkpoint range")
        return dict(closed=n, prior=self.prior, manifest=sha(self.base / "manifest.json"),
                    seals={p["runId"]+".json": sha(self.seals / (p["runId"]+".json"))
                           for p in self.plan[123:n]})

    def prefix(self, full=False):
        if full:
            self.baseline()
            for f in self.checkpoints.glob("*.json"):
                saved = load(f)
                created = saved.pop("created")
                require(created and f.stem == str(saved["closed"]) and
                        not f.is_symlink() and saved == self.snapshot(saved["closed"]), "checkpoint drift")
        names = {p.name for p in self.raw.iterdir()} - {"schedule.json"}
        n = 123 + len(names)
        require(n <= len(self.plan) and names == {p["runId"] for p in self.plan[123:n]}, "gap or foreign slot")
        for row in self.plan[123:n]:
            seal = self.seals / (row["runId"] + ".json")
            if full or not seal.exists():
                self.seal(row)
        require({p.name for p in self.seals.iterdir()} == {s + ".json" for s in names}, "missing raw")
        return n

    def checkpoint(self, n):
        path = self.checkpoints / f"{n}.json"
        created = load(path)["created"] if path.exists() else datetime.now().astimezone().isoformat(timespec="seconds")
        immutable(path, dict(self.snapshot(n), created=created))
