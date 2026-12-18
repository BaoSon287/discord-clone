import {execFileSync,spawn,fork} from "node:child_process";
import {createRequire} from "node:module";
import {join,basename} from "node:path";
import {randomBytes,randomUUID} from "node:crypto";
import {createServer} from "node:net";
import {readdirSync,readFileSync,mkdtempSync,rmSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
import {C,chrome,versions} from "./prepare-builds.mjs";
import {modules} from "./adapters/versions.mjs";

const secret=()=>randomBytes(32).toString("hex");
const api="http://localhost:3031";
export const ui="http://localhost:5188";
export const now=()=>performance.timeOrigin+performance.now();
const docker=(args,env={})=>execFileSync("docker",args,{env:{...process.env,...env},stdio:["ignore","pipe","ignore"],encoding:"utf8",timeout:30000}).trim();
async function retry(f){
  for(let i=0;i<50;i++){try{return await f();}catch{await sleep(250);}}
  throw Error("unavailable");
}
const bind=pair=>["-p","127.0.0.1:"+pair];
async function request(path,token,data){
  const response=await fetch(api+"/api/"+path,{method:data?"POST":"GET",headers:{
    "Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
    body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});
  assert.ok(response.ok,"HTTP-"+response.status);
  return response.json();
}
export async function start({work,plan,dispose,record,phase,meta}) {
  for(const testPort of [3031,5188]){
    await new Promise((resolve,reject)=>{
      const socket=createServer();socket.once("error",reject);
      socket.listen(testPort,()=>socket.close(resolve));
    });
  }
  const cwd=join(work,C);
  const name="s7-"+secret().slice(0,12);
  const container=(id,args,env)=>{
    const cid=docker(["run","--rm","-d","--name",name+id,...args],env);
    dispose.push(()=>docker(["rm","-f",cid]));
    return cid;
  };
  phase("tmpfs");
  const url=await testDatabase(cwd,container);
  phase("livekit");
  const key=secret(),lk=secret();
  container("-lk",["-e","LIVEKIT_CONFIG","-e","LIVEKIT_KEYS",...bind("7890:7880"),...bind("7891:7891"),...bind("7892:7892/udp"),
    "livekit/livekit-server@sha256:25cd902de7cacbd5f1f779f6a6ac1eae20ba8f56b0935934ce6b0ab80d1e3d20",
    "--bind","0.0.0.0","--node-ip","127.0.0.1","--udp-port","7892"],{
      LIVEKIT_KEYS:key+": "+lk,LIVEKIT_CONFIG:"log_level: warn\nrtc:\n  tcp_port: 7891\nwebhook:\n  api_key: "+key+"\n  urls:\n    - http://host.docker.internal:3031/api/livekit/webhook"});
  phase("backend");
  const backend=fork("server/dist/server.js",[],{cwd,silent:true,
    execArgv:plan.minimal?[]:["--import",new URL("./probes/server.mjs",import.meta.url).href],
    env:{PATH:process.env.PATH,PORT:3031,CLIENT_ORIGIN:ui,DATABASE_URL:url,JWT_SECRET:secret(),LIVEKIT_URL:"ws://127.0.0.1:7890",
      LIVEKIT_API_KEY:key,LIVEKIT_API_SECRET:lk}});
  backend.stdout.resume();backend.stderr.resume();
  dispose.push(()=>backend.kill());
  backend.on("message",m=>{if(m.kind==="authority")record("server",m);});
  await retry(async()=>{assert.ok(backend.connected);await request("health");});
  phase("gateway");
  const ports=Array.from({length:plan.clients},(_,i)=>bind((15000+i)+":"+(15000+i))).flat();
  const gw=container("-net",["--cap-add","NET_ADMIN",...ports,"watch-eval-net:1","serve",String(plan.clients),
    JSON.stringify(plan.network),String(plan.seed)]);
  await retry(()=>assert.match(docker(["logs",gw]),/ready/));
  meta.image=docker(["inspect","-f","{{.Image}}",gw]);
  phase("vite");
  const mods=modules(work,plan.arm,plan.minimal);
  meta.hashes=Object.fromEntries(Object.entries(mods).map(([k,v])=>[k,v.hashes]));
  const vite=await import(pathToFileURL(join(cwd,"node_modules/vite/dist/node/index.js")));
  const app=await vite.createServer({root:join(cwd,"client"),logLevel:"silent",envFile:false,
    define:{"import.meta.env.VITE_API_URL":JSON.stringify(api)},server:{host:"127.0.0.1",port:5188,strictPort:true,watch:null},
    plugins:[{name:"study",enforce:"pre",load(id){if(id.includes("/features/watch/"))return mods[basename(id)]?.code;}}]});
  dispose.push(()=>app.close());
  await app.listen();
  phase("accounts");
  const tokens=await Promise.all(Array.from({length:plan.clients},async()=>{
    const id=secret().slice(0,12),credentials={email:id+"@example.test",password:randomUUID()};
    await request("auth/register",null,{...credentials,username:"lab_"+id});
    return (await request("auth/login",null,credentials)).accessToken;
  }));
  const {server}=await request("servers",tokens[0],{name:"Evaluation",templateKey:"GAMING"});
  const {inviteCode}=await request("servers/"+server.id+"/invite",tokens[0]);
  for(const t of tokens.slice(1))await request("servers/join",t,{inviteCode});
  phase("chrome");
  const {chromium}=createRequire(import.meta.url)(join(work,"tools/node_modules/playwright"));
  const profile=mkdtempSync(join(work,"chrome-"));
  dispose.push(()=>rmSync(profile,{recursive:true,force:true,maxRetries:4}));
  const dev=await new Promise((resolve,reject)=>{
    const s=createServer();s.once("error",reject);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>resolve(p));});
  });
  const child=spawn(chrome,["--user-data-dir="+profile,"--remote-debugging-port="+dev,"--remote-debugging-address=127.0.0.1",
    "--no-first-run","--no-default-browser-check","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--mute-audio","about:blank"],{stdio:"ignore"});
  dispose.push(async()=>{child.kill();await sleep(500);});
  const browser=await retry(()=>chromium.connectOverCDP("http://127.0.0.1:"+dev,{timeout:2000}));
  dispose.push(()=>browser.close());
  assert.equal(browser.version(),versions.chrome);
  const retrans=()=>{
    const lines=docker(["exec",gw,"cat","/proc/net/snmp"]).split("\n").filter(l=>l.startsWith("Tcp:"));
    const column=lines[0].trim().split(/\s+/).indexOf("RetransSegs");
    assert.ok(column>0);
    return +lines[1].trim().split(/\s+/)[column];
  };
  const initial=retrans();
  return {backend,browser,tokens,serverId:server.id,retrans:()=>retrans()-initial,stats:()=>JSON.parse(docker(["exec",gw,"python3","/gateway.py","stats"]))};
}

// The integration command and the browser lab share exactly the same
// verified, disposable PostgreSQL setup. No external connection string input.
async function testDatabase(cwd,container) {
  const require=createRequire(join(cwd,"package.json"));
  const db="discord_clone_test",user="discord_test",pw=secret();
  const pg=container("-pg",["--tmpfs","/var/lib/postgresql/data","-e","POSTGRES_PASSWORD",
    "-e","POSTGRES_USER="+user,"-e","POSTGRES_DB="+db,...bind(":5432"),
    "postgres@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9"],{POSTGRES_PASSWORD:pw});
  const port=docker(["port",pg,"5432/tcp"]).match(/^127\.0\.0\.1:(\d+)$/)[1];
  assert.ok(+port>10000);
  const url="postgresql://"+user+":"+pw+"@127.0.0.1:"+port+"/"+db;
  await retry(()=>docker(["exec",pg,"pg_isready","-h","127.0.0.1","-U",user,"-d",db]));
  const client=new (require("pg").Client)({connectionString:url});
  await client.connect();
  try{
    const row=(await client.query("select current_database() as db,system_identifier::text as id from pg_control_system()")).rows[0];
    assert.equal(row.db,db);
    assert.equal(docker(["inspect","--format",'{{if .HostConfig.Tmpfs}}tmpfs{{end}}',pg]),"tmpfs");
    assert.equal(docker(["exec",pg,"psql","-XAt","-U",user,"-d",db,"-c","select system_identifier from pg_control_system()"]),row.id);
    assert.equal((await client.query("select count(*) from pg_tables where schemaname='public'")).rows[0].count,"0");
    const base=join(cwd,"server/prisma/migrations");
    for(const dir of readdirSync(base).filter(x=>/^\d/.test(x)).sort())
      await client.query(readFileSync(join(base,dir,"migration.sql"),"utf8"));
  }finally{await client.end();}
  return url;
}

export async function integration(work) {
  const cwd=join(work,C);
  let cid;
  try {
    const url=await testDatabase(cwd,(_id,args,env)=>{
      cid=docker(["run","--rm","-d",...args],env);
      return cid;
    });
    console.log("Verified disposable tmpfs, cluster identity, empty discord_clone_test");
    const env={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,
      DATABASE_URL:url,TEST_DATABASE_URL:url,CI:"true"};
    for(const args of [["run","check"],["run","test:integration","--workspace","server"]]){
      console.log("npm",...args);
      await npmCheck(cwd,args,env);
    }
  }finally{
    if(cid)docker(["rm","-f",cid]);
  }
}

async function npmCheck(cwd,args,env) {
    const result=await new Promise((resolve,reject)=>{
      const child=spawn("npm",args,{cwd,env,stdio:["ignore","pipe","pipe"]});
      for(const stream of [child.stdout,child.stderr]){
        stream.on("data",chunk=>{
          const lines=chunk.toString().replace(/\x1b\[[0-9;]*m/g,"").split("\n");
          for(const line of lines)if(/Tests +[0-9]|Test Files|built in |^> (lint|build|typecheck|test)\b/.test(line)
            && !/(:\/\/|password|token|secret|@)/i.test(line))console.log(line.slice(0,180));
        });
      }
      child.on("error",reject);
      child.on("exit",resolve);
    });
    assert.equal(result,0,"npm run check");
}
