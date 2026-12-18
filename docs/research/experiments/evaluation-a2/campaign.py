"""Strict three-root reader. No outcome computation until a complete audit."""
from collections import Counter
from importlib.util import spec_from_file_location, module_from_spec
from pathlib import Path
import json
import sys

from materialize import DEST, HERE, PARENT, digest, require
import paired as prior

A2 = "63f5876bd62b17668577b753fcac82fd964128c9df5680925656fba6c618d6be"
spec = spec_from_file_location("a2_validate", DEST / "tools/validate.py")
validator = module_from_spec(spec)
spec.loader.exec_module(validator)


def roots(root):
    return root / "raw", root / "a1/raw", root / "a2/raw"


def layout(paths, plan, complete=False):
    require(all(p.is_dir() and not p.is_symlink() and
                (p / "schedule.json").is_file() and not (p / "schedule.json").is_symlink()
                for p in paths), "root")
    require(len(plan) == 828, "schedule size")
    count = sum(len(list(p.iterdir())) - 1 for p in paths)
    require(122 <= count <= 828 and (not complete or count == 828), "incomplete")
    for folder, part in zip(paths, (plan[:81], plan[81:122], plan[122:count]), strict=True):
        require({p.name for p in folder.iterdir()} == {"schedule.json", *(p["runId"] for p in part)},
                "duplicate, gap or wrong runner")
    for item in plan[122:count]:
        attempt = paths[2] / item["runId"]
        require(attempt.is_dir() and not attempt.is_symlink(), "attempt")
        require(all(p.is_file() and not p.is_symlink() and
                    p.name in {"attempt.json", "manifest.json", "events.jsonl"}
                    for p in attempt.iterdir()), "foreign file")
    return count


def labels(slot):
    return dict(runner="RC2" if slot <= 81 else "A1" if slot <= 122 else "A2",
                runnerFlag="mixed-runner-version" if 121 <= slot <= 123 else "")


def stream(root, complete=False):
    require(digest(DEST / "release.json") == digest(HERE / "release.json") == A2, "release")
    frozen = prior.load(DEST / "release.json")
    require(frozen["parent"] == PARENT == prior.A1 and frozen["scheduleSha256"] == prior.SCHEDULE, "parent")
    first, second, third = roots(root)
    plan = prior.load(first / "schedule.json")["list"]
    count = layout((first, second, third), plan, complete)
    require(prior.load(third / "schedule.json") == dict(list=plan, driver=frozen["driver"], release=A2),
            "A2 schedule")
    for old, new in zip(prior.read_pair(first, second), validator.read_suite(third), strict=True):
        meta, events, tags = old
        slot = meta["slot"]
        if slot <= 122:
            require(new[0]["status"] == "NOT RUN", "overlap")
        else:
            require(meta["status"] == "NOT RUN", "duplicate")
            meta, events = new
            require(meta["slot"] == slot, "order")
            if meta["status"] == "recorded":
                require(meta["image"] == prior.GATEWAY, "gateway")
            tags = dict(slot=slot, era="E1", browserVersion=meta.get("versions", {}).get("chrome"),
                        versionFlag="")
        require((meta["status"] == "NOT RUN") == (slot > count), "gap")
        yield meta, events, dict(tags, **labels(slot))


def audit(root, complete=False):
    counts = Counter()
    total = 0
    for meta, events, _ in stream(root, complete):
        counts[meta["status"]] += 1
        total += len(events)
    return dict(counts=counts, events=total, schedule=prior.SCHEDULE,
                releases=[prior.PARENT, PARENT, A2], mixedRunnerBlocks=[41])


def subsets():
    return {"E0": lambda s: s <= 81, "E1": lambda s: s > 81,
            "without-27": lambda s: not 79 <= s <= 81,
            "without-41": lambda s: not 121 <= s <= 123,
            "without-27-41": lambda s: s not in (79, 80, 81, 121, 122, 123),
            "before-A2-homogeneous": lambda s: s <= 120,
            "A2-homogeneous": lambda s: s >= 124,
            **{name: lambda s, n=name: labels(s)["runner"] == n and not labels(s)["runnerFlag"]
               for name in ("RC2", "A1", "A2")}}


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
