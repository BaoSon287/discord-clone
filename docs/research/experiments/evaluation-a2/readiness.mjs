import {monitorEventLoopDelay} from "node:perf_hooks";

// One budget per entrance. A zero timeout disables Playwright timeouts.
export async function enter(p, host, trace, now=()=>performance.now()){
  const end=now()+16000;
  function remaining(){
    const ms=Math.floor(end-now());
    if(ms<1)throw Object.assign(Error("entrance deadline"),{name:"TimeoutError"});
    return ms;
  }
  let point="form";
  try{
    trace(point);
    if(host)await p.getByPlaceholder("Dán liên kết YouTube").fill("M7lc1UVf-VE",{timeout:remaining()});
    point="wait-socket";
    trace(point);
    await p.waitForFunction(()=>window.lab?.socket?.connected===true,undefined,{timeout:remaining()});
    point="click";
    trace(point);
    const name=host?"Bắt đầu xem chung":"Tham gia phiên đang có";
    await p.getByRole("button",{name,exact:true}).click({timeout:remaining()});
    point="iframe";
    trace(point);
    await p.locator("iframe").first().evaluate(el=>el.scrollIntoView({block:"center"}),undefined,{timeout:remaining()});
    point="player";
    trace(point);
    await p.waitForFunction(()=>!!window.lab?.player,undefined,{timeout:remaining()});
    remaining();
    trace("entered");
  }catch(error){
    trace("failed-"+point);
    throw error;
  }
}

// Serialized into the page with the existing probe. Never pass credentials,
// resource IDs, form contents or acknowledgement payloads to the recorder.
export function observeJoin(lab,log){
  const seen=new WeakSet();
  const status=()=>!!lab.socket?.connected;
  const trace=(point,extra={})=>log("diagnostic",{point,connected:status(),...extra});
  document.addEventListener("click",event=>{
    const label=event.target.closest?.("button")?.textContent?.trim();
    if(label==="Bắt đầu xem chung"||label==="Tham gia phiên đang có")
      trace(label==="Bắt đầu xem chung"?"host-click":"member-click");
  },true);
  for(const type of ["visibilitychange","freeze","resume"])
    document.addEventListener(type,()=>trace(type,{hidden:document.hidden}));
  const connect=lab.connect;
  lab.connect=function(socket){
    connect.call(this,socket);
    trace("connected");
    if(seen.has(socket))return;
    seen.add(socket);
    socket.on("disconnect",()=>trace("disconnected"));
    const emit=socket.emit;
    socket.emit=function(event,...args){
      if(event==="watch:join"){
        trace("join-emit");
        const ack=args.at(-1);
        if(typeof ack==="function")args[args.length-1]=function(...result){
          trace(result[0]?"join-timeout":"join-ack",{ok:!result[0]&&result[1]?.ok===true});
          return ack.apply(this,result);
        };
      }
      return emit.call(this,event,...args);
    };
  };
}

export function timeLoop(record){
  const h=monitorEventLoopDelay({resolution:20});
  h.enable();
  function sample(){
    record("driver",{kind:"diagnostic",point:"driver-loop",durationMs:h.max/1e6});
    h.reset();
  }
  const id=setInterval(sample,1500);
  return ()=>{clearInterval(id);sample();h.disable();};
}

// Keep the locked loss statistic separate. Tail is time without a delivery
// observed on the driver, never a count of lost frames or packets.
export function coverage(events,n,until,record){
  for(let i=1;i<=n;i++){
    const peer="p"+i;
    const rows=events.filter(e=>e.peer===peer);
    const ready=rows.find(e=>e.kind==="ready")?.arrived??Infinity;
    const play=events.find(e=>e.kind==="marker"&&e.action==="PLAY")?.arrived??Infinity;
    for(const kind of ["timer","sample"]){
      const series=rows.filter(e=>e.kind===kind);
      const split=Math.max(ready,play);
      const last=series.at(-1);
      const first=rows.find(e=>e.kind==="diagnostic"&&e.point==="navigate");
      if(first)record(peer,{kind:"diagnostic",point:kind+"-tail",
        durationMs:Math.max(0,until-(last??first).arrived),observations:series.length});
      for(const [part,subset] of [["startup",series.filter(e=>e.arrived<split)],
                                  ["playback",series.filter(e=>e.arrived>=split)]]){
        let gap=0;
        for(let j=1;j<subset.length;j++)gap=Math.max(gap,subset[j].t-subset[j-1].t);
        record(peer,{kind:"diagnostic",point:kind+"-"+part,observations:subset.length,
          durationMs:gap,lateTicks:subset.filter(e=>e.delayMs>=250).length});
      }
    }
  }
}
