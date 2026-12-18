import {join} from "node:path";
import {pathToFileURL} from "node:url";
const {WatchService}=await import(pathToFileURL(join(process.cwd(),"server/dist/modules/watch/watch.service.js")));
const now=()=>performance.timeOrigin+performance.now();
process.on("message",({ping})=>process.send({ping,t1:now(),t2:now()}));
const original=WatchService.prototype.snapshot;
const parties=new WeakMap();
let next=0;
WatchService.prototype.snapshot=function(party){
  const s=original.call(this,party);
  const p=parties.get(party)??{alias:++next};
  if(p.rev!==s.revision || p.host!==s.hostId || p.empty!==s.emptySince){
    const {videoId,positionMs,anchorServerMs,isPlaying,revision,lastCommand}=s;
    process.send({kind:"authority",t:now(),party:p.alias,videoId,positionMs,anchorServerMs,isPlaying,revision,
      hostChanged:p.rev!=null && p.host!==s.hostId,empty:s.emptySince!==null,...lastCommand});
    parties.set(party,{alias:p.alias,rev:revision,host:s.hostId,empty:s.emptySince});
  }
  return s;
};
