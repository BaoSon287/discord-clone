"""Synthetic archives only. Check the hand-off at slot 124 and reject bad layouts."""
import json
import unittest
from pathlib import Path

import audit
import test_campaign


class Audit(unittest.TestCase):
    def setUp(self):
        base = test_campaign.CampaignTest()
        self.addCleanup(base.doCleanups)
        base.setUp()
        self.root = base.root
        self.plan = base.plan
        self.raw = self.root / "a21/raw"
        self.raw.mkdir(parents=True)
        lock = audit.prior.load(audit.BUILD / "release.json")
        (self.raw / "schedule.json").write_text(json.dumps(
            dict(driver=lock["driver"], release=audit.RELEASE, list=self.plan)))
        row = self.plan[123]
        path = self.raw / row["runId"]
        path.mkdir()
        (path / "attempt.json").write_text(json.dumps(row))
        test_campaign.test_pair.PairTest.fixture(self, row, path)
        self.meta = path / "manifest.json"
        data = audit.prior.load(self.meta)
        data.update(driver=lock["driver"], versions=dict(lock["versions"], releaseSha256=audit.RELEASE))
        self.meta.write_text(json.dumps(data))

    def test_boundary_and_no_analysis(self):
        rows = list(audit.stream(self.root))
        self.assertEqual(rows[122][2]["runnerFlag"], "mixed-runner-version")
        self.assertEqual(rows[122][2]["runner"], "A2")
        self.assertEqual(rows[123][2]["runner"], "A2.1")
        self.assertEqual(rows[123][2]["runnerFlag"], "")
        self.assertEqual(rows[124][0]["status"], "NOT RUN")
        with self.assertRaisesRegex(ValueError, "incomplete"):
            audit.analyze_complete(self.root, self.root / "forbidden")
        self.assertFalse((self.root / "forbidden").exists())

    def test_foreign_attempt(self):
        (self.raw / self.plan[122]["runId"]).mkdir()
        with self.assertRaisesRegex(ValueError, "duplicate"):
            audit.audit(self.root)

    def test_release_drift(self):
        data = audit.prior.load(self.meta)
        data["versions"]["releaseSha256"] = audit.PARENT
        self.meta.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "version"):
            audit.audit(self.root)


if __name__ == "__main__":
    unittest.main()
