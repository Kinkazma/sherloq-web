"""Cross-shard controls, compiled experiment populations and paired incidents."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from lab.codec import ROOT,load,save,Invalid,sha
from lab.analysis import analyze
from lab.capacity import capacity
from lab.comparison import compare, _scenario, station_index
from lab.experiments import selection
from lab.pca import check_pairs
from lab.replay import select
from lab.report import merge
from tests.support import make,simulate
from tests.test_experiment_ledger import plan,pair,A,B
from tests.test_reports import resigned


class Autonomy(unittest.TestCase):
    def setUp(self):
        manager=TemporaryDirectory(dir=ROOT/'tests')
        self.addCleanup(manager.cleanup)
        self.work=Path(manager.name)
        self.number=0

    def diagnostic(self,plan,station=None,**options):
        self.number+=1
        root=self.work/str(self.number)
        simulate(root,plan=plan,**options)
        doc=load(root/'diagnostic.json')
        if station:
            for s in doc['sessions']:
                s['sample']['relay']=dict(station=station,lease=sha(self.number))
        return resigned(doc)

    def test_station_is_not_the_capability_signature(self):
        p=make(repeat=4)
        a,b=[self.diagnostic(p,k) for k in (A,B)]
        self.assertEqual(a['device'],b['device'])
        result=compare(a,b)
        self.assertEqual(result['summary']['paired'],8)
        self.assertFalse(result['timings'])
        self.assertEqual(result['summary']['notes']['different-station-or-binding'],8)
        items=[]
        for i,d in enumerate((a,b)):
            dest=self.work/('input'+str(i))
            save(dest,d);items.append(dest)
        with self.assertRaisesRegex(Invalid,'station'):
            capacity(p,start=0,duration=7200,history=items)
        c=self.diagnostic(p,A)
        self.assertTrue(compare(a,c)['timings'])

    def test_shard_sessions_never_overwrite_another_worker(self):
        p=make(repeat=4)
        docs=[self.diagnostic(p,k,split=(i,2)) for i,k in enumerate([A,B],1)]
        m=merge(docs)
        self.assertEqual(len(m['devices']),1)
        self.assertEqual({t[0] for t in station_index(m).values()},{A,B})
        self.assertEqual({r['station'] for r in analyze(m)['routes']},{A,B})

    def test_adjacent_machines_across_rounds(self):
        positions=[]
        variants=set()
        for cycle in (0,1):
            for slot in (0,1):
                p=plan('pca',slot=slot,stride=2,cycle=cycle)
                info=selection(p,p.jobs)
                positions.append(info['position'])
                variants.update(info['groups'][0]['selection'])
        self.assertEqual(positions,[0,1,2,3])
        self.assertEqual(len(variants),19)
        for kw in [dict(slot=2,stride=2),dict(stride=2),dict(slot=0,stride=0),dict(slot=1,stride=True)]:
            with self.assertRaises(Invalid):
                plan('pca',**kw)

    def test_transform_deck_uses_same_preset_and_no_undocumented_parameter(self):
        p=plan('clone-transforms')
        ref=plan('clone-extended').jobs[0].row
        self.assertEqual([j.row['variant'] for j in p.jobs],['shift','mirror-x','rotate-90','scale-125'])
        for j in p.jobs:
            self.assertEqual(j.row['config'],'clone-19')
            self.assertEqual(j.row['fixture'],'copy-move')
            self.assertEqual(j.row['params'],ref['params'])
            self.assertEqual(j.row['sizeMP'],1)
        self.assertEqual(len(plan('clone-transforms',sampling='sample',slot=0).jobs),1)

    def test_failed_relational_property_can_be_replayed_as_a_pair_only(self):
        p=plan('pca',picks=['pca=distance-0,distance-0-eq'])
        a=self.diagnostic(p,steps=lambda job,i:pair(job,i,True))
        self.assertEqual(a['summary']['pcaPairs']['failed'],1)
        self.assertEqual(a['summary']['exitCode'],2)
        self.assertEqual(len(select(a)['signatures']),2)
        b=self.diagnostic(p,steps=lambda job,i:pair(job,i,False))
        x=b['records']
        self.assertEqual(check_pairs(x)['passed'],1)
        with self.assertRaises(Invalid):
            check_pairs(x[:1])
        with self.assertRaises(Invalid):
            check_pairs([*x,x[0]])
        y=deepcopy(x)
        y[1]['device']=sha('elsewhere')
        self.assertEqual(check_pairs(y)['inconclusive'],1)
        y=deepcopy(x)
        stats=y[1]['result']['observation']['results'][0]['outputs'][0]['science']['checks'][-1]['stats']
        stats['frameSha256']=sha('changed')
        self.assertEqual(check_pairs(y)['inconclusive'],1)
        stats['rgbSha256']=sha('wrong')
        with self.assertRaises(Invalid):
            check_pairs(y)

    def test_scenario_comparison_is_selective(self):
        for kind,old,new,expected in [
            ('studio',dict(renderer='webgl2',draws=1),dict(renderer='canvas2d',draws=40),set()),
            ('views',dict(quality=95),dict(quality=90),{'scenario-result-changed'}),
            ('residence',dict(loads=[dict(pixelSha256=sha(1),computeMs=30)]),
             dict(loads=[dict(pixelSha256=sha(1),computeMs=300)]),set()),
            ('residence',dict(loads=[dict(pixelSha256=sha(1))]),dict(loads=[dict(pixelSha256=sha(2))]),
             {'residence-raster-changed'}),
            ('archive',dict(records=[],sourcePixelSha256=sha(1),native=[dict(pixelSha256=sha(1))]),
             dict(records=[],sourcePixelSha256=sha(1),native=[dict(pixelSha256=sha(2))]),{'archive-raster-changed'})]:
            changes,notes=set(),set()
            _scenario(kind,{kind:old},{kind:new},changes,notes)
            self.assertEqual(changes,expected)
