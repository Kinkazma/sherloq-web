"""One reference, several returns. No application, browser or images are needed."""
from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch

from .series import scan,summarize
from .test_compare import fixture,packet


class Series(TestCase):
    def run_series(self,*right,limit=6):
        base=packet(fixture(),'a')
        with patch("science.observations.rows",side_effect=lambda d,**k:[d['row']]),\
             patch("science.series.read",side_effect=[base,*right]) as read:
            observed=list(scan("ref",range(len(right)),limit=limit))
            self.assertEqual(read.call_count,1+len(right))
            return observed

    def test_duplicates_and_failure_do_not_hide_later_packets(self):
        r=packet(fixture(),'b')
        items=self.run_series(packet(fixture(),'a'),OSError(),r,deepcopy(r),packet(fixture(),'c'))
        self.assertEqual([x['state'] for x in items],
                         ['duplicate','unreadable','compared','duplicate','compared'])
        self.assertEqual([items[i]['first'] for i in [0,3]],[0,3])
        self.assertEqual(items[4]['positions'],{'paired':1})
        self.assertEqual(items[4]['fileCounts'],{'identical':1})
        self.assertEqual(items[4]['examples'],[])

    def test_input_drift_does_not_count_as_an_output(self):
        r=packet(fixture(),'b')
        r['row']['modes'][0]['output']['outputs'][0]['pixelSha256']='a'*64
        result,=self.run_series(r)
        self.assertEqual(result['observations'],{'decoded-input':1})
        self.assertEqual(result['fileCounts'],{})

    def test_unknown_provider_route_can_hide_real_count_changes(self):
        a,b=[packet(fixture(),key) for key in ('a','b')]
        for i,p in enumerate([a,b]):
            o=p['row']['modes'][0]['output']['outputs'][0]
            o.update(actual='unknown',providerExecutions=dict(observed=True,webgpu=1-i,wasm=i,unknown=0))
        del o['score']
        with patch("science.observations.rows",side_effect=lambda d,**k:[d['row']]),\
             patch("science.series.read",side_effect=[a,b]):
            result,=scan("ref",["other"])
        self.assertEqual(result['observations'],{'provider-counts-changed':1,'score-omitted':1})
        self.assertEqual(result['metricGaps'],{'png-not-recorded':1})
        self.assertEqual([x['wasm'] for x in result['examples'][0]['providers']],[0,1])
        self.assertEqual(result['examples'][1]['scores'],[.5,None])

    def test_auxiliary_values_and_missing_signatures_appear_in_summary(self):
        files=[dict(exportIndex=0,extension='npz',state='numeric-planes',unselected=[0,0],
                    fields=[dict(state='identical-plane',name='map',omitted=['underflow']*2)])]
        outputs=[dict(state='paired',files=files,auxiliaryValues=dict(omitted=[None,'not-recorded'])),
                 dict(state='paired',files=[],auxiliaryValues=dict(entries=[
                     dict(scoreDelta=-1,ranks=[2,1]),
                     dict(meanDelta=.25,validBlocks=[3,4]),
                     dict(meanDelta=None,validBlocks=[0,0])]))]
        data=dict(rows=[dict(right={'stage':'mini'},outputs=outputs)],positions={'paired':1},
                  exports={},right=dict(packet='e'*64,station=None,stages={}))
        result=summarize(data,0)
        self.assertEqual(result['observations'],{'auxiliary-omitted':1,'auxiliary-scoreDelta':1,
                         'auxiliary-ranks':1,'auxiliary-meanDelta':1,'auxiliary-validBlocks':1})
        self.assertEqual(result['metricGaps'],{'empty-native-grid':1,'plane-underflow':1})

    def test_sample_drift_and_score_are_distinct(self):
        r=packet(fixture(),'b')
        out=r['row']['modes'][0]['output']['outputs'][0]
        out['files'][0].update(hash='f'*64,sampleSha256='f'*64)
        out['score']=0.2
        result,=self.run_series(r,limit=1)
        self.assertEqual(result['observations'],{'output-scoreDelta':1,'different-samples':1})
        self.assertEqual(len(result['examples']),1)
        self.assertEqual(result['examplesOmitted'],1)

    def test_unequal_containers_unchanged_map_and_nonfinite_field(self):
        field=dict(name='map',state='identical-plane',nonFinite=[0,0])
        value=dict(state='paired',files=[dict(exportIndex=1,extension='npz',state='numeric-planes',
                   sameFile=False,unselected=[0,0],fields=[field])])
        data=dict(rows=[dict(right={'stage':'mini'},left={},state='paired',outputs=[value])],positions={'paired':1},
                  exports={'numeric-planes':1},right=dict(packet='e'*64,station=None,stages={}))
        result=summarize(data,0)
        self.assertEqual(result['observations'],{})
        self.assertEqual(result['fileCounts'],{'different':1})
        self.assertEqual(result['differingFiles'],[dict(extension='npz',state='numeric-planes',count=1)])
        self.assertEqual(result['planes'],{'identical-plane':1})
        field.update(nonFinite=[2,2])
        result=summarize(data,0)
        self.assertEqual(result['observations'],{'non-finite':1})
        self.assertEqual(result['examplesOmitted'],1)

    def test_hash_changes_have_a_kind_even_when_examples_disabled(self):
        files=[dict(exportIndex=i,extension=ext,state=kind,sameFile=False)
               for i,(ext,kind) in enumerate([('json','bytes-only'),('json','bytes-only'),
                                             ('png','identical-samples')])]
        outputs=[dict(state='paired',files=files)]
        data=dict(rows=[dict(right={'stage':'mini'},outputs=outputs)],positions={'paired':1},
                  exports={},right=dict(packet='e'*64,station=None,stages={}))
        result=summarize(data,0)
        self.assertEqual(result['differingFiles'],
                         [dict(extension='json',state='bytes-only',count=2),
                          dict(extension='png',state='identical-samples',count=1)])
        self.assertEqual(result['observations'],{})
        self.assertEqual(result['fileCounts'],{'different':3})
