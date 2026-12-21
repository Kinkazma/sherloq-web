import {test} from 'node:test';
import assert from 'node:assert/strict';
import {terminalUiCheck,testProxy} from './proxy.mjs';

const operation='inspection.adjust',field='brightness',hash='2'.repeat(64);
const row={id:'gesture',operation,config:operation,runnable:true,sizeMP:1,
  gesture:{field,values:[1,3]},fixture:'color-chart'};

async function exercise(fault='',collect=true){
  const waits=[],phases=[],events=[];
  let time=0,released=false,detached=false,subscribe,busy=false;
  const report={textContent:JSON.stringify({status:'ok'})};
  if(fault==='initial')report.textContent=JSON.stringify({status:'error',error:'private text'});
  const control={
    isConnected:true,disabled:false,value:'0',getClientRects:()=>[{}],checkValidity:()=>true,
    dispatchEvent({type}){
      events.push(type);
      if(type==='pointerdown')subscribe({operation,field,kind:'parameter-preview.gesture',
        metrics:{phase:'begin',gestureEpoch:1}});
      if(type==='input'){
        if(fault==='interrupt')this.isConnected=false;
        if(fault==='no-draw'||(fault==='old-draw'&&this.value==='3'))return;
        subscribe({operation,field,kind:'parameter-preview.frame',gestureEpoch:1,
          lastAdmittedInput:{clock:'performance.now',observedAt:time}});
        subscribe({kind:'parameter-preview.adaptive',metrics:{key:'pixels/'+operation+'/1'}});
      }
      if(type==='pointerup'){
        released=true;busy=true;
        subscribe({operation,field,kind:'parameter-preview.gesture',metrics:{phase:'end',outcome:'commit-intention'}});
        if(fault==='failed'){
          subscribe({level:'error',kind:'dispatch.failed'});
          report.textContent=JSON.stringify({status:'ok',ui:{failedAttempt:{status:'error',error:'private text'}}});
        }
      }
    }
  };
  const record={panel:{shadowRoot:{getElementById:id=>id==='provenance'?report:control}},
    controller:{
      input:()=>({source:{width:1000,height:1000},hash}),
      settings:()=>({individual:{[operation]:{[field]:fault==='changed'?11:Number(control.value)}}}),
      snapshot(){
        const state={busy,hasResult:fault!=='initial',hasReport:true,previewPending:false,
          sherloqScheduling:{active:false,pending:false}};
        if(released)busy=false;
        return state;
      }
    }};
  const documents=new Map([[operation,record]]);
  const doubles={
    makeInputs:()=>({files:fault==='missing'?[]:[{}],hashes:[hash],truth:{synthetic:true}}),
    openWorkspace:()=>({state:{active:operation,documents},openImage:async()=>{},
      closeAll:async()=>{if(fault==='cleanup')throw Error('private text');documents.clear();}}),
    runtimeContext:{subscribe(fn){subscribe=fn;return ()=>{detached=true;};}}
  };
  const values={labProgress:async(_,data)=>phases.push(data.phase),PointerEvent:class extends Event{},
    performance:{now:()=>time},setTimeout(fn,ms){
      waits.push(ms);
      time+=ms;
      if(time>2000)throw Error('Spent a safety timeout');
      queueMicrotask(fn);
    }};
  const old=Object.getOwnPropertyDescriptors(globalThis);
  try{
    for(const [k,value] of Object.entries(values))Object.defineProperty(globalThis,k,{configurable:true,value});
    const report=await testProxy({row,attempt:'test',modes:['cpu','auto'],timeout:60000,collect},doubles);
    assert.doesNotMatch(JSON.stringify(report),/private text/);
    return {mode:report.results[1],cpu:report.results[0],waits,phases,events,detached};
  }finally{
    for(const key of Object.keys(values)){
      if(old[key])Object.defineProperty(globalThis,key,old[key]);
      else delete globalThis[key];
    }
  }
}

test('collection preserves input cadence and releases a presented gesture immediately',async()=>{
  const {mode,cpu,waits,events,detached}=await exercise();
  assert.equal(cpu.functional,'not-run');
  assert.equal(cpu.phase,'admission');
  assert.equal(mode.functional,'reported');
  assert.equal('passed' in mode.proxy,false);
  assert.deepEqual(waits,[95,95,20]);
  assert.equal(mode.proxy.heldMs,190);
  assert.equal(mode.proxy.holdAfterInputsMs,0);
  assert.equal(mode.proxy.lastInputPresented,true);
  assert.equal(mode.proxy.lastPresentationInputMs,mode.proxy.lastInputMs);
  assert.equal(mode.proxy.finalSetting,3);
  assert.equal(mode.proxy.finalMs,20);
  assert.deepEqual(mode.proxy.values,[{value:1,atMs:0},{value:3,atMs:95}]);
  assert.deepEqual([mode.proxy.computed,mode.proxy.presented],[2,2]);
  assert.deepEqual(events,['pointerdown','pointermove','input','pointermove','input','pointerup']);
  assert.ok(detached);
});

test('an earlier presentation cannot release the final gesture, an unexpected final value is retained',async()=>{
  const {mode}=await exercise('old-draw');
  assert.equal(mode.proxy.presented,1);
  assert.equal(mode.proxy.holdAfterInputsMs,900);
  assert.equal(mode.proxy.lastInputPresented,false);
  const changed=await exercise('changed');
  assert.equal(changed.mode.functional,'reported');
  assert.equal(changed.mode.proxy.settingsObserved,false);
  assert.equal(changed.mode.proxy.finalSetting,11);
  assert.deepEqual(changed.waits,[95,95,20]);
  assert.deepEqual((await exercise('',false)).waits,[95,95,900,20]);
});

test('absence of an adaptive presentation remains an observation, historical checks still apply',async()=>{
  const {mode}=await exercise('no-draw');
  assert.equal(mode.functional,'reported');
  assert.equal(mode.proxy.presented,0);
  assert.equal(mode.proxy.finalObserved,true);
  assert.equal('passed' in mode.proxy,false);
  const old=await exercise('no-draw',false);
  assert.equal(old.mode.functional,'failed');
  assert.equal(old.mode.proxy.passed,false);
  assert.equal((await exercise('',false)).mode.proxy.passed,true);
});

test('terminal failure after restoring the old result is retained without waiting the full deadline',async()=>{
  const {mode,waits,detached}=await exercise('failed');
  assert.equal(mode.functional,'failed');
  assert.deepEqual(mode.error,{phase:'gesture',code:'REPORT_ERROR'});
  assert.deepEqual(waits,[95,95,20]);
  assert.equal(mode.proxy.heldMs,190);
  assert.equal(mode.proxy.presented,2);
  assert.deepEqual(mode.proxy.errors,['dispatch.failed']);
  assert.equal('passed' in mode.proxy,false);
  assert.equal(mode.proxy.finalObserved,false);
  assert.ok(detached);
  const initial=await exercise('initial');
  assert.deepEqual(initial.mode.error,{phase:'initial-result',code:'REPORT_ERROR'});
  assert.deepEqual(initial.waits,[]);
  assert.deepEqual(initial.events,[]);
});

test('no source, interrupted gesture or failed cleanup never erase completed observations',async()=>{
  const empty=await exercise('missing');
  assert.deepEqual(empty.mode.error,{phase:'input',code:'NO_TEST_INPUT'});
  const partial=await exercise('interrupt');
  assert.deepEqual(partial.mode.error,{phase:'gesture',code:'INPUT_INTERRUPTED'});
  assert.equal(partial.mode.proxy.inputs,1);
  assert.equal(partial.mode.proxy.heldMs,95);
  assert.equal(partial.events.at(-1),'pointerup');
  const closed=await exercise('cleanup');
  assert.equal(closed.mode.functional,'failed');
  assert.equal(closed.mode.proxy.finalObserved,true);
  assert.deepEqual(closed.mode.error,{phase:'cleanup',code:'UI_CLOSE'});
});

test('do not infer a failure from an interim, absent, malformed or stale report',()=>{
  const meta={textContent:'{"status":"cancelled"}'};
  const check=terminalUiCheck({panel:{shadowRoot:{getElementById:()=>meta}}});
  const idle={hasReport:true,hasResult:false,busy:false};
  for(const flags of [{busy:true},{hasReport:false},{previewPending:true},
    {sherloqScheduling:{pending:true}},{sherloqScheduling:{active:true}}])
    assert.equal(check({...idle,...flags}),undefined);
  assert.equal(check(idle),'REPORT_CANCELLED');
  for(const text of ['','{','{"status":"ok"}','{"status":"partial"}']){
    meta.textContent=text;
    assert.equal(check(idle),undefined);
  }
});
