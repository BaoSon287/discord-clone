import {execFileSync} from "node:child_process";
import {statfsSync} from "node:fs";
import {cpus,freemem,totalmem} from "node:os";
import {now} from "../lab.mjs";
const sys=key=>execFileSync("sysctl",["-n",key],{encoding:"utf8"});
export function monitor(path){
  let prior;
  return ()=>{
    const {bavail,bsize}=statfsSync(path);
    let total=0,idle=0;
    for(const {times} of cpus()){idle+=times.idle;total+=Object.values(times).reduce((a,b)=>a+b);}
    const cpuPct=prior?100*(1-(idle-prior.idle)/(total-prior.total)):null;
    prior={total,idle};
    return {kind:"resource",cpuPct,usedMiB:(totalmem()-freemem())/2**20,freeGiB:bavail*bsize/2**30,
      pressure:+sys("kern.memorystatus_vm_pressure_level"),
      swapMiB:+sys("vm.swapusage").match(/used =\s*([.\d]+)M/)[1]};
  };
}
export function estimate({t0,t1,t2,t3}){
  return {delta:((t1-t0)+(t2-t3))/2,bound:Math.max(0,(t3-t0-t2+t1)/2)+1};
}
let nonce=0;
function serverTime(child){
  return new Promise((resolve,reject)=>{
    const ping=++nonce;
    function handle(msg){if(msg.ping===ping){clearTimeout(timer);child.off("message",handle);resolve(msg);}}
    child.on("message",handle);
    const timer=setTimeout(()=>{child.off("message",handle);reject(Error("clock"));},2000);
    child.send({ping});
  });
}
export async function calibrate({backend,pages,record},point){
  for(const [idx,page] of [null,...pages].entries()){
    const trials=[];
    for(let i=0;i<5;i++){
      const t0=now();
      const {t1,t2}=page?await page.evaluate(()=>({t1:performance.timeOrigin+performance.now(),t2:performance.timeOrigin+performance.now()})):await serverTime(backend);
      const value={t0,t1,t2,t3:now()};
      trials.push({...value,...estimate(value)});
    }
    const best=trials.reduce((a,b)=>a.bound<b.bound?a:b);
    record("driver",{kind:"reference",point,peer:idx?"p"+idx:"server",trials,...best});
  }
}
