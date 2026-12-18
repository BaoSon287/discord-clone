"""Synthetic three-root archive. Never open campaign data in these tests."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import campaign as a2
import test_pair


class CampaignTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.plan = json.loads(subprocess.check_output(["node", a2.DEST / "schedule.mjs", "official"]))
        self.paths = a2.roots(self.root)
        for d, build in zip(self.paths, (a2.prior.RC2, a2.prior.BUILD, a2.DEST), strict=True):
            d.mkdir(parents=True)
            lock = build / "release.json"
            (d / "schedule.json").write_text(json.dumps(dict(list=self.plan, release=a2.digest(lock),
                                                             driver=a2.prior.load(lock)["driver"])))
        for p in self.plan[:123]:
            slot = p["slot"]
            d = self.paths[int(slot > 81) + int(slot > 122)] / p["runId"]
            d.mkdir()
            (d / "attempt.json").write_text(json.dumps(p))
            if slot in (81, 122, 123):
                test_pair.PairTest.fixture(self, p, d)
                if slot == 123:
                    lock = a2.prior.load(a2.DEST / "release.json")
                    path = d / "manifest.json"
                    m = a2.prior.load(path)
                    m.update(driver=lock["driver"], versions=dict(lock["versions"], releaseSha256=a2.A2))
                    path.write_text(json.dumps(m))

    def test_stream_and_boundary(self):
        rows = list(a2.stream(self.root))
        self.assertEqual(len(rows), 828)
        self.assertEqual(rows[80][2]["versionFlag"], "version-uncertain")
        self.assertEqual([tags["runner"] for _, _, tags in rows[120:123]], ["A1", "A1", "A2"])
        self.assertEqual([tags["slot"] for _, _, tags in rows if tags["runnerFlag"]], [121,122,123])
        self.assertEqual(rows[123][0]["status"], "NOT RUN")
        self.assertEqual(rows[0][0]["status"], "interrupted")

    def test_sensitivity_never_splits_blocks(self):
        for keep in a2.subsets().values():
            for slot in range(1,829,3):
                self.assertEqual(len({keep(slot + j) for j in range(3)}), 1)

    def test_no_interim(self):
        with self.assertRaisesRegex(ValueError, "incomplete"):
            a2.analyze_complete(self.root, self.root / "forbidden")
        self.assertFalse((self.root / "forbidden").exists())

    def test_foreign_slot(self):
        (self.paths[-1] / self.plan[121]["runId"]).mkdir()
        with self.assertRaisesRegex(ValueError, "duplicate"):
            a2.layout(self.paths, self.plan)

    def test_wrong_driver(self):
        path = self.paths[-1] / self.plan[122]["runId"] / "manifest.json"
        m = a2.prior.load(path)
        m["driver"] = "d"*64
        path.write_text(json.dumps(m))
        with self.assertRaisesRegex(ValueError, "identity"):
            list(a2.stream(self.root))


if __name__ == "__main__":
    unittest.main()
