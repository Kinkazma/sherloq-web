"""No browser, decoder or network required for these identity and replay checks."""
from copy import deepcopy
from tempfile import TemporaryDirectory
from pathlib import Path
import unittest

from bench import read_profile
from lab.codec import Invalid, ROOT, file_sha, load, save, sha
from lab.controls import decode_checks, photo_controls
from lab.oracles import PHOTO_SCOPES, checked_scope
from lab.plan import compile_plan, inputs_index
from plans.coverage import assessability
from tests.support import cases, inventory

PACK=ROOT/'photos'
INPUTS=PACK/'inputs.json'


def plan(name,path=INPUTS):
    return compile_plan(read_profile(name),input_path=path,catalog=cases(),inventory=inventory(),
                        source=sha("photo-test"))


class Photos(unittest.TestCase):
    def test_control_derived_from_exact_files_and_versioned_script(self):
        official=load(ROOT/'plans/photo-controls.json')
        self.assertEqual(file_sha(PACK/'sources.json'),official['sources'])
        self.assertEqual(file_sha(PACK/'derive.py'),official['derivation'])
        controls=photo_controls()
        self.assertEqual(len(controls),4)
        declared=load(PACK/'sources.json')['files']
        self.assertEqual(sum(f["bytes"] for f in declared),959255)
        self.assertEqual({f['sha256'] for f in declared},set(controls))
        for item,record in zip(declared,load(INPUTS)['samples'],strict=True):
            self.assertEqual(item['sha256'],file_sha(PACK/item['path']))
            self.assertEqual(record['files'],[dict(path=item['path'],sha256=item['sha256'])])
            self.assertEqual(record['native'],[item['width'],item['height']])
            self.assertEqual((PACK/item['path']).stat().st_size,item['bytes'])

    def test_populations(self):
        for profile,n,controls in [('photos-light',8,0),('photos',28,8),('photos-numeric',16,8)]:
            p=plan(profile)
            self.assertEqual(len(p.jobs),n)
            self.assertEqual(len({j.id for j in p.jobs}),n)
            self.assertEqual(sum('nativeControl' in j.request() for j in p.jobs),controls)
            for job in p.jobs:
                row=job.row
                w,h=row['native']
                self.assertEqual(w*h/1_000_000,row['sizeMP'])
                self.assertNotEqual(row["sizeMP"],1)
                self.assertTrue(row['id'].endswith('-native'))
                self.assertEqual('nativeControl' in row,row['operation'] in PHOTO_SCOPES)

    def test_unknown_photo_does_not_inherit_measurements(self):
        with TemporaryDirectory() as d:
            path=Path(d)/'manifest'
            m=load(INPUTS)
            m['samples'][0]['files'][0]['sha256']='0'*64
            save(path,m)
            p=plan('photos-numeric',path)
            self.assertEqual(sum('nativeControl' in j.row for j in p.jobs),6)
            self.assertEqual(list(decode_checks([dict(inputSha256='0'*64,pixelSha256='0'*64)])),
                             ['INCONCLUSIVE'])

    def test_manifest_rejects_wrong_shape_and_units(self):
        with TemporaryDirectory() as d:
            for field,value in [('native',[True,512]),('native',[0,0]),('native',[512]),
                                ('sizeMP',1),('sizeMP',0.26),('fixture','noise-chart')]:
                item=load(INPUTS)
                item['samples'][0][field]=value
                path=Path(d)/'manifest'
                save(path,item)
                with self.assertRaises(Invalid):
                    inputs_index(path)
            with self.assertRaises(Invalid):
                plan('photos-numeric',None)

    def test_replay_needs_decoded_input_and_observed_output(self):
        for j in plan('photos-numeric').jobs:
            if 'nativeControl' not in j.row:
                continue
            c=j.row['nativeControl']
            scope,expected,params=PHOTO_SCOPES[j.row['operation']]
            s=dict(schema="sherloq.oracle/1",scope=scope,status='PASSED',
                   checks=[dict(id='photo-input-rgba8',ok=True),
                           dict(id='photo-export-sha256',ok=True,stats=dict(observed=c[expected]))])
            if expected=='histogram':
                s['checks'] += [dict(id=k,ok=True) for k in ('original-sha256','channel-order')]
            out=dict(inputSha256=j.row['inputHashes'][0],pixelSha256=c['pixelSha256'],
                     width=c['width'],height=c['height'],params=params,
                     operation=j.row['operation'],science=s)
            self.assertTrue(checked_scope(out))
            self.assertEqual(list(decode_checks([out])),['PASSED'])
            for k,v in [('inputSha256','a'*64),('pixelSha256','a'*64),('width',1),('params',{})]:
                self.assertFalse(checked_scope(dict(out,**{k:v})))
            bad=deepcopy(out)
            bad['science']['checks'][1]['stats']['observed']='0'*64
            self.assertFalse(checked_scope(bad))
            self.assertEqual(list(decode_checks([dict(out,pixelSha256='0'*64)])),['FAILED_NUMERICAL'])
