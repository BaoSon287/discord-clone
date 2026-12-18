import {setTimeout as wait} from "node:timers/promises";
import {controlled} from "./adapters/controlled-player.mjs";
import {install} from "./probes/client.mjs";
import {calibrate} from "./probes/driver.mjs";
import {ui,now} from "./lab.mjs";
const button=(p,name)=>p.getByRole("button",{name,exact:true});
const center=p=>p.locator("iframe").first().evaluate(el=>el.scrollIntoView({block:"center"}));
const click=(p,name)=>button(p,name).click();
export async function scenario(ctx){
  const sleep=ms=>wait(ms,undefined,{signal:ctx.signal});
  const {plan,record,phase,dispose,meta,browser,tokens,serverId,events}=ctx;
  const {clients,network,victim,profile}=plan;
  const real=plan.layer==="real-youtube",smoke=plan.mode==="preflight";
  const diagnostic=plan.mode==="readiness"&&plan.purpose==="network";
  const incident=["R","F"].includes(profile);
  const pages=ctx.pages=[];
  let release=0,actionId=0;
  meta.players=[];
  for(const [i,token] of tokens.entries()){
    const id="p"+(i+1);
    const context=await browser.newContext({viewport:{width:1280,height:900}});
    const p=await context.newPage();
    pages.push(p);
    p.setDefaultTimeout(16000);
    await p.exposeFunction("capture",data=>record(id,data));
    await p.addInitScript(install,{ui,token,url:"http://127.0.0.1:"+(15000+i)});
    const params={latency:65+(plan.seed+i*19)%45,ppm:((plan.seed+i*59)%201)-100};
    meta.players.push(real?{id}:{id,...params});
    if(!real) await p.addInitScript({content:"if(window===top){window.YT={Player:("+controlled.toString()+")({ ..."+JSON.stringify(params)+
      ", now:()=>performance.now(),later:setTimeout.bind(window),hold:()=>window.lab.until,mount(node){let el=document.createElement('iframe');el.style.cssText='width:100%;height:100%';node.replaceWith(el);return el;}})}}"});
    if(real&&profile==="F"&&i===victim)await p.route(/https:\/\/[^/]*\.googlevideo\.com\//,async r=>{
      const delayMs=release-now();
      if(delayMs>0){record("driver",{kind:"media-delay",peer:id,delayMs});await sleep(delayMs);}
      await r.continue().catch(()=>{});
    });
    p.on("pageerror",()=>record(id,{kind:"script-error",t:now()}));
  }
  phase("voice");
  await Promise.all(pages.map(async p=>{
    await p.goto(ui+"/servers/"+serverId,{waitUntil:"domcontentloaded"});
    await click(p,"General Voice");
    await p.getByText(clients+" người trong kênh thoại",{exact:true}).waitFor();
  }));
  const [host]=pages,peer=pages[victim];
  const initial=incident||diagnostic?pages:pages.slice(0,-1);
  const join=async p=>{
    await click(p,"Tham gia phiên đang có");
    await center(p);
  };
  phase("party");
  await host.getByPlaceholder("Dán liên kết YouTube").fill("M7lc1UVf-VE");
  await click(host,"Bắt đầu xem chung");
  await center(host);
  // Five concurrent join requests can exceed WatchAccess's four DB slots.
  for(const page of initial.slice(1))await join(page);
  phase("player");
  await Promise.all(initial.map(p=>p.waitForFunction(()=>!!window.lab?.player)));
  if(real)meta.availableRates=await Promise.all(initial.map(p=>p.evaluate(()=>window.lab.player.getAvailablePlaybackRates?.()??[])));
  await calibrate(ctx,"before");
  let measuring=false;
  async function frame(){
    if(measuring)return;
    measuring=true;
    try{
      await Promise.all(pages.map(async(p,i)=>{
        const peer="p"+(i+1);
        if(real){
          const f=p.frames().find(f=>/youtube.*\/embed\//.test(f.url()));
          if(!f)return;
          const info=await f.evaluate(()=>{
            const v=document.querySelector("video");
            const q=v?.getVideoPlaybackQuality();
            return q?{frames:q.totalVideoFrames,dropped:q.droppedVideoFrames,decodedMs:v.currentTime*1000}:null;
          });
          if(info)record("driver",{kind:"quality",peer,...info});
        }else{
          const measure=await p.evaluate(()=>{
            const v=window.lab.player;
            return v?{t:performance.timeOrigin+performance.now(),state:v.getPlayerState(),observedMs:v.getCurrentTime()*1000}:null;
          });
          if(measure)record(peer,{kind:"direct",...measure});
        }
      }));
    }catch{record("driver",{kind:"frame-gap"});}finally{measuring=false;}
  }
  const timer=setInterval(frame,real?1000:500);
  dispose.push(()=>clearInterval(timer));
  await sleep(smoke?2200:10000);
  if(initial.some((_,i)=>!events.some(e=>e.peer==="p"+(i+1)&&e.kind==="clock")))throw Error("clock");
  function mark(action,extra={}){
    phase(action);
    record("driver",{kind:"marker",action,actionId:++actionId,...extra});
  }
  async function command(action,target){
    if(action==="SEEK")await host.locator('input[type="number"]').fill(String(target));
    if(action==="REPLACE_VIDEO")await host.getByPlaceholder("Dán liên kết YouTube").fill("LXb3EKWsInQ");
    mark(action,{seconds:target});
    const t=now();
    if(profile==="F"&&action==="SEEK"){
      release=now()+network.holdMs;
      await peer.evaluate(ms=>{window.lab.until=performance.now()+ms;window.lab.log("hold",{delayMs:ms});},network.holdMs);
    }
    await click(host,({PLAY:"Phát chung",PAUSE:"Tạm dừng chung",SEEK:"Tua đến vị trí",REPLACE_VIDEO:"Đổi video"})[action]);
    await center(host);
    for(let i=0;i<90;i++){
      const sent=events.find(e=>e.kind==="send"&&e.arrived>=t&&e.action===action);
      if(sent&&events.some(e=>e.kind==="authority"&&e.commandId===sent.commandId))return;
      await sleep(100);
    }
    throw Error("unaccepted");
  }
  await command("PLAY");
  phase("baseline");
  for(let k=0;k<30;k++){
    await sleep(500);
    if(real&&k===5)for(const p of initial)if(await button(p,"Bấm để phát và đồng bộ").isVisible()){
      record("driver",{kind:"gesture"});await click(p,"Bấm để phát và đồng bộ");await center(p);
    }
    if(initial.every((_,i)=>events.filter(e=>e.kind==="sample"&&e.peer==="p"+(i+1)).slice(-2)
      .filter(e=>e.playerState==="playing"&&e.observedVideoId==="M7lc1UVf-VE").length===2))break;
    if(k===29)throw Error("baseline");
  }
  if(plan.purpose==="soak"){
    phase("soak");
    await sleep(455000);
    await calibrate(ctx,"soak-mid");
    await sleep(455000);
  }else await sleep(real&&incident?60000:5000);
  await calibrate(ctx,"mid");
  const reconnect=async()=>{
    mark("RECONNECT");
    await peer.evaluate(cfg=>window.lab.interrupt(cfg),network);
  };
  if(diagnostic){
    // Transport preflight only. Keep complete 10 s windows and the normal clock.
    for(const [action,target] of [["SEEK",120],["PAUSE"],["PLAY"]]){
      await command(action,target);
      await sleep(10400);
    }
  }else if(incident){
    if(profile==="R")await reconnect();
    else {
      await command("SEEK",600);
      await sleep(Math.max(0,release-now()));
      mark("RELEASE",{plannedMs:release});
    }
    await sleep(smoke?12800:20500);
  }else{
    mark("LATE_JOIN");await join(pages.at(-1));await sleep(10400);
    for(const [action,target] of [["PAUSE"],["SEEK",20],["PLAY"],["SEEK",120],["SEEK",30]]){
      await command(action,target);await sleep(10400);
    }
    await reconnect();await sleep(10400);
    await command("REPLACE_VIDEO");await sleep(10400);
    if(real){
      meta.replacement=await Promise.all(pages.map(p=>p.evaluate(()=>{
        const v=window.lab.player;
        return {state:v.getPlayerState(),positionMs:1000*v.getCurrentTime(),rates:v.getAvailablePlaybackRates?.()??[]};
      })));
    }
  }
  await calibrate(ctx,"after");
  await frame();
  mark("FINISH");
}
