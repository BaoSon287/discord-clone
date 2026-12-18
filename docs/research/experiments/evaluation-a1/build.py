"""Materialize a separate A1 runtime in an isolated clone, without editing RC2."""
from pathlib import Path
import json
import shutil
import subprocess
import sys

from browser import EXECUTABLE, LOCK, PRODUCT, RELATIVE, VERSION, digest, require, verify

HERE = Path(__file__).resolve().parent
RC2 = HERE.parent / "evaluation"
BUILD = HERE.parent / "evaluation-runtime-a1"
ROOT = HERE.parents[4]
PARENT = "37e255585ae030c58a4413b02835814a617ba844cf63681577ebcff29bf213a1"
SCHEDULE = "d2f01aedd3c4b9f3e94863f8657d2889583853af8642bc0fd67e24daf06ab2e8"
NAME = "s7-evaluation-1.0.0-rc2-a1"


def patch(name, changes):
    text = (RC2 / name).read_text()
    for before, after in changes:
        require(text.count(before) == 1, f"unexpected RC2 source in {name}: {before}")
        text = text.replace(before, after)
    (BUILD / name).write_text(text)


def materialize():
    require(digest(RC2 / "release.json") == PARENT, "wrong RC2")
    subprocess.run(["node", RC2 / "freeze.mjs", "verify"], check=True)
    verify(ROOT, ROOT / RELATIVE, provision=True)
    shutil.copytree(RC2, BUILD, ignore=shutil.ignore_patterns("__pycache__", "release.json"))
    shutil.copyfile(HERE / "browser.py", BUILD / "browser.py")
    shutil.copyfile(HERE / "AMENDMENT.md", BUILD / "AMENDMENT.md")
    versions = dict(json.loads((RC2 / "release.json").read_bytes())["versions"],
                    chrome=VERSION, browser=PRODUCT, executable=RELATIVE,
                    binarySha256=EXECUTABLE, lockSha256=LOCK, release=NAME)
    patch("prepare-builds.mjs", [
        ('"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"',
         'resolve(import.meta.dirname,"../../../../..",' + json.dumps(RELATIVE) + ')'),
        ('{node:"v24.22.3", chrome:"159.0.8154.60", playwright:"1.65.1"}', json.dumps(versions)),
        ('  assert.equal(exec(chrome,', '''  exec("python3",["-IB",join(import.meta.dirname,"browser.py"),chrome]);
  assert.equal(exec(chrome,'''),
        ('"Google Chrome "+versions.chrome', 'versions.browser+" "+versions.chrome'),
    ])
    patch("freeze.mjs", [
        ('f==="PROTOCOL.md"', 'f==="PROTOCOL.md"||f==="AMENDMENT.md"'),
        ('release:"s7-evaluation-1.0.0-rc2"', f'release:"{NAME}",parent:"{PARENT}",firstSlot:82'),
    ])
    patch("run.mjs", [
        ('  assert.deepEqual(plan,schedule(plan.mode)[plan.slot-1]);', '''  assert.equal(plan.mode,"official");
  assert.ok(plan.slot>=82);
  assert.equal(out,resolve(repo,"../raw"));
  assert.deepEqual(plan,schedule("official")[plan.slot-1]);'''),
        ('  if(plan.mode==="official")verify(work);', '''  const release=verify(work);
  assert.equal(release,JSON.parse(readFileSync(join(out,"schedule.json"))).release);'''),
        ('...plan,started,versions,driver:', '...plan,started,versions:{...versions,releaseSha256:release},driver:'),
        ('  check(work);', '''  assert.equal(mode,"official");
  assert.equal(out,resolve(repo,"../raw"));
  assert.ok(+limit<=3);
  check(work);'''),
        ('  for(const plan of list.slice(+first-1)){', '''  const remaining=list.slice(81);
  let next=0;
  while(next<remaining.length && existsSync(join(out,remaining[next].runId))) next++;
  assert.ok(remaining.slice(next).every(p=>!existsSync(join(out,p.runId))),"gap");
  assert.ok(+limit<=3-next%3,"do not cross a block");
  for(const plan of remaining){'''),
    ])
    patch("tools/validate.py", [
        ("    if plan[0]['mode']=='official':", """    require(plan[0]['mode']=='official', 'A1 is official only')
    if plan[0]['mode']=='official':"""),
        ('versions={"node":"v24.22.3","chrome":"159.0.8154.60","playwright":"1.65.1"}',
         'versions=dict(frozen["versions"],releaseSha256=release)'),
        ("        validate('manifest',meta)", """        validate('manifest',meta)
        require(p['slot']>=82 and meta['versions']==versions,'wrong A1 version or slot')"""),
    ])


    # Preserve the interrupted / corrupt-digest fixture with official-shaped
    # synthetic A1 metadata. No actual campaign directory is accessed.
    patch("tests/test_analysis.py", [
        ("from validate import ROOT,read_suite", "from validate import ROOT,read_suite,load,sha"),
        ("str(ROOT/'schedule.mjs'),'readiness'", "str(ROOT/'schedule.mjs'),'official'"),
        ("            (path/'schedule.json').write_text(json.dumps(dict(driver='a'*64,list=plan)))", """
            frozen=load(ROOT/'release.json')
            release=sha(ROOT/'release.json')
            (path/'schedule.json').write_text(json.dumps(dict(
                driver=frozen['driver'],release=release,list=plan)))
            def target():
                return next(row for row in read_suite(path) if row[0]['slot']==82)"""),
        ("            p=plan[0]", "            p=plan[81]"),
        ("next(read_suite(path))[0]", "target()[0]"),
        ("driver='a'*64,eventHash", "driver=frozen['driver'],eventHash"),
        ("commit='a'*40,versions={}", "commit='a'*40,versions=dict(frozen['versions'],releaseSha256=release)"),
        ("'digest'):next(read_suite(path))", "'digest'):target()"),
    ])


def verify_release():
    rc2, a1 = [json.loads((d / "release.json").read_bytes()) for d in (RC2, BUILD)]
    for key in ("seed", "scheduleSha256", "blocks", "runs", "B", "C", "trees", "adapters"):
        require(a1[key] == rc2[key], key)
    require(a1["scheduleSha256"] == SCHEDULE and a1["parent"] == PARENT, "lineage")
    changed = {p for p, h in rc2["files"].items() if a1["files"].get(p) != h}
    require(changed == {"prepare-builds.mjs", "freeze.mjs", "run.mjs", "tools/validate.py", "tests/test_analysis.py"}, "scope")
    subprocess.run(["node", BUILD / "freeze.mjs", "verify", ROOT / "work"], check=True)


if __name__ == "__main__":
    if sys.argv[1] == "install":
        materialize()
        shutil.copyfile(HERE / "release.json", BUILD / "release.json")
    else:
        require(sys.argv[1] == "verify", "install or verify")
    require(digest(HERE / "release.json") == digest(BUILD / "release.json"), "release mismatch")
    verify_release()
