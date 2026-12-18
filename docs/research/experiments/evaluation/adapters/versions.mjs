import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { B,C,watchFiles,sha } from "../prepare-builds.mjs";

function replace(source, old, value) {
  assert.ok(source.includes(old), "Archive instrumentation anchor missing: "+old);
  return source.replace(old,()=>value);
}

// Source edits are applied in memory before Vite compiles the pinned modules.
export function variant(strategy, file, source) {
  assert.ok(["A","B","C"].includes(strategy));
  if(strategy!=="A") return source;
  if(file==="WatchPlayer.tsx"){
    const begin=source.indexOf("const driftCorrection =");
    const end=source.indexOf("const seekNow =",begin);
    assert.ok(begin>0 && end>begin);
    const base=source.slice(0,begin)+"const driftCorrection = false;\n        "+source.slice(end);
    return replace(base,"pendingPlayback ||= newRevision || realign;","pendingPlayback ||= newRevision;");
  }
  // Ignore playback payloads of heartbeats. Keep liveness and all access checks.
  return replace(source,'accept(state, "heartbeat");','lastHeard = performance.now();');
}

export function instrument(file,src) {
  const patch=(old,value)=>{src=replace(src,old,value);};
  if(file==="useWatchParty.ts") {
    patch("io(API_URL, { autoConnect:",'io(window.lab.url, { transports:["websocket"], autoConnect:');
    patch('socket.on("connect", () => {','socket.on("connect", () => { window.lab.connect(socket);');
    patch('socket.on("disconnect", () => disconnected());','socket.on("disconnect", () => { window.lab.log("disconnect"); disconnected(); });');
    patch("setNotice(reply.error.message);",'window.lab.log("rejection",{code:reply.error.code});setNotice(reply.error.message);');
    patch("current = next;",'window.lab.snapshot(next,source); current = next;');
    patch("if (next.revision < current.revision) {",'window.lab.log("stale",{receivedRevision:next.revision}); if (next.revision < current.revision) {');
    patch("const t0 = localEpochMs();",'const t0 = localEpochMs(); const clockId=window.lab.clock(t0);');
    patch("if (closed || error || !reply?.ok) return;",'if (closed || error || !reply?.ok) { window.lab.log("clock-failure",{t0,clockId,closed});return; }');
    patch("const sample = clockSample(t0, reply.data, localEpochMs());",
      'const t3=localEpochMs();const sample = clockSample(t0, reply.data, t3); window.lab.measuredClock(clockId,sample,t0,reply.data,t3);');
    patch("setClock(chosenClock);","window.lab.selected(chosenClock); setClock(chosenClock);");
    patch("function send(retry: boolean) {",'function send(retry: boolean) { window.lab.log("send",{commandId,action:command.action,retry:!retry});');
    patch('telemetry.record({ kind: "command-timeout",','window.lab.log("ack-timeout",{commandId}); telemetry.record({ kind: "command-timeout",');
    patch('kind: "command-ack",','...window.lab.ack(commandId,reply.ok),kind: "command-ack",');
  } else {
    patch("player.current = event.target;","window.lab.wrap(event.target); player.current = event.target;");
    patch("onStateChange: (event) => {","onStateChange: (event) => { if(!closed) window.lab.callback(event.target,event.data);");
    patch('setPlayerStatus("error");','window.lab.log("player-error",{code});setPlayerStatus("error");');
    patch('onAutoplayBlocked: () => setPlayerStatus("blocked")','onAutoplayBlocked: () => {window.lab.log("blocked");setPlayerStatus("blocked");}');
    patch("let changedPlayer = false;",'window.lab.target({newRevision,realign,forceGesture,sample,expectedClientMs:target,reason:null});let changedPlayer = false;');
    patch("if (seekNow) {",'if (seekNow) {window.lab.reason(driftCorrection?"drift":"alignment");');
    patch("const converged = convergedSamples >= 2;",`const converged = convergedSamples >= 2;
        window.lab.log("sample",{stable:stableSamples>=2,converged,observedVideoId,observedMs:currentTime,
          durationMs:duration*1000,expectedClientMs:target,playerState:measuredState,offsetMs:clock?.offsetMs,blocked:status==="blocked",hidden:document.hidden});`);
  }
  return src;
}

export function modules(work, strategy, minimal=false) {
  const rev=strategy==="B"?B:C;
  return Object.fromEntries(watchFiles.map(file=>{
    const src=readFileSync(join(work,rev,"client/src/features/watch",file),"utf8");
    const adapted=variant(strategy,file,src);
    // Negative control for probe overhead. Same transport as the instrumented arm.
    const code=minimal?(file==="useWatchParty.ts"?
      replace(adapted,"io(API_URL, { autoConnect:",'io(window.lab.url, { transports:["websocket"], autoConnect:'):adapted)
      :instrument(file,adapted);
    return [file,{code,hashes:{original:sha(src),adapter:sha(adapted),probe:sha(code)}}];
  }));
}
