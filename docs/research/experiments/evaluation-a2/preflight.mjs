import {resolve,join} from "node:path";
import {mkdirSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {trials,out} from "./trials.mjs";
import {run} from "./run.mjs";
import {repo} from "./prepare-builds.mjs";

if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const work=resolve(repo,"../work");
  const list=trials();
  const dir=join(out,"trials");
  mkdirSync(dir);
  writeFileSync(join(dir,"plan.json"),JSON.stringify(list,null,2)+"\n",{flag:"wx"});
  for(const plan of list){
    const meta=await run(work,dir,plan);
    assert.ok(meta?.status==="recorded"&&!meta.review,"preflight stopped: "+plan.runId);
  }
}
