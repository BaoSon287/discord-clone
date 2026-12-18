"""macOS/APFS CLI preflight. Copy only the verified lab, never official attempts."""
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from patch import BUILD, parent, require, verify

verify()
with TemporaryDirectory(prefix="s7-a21-cli-") as tmp:
    root = Path(tmp).resolve()
    patch = root / "a21"
    patch.mkdir()
    for name in ("runner", "bins", "browser.lock.json"):
        subprocess.run(["cp", "-cR", parent.ROOT / name, patch / name], check=True)
    # A permanent STOP in this private fixture permits selection and validation
    # through the actual Node entry point, but never opens a lab or reserves a slot.
    (root / "STOP").touch(exist_ok=False)
    runtime = patch / BUILD.relative_to(parent.ROOT)
    raw = patch / "raw"
    plan = json.loads(subprocess.check_output(["node", runtime / "schedule.mjs", "official"]))
    def check(closed, size, error=None):
        before = {d.name for d in raw.iterdir()} if raw.exists() else {"schedule.json"}
        process = subprocess.run(["node", runtime / "run.mjs", parent.ROOT / "work",
                                  raw, "official", str(size)], cwd=patch, capture_output=True,
                                 env=dict(os.environ, S7_APPROVED="828-approved"), timeout=45)
        require((process.returncode == 0 if not error else
                 process.returncode != 0 and error in process.stderr.decode()), f"CLI {closed}/{size}")
        require({d.name for d in raw.iterdir()} == before, "unexpected reservation")
        print("closed", closed, "limit", size, error or "valid, stopped before reserve")

    for n in range(123, 130):
        remaining = 3 - n % 3
        check(n, remaining)
        if remaining < 3:
            check(n, remaining+1, "do not cross a block")
        if n < 129:
            d = raw / plan[n]["runId"]
            d.mkdir()
            (d / "attempt.json").write_text(json.dumps(plan[n]))
    (raw / plan[130]["runId"]).mkdir()
    check(129, 3, "gap")
