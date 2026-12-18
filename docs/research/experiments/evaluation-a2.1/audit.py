"""Validate 1–123 through their original readers and only 124–828 through A2.1."""
from collections import Counter
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import json
import sys

from patch import BUILD, HERE, PARENT, digest, require
import campaign as previous
from campaign import prior, subsets

RELEASE = "16c81df25f24145b8f8b7479794f0ef90aa25000d5a2c0b3d7d89873303751c2"
spec = spec_from_file_location("validate_a21", BUILD / "tools/validate.py")
validator = module_from_spec(spec)
spec.loader.exec_module(validator)


def stream(root, complete=False):
    require(digest(HERE / "release.json") == digest(BUILD / "release.json") == RELEASE, "release")
    frozen = prior.load(BUILD / "release.json")
    require(frozen["parent"] == PARENT == previous.A2, "parent")
    folder = root / "a21/raw"
    lock = folder / "schedule.json"
    require(folder.is_dir() and not folder.is_symlink() and lock.is_file() and not lock.is_symlink(), "root")
    plan = prior.load(root / "raw/schedule.json")["list"]
    require(prior.load(lock) == dict(list=plan, driver=frozen["driver"], release=RELEASE), "schedule")
    require(previous.layout(previous.roots(root), plan) == 123, "old boundary")
    names = {d.name for d in folder.iterdir()} - {"schedule.json"}
    closed = 123 + len(names)
    require(closed <= 828 and (not complete or closed == 828), "incomplete")
    require(names == {p["runId"] for p in plan[123:closed]}, "gap, duplicate or foreign slot")
    for name in names:
        d = folder / name
        require(d.is_dir() and not d.is_symlink() and all(
            f.is_file() and not f.is_symlink() and f.name in
            {"manifest.json", "attempt.json", "events.jsonl"} for f in d.iterdir()), "attempt")
    for old, current in zip(previous.stream(root), validator.read_suite(folder), strict=True):
        meta, events, tags = old
        slot = meta["slot"]
        if slot <= 123:
            require(current[0]["status"] == "NOT RUN", "overlap")
        else:
            require(meta["status"] == "NOT RUN", "old overlap")
            meta, events = current
            require(meta["slot"] == slot, "order")
            if meta["status"] == "recorded":
                require(meta["image"] == prior.GATEWAY, "gateway")
            tags.update(runner="A2.1", browserVersion=meta.get("versions", {}).get("chrome"))
        require((meta["status"] == "NOT RUN") == (slot > closed), "gap")
        yield meta, events, tags


def audit(root, complete=False):
    counts = Counter()
    total = 0
    for meta, events, _ in stream(root, complete):
        counts[meta["status"]] += 1
        total += len(events)
    return dict(counts=counts, events=total, schedule=prior.SCHEDULE,
                releases=[prior.PARENT, previous.PARENT, PARENT, RELEASE], mixedRunnerBlocks=[41])


def analyze_complete(root, out):
    evidence = audit(root, True)
    plan = prior.load(root / "raw/schedule.json")["list"]
    rows, actions = [], []
    for meta, events, tags in stream(root, True):
        row, act = prior.measured_row(meta, [e for e in events if e["kind"] != "diagnostic"], tags)
        rows.append(row)
        actions.extend(dict(a, **tags) for a in act)
    out.mkdir(exist_ok=False)
    (out / "audit.json").write_text(json.dumps(evidence, indent=2))
    prior.table(out / "per-run.csv", rows)
    prior.table(out / "actions.csv", actions)
    prior.table(out / "paired.csv", prior.contrasts(rows, plan))
    prior.table(out / "summary.csv", prior.summarize(rows))
    # Supplementary estimates only. Never turn subset tests into new decisions.
    for name, keep in subsets().items():
        sample = [r for r in rows if keep(r["slot"])]
        subset = [p for p in plan if keep(p["slot"])]
        prior.table(out / (name + ".csv"), prior.summarize(sample))
        fields = {"hypothesis", "contrast", "N", "planned", "paired", "missing",
                  "positive", "negative", "deltaPP", "ciLow", "ciHigh", "worst", "best"}
        prior.table(out / (name + "-sensitivity.csv"),
                    ({k: v for k, v in r.items() if k in fields} for r in prior.contrasts(sample, subset)))


if __name__ == "__main__":
    action, path, *rest = sys.argv[1:]
    root = Path(path).resolve()
    if action == "analyze-complete":
        analyze_complete(root, Path(rest[0]))
    else:
        require(action in ("audit", "audit-complete"), "unknown action")
        print(json.dumps(audit(root, action == "audit-complete")))
