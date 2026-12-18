"""The resampling unit is always one complete randomized block."""
from itertools import groupby
from math import comb
from statistics import mean, stdev
import random

def quantile(values, p):
    x = sorted(values)
    if not x:
        return None
    j = (len(x)-1)*p
    i = int(j)
    return x[i]+(x[min(i+1,len(x)-1)]-x[i])*(j-i)

def describe(name, values):
    x = [v for v in values if v is not None]
    return {name+k:v for k,v in dict(N=len(x),Mean=mean(x) if x else None,
        SD=stdev(x) if len(x)>1 else None,Median=quantile(x,.5),
        P95=quantile(x,.95),P99=quantile(x,.99),Max=max(x,default=None)).items()}

def mcnemar(b,c):
    return min(1.,2*sum(comb(b+c,i) for i in range(min(b,c)+1))/2**(b+c))

def holm(ps):
    result = [None]*len(ps)
    previous = 0
    for rank,i in enumerate(sorted(range(len(ps)),key=ps.__getitem__)):
        previous = min(1,max(previous,(len(ps)-rank)*ps[i]))
        result[i] = previous
    return result

def bootstrap(groups, seed=20261218, reps=10000):
    if not all(groups):
        return [None]*3
    rng = random.Random(seed)
    observed = mean(mean(g) for g in groups)
    samples = [sum(sum(rng.choices(g,k=len(g)))/len(g) for g in groups)/len(groups) for _ in range(reps)]
    return observed,quantile(samples,.025),quantile(samples,.975)

def contrasts(rows, plan):
    index = {r['runId']:r for r in rows}
    results = []
    for hypothesis,profile,other in [('H1','R','B'),('H2','F','A')]:
        arms = {4:[],6:[]}
        for entry in plan:
            if entry['layer']!='controlled' or entry['profile']!=profile or entry['arm']!='C' or entry['clients'] not in arms:
                continue
            key=entry['blockId']
            group = [index.get(key+'-'+arm,{}) for arm in 'ABC']
            pair=tuple(index.get(key+'-'+arm,{}).get(hypothesis) for arm in ('C',other))
            arms[entry['clients']].append((pair,all(g.get('eligible') for g in group)))
        for ns in [[4],[6],[4,6]]:
            data=[v for n in ns for v in arms[n]]
            groups=[[100*(a-b) for (a,b),ok in arms[n] if ok and None not in (a,b)] for n in ns]
            differences=sum(groups,[])
            estimate,lo,hi=bootstrap(groups)
            plus,minus=differences.count(100),differences.count(-100)
            missing=len(data)-len(differences)
            n=len(data)
            if not n:
                continue
            results.append(dict(hypothesis=hypothesis,contrast='C-'+other,N='+'.join(map(str,ns)),
                planned=n,paired=len(differences),missing=missing,positive=plus,negative=minus,
                deltaPP=estimate,ciLow=lo,ciHigh=hi,
                worst=(sum(differences)-100*missing)/n,best=(sum(differences)+100*missing)/n,
                exact=mcnemar(plus,minus) if differences else None,
                zeroCupper95=1-.05**(1/len(differences)) if differences and all(a==0 for (a,b),ok in data if ok and None not in (a,b)) else None,
                zeroDiscordanceUpper95=1-.05**(1/len(differences)) if differences and not plus+minus else None))
    primary=[r for r in results if r["N"]=="4+6"]
    if len(primary)==2 and all(r["exact"] is not None for r in primary):
        for r,p in zip(primary,holm([row["exact"] for row in primary])):
            r["holm"]=p
            r["complete"]=r["paired"]==48
    return results

def summarize(rows):
    keys=['mode','layer','clients','profile','arm']
    key=lambda r:tuple(r[k] for k in keys)
    for k,items in groupby(sorted(rows,key=key),key):
        group=list(items)
        summary=dict(zip(keys,k),runs=len(group),eligible=sum(i['eligible'] for i in group))
        for field in ['maeMs','rttMedian','pairP95','groupP95','successFraction','recoveryMs',
                      'hardPerMinute','unintended','timerDelayP95','coverage']:
            summary.update(describe(field,[r.get(field) for r in group if r['eligible']]))
        summary['opportunities']=sum(r['scheduled'] for r in group)
        summary['attempted']=sum(r.get('attempted',0) for r in group)
        summary['confirmed']=sum(r.get('success',0) for r in group if r['eligible'])
        summary['failedRuns']=sum(r['status']=='failed' for r in group)
        summary['interrupted']=sum(r['status']=='interrupted' for r in group)
        summary['notRun']=sum(r['status']=='NOT RUN' for r in group)
        summary['bufferConfirmed']=sum(r.get('bufferConfirmed',False) for r in group)
        summary['rejoined']=sum(r.get('rejoined',False) for r in group)
        summary['confirmedOverPlan']=summary['confirmed']/summary['opportunities']
        if k[0]=='official':
            for field in ('maeMs','rttMedian','pairP95','successFraction','hardPerMinute','recoveryMs'):
                data=[r[field] for r in group if r.get(field) is not None and r['eligible']]
                if len(data)>1:
                    _,low,high=bootstrap([data])
                    summary[field+'Low95']=low
                    summary[field+'High95']=high
        yield summary
