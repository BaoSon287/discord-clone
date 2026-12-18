"""Real Python controller, Node child, files, seals and checkpoints. No DB or official writes."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from ledger import Ledger, sha, load

HERE = Path(__file__).resolve().parent
RUNTIME = HERE.parent / "evaluation-runtime-a2.1"
sys.path.insert(0, str(RUNTIME))
from supervisor import supervise, batch_size


class Integration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan = json.loads(subprocess.check_output(["node", RUNTIME / "schedule.mjs", "official"]))

    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in ("raw", "seals", "checkpoints"):
            (self.root / name).mkdir()
        (self.root / "TEST_ONLY").write_text("temporary fixture")
        (self.root / "manifest.json").write_text("{}")
        (self.root / "raw/schedule.json").write_text(json.dumps(self.plan))
        self.stop = self.root / "STOP"
        self.ledger = Ledger(self.root, self.plan, lambda m: self.assertIn(m["status"], ["failed", "recorded"]),
                             lambda: self.assertEqual(load(self.root/"raw/schedule.json"), self.plan), "fixture")
        self.batches, self.log = [], []

    def node(self, limit, mode):
        return subprocess.Popen(["node", HERE / "test-batches.mjs", self.root, str(limit), mode],
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)

    def drive(self, mode="normal"):
        self.stop.unlink(missing_ok=True)
        children = []

        def launch(limit):
            child = self.node(limit, mode)
            children.append(child)
            self.batches.append(limit)
            return child

        supervise(self.plan, check=lambda: self.assertTrue((self.root / "TEST_ONLY").exists()),
                  prefix=self.ledger.prefix, checkpoint=self.ledger.checkpoint, stop=self.stop,
                  launch=launch, transition=self.log.append, progress=lambda: None, report=lambda rows: None)
        for child in children:
            _, error = child.communicate()
            self.assertEqual(child.returncode, {"failure": 1, "review": 1, "interrupted": 7}.get(mode, 0), error)
        return self.ledger.prefix(True)

    def test_two_whole_blocks(self):
        self.assertEqual(self.drive(), 129)
        self.assertEqual(self.batches, [3, 3])
        self.assertEqual([x.split(" · ")[1] for x in self.log[:2]], ["slots 124–126", "slots 127–129"])
        for n in (123, 126, 129):
            self.assertEqual(len(load(self.root / f"checkpoints/{n}.json")["seals"]), n - 123)

    def test_stop_after_first_then_second_and_resume(self):
        self.assertEqual(self.drive("pause"), 124)
        self.assertIn("PAUSED", self.log[-1])
        before = {p: (p.stat().st_mtime_ns, sha(p)) for p in self.root.rglob("*") if p.is_file() and p != self.stop}
        self.assertEqual(self.drive("pause"), 125)
        self.assertEqual(self.drive(), 129)
        self.assertEqual(self.batches, [3, 2, 1, 3])
        for f, attrs in before.items():
            self.assertEqual((f.stat().st_mtime_ns, sha(f)), attrs)

    def test_cross_boundary_rejected_before_open(self):
        self.assertEqual(self.drive("pause"), 124)
        self.stop.unlink()
        job = self.node(3, "normal")
        _, error = job.communicate()
        self.assertNotEqual(job.returncode, 0)
        self.assertIn("do not cross a block", error)
        self.assertEqual(self.ledger.prefix(True), 124)

    def test_review_stop(self):
        self.assertEqual(self.drive("review"), 124)
        self.assertIn("REVIEW", self.log[-1])

    def test_failed_no_retry(self):
        self.assertEqual(self.drive("failure"), 124)
        self.assertIn("REVIEW", self.log[-1])
        self.assertEqual(self.drive(), 129)
        self.assertEqual(load(self.root/"raw"/self.plan[123]["runId"]/"manifest.json")["status"], "failed")

    def test_interruption(self):
        self.assertEqual(self.drive("interrupted"), 124)
        self.assertIn("REVIEW", self.log[-1])
        self.assertEqual(self.drive(), 129)
        self.assertFalse((self.root/"raw"/self.plan[123]["runId"]/"manifest.json").exists())

    def test_gap_and_tamper(self):
        self.assertEqual(self.drive("pause"), 124)
        path = self.root / "raw" / self.plan[123]["runId"]
        path.rename(self.root/"hidden")
        with self.assertRaisesRegex(ValueError, "missing raw"):
            self.ledger.prefix(True)
        (self.root/"hidden").rename(path)
        (path/"events.jsonl").write_text("unexpected")
        with self.assertRaisesRegex(ValueError, "event hash"):
            self.ledger.prefix(True)

    def test_supervisor_all_cursors(self):
        for cursor in range(len(self.plan)):
            self.assertEqual(batch_size(self.plan, cursor), 3 - cursor % 3)
        with self.assertRaises(ValueError):
            batch_size(self.plan, 828)
        self.assertEqual(batch_size([dict(blockId=k) for k in "xyyy"], 1), 3)


if __name__ == "__main__":
    unittest.main()
