"""Validate first. No raw writes, no significance tests on smoke."""
import sys, json, hashlib
from pathlib import Path
from validate import read_suite,load,table,SCHEMA,sha
from stats import contrasts,summarize
from metrics import analyze

def main(source,out):
    out.mkdir(parents=True,exist_ok=False)
    plan=load(source/'schedule.json')['list']
    rows,actions,frames=[],[],[]
    for m,events in read_suite(source):
        if events:
            folder=out/m['runId']
            folder.mkdir()
            table(folder/'events.csv',events,SCHEMA['event'].schema['properties'].keys())
            for k in ['network','resource','quality','reference']:
                table(folder/(k+'.csv'),(e for e in events if e['kind']==k))
        row,acts,grid=analyze(m,events)
        if events:
            table(folder/'evidence.csv',(e for e in events if e['kind'] in ['clock','call','sample','direct']))
        rows.append(row)
        actions.extend(acts)
        frames.extend(grid)
    table(out/'per-run.csv',rows)
    table(out/'summary.csv',summarize(rows))
    table(out/'actions.csv',actions)
    table(out/'frames.csv',frames)
    if plan[0]['mode']=='official':
        table(out/'paired.csv',contrasts(rows,plan))
    (out/'SHA256SUMS').write_text(''.join(sha(f)+'  '+str(f.relative_to(out))+'\n' for f in sorted(out.rglob('*.csv'))))
    for r in rows:
        if r['status']!='NOT RUN':
            print(r['runId'],r['status'],{k:r.get(k) for k in ('durationMs','boundMax','rttMedian','pressure','timerDelayP95','loss','coverage','recoveryMs','H1','H2','frames','dropped')})

if __name__=='__main__':
    main(*map(Path,sys.argv[1:]))
