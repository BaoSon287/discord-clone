// Startup-only integration. No official run directory and no official schedule writes.
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {start,ui} from "../evaluation-runtime-a2/lab.mjs";
import {install} from "../evaluation-runtime-a2/probes/client.mjs";
import {monitor} from "../evaluation-runtime-a2/probes/driver.mjs";
import {enter} from "../evaluation-runtime-a2/readiness.mjs";
import {controlled} from "../evaluation-runtime-a2/adapters/controlled-player.mjs";
import {verify} from "../evaluation-runtime-a2/freeze.mjs";
import {repo} from "../evaluation-runtime-a2/prepare-builds.mjs";

const work=resolve(repo,"../work");
const resource=monitor(work);
const ok=()=>{const r=resource();assert.ok(r.freeGiB>=15&&r.pressure===1);};
const button=(p,name)=>p.getByRole("button",{name,exact:true}).click();
const plan={clients:2,arm:"A",network:{delay:150},seed:1493297988};
async function fixture(guard){
  ok();
  const dispose=[],events=[],pages=[],release=[];
  const record=(id,e)=>events.push({id,...e});
  try{
    const {browser,tokens,serverId}=await start({work,plan,dispose,record,phase:()=>{},meta:{}});
    for(const [i,token] of tokens.entries()){
      const c=await browser.newContext({viewport:{width:1280,height:900}});
      const p=await c.newPage();
      pages.push(p);
      p.setDefaultTimeout(16000);
      const url="http://127.0.0.1:"+(15000+i);
      await p.routeWebSocket(u=>u.port===String(15000+i),ws=>{
        const relay=ws.connectToServer();
        relay.onMessage(msg=>{
          if(typeof msg==="string"&&msg.startsWith("40")){
            release[i]=()=>ws.send(msg);
          }else ws.send(msg);
        });
      });
      await p.exposeFunction("capture",e=>record(i,e));
      await p.addInitScript(install,{token,url,ui});
      await p.addInitScript({content:"if(window===top)window.YT={Player:("+controlled.toString()+
        ")({now:()=>performance.now(),later:setTimeout.bind(window),ppm:0,latency:80,hold:()=>0,"+
        "mount(node){const f=document.createElement('iframe');node.replaceWith(f);return f;}})}"});
    }
    await Promise.all(pages.map(async p=>{
      await p.goto(ui+"/servers/"+serverId,{waitUntil:"domcontentloaded"});
      await button(p,"General Voice");
      await p.getByText("2 người trong kênh thoại",{exact:true}).waitFor();
    }));
    for(const [i,p] of pages.entries()){
      if(!guard&&i)break;
      const end=performance.now()+16000;
      while(!release[i]&&performance.now()<end)await new Promise(r=>setTimeout(r,10));
      assert.equal(typeof release[i],"function");
      assert.equal(await p.evaluate(()=>!!window.lab.socket?.connected),false);
      const timer=setTimeout(release[i],450);
      try{
        if(guard)await enter(p,i===0,()=>{});
        else{
          await p.getByPlaceholder("Dán liên kết YouTube").fill("M7lc1UVf-VE");
          await button(p,"Bắt đầu xem chung");
          await assert.rejects(p.locator("iframe").first().waitFor({timeout:16000}),{name:"TimeoutError"});
        }
      }finally{clearTimeout(timer);}
      const peer=events.filter(e=>e.id===i);
      const clicks=peer.filter(e=>e.point===(i?"member-click":"host-click"));
      assert.equal(clicks.length,1);
      assert.equal(clicks[0].connected,guard);
      const connect=peer.find(e=>e.kind==="connect");
      assert.ok(connect);
      assert.equal(peer.filter(e=>e.point==="join-emit").length,Number(guard));
      assert.equal(peer.some(e=>e.point==="join-ack"&&e.ok),guard);
      assert.equal(peer.some(e=>e.kind==="ready"),guard);
      console.log({guard,peer:i+1,clickMinusConnectMs:Math.round(clicks[0].t-connect.t)});
    }
  }finally{for(const fn of dispose.reverse())await fn();}
}
try{
  verify(work);
  await fixture(false);
  await fixture(true);
}catch(err){
  console.error(err.name,err.stack?.split("\n").filter(l=>l.includes("browser-race.mjs:")).map(l=>l.match(/mjs:\d+/)?.[0]));
  process.exitCode=1;
}
