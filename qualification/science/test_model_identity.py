"""Only admit compatible model input sets. Implementation changes remain visible."""
from copy import deepcopy
import unittest

from lab.codec import Invalid,sha
from plans.catalog import inventory
from .compare import compare_output
from .observations import admit
from .test_compare import fixture


def observation(operation):
    source={m['operation']:m for m in inventory()['standalone']}
    ident=source[operation]
    program,weights=source['m2.trufor-v3']['auxiliary']
    model=dict(schema='sherloq.standalone-model/1',id=ident['id'],graph=ident['graphSha256'],
               code='e'*64,weights=weights['sha256'],program=program['sha256'])
    item=fixture()
    mode=item['modes'][0]
    output=mode['output']['outputs'][0]
    for row in (item['request'],output):
        row.update(operation=operation,catalogOperation=operation)
    item['request']['config']=operation
    output.update(modelRequired=True,modelIdentity=model,
                  modelSha256=sha([model[k] for k in ('id','graph','weights','program')]),
                  providerExecutions=dict(observed=True,webgpu=4,wasm=0,unknown=0))
    return item['request'],mode,output


class Identity(unittest.TestCase):
    def test_identical_omissions_are_not_an_identified_model(self):
        for op in ('m2.dinolizer','m2.trufor-mini2p','jpeg.comprint','various.median'):
            item=fixture()
            mode=item['modes'][0]
            for obj in (item['request'],mode['output']['outputs'][0]):
                obj.update(operation=op,catalogOperation=op)
            with self.subTest(op=op),self.assertRaisesRegex(Invalid,'unverified-model'):
                admit(item['request'],mode)

    def test_provider_counts_reject_non_measurements(self):
        for value in (True,{'observed':1},{'wasm':-1},{'webgpu':0.1},{'other':'text'}):
            item=fixture()
            mode=item['modes'][0]
            mode['output']['outputs'][0]['providerExecutions']=value
            with self.subTest(provider=value),self.assertRaisesRegex(Invalid,'invalid-provider-counts'):
                admit(item['request'],mode)

    def test_matched_inputs_with_code_and_provider_differences(self):
        for op in ('m2.trufor-v3','m2.trufor-mini2p'):
            request,mode,a=observation(op)
            b=deepcopy(a)
            b['modelIdentity']['code']='b'*64
            b['providerExecutions'].update(webgpu=1,wasm=3)
            result=compare_output(admit(request,mode)[0],b)
            self.assertEqual(result['state'],'paired')
            self.assertEqual(result['codeSha256'],['e'*64,'b'*64])
            self.assertEqual([x['wasm'] for x in result['providerExecutions']],[0,3])

    def test_bad_inputs_with_recomputed_hash(self):
        for op in ('m2.trufor-v3','m2.trufor-mini2p'):
            for key in ('id','graph','program','weights','swap','schema','code','extra'):
                request,mode,out=observation(op)
                model=out['modelIdentity']
                if key=='swap':
                    model['weights'],model['program']=model['program'],model['weights']
                else:
                    model[key]='bad' if key=='code' else 'b'*64
                out['modelSha256']=sha([model[k] for k in ('id','graph','weights','program')])
                with self.subTest(op=op,key=key),self.assertRaises(Invalid):
                    admit(request,mode)
