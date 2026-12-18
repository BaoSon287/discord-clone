import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {schedule} from "../schedule.mjs";
import {reserve} from "../run.mjs";
import {modules} from "../adapters/versions.mjs";
import {controlled} from "../adapters/controlled-player.mjs";
import {estimate} from "../probes/driver.mjs";
import {check} from "../prepare-builds.mjs";

test("schedule is seeded, paired and balanced",()=>{
  const rows=schedule("official");
  assert.deepEqual(rows,schedule("official"));
  assert.notDeepEqual(rows,schedule("official",42));
  assert.equal(rows.length,828);
  assert.equal(new Set(rows.map(r=>r.runId)).size,828);
  const orders={};
  for(let i=0;i<rows.length;i+=3){
    const g=rows.slice(i,i+3),r=g[0];
    assert.equal(g.map(t=>t.arm).sort().join(""),"ABC");
    assert.ok(g.every(t=>r.blockId===t.blockId&&r.victim===t.victim&&r.seed===t.seed));
    (orders[[r.layer,r.profile,r.clients]]??=[]).push(r.order);
  }
  assert.equal(Object.keys(orders).length,40);
  for(const list of Object.values(orders)){
    for(const order of new Set(list))assert.equal(list.filter(x=>x===order).length,list.length===24?4:1);
    for(let i=0;i<3;i++)assert.equal(list.filter(x=>x[i]==="C").length,list.length/3);
  }
});
test("partial attempt is immutable on resume",()=>{
  const dir=mkdtempSync(join(tmpdir(),"study-"));
  try{
    const [a,b]=schedule();
    const path=reserve(dir,a);
    assert.equal(reserve(dir,a),null);
    assert.deepEqual(JSON.parse(readFileSync(join(path,"attempt.json"))),a);
    assert.ok(reserve(dir,b));
  }finally{rmSync(dir,{recursive:true});}
});
test("driver clock handles processing time and path asymmetry",()=>{
  assert.deepEqual(estimate({t0:100,t1:119,t2:124,t3:113}),{delta:15,bound:5});
  const m=estimate({t0:0,t1:19,t2:20,t3:11});
  assert.ok(Math.abs(m.delta-15)<=m.bound);
});
test("independent oscillator, asynchronous hold and callbacks",()=>{
  let time=0;
  const pending=[],states=[];
  const tick=t=>{time=t;while(pending.length&&pending[0][0]<=t)pending.shift()[1]();};
  const Player=controlled({now:()=>time,later:(fn,ms)=>pending.push([time+ms,fn]),ppm:100,latency:50,
    mount:()=>({remove(){}}),hold:()=>6000});
  const p=new Player(null,{videoId:"M7lc1UVf-VE",events:{onReady(){},onStateChange:e=>states.push(e.data)}});
  tick(50);p.playVideo();tick(100);tick(1100);
  assert.equal(p.getCurrentTime(),1.0001);
  p.seekTo(600);tick(6000);assert.equal(p.getPlayerState(),3);
  tick(6050);tick(7050);assert.equal(p.getCurrentTime(),601.0001);
  p.pauseVideo();tick(7100);const t=p.getCurrentTime();tick(8000);assert.equal(p.getCurrentTime(),t);
  assert.deepEqual(states,[1,3,1,2]);
  p.playVideo();p.destroy();tick(8200);assert.equal(states.length,4);
});
test("pinned builds expose distinct algorithms",()=>{
  const work=process.env.S7_WORK;
  assert.ok(work,"set S7_WORK to the verified archives");
  check(work);
  for(const arm of "ABC"){
    const mods=modules(work,arm);
    for(const {hashes:h} of Object.values(mods))assert.equal(h.original===h.adapter,arm!=="A");
    const player=mods["WatchPlayer.tsx"].code;
    assert.match(player,arm==="A"?/const driftCorrection = false/:arm==="B"?/driftCorrection = stable &&/:/Math.sign\(previousDrift\)/);
    assert.equal(mods["useWatchParty.ts"].code.includes('accept(state, "heartbeat")'),arm!=="A");
    assert.match(player,/instance.seekTo/);
  }
});

test("readiness and official slots are disjoint, R4 uses the same seed and victim for all arms",()=>{
  const planned=schedule("official");
  const pilot=schedule("readiness");
  const ids=new Set(planned.map(r=>r.runId));
  assert.ok(pilot.every(r=>r.mode==="readiness"&&!ids.has(r.runId)));
  const block=pilot.filter(r=>r.purpose==="paired");
  assert.equal(block.length,3);
  assert.equal(new Set(block.map(r=>r.seed)).size,1);
  assert.ok(block.every(r=>r.victim===1&&r.clients===4&&r.network.responseMs===3700));
  assert.equal(block.map(r=>r.arm).sort().join(""),"ABC");
  assert.deepEqual(pilot,schedule("readiness"));
  for(const profile of ["R","F"]){
    const target=planned.filter(r=>r.layer==="controlled"&&r.profile===profile);
    assert.equal(new Set(target.map(r=>r.blockId)).size,48);
    for(const n of [4,6])assert.equal(target.filter(r=>r.clients===n).length,72);
  }
});

test("negative control preserves the exact adapter and changes only transport routing",()=>{
  const work=process.env.S7_WORK;
  for(const arm of "ABC"){
    const full=modules(work,arm);
    const minimal=modules(work,arm,true);
    for(const file of Object.keys(full)){
      assert.equal(minimal[file].hashes.adapter,full[file].hashes.adapter);
      assert.notEqual(minimal[file].hashes.probe,full[file].hashes.probe);
      assert.doesNotMatch(minimal[file].code,/window\.lab\.(log|snapshot|connect|wrap|clock)/);
    }
    assert.equal(minimal["WatchPlayer.tsx"].hashes.probe,minimal["WatchPlayer.tsx"].hashes.adapter);
    assert.match(minimal["useWatchParty.ts"].code,/io\(window.lab.url, \{ transports:\["websocket"\]/);
  }
});
