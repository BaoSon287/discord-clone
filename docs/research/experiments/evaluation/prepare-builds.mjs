import assert from "node:assert/strict";
import { execFileSync as exec } from "node:child_process";
import { readdirSync, readlinkSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

export const C = "53fd29167589f73d7454c6d533310193f9094bfb";
export const B = "212b18fd0dce7b91bccb4e18d24344c0927ab26b";
export const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const versions = {node:"v24.22.3", chrome:"159.0.8154.60", playwright:"1.65.1"};
export const repo = resolve(import.meta.dirname, "../../../..");
export const sha = b => createHash("sha256").update(b).digest("hex");
const git = (...args) => exec("git",args,{cwd:repo,maxBuffer:64*1024*1024});
export const watchFiles = ["WatchPlayer.tsx","useWatchParty.ts"];
export function check(work) {
  assert.equal(process.version, versions.node);
  assert.equal(exec(chrome,["--version"],{encoding:"utf8"}).trim(),"Google Chrome "+versions.chrome);
  for (const pkg of ["playwright","playwright-core"])
    assert.equal(JSON.parse(readFileSync(join(work,"tools/node_modules",pkg,"package.json"))).version,versions.playwright);
  const lock=JSON.parse(readFileSync(join(work,"tools/package-lock.json")));
  const pins=JSON.parse(readFileSync(new URL("browser-integrity.json",import.meta.url)));
  assert.equal(Object.keys(pins).length,2);
  for(const [pkg,integrity] of Object.entries(pins))assert.equal(Object.entries(lock.packages).find(([key,v])=>key.endsWith("node_modules/"+pkg)&&v.integrity)?.[1].integrity,integrity);
  // Check all tracked runtime inputs, including every SQL file before use.
  for(const rev of [B,C]){
    const entries=git("ls-tree","-r","-z",rev,"--","client","server","shared","package.json","package-lock.json")
      .toString().split("\0").filter(Boolean);
    const base="server/prisma/migrations/";
    const sql=entries.map(line=>line.split("\t")[1]).filter(file=>file.startsWith(base)&&file.endsWith("/migration.sql"));
    assert.deepEqual(readdirSync(join(work,rev,base)).filter(f=>/^\d/.test(f)).sort()
      .map(dir=>base+dir+"/migration.sql"),sql.sort());
    for(const entry of entries){
      const [meta,path]=entry.split("\t");
      const local=join(work,rev,path);
      const content=meta.startsWith("120000 ")?readlinkSync(local,{encoding:"buffer"}):readFileSync(local);
      const object=createHash("sha1").update("blob "+content.length+"\0").update(content).digest("hex");
      assert.equal(object,meta.split(" ")[2],"Archive mismatch "+path);
    }
  }
  const hashes = {};
  for (const rev of [B,C]) for(const file of watchFiles) {
    const path = "client/src/features/watch/"+file;
    const data = readFileSync(join(work,rev,path));
    assert.ok(git("show",rev+":"+path).equals(data));
    hashes[rev.slice(0,7)+"/"+file]=sha(data);
  }
  assert.equal(git("rev-parse",C+"^").toString().trim(),B);
  const paths=git("diff","--name-only",B,C).toString().trim().split("\n");
  assert.equal(paths.length,4);
  assert.ok(paths.every(p=>/^client\/src\/features\/watch\/(WatchPlayer|useWatchParty)(\.test)?\.tsx?$/.test(p)));
  for(const f of ["package-lock.json","shared/src/contracts/watch.ts","server/src/modules/watch/watch.service.ts"])
    assert.ok(git("show",C+":"+f).equals(readFileSync(join(work,C,f))));
  return hashes;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const work=resolve(process.argv[2]);
  assert.ok(!work.startsWith(repo+"/") && !existsSync(work));
  mkdirSync(work,{mode:0o700});
  for(const rev of [B,C]) {
    const cwd=join(work,rev);
    mkdirSync(cwd);
    exec("tar",["-xf","-"],{cwd,input:git("archive",rev)});
  }
  const tools=join(work,"tools");
  mkdirSync(tools);
  exec("npm",["install","--prefix",tools,"--ignore-scripts","--no-audit","--no-fund","--save-exact","playwright@"+versions.playwright],{cwd:tools,stdio:"inherit"});
  const hashes=check(work);
  const cwd=join(work,C);
  const env={...process.env,DATABASE_URL:"postgresql://127.0.0.1:1/discord_clone_test",TEST_DATABASE_URL:""};
  for(const args of [["ci","--engine-strict","--no-audit","--no-fund"],["run","check"]])
    exec("npm",args,{cwd,env,stdio:"inherit"});
  writeFileSync(join(work,"verified.json"),JSON.stringify({versions,hashes}));
  console.log("Verified archives",hashes);
}
