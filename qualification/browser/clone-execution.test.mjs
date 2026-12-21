import assert from 'node:assert/strict';
import test from 'node:test';
import {observeRoute} from './backend.mjs';
import {cloneExecution} from './clone-execution.mjs';

const operation='ai.clones.segmentation';
const cold={sessionCreates:2,sessionReuses:0,workerCreates:1,workerReuses:0,priorSessionReuses:0};
const run={operation,metrics:{inferences:1,batchAdapterReused:true,batchModelReused:false,
  cache:{rawGrids:2},execution:{projectionReleasedSessionBytes:512,onnxLifecycle:{...cold,scratch:'private'}}}};

test('Two stages after eviction, one worker, two raw grids, no backend inferred',()=>{
  const {signals,actual}=observeRoute(run);
  assert.equal(actual,'unknown');
  assert.deepEqual(signals.cloneExecution,{...cold,rawGrids:2,inferences:1,batchAdapterReused:true,
    batchModelReused:false,projectionReleasedSessionBytes:512});
  assert.equal(signals.execution,undefined);
});

test('Image, report and raw grid hits are distinct',()=>{
  for(const [item,img] of [[run,{reused:true}],[{...run,reused:true}],[
    {...run,metrics:{...run.metrics,cache:{result:true}}}]])
    assert.deepEqual(observeRoute(item,img).signals.cloneExecution,{resultReused:true});
  assert.deepEqual(cloneExecution({operation,metrics:{inferences:0,cache:{rawGrids:4}}}),{inferences:0,rawGrids:4});
});

test('A reused ONNX head is distinct from reuse of a whole model',()=>{
  const tail={...cold,sessionCreates:0,sessionReuses:1,workerCreates:0,workerReuses:1,priorSessionReuses:1};
  const metrics={inferences:1,batchModelReused:true,execution:{onnxScope:'cpu-tail',onnxLifecycle:tail}};
  assert.deepEqual(cloneExecution({operation,metrics}),{...tail,onnxScope:'cpu-tail',inferences:1});
});

test('Old adapter flags, malformed counters and unrelated tools do not claim session reuse',()=>{
  assert.equal(cloneExecution({...run,operation:'m2.trufor-v3'}),undefined);
  assert.equal(cloneExecution({operation,metrics:{batchModelReused:true}}),undefined);
  assert.deepEqual(cloneExecution({operation:'ai.clones.d2prl',metrics:{inferences:NaN,batchPipelineReused:true,
    batchModelReused:true,cache:{rawGrids:'2'}}}),{batchPipelineReused:true});
});
