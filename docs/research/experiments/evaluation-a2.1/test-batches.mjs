import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {join,resolve} from "node:path";
import {selectBatch,executeBatch} from "../evaluation-runtime-a2.1/batch.mjs";
import {schedule} from "../evaluation-runtime-a2.1/schedule.mjs";
import {reserve} from "../evaluation-runtime-a2.1/run.mjs";

const list=schedule("official");
const sha=b=>createHash("sha256").update(b).digest("hex");
assert.equal(sha(JSON.stringify(list,null,2)+"\n"),"d2f01aedd3c4b9f3e94863f8657d2889583853af8642bc0fd67e24daf06ab2e8");
if(process.argv[2]==="matrix"){
  let falseReject=0,falseAccept=0,total=0;
  // Independent oracle using the global triple number only in this test.
  for(let cursor=0;cursor<=list.length;cursor++)for(let limit=1;limit<=3;limit++){
    const expected=cursor+limit<=list.length&&Math.floor(cursor/3)===Math.floor((cursor+limit-1)/3);
    let accepted;
    try{
      const batch=selectBatch(list,cursor,String(limit));
      accepted=true;
      assert.deepEqual(batch,list.slice(cursor,cursor+limit));
    }catch(e){
      if(!/schedule exhausted|do not cross/.test(e.message))throw e;
      accepted=false;
    }
    if(accepted&&!expected)falseAccept++;
    if(!accepted&&expected)falseReject++;
    if(cursor>=122)total++;
  }
  assert.deepEqual([total,falseReject,falseAccept],[2121,0,0]);
  const ids=[{blockId:"x"},{blockId:"y"},{blockId:"y"},{blockId:"y"}];
  assert.throws(()=>selectBatch(ids,0,2),/cross/);
  assert.equal(selectBatch(ids,1,3).length,3);
  for(const size of [0,-1,1.5,4,NaN])assert.throws(()=>selectBatch(list,123,size));
  console.log({totalFromA2:total,totalFromStart:(list.length+1)*3,falseReject,falseAccept});
}else{
  // Only the work inside an individual slot is simulated. Use the runtime's
  // actual reservation, positional guards, iteration, STOP and review paths.
  const root=resolve(process.argv[2]);
  assert.equal(readFileSync(join(root,"TEST_ONLY"),"utf8"),"temporary fixture");
  const out=join(root,"raw"),stop=join(root,"STOP");
  const [limit,mode]=process.argv.slice(3);
  const result=await executeBatch({list,firstSlot:124,out,limit,stop,execute:async p=>{
    const d=reserve(out,p);
    assert.ok(d);
    const payload=JSON.stringify({fixture:true,slot:p.slot})+"\n";
    writeFileSync(join(d,"events.jsonl"),payload,{flag:"wx"});
    if(mode==="interrupted")process.exit(7);
    const meta={...p,eventHash:sha(payload),status:mode==="failure"?"failed":"recorded"};
    if(mode==="review")meta.review="scheduler";
    writeFileSync(join(d,"manifest.json"),JSON.stringify(meta),{flag:"wx"});
    if(mode==="pause"||p.slot===129)writeFileSync(stop,"",{flag:"wx"});
    return meta;
  }});
  if(result==="review")process.exitCode=1;
  if(result==="paused")assert.ok(existsSync(stop));
}
