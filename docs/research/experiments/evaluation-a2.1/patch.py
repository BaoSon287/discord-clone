"""Create an isolated A2.1 runtime from a verified, immutable A2 parent."""
import json
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "evaluation-a2"))
import materialize as parent
from browser import digest, require

BASE = parent.DEST
BUILD = HERE.parent / "evaluation-runtime-a2.1"
PARENT = "63f5876bd62b17668577b753fcac82fd964128c9df5680925656fba6c618d6be"
NAME = parent.NAME + ".1"


def edit(file, *pairs):
    text = (BASE / file).read_text()
    for old, new in pairs:
        require(text.count(old) == 1, f"wrong source in {file}: {old}")
        text = text.replace(old, new)
    (BUILD / file).write_text(text)


def install():
    parent.verify()
    require(digest(BASE / "release.json") == PARENT, "parent")
    shutil.copytree(BASE, BUILD, ignore=shutil.ignore_patterns("release.json", "__pycache__"))
    for name in ("batch.mjs", "supervisor.py", "AMENDMENT.md"):
        shutil.copyfile(HERE / name, BUILD / name)
    edit("freeze.mjs", (parent.NAME, NAME), (parent.PARENT, PARENT), ("firstSlot:123", "firstSlot:124"))
    edit("prepare-builds.mjs", (parent.NAME, NAME))
    edit("tools/validate.py", (">=123", ">=124"), ("wrong A2", "wrong A2.1"), ("A2 is", "A2.1 is"))
    edit("tests/test_analysis.py", ("==123", "==124"), ("p=plan[122]", "p=plan[123]"))
    tail = (BASE / "run.mjs").read_text().split("  let n=0;\n  const remaining=list.slice(122);")
    require(len(tail) == 2 and "3-next%3" in tail[1], "CLI anchor")
    edit("run.mjs", ('import {monitor}', 'import {executeBatch} from "./batch.mjs";\nimport {monitor}'),
         ("plan.slot>=123", "plan.slot>=124"), ("evaluation-runtime-a2", r"evaluation-runtime-a2\.1"),
         ("  let n=0;\n  const remaining=list.slice(122);" + tail[1], '''  const outcome=await executeBatch({
    list,firstSlot:124,out,limit,stop:resolve(repo,"../../STOP"),
    execute:plan=>{
      assert.equal(digest(),locked.driver,"driver changed during batch");
      return run(work,out,plan);
    }
  });
  if(outcome==="review")process.exitCode=1;
}
'''))


def verify():
    require(digest(BASE / "release.json") == PARENT, "parent")
    require(digest(BUILD / "release.json") == digest(HERE / "release.json"), "release")
    a, b = [json.loads((d / "release.json").read_text()) for d in (BASE, BUILD)]
    require(b["parent"] == PARENT and b["firstSlot"] == 124 and b["release"] == NAME, "boundary")
    require(b["versions"] == dict(a["versions"], release=NAME), "browser")
    for name in ("seed", "blocks", "runs", "scheduleSha256", "trees", "B", "C", "adapters"):
        require(a[name] == b[name], name)
    changes = {k for k in a["files"].keys() | b["files"].keys() if a["files"].get(k) != b["files"].get(k)}
    require(changes == {"AMENDMENT.md", "freeze.mjs", "prepare-builds.mjs", "run.mjs",
                        "tools/validate.py", "tests/test_analysis.py", "batch.mjs", "supervisor.py"}, "scope")
    subprocess.run(["node", BUILD / "freeze.mjs", "verify", parent.ROOT / "work"], check=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["install"]:
        install()
        shutil.copyfile(HERE / "release.json", BUILD / "release.json")
    else:
        require(sys.argv[1:] == ["verify"], "install or verify")
    verify()
