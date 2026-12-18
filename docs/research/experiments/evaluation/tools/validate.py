from pathlib import Path
import hashlib, json, re, sys, csv, subprocess
from jsonschema import Draft202012Validator

ROOT=Path(__file__).resolve().parents[1]
def load(path):
    return json.loads(path.read_text())

SCHEMA={k:Draft202012Validator(load(ROOT/'schema'/(k+'.json'))) for k in ('manifest','event')}
def require(value,context):
    if not value:
        raise ValueError(context)

def validate(kind,obj):
    error=next(SCHEMA[kind].iter_errors(obj),None)
    if error:
        raise ValueError(f"{kind}: {error.validator} {error.json_path}")
    require(not re.search(r'(?i)password|bearer |token|@|://|sessionId|eyJ[\w-]{12}',json.dumps(obj)), 'sensitive')

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def read_suite(path):
    locked=load(path/'schedule.json')
    plan=locked['list']
    require(len(set(p['runId'] for p in plan))==len(plan) and len(set(p['mode'] for p in plan))==1,'schedule')
    if plan[0]['mode']=='official':
        require(len(plan)==828,'unapproved design')
        frozen=load(ROOT/'release.json')
        release=subprocess.check_output(['node',str(ROOT/'freeze.mjs'),'verify'],text=True).strip()
        require(locked.get('release')==release and frozen['driver']==locked['driver'],'release')

    builds={}
    versions={"node":"v24.22.3","chrome":"159.0.8154.60","playwright":"1.65.1"}
    commits={"B":"212b18fd0dce7b91bccb4e18d24344c0927ab26b","C":"53fd29167589f73d7454c6d533310193f9094bfb"}
    original={}
    for commit in commits.values():
        original[commit]={f:hashlib.sha256(subprocess.check_output(["git","show",commit+":client/src/features/watch/"+f],cwd=ROOT)).hexdigest()
                          for f in ("WatchPlayer.tsx","useWatchParty.ts")}
    expected=json.loads(subprocess.check_output(["node",str(ROOT/"schedule.mjs"),plan[0]["mode"]]))
    require(plan==expected,"planned slots")
    for p in plan:
        base=path/p['runId']
        if not base.exists():
            yield dict(p,status='NOT RUN'),[]
            continue
        require(load(base/'attempt.json')==p,'attempt')
        if not (base/'manifest.json').exists():
            yield dict(p,status='interrupted'),[]
            continue
        meta=load(base/'manifest.json')
        validate('manifest',meta)
        require(all(meta[k]==v for k,v in p.items()) and meta['driver']==locked['driver'],'identity')
        raw=base/'events.jsonl'
        require(sha(raw)==meta['eventHash'],'event digest')
        events=[json.loads(line) for line in raw.read_text().splitlines()]
        require(len(events)==meta['events'],'event count')
        for i,e in enumerate(events):
            validate('event',e)
            require(e['runId']==p['runId'] and e['eventId']==i+1,'sequence')
            if e['kind']=='clock':
                rtt=e['t3']-e['t0']-(e['t2']-e['t1'])
                offset=(e['t1']-e['t0']+e['t2']-e['t3'])/2
                require(abs(max(0,rtt)-e['rttMs'])<.001 and abs(offset-e['offsetMs'])<.001,'timestamps')
        if meta['status']=='recorded':
            require({e['peer'] for e in events if e['kind']=='sample'}=={'p'+str(i+1) for i in range(p['clients'])},'players')
            lanes=[e['lane'] for e in events if e['kind']=='network' and e['packets']>0]
            require(sorted(lanes)==list(range(2*p['clients'])),'gateway')
            require(meta['hashes']==builds.setdefault(meta['arm'],meta['hashes']),'mixed builds')
            if p['mode']=='official':
                require(meta['hashes']==frozen['adapters'][p['arm']],'instrumentation')
            commit=commits['B' if p['arm']=='B' else 'C']
            require(meta['commit']==commit and meta['versions']==versions,'versions')
            require({k:h['original'] for k,h in meta['hashes'].items()}==original[commit],'original')
            for h in meta['hashes'].values():
                require((h['adapter']==h['original'])==(p['arm']!='A'),'intervention')
            require(p['layer']=='real-youtube' or not any(e['kind']=='quality' for e in events),'mixed source')
        yield meta,events

def table(path,rows,header=None):
    rows=list(rows)
    if not rows and not header:
        return
    with path.open('x',newline='') as f:
        w=csv.DictWriter(f,fieldnames=header or sorted(set().union(*(r.keys() for r in rows))))
        w.writeheader()
        for row in rows:
            w.writerow({k:json.dumps(v,separators=(',',':')) if isinstance(v,(list,dict)) else v for k,v in row.items()})

if __name__=='__main__':
    from collections import Counter
    print(Counter(m['status'] for m,e in read_suite(Path(sys.argv[1]))))
