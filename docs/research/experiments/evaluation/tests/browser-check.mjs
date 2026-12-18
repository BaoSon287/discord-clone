// Only synthetic actors and a controlled player. Results never enter contrasts.
import {mkdirSync,appendFileSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
import {start,ui,now,integration} from "../lab.mjs";
import {check,repo} from "../prepare-builds.mjs";
import {controlled} from "../adapters/controlled-player.mjs";
import {install} from "../probes/client.mjs";
import {monitor} from "../probes/driver.mjs";

const [workArg,mode,path]=process.argv.slice(2);
const work=resolve(workArg);
check(work);
const button=(p,name)=>p.getByRole("button",{name,exact:true}).click();
async function exercise(host,member,events){
  // Intercept one delivered command ACK, leaving normal server and transport
  // timeouts in place. A member issues the superseding command before retry.
  await host.evaluate(()=>{
    const s=window.lab.socket, original=s.onack.bind(s);
    const seen=[];
    s.on("watch:state",state=>seen.push(state));
    s.onack=packet=>{
      if(!window.held && packet.data?.[0]?.data?.lastCommand?.action==="PLAY"){
        window.held=()=>original(packet);
        return;
      }
      return original(packet);
    };
    window.replay=()=>{
      const old=seen.find(x=>x.revision===1),last=seen.find(x=>x.revision===2);
      if(!old||!last)throw Error("states");
      const send=(name,state)=>s.listeners(name)[0](state);
      send("watch:state",old);
      send("watch:heartbeat",old);
      send("watch:state",{...last,isPlaying:true,serverNowMs:old.serverNowMs-1});
      send("watch:state",{...old,partyId:"previous",revision:500});
      window.held();
    };
  });
  await button(host,"Phát chung");
  await host.waitForFunction(()=>!!window.held);
  await member.waitForFunction(()=>window.player.getPlayerState()===1);
  await button(member,"Tạm dừng chung");
  await host.waitForFunction(()=>window.player.getPlayerState()===2);
  for(let i=0;i<150&&!events.some(e=>e.kind==="send"&&e.retry);i++)await sleep(100);
  await sleep(500);
  await host.evaluate(()=>window.replay());
  await sleep(1200);
  const sends=events.filter(e=>e.kind==="send"&&e.action==="PLAY");
  assert.equal(sends.length,2);
  assert.equal(sends[0].commandId,sends[1].commandId);
  assert.ok(events.some(e=>e.kind==="ack-timeout"&&e.commandId===sends[0].commandId));
  assert.ok(events.some(e=>e.kind==="ack"&&e.ok&&e.commandId===sends[0].commandId));
  assert.deepEqual(events.filter(e=>e.kind==="authority").map(e=>e.revision),[0,1,2]);
  const discarded=events.filter(e=>e.kind==="stale").length;
  assert.ok(discarded>=3);
  for(const peer of ["p1","p2"]){
    const last=events.filter(e=>e.peer===peer&&e.kind==="sample").slice(-2);
    assert.equal(last.length,2);
    assert.ok(last.every(e=>e.revision===2&&e.playerState==="paused"));
  }
  return {retryMs:sends[1].t-sends[0].t,discarded,revision:2,paused:true};
}

async function session(root,label,minimal){
  const dir=join(root,label);
  mkdirSync(dir);
  const events=[],dispose=[];
  const record=(peer,data)=>{
    const e={peer,...data,arrived:now()};
    events.push(e);
    appendFileSync(join(dir,"events.jsonl"),JSON.stringify(e)+"\n");
  };
  const plan={clients:2,arm:"C",network:{delay:0},seed:20261218,minimal};
  const meta={label,mode,plan,status:"failed"};
  const phase=step=>{meta.step=step;};
  const resource=monitor(dir);
  try{
    assert.equal(resource().pressure,1);
    const {browser,tokens,serverId,stats}=await start({work,plan,dispose,record,phase,meta});
    const pages=[],sessions=[];
    for(const [i,token] of tokens.entries()){
      const ctx=await browser.newContext({viewport:{width:1280,height:900}});
      const p=await ctx.newPage();
      pages.push(p);
      p.setDefaultTimeout(18000);
      if(!minimal)await p.exposeFunction("capture",data=>record("p"+(i+1),data));
      await p.addInitScript(minimal?({token,url,ui})=>{
        if(top!==window||location.origin!==ui)return;
        sessionStorage.setItem("accessToken",token);
        sessionStorage.setItem("voice:self-muted","true");
        window.lab={url};
      }:install,{ui,token,url:"http://127.0.0.1:"+(15000+i)});
      await p.addInitScript({content:"if(window===top){const Player=("+controlled.toString()+")({now:()=>performance.now(),later:setTimeout.bind(window),ppm:0,latency:80,hold:()=>0,mount(node){const f=document.createElement('iframe');f.style.cssText='width:100%;height:100%';node.replaceWith(f);return f;}});window.YT={Player:class extends Player{constructor(...args){super(...args);window.player=this;}}}}"});
      const session=await ctx.newCDPSession(p);
      await session.send("Performance.enable");
      sessions.push(session);
      await p.goto(ui+"/servers/"+serverId,{waitUntil:"domcontentloaded"});
      await button(p,"General Voice");
    }
    phase("watch");
    const [host,member]=pages;
    for(const p of pages)await p.getByText("2 người trong kênh thoại",{exact:true}).waitFor();
    await host.getByPlaceholder("Dán liên kết YouTube").fill("M7lc1UVf-VE");
    await button(host,"Bắt đầu xem chung");
    for(const p of pages){
      if(p===member)await button(p,"Tham gia phiên đang có");
      await p.locator("iframe").first().evaluate(el=>el.scrollIntoView({block:"center"}));
      await p.waitForFunction(()=>window.player?.getPlayerState()===5);
    }
    await sleep(2000);
    phase(mode);
    if(mode==="faults"){
      meta.result=await exercise(host,member,events);
    }else{
      await button(host,"Phát chung");
      await Promise.all(pages.map(p=>p.waitForFunction(()=>window.player.getPlayerState()===1)));
      await sleep(1000);
      const read=()=>Promise.all(sessions.map(async s=>Object.fromEntries(
        (await s.send("Performance.getMetrics")).metrics.map(m=>[m.name,m.value]))));
      const before=await read(),t=now(),cpu=process.cpuUsage();
      const positions=[];
      for(let k=1;k<=30;k++){
        await sleep(Math.max(0,t+k*500-now()));
        const samples=await Promise.all(pages.map(p=>p.evaluate(()=>({
          t:performance.now(),ms:window.player.getCurrentTime()*1000,state:window.player.getPlayerState()}))));
        positions.push(samples);
        if(!minimal)for(const [i,v] of samples.entries())record("p"+(i+1),{kind:"direct",...v});
        if(k%3===0){
          const r=resource();
          record("driver",r);
          assert.equal(r.pressure,1);
        }
      }
      const dt=now()-t,cost=process.cpuUsage(cpu),after=await read();
      const delta=key=>before.reduce((acc,r,i)=>acc+after[i][key]-r[key],0);
      assert.ok(positions.flat().every(e=>e.state===1));
      meta.result={dt,taskMs:1000*delta("TaskDuration"),scriptMs:1000*delta("ScriptDuration"),
        driverCpuMs:(cost.user+cost.system)/1000,positions};
    }
    meta.lanes=stats();
    assert.ok(meta.lanes.length===4&&meta.lanes.every(l=>l.packets>0));
    meta.status="recorded";
  }finally{
    for(const fn of dispose.reverse())await fn();
    writeFileSync(join(dir,"result.json"),JSON.stringify(meta,null,2),{flag:"wx"});
    console.log(label,meta.status,meta.step,meta.result?.taskMs);
  }
}
async function main(){
  if(mode==="integration")return integration(work);
  assert.ok(["faults","overhead"].includes(mode));
  const dir=resolve(path);
  assert.ok(dir!==repo&&!dir.startsWith(repo+"/"));
  mkdirSync(dir,{mode:0o700});
  if(mode==="faults")return session(dir,"reorder",false);
  for(const [i,minimal] of [true,false,false,true].entries())
    await session(dir,String(i+1)+(minimal?"-minimal":"-full"),minimal);
}
main().catch(err=>{
  console.error(err.name,err.stack?.split("\n").filter(l=>l.includes("browser-check.mjs:")).map(l=>l.match(/mjs:\d+/)?.[0]));
  process.exitCode=1;
});
