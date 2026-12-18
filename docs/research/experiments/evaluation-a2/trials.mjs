import {schedule} from "./schedule.mjs";
import {resolve} from "node:path";
import {repo} from "./prepare-builds.mjs";

export function trials(){
  const plan=schedule("official");
  const list=[];
  for(const n of [2,4,6])for(const layer of ["controlled","real-youtube"]){
    const profile=layer==="controlled"?"D300":"N0";
    const first=plan.find(p=>p.clients===n&&p.layer===layer&&p.profile===profile);
    const blockId="a2-preflight-"+layer+"-"+profile+"-"+n;
    for(const p of plan.filter(p=>p.blockId===first.blockId)){
      list.push({...p,blockId,runId:blockId+"-"+p.arm,mode:"readiness",slot:list.length+1,
        purpose:n===6&&profile==="D300"?"full-core":"entry-only"});
    }
  }
  return list;
}
export const out=resolve(repo,"../preflight");
