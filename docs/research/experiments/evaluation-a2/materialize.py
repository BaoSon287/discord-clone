"""Build a fresh A2 from the verified A1 runtime, without modifying either parent."""
import json
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
A1 = HERE.parent / "evaluation-runtime-a1"
DEST = HERE.parent / "evaluation-runtime-a2"
sys.path.insert(0, str(HERE.parent / "evaluation-a1"))
from build import ROOT, verify_release
from browser import digest, require

PARENT = "3ee89cb18a69aaf7b7bc34dedf858955ec788e970d91c3aba44134b8591e831c"
NAME = "s7-evaluation-1.0.0-rc2-a2"


def change(file, replacements):
    text = (A1 / file).read_text()
    for old, new in replacements:
        require(text.count(old) == 1, file + " anchor: " + old)
        text = text.replace(old, new)
    (DEST / file).write_text(text)


def materialize():
    require(digest(A1 / "release.json") == PARENT, "A1")
    verify_release()
    shutil.copytree(A1, DEST, ignore=shutil.ignore_patterns("__pycache__", "release.json"))
    for name in ("readiness.mjs", "trials.mjs", "preflight.mjs", "AMENDMENT.md", "readiness.test.mjs"):
        shutil.copyfile(HERE / name, DEST / name)
    change("freeze.mjs", [
        ('release:"s7-evaluation-1.0.0-rc2-a1"', f'release:"{NAME}"'),
        (json.loads((A1 / "release.json").read_text())["parent"], PARENT),
        ("firstSlot:82", "firstSlot:123"),
    ])
    change("prepare-builds.mjs", [("s7-evaluation-1.0.0-rc2-a1", NAME)])
    change("scenario.mjs", [
        ('import {ui,now}', 'import {enter} from "./readiness.mjs";\nimport {ui,now}'),
        ('  const incident=', '''  const prefix=plan.mode==="readiness"&&plan.purpose==="entry-only";
  const trace=(p,point)=>record("p"+(pages.indexOf(p)+1),{kind:"diagnostic",point});
  const incident='''),
        ('    await p.goto', '    trace(p,"navigate");\n    await p.goto'),
        ('    await click(p,"General Voice");', '''    trace(p,"voice-click");
    await click(p,"General Voice");'''),
        ('{exact:true}).waitFor();', '{exact:true}).waitFor();\n    trace(p,"roster");'),
        ('incident||diagnostic?pages', 'incident||diagnostic||prefix?pages'),
        ('''  const join=async p=>{
    await click(p,"Tham gia phiên đang có");
    await center(p);
  };
  phase("party");
  await host.getByPlaceholder("Dán liên kết YouTube").fill("M7lc1UVf-VE");
  await click(host,"Bắt đầu xem chung");
  await center(host);''', '''  const join=p=>enter(p,p===host,point=>trace(p,point));
  phase("party");
  await join(host);'''),
        ('  await Promise.all(initial.map(p=>p.waitForFunction(()=>!!window.lab?.player)));',
         '  // enter() checked readiness within each original deadline.'),
        ('sleep(smoke?2200:10000)', 'sleep(smoke||prefix?2200:10000)'),
        ('  if(plan.purpose==="soak"){', '''  if(prefix){
    await sleep(2200);
    await frame();
    mark("FINISH");
    return;
  }
  if(plan.purpose==="soak"){'''),
    ])
    probe = (HERE / "readiness.mjs").read_text().split("export function observeJoin", 1)[1].split("export function timeLoop", 1)[0]
    change("probes/client.mjs", [
        ("  // R only.", "  (function observeJoin" + probe.rstrip() + ")(lab,log);\n  // R only."),
    ])
    change("run.mjs", [
        ('import {monitor}', '''import {timeLoop,coverage} from "./readiness.mjs";
import {trials,out as preflightRoot} from "./trials.mjs";
import {monitor}'''),
        ('''  assert.equal(plan.mode,"official");
  assert.ok(plan.slot>=82);
  assert.equal(out,resolve(repo,"../raw"));
  assert.deepEqual(plan,schedule("official")[plan.slot-1]);''', '''  if(plan.mode==="readiness"){
    assert.equal(out,join(preflightRoot,"trials"));
    assert.deepEqual(plan,trials()[plan.slot-1]);
  }else{
    assert.equal(plan.mode,"official");
    assert.ok(plan.slot>=123);
    assert.equal(out,resolve(repo,"../raw"));
    assert.deepEqual(plan,schedule("official")[plan.slot-1]);
  }'''),
        ('  assert.equal(release,JSON.parse', '  if(plan.mode==="official")assert.equal(release,JSON.parse'),
        ('meta.step=step;', 'meta.step=step;record("driver",{kind:"diagnostic",point:step});'),
        ('  let interval,watchdog;', '  let interval,watchdog,finishLoop;'),
        ('    lab=await start(ctx);', '    finishLoop=timeLoop(record);\n    lab=await start(ctx);'),
        ('    clearInterval(interval);', '''    const until=now();
    finishLoop?.();
    coverage(events,plan.clients,until,record);
    clearInterval(interval);'''),
        (r'evaluation\/\w+.mjs:\d+', r'evaluation-runtime-a2\/[\w/-]+\.mjs:\d+'),
        ('const remaining=list.slice(81);', 'const remaining=list.slice(122);'),
    ])
    schema = json.loads((A1 / "schema/event.json").read_text())
    props = schema["properties"]
    props["kind"]["enum"].append("diagnostic")
    props.update(connected={"type": "boolean"}, observations={"type": "integer", "minimum": 0},
                 lateTicks={"type": "integer", "minimum": 0})
    schema["allOf"].append({"if": {"properties": {"kind": {"const": "diagnostic"}}},
                            "then": {"required": ["point"]}})
    (DEST / "schema/event.json").write_text(json.dumps(schema, indent=2) + "\n")
    change("tools/validate.py", [(">=82", ">=123"), ("wrong A1", "wrong A2"), ("A1 is", "A2 is")])
    change("tests/test_analysis.py", [("==82", "==123"), ("p=plan[81]", "p=plan[122]")])


def verify():
    parent, release = [json.loads((d / "release.json").read_text()) for d in (A1, DEST)]
    require(digest(A1 / "release.json") == PARENT and release["parent"] == PARENT, "lineage")
    for field in ("adapters", "trees", "B", "C", "scheduleSha256", "runs", "blocks", "seed"):
        require(release[field] == parent[field], field)
    require(release["versions"] == dict(parent["versions"], release=NAME), "browser")
    require(digest(HERE / "release.json") == digest(DEST / "release.json"), "lock")
    subprocess.run(["node", DEST / "freeze.mjs", "verify", ROOT / "work"], check=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["install"]:
        materialize()
        shutil.copyfile(HERE / "release.json", DEST / "release.json")
    else:
        require(sys.argv[1:] == ["verify"], "install or verify")
    verify()
