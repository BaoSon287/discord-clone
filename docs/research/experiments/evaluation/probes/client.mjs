export function install({token,url,ui}){
  if (window!==top || location.origin!==ui) return;
  sessionStorage.setItem("accessToken",token);
  sessionStorage.setItem("voice:self-muted","true");
  const now=()=>performance.timeOrigin+performance.now();
  let generation=0,instance=0,serial=0,revision,party,details={},previous=now();
  const clocks=new WeakMap(),parties=new Map();
  function log(kind,data={}){
    window.capture({kind,t:now(),generation,instance,revision,party,...data});
  }
  setInterval(()=>{const t=now();log("timer",{delayMs:t-previous-500,hidden:document.hidden});previous=t;},500);
  const read=p=>({observedMs:p.getCurrentTime()*1000,state:p.getPlayerState()});
  const lab=window.lab={
    url,log,until:0,lagUntil:0,
    connect(socket){this.socket=socket;generation++;log("connect");},
    snapshot(next,source){
      revision=next?.revision;
      if(next&&!parties.has(next.partyId)) parties.set(next.partyId,parties.size+1);
      party=parties.get(next?.partyId);
      log("snapshot",{source,serverNowMs:next?.serverNowMs,commandId:next?.lastCommand?.commandId});
    },
    clock(t0){log("clock-start",{clockId:++serial,t0});return serial;},
    measuredClock(clockId,sample,t0,reply,t3){
      clocks.set(sample,clockId);
      log("clock",{clockId,t0,t1:reply.receivedServerMs,t2:reply.sentServerMs,t3,...sample});
    },
    selected(clock){log("selected",{clockId:clocks.get(clock)});},
    ack(commandId,ok){log("ack",{commandId,ok});return {};},
    target(info){details=info;},
    reason(reason){details.reason=reason;},
    callback(p,state){log("callback",{...read(p),state});},
    wrap(p){
      instance++;
      this.player=p;
      log("ready");
      for(const method of ["seekTo","playVideo","pauseVideo","cueVideoById","loadVideoById"]){
        const fn=p[method];
        p[method]=function(...args){
          const arg=args[0];
          const targetMs=method==="seekTo"?arg*1000:arg?.startSeconds*1000;
          log("call",{...details,...read(p),method,targetMs});
          return fn.apply(this,args);
        };
      }
    },
    interrupt({injectionMs=0,responseMs=0}){
      this.lagUntil=performance.now()+injectionMs;
      this.lag=responseMs;
      const ws=this.socket.io.engine.transport.ws;
      if(!ws.url.includes(new URL(url).host)) throw Error("lane");
      log("cut",{responseMs,injectionMs,...read(this.player)});
      ws.close(4001);
    }
  };
  // R only. Delay application replies in order, not Engine.IO pings or TCP packets.
  window.WebSocket=class extends WebSocket {
    set onmessage(fn){
      if(!this.url.includes(new URL(url).host)){super.onmessage=fn;return;}
      let due=0;
      super.onmessage=fn&&((ev)=>{
        const t=performance.now();
        if(typeof ev.data==="string" && /^4[23]/.test(ev.data) && t<lab.lagUntil){
          due=t+lab.lag;
          log("delay",{delayMs:lab.lag});
        }
        if(due>t) setTimeout(()=>{if(this.readyState===1) fn.call(this,ev);},due-t);
        else fn.call(this,ev);
      });
    }
    get onmessage(){return super.onmessage;}
  };
}
