import unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tools"))
from stats import mcnemar,holm,bootstrap,quantile,contrasts
from metrics import frames,rewind,predicted,outcome,annotate,reference
from validate import validate

def sample(i,t,x,peer='p1'):
    return dict(kind='sample',peer=peer,ordinal=i,segment=1,party=1,instance=1,generation=1,at=t,
                eventId=i,revision=1,playing=True,issue=None,drift=0,observedMs=x)
def match(rows):
    return frames(rows,['p1','p2'],0,1,{})

class Tests(unittest.TestCase):
    def test_exact(self):
        self.assertEqual(mcnemar(0,6),.03125)
        self.assertEqual(mcnemar(1,1),1)
        self.assertEqual(mcnemar(0,0),1)
        self.assertEqual(holm([.03,.01]),[.03,.02])
    def test_ci(self):
        self.assertEqual(bootstrap([[100]*4,[0]*6],reps=50),(50,50,50))
        self.assertEqual(bootstrap([[1,2,3]]),bootstrap([[1,2,3]]))
        self.assertIsNone(bootstrap([[]])[0])
        self.assertAlmostEqual(quantile([0,10,20,30],.95),28.5)
    def test_pairs(self):
        rows=[]
        for n in (4,6):
            for j in range(24):
                for p in ('R','F'):
                    for arm in 'ABC':
                        key=p+str(n)+'-'+str(j)
                        rows.append(dict(arm=arm,blockId=key,runId=key+'-'+arm,clients=n,profile=p,
                          layer='controlled',eligible=True,H1=int(arm=='B'),H2=int(arm=='C')))
        def scores(x):return [r for r in contrasts(x,rows) if r['N']=='4+6']
        r,s=scores(rows)
        self.assertEqual((r['deltaPP'],s['deltaPP']),(-100,100))
        self.assertEqual(r['holm'],4/2**48)
        r,s=scores(rows[1:])
        self.assertEqual(r['missing'],1)
        self.assertFalse(r['complete'])
        self.assertGreater(r['best'],r['worst'])
    def test_clock(self):
        state=dict(anchor=500,isPlaying=True,positionMs=10)
        self.assertEqual(predicted(state,450),10)
        self.assertEqual(predicted(state,1000),510)
        self.assertEqual(predicted(state,1000,400),400)
        self.assertEqual(predicted(dict(state,isPlaying=False),1000),10)
        events=[dict(kind="reference",eventId=1,t=0,arrived=0,peer="p1",delta=35),
                dict(kind="sample",eventId=2,t=75,arrived=40,peer="p1",offsetMs=-3600)]
        reference(events)
        self.assertEqual(events[1]['at'],40)
    def test_consecutive(self):
        rows=[sample(i,i*500+100,i*500+offset,p) for i in [0,1] for p,offset in [('p1',0),('p2',1500)]]
        self.assertTrue(match(rows)[1]['converged'])
        rows[-1]['observedMs']+=1
        self.assertFalse(match(rows)[1]['converged'])
        rows[-1]['observedMs']=1500
        self.assertFalse(match(rows)[1]['converged'])
        rows[-1]['observedMs']=2000
        for field,val in [('drift',-1501),('issue','buffering'),('issue','blocked'),('ordinal',2),
                          ('revision',0),('instance',2),('generation',2),('segment',2)]:
            self.assertFalse(match(rows[:-1]+[dict(rows[-1],**{field:val})])[1]['converged'])
        self.assertFalse(frames(rows,['p1','p2'],0,1,{'p2':300})[1]['converged'])
    def test_missing_no_reuse(self):
        f=match([sample(1,500,0),sample(2,500,0,'p2')])
        self.assertEqual(sum(t['complete'] for t in f),1)
        for t in f:t['expected']=2
        self.assertEqual(outcome(f,[],True),('insufficient-evidence',None))
    def test_timeout(self):
        f=[dict(members=2,expected=2,converged=False)]*20
        self.assertEqual(outcome(f,[],True),('timeout',None))
        self.assertEqual(outcome(f,[],False),('insufficient-evidence',None))
        for kind in ('blocked','player-error'):
            self.assertEqual(outcome(f,[dict(kind=kind)],True)[0],kind)
    def test_rewind(self):
        call=dict(kind='call',peer='p1',at=5000,eventId=3,method='seekTo',observedMs=7000,
                  targetMs=6000,drift=0,refMs=7000,instance=1,revision=1)
        evidence=sample(4,5200,6100)
        self.assertIsNone(rewind([call],100,'p1'))
        self.assertEqual(rewind([call,evidence],100,'p1'),1)
        self.assertEqual(rewind([call,evidence],100,'p1',1000),0)
        self.assertIsNone(rewind([call,dict(evidence,at=7100)],100,'p1'))
        legit=dict(call,drift=2000,refMs=5000)
        before=[dict(sample(i,3500+i*500,6000+i*250),drift=2000) for i in [1,2]]
        self.assertEqual(rewind(before+[legit,evidence],100,'p1'),0)
    def test_video(self):
        a=dict(kind='authority',peer='server',videoId='b',positionMs=0,isPlaying=False,revision=1,party=1,at=0,anchor=0)
        e=dict(sample(1,250,300),observedVideoId='a',playerState='paused',blocked=False)
        annotate([a,e])
        self.assertEqual(e['issue'],'video')
    def test_gap_rejoin_is_not_a_timer_failure(self):
        rows=[sample(i,i*500+200,i*500,p) for i in range(20) for p in ['p1','p2'] if p=='p1' or i>=10]
        g=frames(rows,['p1','p2'],0,1,{'p2':5000})
        self.assertEqual(sum(f['missing'] for f in g),0)
        self.assertEqual(next(f['center'] for f in g if f['converged']),5750)

    def test_duplicate_sample_cannot_confirm_convergence(self):
        rows=[sample(i,i*500+250,i*500,p) for p in ['p1','p2'] for i in (0,1)]
        rows.insert(0,dict(sample(0,249,1),issue='blocked'))
        self.assertTrue(match(rows)[1]['converged'])
        rows[-1]['ordinal']=3
        self.assertFalse(match(rows)[1]['converged'])

    def test_clock_and_wall_time(self):
        e=[dict(kind='clock',peer='p1',eventId=1,t=8,arrived=8,t0=0,t1=2,t2=12,t3=8,offsetMs=3)]
        reference(e)
        self.assertEqual(e[0]['rawRTT'],-2)

    def test_missing_and_failed_denominators(self):
        from metrics import analyze
        from stats import summarize
        rows=[]
        for i,status in enumerate(('interrupted','failed','NOT RUN')):
            r,a,g=analyze(dict(runId=str(i),mode='readiness',profile='R',clients=4,arm='C',layer='controlled',status=status),[])
            self.assertFalse(r['eligible'])
            self.assertNotIn('H1',r)
            self.assertFalse(a or g)
            rows.append(r)
        s=next(summarize(rows))
        self.assertEqual([s[k] for k in ('opportunities','attempted','failedRuns','notRun','interrupted')],[3,0,1,1,1])

    def test_cued_is_not_paused(self):
        a=dict(kind='authority',peer='server',videoId='b',positionMs=0,isPlaying=False,revision=1,party=1,at=0,anchor=0)
        e=dict(sample(1,250,0),observedVideoId='b',playerState='not-ready',blocked=False)
        annotate([a,e])
        self.assertEqual(e['issue'],'not-ready')
        self.assertFalse(frames([e],['p1'],0,1,{})[0]['complete'])

    def test_frame_counters_survive_reset(self):
        from metrics import counter_total
        self.assertEqual(counter_total([30,60,90,4,30]),120)
        self.assertEqual(counter_total([0,0,2,2,3]),3)
        self.assertEqual(counter_total([]),0)

    def test_corrupt_raw_is_rejected(self):
        import json,tempfile,subprocess
        from validate import ROOT,read_suite
        plan=json.loads(subprocess.check_output(['node',str(ROOT/'schedule.mjs'),'readiness']))
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)
            (path/'schedule.json').write_text(json.dumps(dict(driver='a'*64,list=plan)))
            p=plan[0]
            dest=path/p['runId']
            dest.mkdir()
            (dest/'attempt.json').write_text(json.dumps(p))
            self.assertEqual(next(read_suite(path))[0]['status'],'interrupted')
            m=dict(p,schemaVersion=1,started=0,durationMs=10,driver='a'*64,eventHash='f'*64,events=1,
                   status='failed',commit='a'*40,versions={})
            (dest/'manifest.json').write_text(json.dumps(m))
            (dest/'events.jsonl').write_text('{}')
            with self.assertRaisesRegex(ValueError,'digest'):next(read_suite(path))

    def test_privacy(self):
        e=dict(kind="ready",runId="test",peer="p1",eventId=1,t=5,arrived=5)
        validate('event',e)
        with self.assertRaises(ValueError):validate('event',dict(e,token="value"))
        with self.assertRaises(ValueError):validate('event',dict(e,runId="person@example.test"))

if __name__=='__main__':unittest.main()
