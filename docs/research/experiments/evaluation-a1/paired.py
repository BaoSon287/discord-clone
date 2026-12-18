"""Read immutable E0 and E1 side by side. Audit never calls statistical tests."""
from collections import Counter
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import json
import sys

from build import BUILD, RC2, HERE, PARENT, SCHEDULE
from browser import digest, require

sys.path.insert(0, str(RC2 / "tools"))
from validate import load, read_suite, table
from metrics import analyze
from stats import contrasts, summarize

A1 = "3ee89cb18a69aaf7b7bc34dedf858955ec788e970d91c3aba44134b8591e831c"
GATEWAY = "sha256:9a8107c4c39f575e88a12dae731ee7c2a2ca226c6fb2df17a041dfd5357a1294"


def era(slot):
    return "E0" if slot <= 81 else "E1"


def identity(meta, release):
    slot = meta["slot"]
    if meta["status"] in ("recorded", "failed"):
        versions = release["versions"].copy()
        if slot > 81:
            versions["releaseSha256"] = A1
        require(meta["versions"] == versions and meta["driver"] == release["driver"], "browser or driver")
        if meta["status"] == "recorded":
            require(meta["image"] == GATEWAY, "gateway")
    return dict(slot=slot, era=era(slot), browserVersion=meta.get("versions", {}).get("chrome"),
                versionFlag="version-uncertain" if slot == 81 else "")


def layout(plan, roots, complete):
    require(len(plan) == 828 and len(set(p["runId"] for p in plan)) == 828, "plan")
    names = []
    for root in roots:
        require(root.resolve() == root and (root / "schedule.json").is_file(), "raw root")
        names.append({p.name for p in root.iterdir()} - {"schedule.json"})
    count = sum(map(len, names))
    require(81 <= count <= 828 and (not complete or count == 828), "incomplete collection")
    for i, p in enumerate(plan):
        require(p["slot"] == i + 1 and p["mode"] == "official", "not official")
        require(plan[i-i%3]["blockId"] == p["blockId"], "broken block")
    for ix, group in enumerate((plan[:81], plan[81:count])):
        require(names[ix] == {p["runId"] for p in group}, "duplicate, gap or wrong era")
        for p in group:
            d = roots[ix] / p["runId"]
            require(d.is_dir() and not d.is_symlink(), "attempt path")
            require(all(x.is_file() and not x.is_symlink() and x.name in
                        ("attempt.json", "manifest.json", "events.jsonl") for x in d.iterdir()), "foreign file")
    return count


def read_pair(first, second, complete=False):
    spec = spec_from_file_location("validate_a1", BUILD / "tools/validate.py")
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    require(digest(RC2 / "release.json") == PARENT and
            digest(BUILD / "release.json") == digest(HERE / "release.json") == A1, "release")
    releases = [load(d / "release.json") for d in (RC2, BUILD)]
    require(all(r["scheduleSha256"] == SCHEDULE for r in releases), "schedule hash")
    roots = [first.resolve(), second.resolve()]
    plan = load(first / "schedule.json")["list"]
    require(plan == load(second / "schedule.json")["list"], "different schedules")
    count = layout(plan, roots, complete)
    for p, left, right in zip(plan, read_suite(first), module.read_suite(second), strict=True):
        ix = int(p["slot"] > 81)
        meta, events = (left, right)[ix]
        require((right, left)[ix][0]["status"] == "NOT RUN", "duplicate")
        require((meta["status"] == "NOT RUN") == (p["slot"] > count), "gap")
        yield meta, events, identity(meta, releases[ix])


def audit(first, second, full=False):
    counts = Counter()
    total = 0
    for m, events, _ in read_pair(first, second, full):
        counts[m["status"]] += 1
        total += len(events)
    return dict(counts=counts, events=total, schedule=SCHEDULE, releases=[PARENT, A1])


def measured_row(meta, events, labels):
    row, actions, _ = analyze(meta, events)
    row.update(labels)
    return row, actions


def analyze_complete(first, second, out):
    # Audit every event before computing even the first outcome.
    evidence = audit(first, second, True)
    plan = load(first / "schedule.json")["list"]
    rows, actions = [], []
    for m, events, labels in read_pair(first, second, True):
        row, act = measured_row(m, events, labels)
        rows.append(row)
        actions.extend(act)
    out.mkdir(exist_ok=False)
    (out / "audit.json").write_text(json.dumps(evidence, indent=2))
    table(out / "per-run.csv", rows)
    table(out / "actions.csv", actions)
    table(out / "paired.csv", contrasts(rows, plan))
    table(out / "summary.csv", summarize(rows))
    for name in ("E0", "E1"):
        table(out / (name + ".csv"), summarize([r for r in rows if r["era"] == name]))


if __name__ == "__main__":
    action, root, *rest = sys.argv[1:]
    first, second = Path(root) / "raw", Path(root) / "a1/raw"
    if action == "analyze-complete":
        analyze_complete(first, second, Path(rest[0]))
    else:
        require(action in ("audit", "audit-complete"), "unknown action")
        print(json.dumps(audit(first, second, action == "audit-complete")))
