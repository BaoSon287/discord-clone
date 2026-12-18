"""Synthetic attempts in a temporary directory only. No campaign paths."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import paired as p


def write(path, data):
    path.write_text(json.dumps(data))


class PairTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.roots = [Path(tmp.name).resolve() / name for name in ("left", "right")]
        self.plan = json.loads(subprocess.check_output(["node", p.RC2 / "schedule.mjs", "official"]))
        for root, build in zip(self.roots, (p.RC2, p.BUILD)):
            root.mkdir()
            release = build / "release.json"
            write(root / "schedule.json", dict(list=self.plan, release=p.digest(release),
                                               driver=p.load(release)["driver"]))
        for item in self.plan[:84]:
            root = self.roots[int(item["slot"] > 81)] / item["runId"]
            root.mkdir()
            write(root / "attempt.json", item)
            if item["slot"] in (81, 82):
                self.fixture(item, root)

    def fixture(self, item, root):
        ix = int(item["slot"] > 81)
        release = p.load((p.RC2, p.BUILD)[ix] / "release.json")
        versions = release["versions"]
        if ix:
            versions["releaseSha256"] = p.A1
        events = [dict(peer="driver", kind="resource", cpuPct=2, usedMiB=100,
                       swapMiB=0, freeGiB=20, pressure=1)]
        for i in range(item["clients"]):
            events.append(dict(peer=f"p{i+1}", kind="sample", instance=1, revision=1, party=1,
                               playerState="playing", stable=True, converged=False,
                               observedMs=10, expectedClientMs=10, durationMs=10000,
                               blocked=False, hidden=False))
        for i in range(2*item["clients"]):
            events.append(dict(peer="driver", kind="network", lane=i, packets=5, drops=0, bytes=50, backlog=0))
        raw = root / "events.jsonl"
        raw.write_text("".join(json.dumps(dict(e, eventId=i, t=i, arrived=i, runId=item["runId"]))+"\n"
                               for i, e in enumerate(events, 1)))
        write(root / "manifest.json", dict(item, schemaVersion=1, started=0, durationMs=10,
              events=len(events), status="recorded", versions=versions, driver=release["driver"],
              eventHash=p.digest(raw), image=p.GATEWAY, hashes=release["adapters"][item["arm"]],
              commit=release["B" if item["arm"] == "B" else "C"]))

    def test_two_readers_and_metrics(self):
        stream = list(p.read_pair(*self.roots))
        self.assertEqual(len(stream), 828)
        self.assertEqual(stream[80][2]["versionFlag"], "version-uncertain")
        self.assertEqual(stream[0][0]["status"], "interrupted")
        self.assertEqual(stream[84][0]["status"], "NOT RUN")
        for i, era, version in [(80, "E0", "159.0.8154.60"), (81, "E1", "159.0.8154.112")]:
            row, _ = p.measured_row(*stream[i])
            self.assertEqual((row["era"], row["browserVersion"]), (era, version))
            self.assertFalse(row["eligible"])  # missing reference clocks
            self.assertEqual(row["packets"], 10*self.plan[i]["clients"])

    def test_no_interim_analysis(self):
        with self.assertRaisesRegex(ValueError, "incomplete"):
            p.analyze_complete(*self.roots, self.roots[0]/"invalid")

    def test_wrong_version(self):
        path = self.roots[1]/self.plan[81]["runId"]/"manifest.json"
        data = p.load(path)
        data["versions"]["chrome"] = "159.0.8154.60"
        write(path, data)
        with self.assertRaisesRegex(ValueError, "wrong A1 version"):
            list(p.read_pair(*self.roots))

    def test_duplicate_and_gap(self):
        extra = self.roots[1]/self.plan[80]["runId"]
        extra.mkdir()
        with self.assertRaisesRegex(ValueError, "duplicate"):
            p.layout(self.plan, self.roots, False)
        extra.rmdir()
        (self.roots[1]/self.plan[84]["runId"]).mkdir()
        (self.roots[1]/self.plan[82]["runId"]).rename(self.roots[1].parent/"gap")
        with self.assertRaisesRegex(ValueError, "gap"):
            p.layout(self.plan, self.roots, False)

    def test_exclude_validation(self):
        (self.roots[1]/"readiness-a1-controlled-R-4-B").mkdir()
        with self.assertRaisesRegex(ValueError, "wrong era"):
            p.layout(self.plan, self.roots, False)


if __name__ == "__main__":
    unittest.main()
