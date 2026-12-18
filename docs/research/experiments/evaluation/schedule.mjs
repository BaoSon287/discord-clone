import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8").trim();
const profiles=JSON.parse(read("profiles.json"));
export function schedule(mode="preflight",seed=20261218){
  assert.ok(["preflight","readiness","official"].includes(mode)&&Number.isSafeInteger(seed)&&seed>0);
  let x=seed;
  const random=()=>((x=(Math.imul(1664525,x)+1013904223)>>>0)/2**32);
  function shuffle(a){
    for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
    return a;
  }
  if(mode==="readiness"){
    // Independent IDs and seeds. No draws from the official schedule.
    const blocks=[
      ["real-youtube","R",4,"C","soak"],
      ["real-youtube","F",6,"C","scale"],
      ["controlled","R",4,shuffle([..."ABC"]).join(""),"paired"],
      ...["J150","L1","L3","L5"].map(profile=>["controlled",profile,2,"C","network"]),
      ["real-youtube","N0",2,"C","replace"],
      ["controlled","F",6,"C","matching"],
      ["controlled","R",2,"C","resume"],
      ["controlled","R",2,"C","interrupt"]
    ];
    return blocks.flatMap(([layer,profile,clients,order,purpose])=>{
      const blockId=[mode,purpose,layer,profile,clients].join("-");
      const b={blockId,layer,profile,clients,order,mode,purpose,seed:1+Math.floor(random()*2e9),
               network:profiles[profile],victim:1};
      return Array.from(order,arm=>({...b,arm,runId:blockId+"-"+arm}));
    }).map((p,i)=>({...p,slot:i+1}));
  }
  const smoke=mode==="preflight";
  const blocks=[];
  const rows=smoke?["controlled,R,2,,,1","controlled,F,4,,,1","controlled,R,6,,,1","real-youtube,F,2,,,1","controlled,D150,2,,,1"]:
    read("matrix.csv").split(/\r?\n/).slice(1);
  for(const [idx,line] of rows.entries()){
    const [layer,profile,n,,,count]=line.split(",");
    const clients=+n;
    const orders=count==="3"?(idx%2?["ACB","CBA","BAC"]:["ABC","BCA","CAB"]):["ABC","ACB","BAC","BCA","CAB","CBA"];
    const series=shuffle(Array.from({length:Math.ceil(+count/orders.length)},()=>orders).flat());
    for(let k=0;k<+count;k++){
      const order=smoke&&idx>=3?"C":series[k];
      const blockId=[mode,layer,profile,n,k+1].join("-");
      const block={blockId,layer,profile,clients,order,mode,seed:1+Math.floor(random()*2e9),
        network:profiles[profile],victim:1+k%(clients-1)};
      blocks.push(Array.from(order,arm=>({...block,arm,runId:blockId+"-"+arm})));
    }
  }
  const list=(smoke?blocks:shuffle(blocks)).flat();
  assert.equal(list.length,smoke?11:828);
  return list.map((p,i)=>({...p,slot:i+1}));
}
if(import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(schedule(process.argv[2]),null,2));
