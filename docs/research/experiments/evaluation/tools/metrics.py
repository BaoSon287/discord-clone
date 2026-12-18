"""Event time in driver milliseconds. No application offset used for ground truth."""
from itertools import combinations
from statistics import mean
from collections import defaultdict, Counter
from stats import describe

def avg(a):
    return mean(a) if a else None

def reference(events):
    refs=defaultdict(list)
    for r in events:
        if r['kind']=='reference':
            refs[r['peer']].append(r)
    def offset(peer,t):
        if not refs[peer]:
            return 0
        return min(refs[peer],key=lambda r:abs(r['t']-t))['delta']
    prior_commands=set()
    for e in events:
        e['at']=e['t']-offset(e['peer'],e['arrived'])
        if e['kind']=='authority':
            delta=offset("server",e['arrived'])
            if e.get('commandId') and e['commandId'] not in prior_commands:
                e['at']=e['acceptedServerMs']-delta
                prior_commands.add(e['commandId'])
            e['anchor']=e['anchorServerMs']-delta
        if e['kind']=='clock':
            e['rawRTT']=e['t3']-e['t0']-(e['t2']-e['t1'])
            e['offsetError']=e['offsetMs']-offset("server",e['arrived'])+offset(e['peer'],e['arrived'])
    events.sort(key=lambda e:(e['at'],e['eventId']))
    return refs

def counter_total(values):
    total=last=0
    for current in values:
        total+=current-last if current>=last else current
        last=current
    return total

def predicted(s,t,duration=None):
    ms=s['positionMs']+(max(0,t-s['anchor']) if s['isPlaying'] else 0)
    return min(ms,duration) if duration else ms

def annotate(events):
    current=None
    ordinal=Counter()
    segment=Counter()
    for e in events:
        k,p=e['kind'],e['peer']
        if k=='authority':
            current=e
        if k in ['callback','disconnect','call','blocked','player-error','ready']:
            segment[p]+=1
        if k not in ('sample','call','direct') or not current:
            continue
        expected=predicted(current,e['at'],e.get('durationMs'))
        e['refMs']=expected
        if e.get('observedMs') is not None:
            e['drift']=e['observedMs']-expected
        if k!='sample':
            continue
        ordinal[p]+=1
        e.update(ordinal=ordinal[p],segment=segment[p],playing=current['isPlaying'])
        target='playing' if current['isPlaying'] else 'paused'
        if e.get('party')!=current['party'] or e.get('revision')!=current['revision']:
            issue='stale'
        elif e['playerState'] in ['buffering','blocked','error','not-ready']:
            issue=e['playerState']
        elif e.get('observedVideoId')!=current['videoId']:
            issue='video'
        elif e['playerState']!=target or e['blocked']:
            issue='state'
        elif 'drift' not in e:
            issue='missing'
        else:
            issue=None
            e['targetError']=e['expectedClientMs']-expected
        e['issue']=issue

def adjacent(prev,row):
    return all(a['ordinal']+1==b['ordinal'] and a['segment']==b['segment'] and
        a['generation']==b['generation'] and a['instance']==b['instance'] and
        a['revision']==b['revision'] and a['party']==b['party'] and
        0<b['at']-a['at']<=750 and (not b['playing'] or b['observedMs']>a['observedMs'])
        for a,b in zip(prev,row))

def frames(samples,peers,start,revision,gate):
    # Non-overlapping half-open bins. Never choose a more favourable second sample.
    nearest={}
    for e in samples:
        t=e['at']-start
        if e['peer'] not in peers or not 0<=t<=10000:
            continue
        i=min(int(t//500),19)
        d=abs(t-250-500*i)
        key=(i,e['peer'])
        if key not in nearest or nearest[key][0]>d:
            nearest[key]=(d,e)
    previous=None
    result=[]
    for i in range(20):
        center=i*500+250
        group=[nearest.get((i,p),(0,None))[1] for p in peers]
        item=dict(center=center,members=sum(e is not None for e in group),complete=False,converged=False)
        # A client cannot rejoin before its new snapshot. Such bins are observed
        # non-convergence, not evidence of lost renderer samples.
        item['missing']=sum(e is None and gate.get(p,0)<=start+center for p,e in zip(peers,group))
        result.append(item)
        if not all(e and not e['issue'] and e['revision']==revision and e['at']>=gate.get(e['peer'],0) for e in group):
            previous=None
            continue
        positions=[e['observedMs'] for e in group]
        times=[e['at'] for e in group]
        spread=max(positions)-min(positions)
        worst=max(abs(e['drift']) for e in group)
        item.update(complete=True,spread=spread,worst=worst,skew=max(times)-min(times),
            pairs=[abs(x-y) for x,y in combinations(positions,2)])
        if worst<=1500 and spread<=1500:
            item['converged']=previous is not None and adjacent(previous,group)
            previous=group
        else:
            previous=None
    return result

def rewind(events,start,peer,threshold=500):
    """R only, no user command scheduled. Require positive evidence of movement."""
    local=[e for e in events if e['peer']==peer]
    calls=[e for e in local if e['kind']=='call' and start<=e['at']<=start+10000
           and e['method'] in ['seekTo','loadVideoById','cueVideoById']]
    count=0
    ambiguous=False
    for c in calls:
        if c.get('observedMs') is None or c.get('targetMs') is None:
            ambiguous=True
            continue
        amount=c['observedMs']-c['targetMs']
        c['backMs']=amount
        if amount<threshold:
            continue
        prior=[e for e in local if e['kind']=='sample' and e['at']<c['at'] and
               e.get('revision')==c.get('revision') and e.get('instance')==c.get('instance')][-2:]
        if abs(c['targetMs']-c['refMs'])<=1500 and c['drift']>1500:
            if len(prior)==2 and all(not e['issue'] and e['drift']>1500 for e in prior) and adjacent(prior[:1],prior[1:]):
                continue
            ambiguous=True
            continue
        evidence=[]
        for e in local:
            if not c['eventId']<e['eventId'] or not 0<=e['at']-c['at']<=2000:
                continue
            if e['kind']=='call' and e['method'] in ['seekTo','loadVideoById','cueVideoById']:
                break
            if e['kind'] in ('callback','sample') and e.get('instance')==c.get('instance') and e.get('revision')==c.get('revision') and e.get('observedMs') is not None:
                evidence.append(e)
        if any(c['observedMs']-r['observedMs']>=threshold for r in evidence):
            count+=1
        elif not evidence:
            ambiguous=True
    return count if count or not ambiguous else None

def outcome(grid,window,complete_window):
    if not complete_window:
        return 'insufficient-evidence',None
    for f in grid:
        if f['converged']:
            return 'converged',f['center']
    if any(e['kind']=='player-error' for e in window):
        return 'player-error',None
    if any(e['kind']=='blocked' for e in window):
        return 'blocked',None
    if any(e['kind']=='ack' and not e['ok'] for e in window):
        return 'rejected',None
    if any(f.get('missing', f['members']<f['expected']) for f in grid):
        return 'insufficient-evidence',None
    if any(e.get('issue') in ('state','video','stale') for e in window if e['at']>=window[-1]['at']-1000):
        return 'wrong-target',None
    return 'timeout',None

def analyze(meta,events):
    row={k:meta.get(k) for k in ('runId','mode','layer','profile','clients','arm','blockId','status','reason','durationMs','loss','review')}
    row.update(eligible=False,scheduled=1 if meta['profile'] in ('R','F') else 8)
    if meta.get('purpose')=='network' and meta['mode']=='readiness':
        row['scheduled']=3
    actions,grids=[],[]
    if not events:
        return row,actions,grids
    refs=reference(events)
    annotate(events)
    peers=['p'+str(i+1) for i in range(meta['clients'])]
    victim=peers[meta['victim']]
    def items(kind):
        return [e for e in events if e['kind']==kind]
    resources=items('resource')
    clocks=items('clock')
    row.update(pressure=max(r['pressure'] for r in resources),peakMiB=max(r['usedMiB'] for r in resources),
        swapStart=resources[0]['swapMiB'],swapEnd=resources[-1]['swapMiB'],
        errors=len(items('player-error')),scriptErrors=len(items('script-error')),blocked=len(items('blocked')),
        clockTimeout=len(items('clock-failure')),negativeRTT=sum(c['rawRTT']<0 for c in clocks),
        outstanding=len(items('clock-start'))-len(items('clock-failure'))-len(clocks),
        hidden=sum(t['hidden'] for t in items('timer')),mediaHolds=len(items('media-delay')),
        delayedReplies=len(items('delay')),packets=sum(e['packets'] for e in items('network')),
        drops=sum(e['drops'] for e in items('network')))
    for metric,values in [('cpu',[r['cpuPct'] for r in resources]),('rtt',[c['rawRTT'] for c in clocks if c['rawRTT']>=0]),
      ('timerDelay',[max(0,t['delayMs']) for t in items('timer')]),('offsetError',[abs(c['offsetError']) for c in clocks]),
      ('bound',[r['bound'] for r in items('reference')])]:
        row.update(describe(metric,values))
    quality=items('quality')
    row['peersWithQuality']=len({e['peer'] for e in quality})
    if quality:
        for field in ['frames','dropped']:
            # Decoders can restart on replacement. Do not lose earlier frames.
            row[field]=sum(counter_total([e[field] for e in quality if e['peer']==p]) for p in peers)
    row['tcpRetrans']=meta.get('tcpRetrans')
    row['lossPct']=100*row['drops']/(row['packets']+row['drops']) if row['packets']+row['drops'] else None
    # Successive absolute differences within a single client and transport generation.
    jitter=[]
    prev={}
    for c in clocks:
        key=(c['peer'],c['generation'])
        if c['rawRTT']>=0 and key in prev and prev[key]['clockId']+1==c['clockId']:
            jitter.append(abs(c['rawRTT']-prev[key]['rawRTT']))
        if c['rawRTT']>=0:
            prev[key]=c
    row.update(describe('rttStep',jitter))
    required={'before','mid','after'}
    if meta.get('purpose')=='soak':
        required.add('soak-mid')
    complete=all(required.issubset({e['point'] for e in refs[p]}) for p in peers+['server'])
    row['clockFlag']=not complete or row['boundMax']>25
    row['eligible']=complete and meta['status']=='recorded'
    row['sourceVerified']=meta['layer']=='controlled' or row['peersWithQuality']==len(peers)
    if not row['sourceVerified']:
        row['eligible']=False
    samples=[e for e in items('sample') if 'issue' in e]
    markers=items('marker')
    authorities=items('authority')
    if not authorities or not markers:
        return row,actions,grids
    finish=next((e['at'] for e in markers if e['action']=='FINISH'),0)
    for marker in markers[1:]:
        action=marker['action']
        if action=='FINISH' or meta['profile']=='F' and action=='SEEK':
            continue
        start=marker['at']
        gate={}
        if action in ('LATE_JOIN','RECONNECT','RELEASE'):
            auth=next((e for e in reversed(authorities) if e['at']<=start),None)
            if auth and action!='RELEASE':
                target=victim if action=='RECONNECT' else peers[-1]
                generation=2 if action=='RECONNECT' else 1
                gate[target]=next((e['at'] for e in items('snapshot') if e['peer']==target and e['at']>=start and
                    e['source']=='join' and e['generation']>=generation and e.get('party')==auth['party']),float('inf'))
        else:
            cmd=next((e for e in items('send') if start<=e['at']<=start+10000 and e['action']==action),None)
            auth=next((e for e in authorities if cmd and e.get('commandId')==cmd['commandId']),None)
            if auth:
                start=auth['at']
        window=[e for e in events if start<=e['at']<=start+10000]
        if not auth:
            actions.append(dict(runId=row['runId'],action=action,status='unaccepted',timeMs=None))
            continue
        grid=frames(samples,peers,start,auth['revision'],gate)
        for f in grid:
            f.update(runId=row['runId'],actionId=marker['actionId'],action=action,expected=len(peers))
        grids.extend(grid)
        status,duration=outcome(grid,window,finish>=start+10000 and complete)
        if action=='RELEASE':
            onset=next((e['at'] for e in items('callback') if e['peer']==victim and e['state']==3 and e.get('revision')==auth['revision'] and
                        auth['at']<=e['at']<start),None)
            row['bufferConfirmed']=onset is not None and (meta['layer']=='controlled' or row['mediaHolds']>0)
            if not row['bufferConfirmed']:
                status,duration='no-impact',None
            elif duration is not None:
                row.update(fromOnsetMs=start+duration-onset,fromSeekMs=start+duration-auth['at'])
            row['H2']=None if status in ('insufficient-evidence','no-impact') else int(status=='converged')
        if action=='RECONNECT' and gate[victim]>start+10000:
            status,duration='rejoin-failed',None
        if action in ('RECONNECT','RELEASE'):
            row['recoveryMs']=duration
            single=frames(samples,[victim],start,auth['revision'],gate)
            row['peerRecoveryMs']=next((f['center'] for f in single if f['converged']),None)
        if meta['profile']=='R' and action=='RECONNECT':
            row['rejoined']=gate[victim]<=start+10000
            playable=any(e['kind']=='cut' and e['state']==1 for e in window)
            if complete and playable and row['delayedReplies'] and finish>=start+12000:
                for threshold in (250,500,1000):
                    counts=[rewind(events,start,victim,threshold)]
                    n=sum(c or 0 for c in counts)
                    observed=n or (0 if None not in counts and row['rejoined'] and status not in
                                   ('player-error','insufficient-evidence','blocked') else None)
                    row['u'+str(threshold)]=observed
                row['unintended']=row['u500']
                row['H1']=None if row['unintended'] is None else int(row['unintended']>0)
        if action=='REPLACE_VIDEO':
            row['cuedPeers']=len({e['peer'] for e in window if e['kind']=='callback' and e['state']==5 and
                                    e.get('revision')==auth['revision']})
            row['replacementIdPeers']=len({e['peer'] for e in window if e['kind']=='sample' and
                                             e.get('observedVideoId')==auth['videoId']})
        calls=[e for e in window if e['kind']=='call' and e['method']=='seekTo']
        actions.append(dict(runId=row['runId'],actionId=marker['actionId'],action=action,start=start,revision=auth['revision'],
            commandId=auth.get('commandId'),status=status,timeMs=duration,firstMs=duration-500 if duration else None,
            restrictedMs=10000 if status=='timeout' else duration,hard=len(calls),correction=sum(e['reason']=='drift' for e in calls),
            driverHard=sum(marker['at']<=e['at']<marker['at']+10000 and e['method']=='seekTo' for e in items('call')),
            exposure=len(peers)/6 if finish>=start+10000 else None))
    valid=[s for s in samples if s['at']>=markers[0]['at'] and not s['issue']]
    row.update(maeMs=avg([v for p in peers if (v:=avg([abs(e['drift']) for e in valid if e['peer']==p])) is not None]),
        invalid=dict(Counter(e['issue'] for e in samples if e['issue'])),samples=len(samples),
        bufferCount=sum(e['state']==3 for e in items('callback')),
        hard=sum(e['method']=='seekTo' for e in items('call')),
        correction=sum(e.get('reason')=='drift' and e['method']=='seekTo' for e in items('call')),
        success=sum(a['status']=='converged' for a in actions),attempted=len(actions),
        timeouts=sum(a['status']=='timeout' for a in actions),coverage=avg([int(f['complete']) for f in grids]))
    row['successFraction']=row['success']/row['scheduled']
    row['notAttempted']=row['scheduled']-len(actions)
    row['timeoutFraction']=row['timeouts']/len(actions) if actions else None
    row['successAttempted']=row['success']/len(actions) if actions else None
    row['missingBins']=sum(f['missing'] for f in grids)
    row['insufficient']=sum(a['status']=='insufficient-evidence' for a in actions)
    row['exceed1500']=sum(abs(e['drift'])>1500 for e in valid)
    row['hiddenSamples']=sum(e['hidden'] for e in valid)
    row['rejected']=len(items('rejection'))
    row['peerCount']=len({e['peer'] for e in valid})
    for state in ('playing','paused'):
        for phase,stable in [('stable',True),('transition',False)]:
            row.update(describe(state+phase,[abs(e['drift']) for e in valid if e['playerState']==state and e['stable']==stable]))
    row.update(describe('directAbs',[abs(e['drift']) for e in items('direct') if 'drift' in e and e['state']==1]))
    row['maxCalibrationChange']=max((max(s['delta'] for s in v)-min(s['delta'] for s in v) for v in refs.values() if v),default=None)

    measured=[a for a in actions if a.get('exposure')]
    if measured:
        row['hardPerMinute']=sum(a['hard'] for a in measured)/sum(a['exposure'] for a in measured)
    for name,x in [('drift',[abs(e['drift']) for e in valid]),('targetError',[abs(e['targetError']) for e in valid]),
          ('pair',[v for f in grids for v in f.get('pairs',[])]),('group',[f.get('spread') for f in grids]),
          ('skew100',[f['spread'] for f in grids if f.get('skew',999)<=100]),
          ('convergence',[a['timeMs'] for a in actions]),('restricted',[a.get('restrictedMs') for a in actions])]:
        row.update(describe(name,x))
    return row,actions,grids
