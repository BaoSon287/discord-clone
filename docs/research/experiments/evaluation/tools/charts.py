"""Descriptive QC, not a statistical test. Do not pool player types."""
import csv,sys
from collections import defaultdict
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from stats import quantile

def read(path):
    if path.exists():
        with path.open() as stream:
            yield from csv.DictReader(stream)

def charts(source,out):
    out.mkdir(parents=True,exist_ok=False)
    groups=defaultdict(list)
    for r in read(source/'per-run.csv'):
        if r['status']!='NOT RUN':
            groups[(r['mode'],r['layer'],r['profile'],r['clients'])].append(r)
    frames=defaultdict(list)
    actions=defaultdict(list)
    for f in read(source/'frames.csv'):
        frames[f['runId']].append(f)
    for a in read(source/'actions.csv'):
        actions[a['runId']].append(a)
    for key,rows in groups.items():
        name='-'.join(key)
        n=sum(r['eligible']=='True' for r in rows)
        fig,axes=plt.subplots(3,3,figsize=(14,10),layout='constrained')
        blocks=len({r['blockId'] for r in rows})
        fig.suptitle(f"{name} clients  ·  {n}/{len(rows)} eligible runs  ·  {blocks} block(s)")
        for i,(arm,color) in enumerate(zip('ABC',['#975013','#7145ab','#007976'])):
            group=[r for r in rows if r['arm']==arm and r['eligible']=='True']
            if not group:
                continue
            arm_frames=[f for r in group for f in frames[r['runId']]]
            arm_acts=[a for r in group for a in actions[r['runId']]]
            x=list(range(250,10000,500))
            values=[[float(f['worst']) for f in arm_frames if int(f['center'])==t and f['worst']] for t in x]
            q=lambda p:[quantile(v,p) if v else float('nan') for v in values]
            ax=axes[0,0]
            ax.plot(x,q(.5),color=color,label=arm)
            ax.fill_between(x,q(.1),q(.9),color=color,alpha=.1)
            ax.set(xlabel='Time after marker (ms)',ylabel='Worst absolute drift (ms)',title='Median and P10–90 across windows')
            if arm_acts:
                ax=axes[0,1]
                ax.step(x,[100*sum(not a['timeMs'] or float(a['timeMs'])>t for a in arm_acts)/len(arm_acts) for t in x],
                        where='post',color=color)
                ax.set(xlabel='Time (ms)',ylabel='No confirmed convergence (%)',ylim=(-3,103))
            for ax,field,label in zip(axes.flat[2:],
                ['maeMs','groupP95','hardPerMinute','unintended','rttMedian','coverage','drops'],
                ['Mean absolute drift (ms)','Group spread P95 (ms)','Hard seeks / client-minute',
                 'Unintended rewinds (R)','Median RTT (ms)','Matched fraction','Netem packet drops']):
                for j,r in enumerate(group):
                    if r.get(field):
                        ax.scatter(i+.36*((j+.5)/len(group)-.5),float(r[field]),s=16,color=color)
                ax.set(xticks=range(3),xticklabels=list("ABC"),xlim=(-.5,2.5),ylabel=label)
        if n:
            axes[0,0].legend()
        for ax in axes.flat:
            ax.grid(alpha=.2)
        fig.savefig(out/(name+'.png'),dpi=125)
        plt.close(fig)

if __name__=='__main__':
    charts(*map(Path,sys.argv[1:]))
