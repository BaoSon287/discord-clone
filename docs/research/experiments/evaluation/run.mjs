import {mkdirSync,readFileSync,writeFileSync,existsSync,appendFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {now,start} from "./lab.mjs";
import {schedule} from "./schedule.mjs";
import {repo,B,C,versions,check,sha} from "./prepare-builds.mjs";
import {scenario} from "./scenario.mjs";
import {monitor} from "./probes/driver.mjs";

const save=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+"\n",{flag:"wx"});
export function reserve(out,plan){
  const path=join(out,plan.runId);
  if(existsSync(path))return null;
  mkdirSync(path);
  save(join(path,"attempt.json"),plan);
  return path;
}
import {digest,verify} from "./freeze.mjs";
export {digest};
export async function run(work,out,plan){
  assert.ok(plan.mode==="readiness"||plan.mode==="preflight"||plan.mode==="official"&&process.env.S7_APPROVED==="828-approved");
  assert.deepEqual(plan,schedule(plan.mode)[plan.slot-1]);
  if(existsSync(join(out,plan.runId)))return;
  if(plan.mode==="official")verify(work);
  const path=reserve(out,plan);
  if(!path)return;
  const events=[],dispose=[],started=now();
  const meta={schemaVersion:1,...plan,started,versions,driver:digest(),commit:plan.arm==="B"?B:C};
  const phase=step=>{meta.step=step;console.log(plan.slot,step);};
  let sealed=false,lab,reason;
  const record=(peer,data)=>{
    if(sealed)return;
    const arrived=now();
    const e={runId:plan.runId,eventId:events.length+1,peer,t:arrived,...data,arrived};
    events.push(e);
    appendFileSync(join(path,"events.jsonl"),JSON.stringify(e)+"\n");
  };
  const resource=monitor(out);
  const tick=()=>{const r=resource();record("driver",r);return r;};
  const controller=new AbortController();
  let stop;
  const cancelled=new Promise((_,reject)=>{stop=()=>{controller.abort();reject(Error("stopped"));};});
  cancelled.catch(()=>{});
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
  let interval,watchdog;
  let pressureTicks=0;
  try{
    phase("resources");
    const r=tick();
    if(r.pressure!==1||r.freeGiB<15)throw Error("capacity");
    const ctx={work,plan,meta,dispose,events,phase,record};
    lab=await start(ctx);
    watchdog=setTimeout(stop,plan.purpose==="soak"?1150000:240000);
    interval=setInterval(()=>{
      const current=tick();
      pressureTicks=current.pressure>1?pressureTicks+1:0;
      if(current.freeGiB<10||pressureTicks>=4){reason="capacity";stop();}
    },1500);
    await Promise.race([scenario({...ctx,...lab,signal:controller.signal}),cancelled]);
    meta.status="recorded";
  }catch(err){
    meta.status="failed";
    reason??=err.name==="TimeoutError"?"timeout":/^(baseline|capacity|unavailable|clock|unaccepted|stopped|HTTP-\d+)$/.test(err.message)?err.message:"setup-or-driver";
    console.warn(reason,err.name,err.stack?.split("\n").filter(l=>/evaluation\/\w+.mjs:\d+/.test(l)).map(l=>l.match(/\w+.mjs:\d+/)?.[0]));
  }finally{
    clearInterval(interval);clearTimeout(watchdog);
    process.off("SIGINT",stop);process.off("SIGTERM",stop);
    if(lab){
      try{
        const stats=lab.stats();
        meta.tcpRetrans=lab.retrans();
        for(const lane of stats)record("driver",{kind:"network",...lane});
        if(stats.length!==plan.clients*2||stats.some(s=>!s.packets))reason??="lanes";
      }catch{reason??="gateway";}
    }
    tick();sealed=true;
    for(const fn of dispose.reverse())try{await fn();}catch{reason??="cleanup";}
    if(reason){meta.status="failed";meta.reason=reason;}
    meta.durationMs=now()-started;
    meta.events=events.length;
    meta.eventHash=sha(readFileSync(join(path,"events.jsonl")));
    const ticks=events.filter(e=>e.kind==="timer");
    const lost=ticks.reduce((s,t)=>s+Math.max(0,Math.round(t.delayMs/500)),0);
    meta.loss=lost/(ticks.length+lost||1);
    if(meta.loss>.05)meta.review="scheduler";
    save(join(path,"manifest.json"),meta);
    console.log(plan.runId,meta.status,meta.reason,Math.round(meta.durationMs),meta.events,meta.loss);
  }
  return meta;
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const [workspace,output,mode="preflight",limit="1",first="1"]=process.argv.slice(2);
  assert.ok(mode==="readiness"||mode==="preflight"||mode==="official"&&process.env.S7_APPROVED==="828-approved");
  assert.ok(+first===1||mode!=="official"&&Number.isInteger(+first)&&+first>0);
  assert.ok(+limit>0&&Number.isInteger(+limit));
  const work=resolve(workspace),out=resolve(output);
  assert.ok(!out.startsWith(repo+"/")&&out!==repo&&existsSync(join(work,"verified.json")));
  check(work);
  const list=schedule(mode);
  const locked={driver:digest(),list};
  if(mode==="official") locked.release=verify(work);
  if(!existsSync(out)){mkdirSync(out,{mode:0o700});save(join(out,"schedule.json"),locked);}
  assert.deepEqual(JSON.parse(readFileSync(join(out,"schedule.json"))),locked);
  let n=0;
  for(const plan of list.slice(+first-1)){
    assert.equal(digest(),locked.driver,"driver changed during batch");
    const result=await run(work,out,plan);
    if(!result){
      const manifest=join(out,plan.runId,"manifest.json");
      if(!existsSync(manifest))console.warn(plan.slot,"interrupted: preserved");
      continue;
    }
    if(result.status!=="recorded"||result.review){process.exitCode=1;break;}
    if(++n>=+limit)break;
  }
}
