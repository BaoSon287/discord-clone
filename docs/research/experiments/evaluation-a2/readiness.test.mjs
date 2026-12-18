import test from "node:test";
import assert from "node:assert/strict";
import {enter,coverage,observeJoin} from "./readiness.mjs";

function fixture(readyAt,disconnect=false){
  let time=0,emits=0,clicks=0;
  const socket={connected:false};
  const advance=(duration,timeout)=>{
    assert.ok(timeout>0&&time+timeout<=16000);
    if(duration>=timeout){time+=timeout;throw Object.assign(Error("deadline"),{name:"TimeoutError"});}
    time+=duration;
    socket.connected=time>=readyAt;
  };
  const target={
    click({timeout}){
      advance(10,timeout);clicks++;
      if(disconnect)socket.connected=false;
      // Mirrors useWatchParty.run: no emit and no current snapshot to rejoin.
      if(socket.connected)emits++;
    },
    fill(_,{timeout}){advance(20,timeout);}
  };
  const page={
    getByRole:()=>target,getByPlaceholder:()=>target,
    waitForFunction(fn,_,{timeout}){
      advance(fn.toString().includes("connected")?Math.max(0,readyAt-time):10,timeout);
    },
    locator:()=>({first:()=>({evaluate(fn,arg,{timeout}){advance(emits?40:Infinity,timeout);}})})
  };
  return {page,now:()=>time,stats:()=>[clicks,emits]};
}
test("A1 ordering loses create when voice precedes socket",()=>{
  const {page,stats}=fixture(450);
  page.getByRole().click({timeout:16000});
  assert.throws(()=>page.locator().first().evaluate(null,null,{timeout:15990}),/deadline/);
  assert.deepEqual(stats(),[1,0]);
});
for(const host of [true,false]){
  for(const readyAt of [0,450,15900])test("single entry "+host+" socket at "+readyAt,async()=>{
    const f=fixture(readyAt);
    await enter(f.page,host,()=>{},f.now);
    assert.deepEqual(f.stats(),[1,1]);
    assert.ok(f.now()<=16000);
  });
  for(const [at,disconnect,clicks] of [[Infinity,false,0],[0,true,1],[15999,false,0]])
    test("deadline/no retry "+host+" "+at,async()=>{
      const f=fixture(at,disconnect);
      await assert.rejects(enter(f.page,host,()=>{},f.now),{name:"TimeoutError"});
      assert.deepEqual(f.stats(),[clicks,0]);
      assert.equal(f.now(),16000);
    });
}
test("connect twice still observes one emit and forwards the unmodified ack once",()=>{
  globalThis.document={addEventListener(){}};
  try{
    const lab={connect(s){this.socket=s;}},events=[];
    observeJoin(lab,(_,row)=>events.push(row));
    const result={ok:true,data:"private"};
    const s={connected:true,on(){},emit(name,payload,ack){ack(null,result);return this;}};
    lab.connect(s);lab.connect(s);
    let calls=0;
    assert.equal(s.emit("watch:join",{},(_,value)=>{assert.equal(value,result);calls++;}),s);
    assert.equal(calls,1);
    assert.deepEqual(events.map(e=>e.point),["connected","connected","join-emit","join-ack"]);
    assert.ok(!JSON.stringify(events).includes("private"));
  }finally{delete globalThis.document;}
});
test("terminal silence is visible without a following callback",()=>{
  const events=[{peer:"p1",kind:"diagnostic",point:"navigate",arrived:20},
    {peer:"p1",kind:"timer",arrived:500,t:490,delayMs:0}];
  const summary=[];
  coverage(events,1,2500,(_,e)=>summary.push(e));
  assert.equal(summary.find(e=>e.point==="timer-tail").durationMs,2000);
  assert.equal(summary.find(e=>e.point==="sample-tail").observations,0);
  assert.equal(events.length,2);
});
