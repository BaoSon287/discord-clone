"""Recheck UDP data and measure *round trips*, not a sum of two medians."""
from pathlib import Path
import sys,json,subprocess,statistics
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"network"))
from calibrate import check
from validate import load,table

ECHO = """
import gateway as g
import json,time,socket,sys
p=json.loads(sys.argv[1])
g.configure(p,1,74000)
a=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)
b=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)
a.bind((g.HOST,g.BASE+100))
b.bind((g.HOST,g.BASE))
a.settimeout(2);b.settimeout(2)
r=[]
for i in range(21):
    t=time.monotonic_ns()
    a.sendto(bytes([i]),b.getsockname())
    packet,addr=b.recvfrom(64)
    b.sendto(packet,addr)
    assert a.recv(64)==bytes([i])
    r.append((time.monotonic_ns()-t)/1e6)
print(json.dumps(dict(rtt=r,counters=g.counters())))
"""

def main(raw,out):
    out.mkdir(parents=True,exist_ok=False)
    rows=[]
    for label,profile in load(Path(__file__).resolve().parents[1]/'profiles.json').items():
        if label in ('R','F'):
            continue
        data=load(raw/(label+'.json'))
        issues=check(data,profile)
        if profile!=data['profile']:
            issues.append("profile")
        for d in data['directions']:
            samples=[v for v in d['samples'] if v is not None]
            if (len(samples)!=d['received'] or abs(statistics.median(samples)-d['medianMs'])>.001
                or abs(statistics.stdev(samples)-d['sdMs'])>.001):
                issues.append('measurements')
        median=None
        if label in ('N0','D50','D150','D300'):
            data=json.loads(subprocess.check_output(['docker','run','--rm','--network','none','--cap-add',
                'NET_ADMIN','--entrypoint','python3','watch-eval-net:1','-c',ECHO,json.dumps(profile)],timeout=50))
            (out/(label+'.json')).write_text(json.dumps(data))
            median=statistics.median(data['rtt'])
            if label=='N0':
                base=median
            target=profile['delay']*2
            if abs(median-base-target)>max(10,target*.1) or any(x['packets']!=21 for x in data['counters']):
                issues.append('RTT')
        rows.append(dict(profile=label,medianRTT=median,status=','.join(issues) or 'PASS'))
    table(out/'verification.csv',rows)
    if any(r['status']!='PASS' for r in rows):
        raise ValueError('inspect verification.csv')
if __name__=='__main__':
    main(*map(Path,sys.argv[1:]))
