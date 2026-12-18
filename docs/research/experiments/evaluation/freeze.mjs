import {execFileSync} from "node:child_process";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {B,C,sha,versions,repo,check} from "./prepare-builds.mjs";
import {schedule} from "./schedule.mjs";
import {modules} from "./adapters/versions.mjs";

const base=import.meta.dirname;
const releasePath=join(base,"release.json");
const hashFile=file=>sha(readFileSync(join(base,file)));
const canonical=value=>JSON.stringify(value,null,2)+"\n";
export function digest(){
  const sources=readdirSync(base,{recursive:true}).filter(f=>
    !["tests","tools","schema"].includes(f.split("/")[0])&&f!=="release.json"&&
    (/\.(mjs|json|csv|py|lock)$|Dockerfile$/.test(f)));
  return sha(sources.sort().map(f=>f+":"+hashFile(f)).join("\n"));
}
export function protocol(){
  const files=readdirSync(base,{recursive:true}).filter(f=>f!=="release.json"&&
    (/\.(mjs|json|csv|py|lock)$|Dockerfile$/.test(f)||f==="PROTOCOL.md")).sort();
  const list=schedule("official");
  const tree=rev=>execFileSync("git",["rev-parse",rev+"^{tree}"],{cwd:repo,encoding:"utf8"}).trim();
  return {release:"s7-evaluation-1.0.0-rc2",seed:20261218,versions,B,C,
    trees:{B:tree(B),C:tree(C)},driver:digest(),scheduleSha256:sha(canonical(list)),
    blocks:new Set(list.map(p=>p.blockId)).size,runs:list.length,
    files:Object.fromEntries(files.map(file=>[file,hashFile(file)]))};
}
export function fingerprints(work){
  return Object.fromEntries([..."ABC"].map(arm=>[arm,Object.fromEntries(
    Object.entries(modules(work,arm)).map(([file,m])=>[file,m.hashes]))]));
}
export function verify(work){
  const frozen=JSON.parse(readFileSync(releasePath));
  const {adapters,...expected}=frozen;
  assert.deepEqual(protocol(),expected,"protocol or sources changed");
  if(work){
    check(work);
    assert.deepEqual(fingerprints(work),adapters);
  }
  return sha(readFileSync(releasePath));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [action,folder]=process.argv.slice(2);
  const work=folder&&resolve(folder);
  if(action==="create"){
    check(work);
    writeFileSync(releasePath,canonical({...protocol(),adapters:fingerprints(work)}),{flag:"wx"});
  }else assert.equal(action,"verify");
  console.log(verify(work));
}
