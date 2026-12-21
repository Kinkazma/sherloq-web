// Run in a fresh browser context with the production workspace and controls.
// A reported draw+rAF is not a GPU fence, a compositor receipt or a touch test.
import {makeInputs} from './inputs.mjs';
import {followDependencies,workReporter} from './lifecycle.mjs';

const root='/wp-content/plugins/sherloq-browser/assets/';
const fields={
  'ela.classic':'scale','detail.gradient':'intensity','inspection.adjust':'brightness',
  'detail.echo':'radius','inspection.magnifier':'percent','inspection.sherloq7c':'revelation'
};
const now=()=>performance.now();
const delay=t=>new Promise(resolve=>setTimeout(resolve,t));
export const validUiTimeout=(timeout,collect)=>timeout===null?collect===true:
  Number.isSafeInteger(timeout)&&timeout>0&&timeout<=2147483647;
const expired=deadline=>deadline!==null&&now()>=deadline;

export function trackPanel(attempt){
  const send=detail=>globalThis.labProgress(attempt,{requested:'auto',...detail});
  const work=workReporter(send);
  let run=0,active=false;
  return {stop:followDependencies(send),
    sample(phase,state){
      if(state.busy===true&&!active)run++;
      active=state.busy===true;
      if(active)work({phase,panel:state.progress},run);
    },
    preview(computed){work({phase:'gesture',computed});}};
}

export async function openWorkspace({batchFactory}={}) {
  // The host does not install a service worker or mount private integrations.
  // Import the shell body, local styles and the same public mountWorkspace.
  const source=await (await fetch(root+'app.html')).text();
  const doc=new DOMParser().parseFromString(source,'text/html');
  doc.querySelectorAll('script').forEach(el=>el.remove());
  document.documentElement.lang='fr';
  document.body.replaceWith(document.adoptNode(doc.body));
  for (const style of doc.querySelectorAll('link[rel="stylesheet"]')) {
    const link=document.createElement('link');
    link.rel='stylesheet';
    link.href=root+style.getAttribute('href');
    document.head.append(link);
  }
  const {mountWorkspace:mount}=await import(root+'workspace.js');
  const mountWorkspace=batchFactory?doc=>mount(doc,{batchFactory}):mount;
  globalThis[Symbol.for('sherloq.lab.observe')]?.();
  const workspace=mountWorkspace(document);
  document.getElementById('workspace-app').inert=false;
  document.getElementById('startup-notice')?.remove();
  return workspace;
}

async function until(predicate,deadline) {
  while (!expired(deadline)) {
    if (predicate()) return true;
    await delay(20);
  }
  return false;
}

// An idle tool may keep an older result after a failed attempt (app.js).
// Neither an empty frame, nor a transient report during computation is a
// terminal error. Keep only a code, never the product's report or message.
export function terminalUiCheck(record) {
  let previous,code;
  return state=>{
    if(record?.closed)return 'TOOL_CLOSED';
    const schedule=state?.sherloqScheduling;
    if(record?.loading||state?.busy||state?.previewPending||schedule?.active||schedule?.pending)return;
    if(record?.error)return 'TOOL_ERROR';
    if(!state?.hasReport)return;
    const text=record.panel?.shadowRoot?.getElementById('provenance')?.textContent;
    if(!text||text.length>8*1024*1024)return;
    if(text===previous)return code;
    previous=text;
    code=undefined;
    let report;
    try {report=JSON.parse(text);}catch {return;}
    const status=report?.ui?.failedAttempt?.status??report?.status;
    if(status==='error'||status==='failed')code='REPORT_ERROR';
    if(status==='cancelled')code='REPORT_CANCELLED';
    return code;
  };
}
class GestureIssue extends Error {}

function pointer(control,type,i) {
  const event=new PointerEvent(type,{bubbles:true,composed:true,isPrimary:true,pointerType:'mouse',
    pointerId:45,button:type==='pointermove'?-1:0,buttons:type==='pointerup'?0:1,clientX:40+i*15,clientY:100});
  Object.defineProperty(event,'hoverSlider',{value:true});
  control.dispatchEvent(event);
}

async function gesture(row,record,control,runtime,deadline,collect,output,check,tracking) {
  const op=row.operation,{field,values}=row.gesture;
  const local=op==='inspection.magnifier',native=op==='inspection.sherloq7c';
  const get=()=>record.controller.snapshot();
  const settings=()=>{
    const s=record.controller.settings();
    return op==='ela.classic'?s.current:s.individual?.[op];
  };
  const proxy={kind:local?'local-control':native?'native-latest':'adaptive-preview',
    driver:'synthetic-pointer-and-input',trusted:false,inputs:0,computed:0,presented:0,
    firstComputeMs:null,firstPresentationMs:null,firstInputToPresentationMs:null,finalMs:null,
    finalObserved:false,values:[],startsAt:Number(control.value),errors:[],compositorAcknowledged:false};
  if(collect)output.proxy=proxy;
  const start=now();
  let active=true,epoch,pending=null,releasedAt,sawProvisional=false,sawBusy=false,nativeAck=false;
  let lastInputAt,lastPresentationInput;
  const label=value=>!collect||typeof value==='string'&&/^[a-zA-Z0-9_.-]{1,96}$/.test(value)?value:'unknown';
  const focus=op==='ela.classic'?'ela/classic/':'pixels/'+op+'/';
  if(!native&&!local)tracking?.preview(0);
  const unsubscribe=runtime.subscribe(e=>{
    const current=e.operation===op&&e.field===field;
    if (e.level==='error' && proxy.errors.length<4) proxy.errors.push(label(e.kind));
    if (native&&e.operation===op&&e.kind==='sherloq.latest.presentation-ack'&&e.finalCurrent)
      nativeAck=true;
    if (current && e.kind==='parameter-preview.gesture') {
      if (e.metrics?.phase==='begin') epoch=e.metrics.gestureEpoch;
      if (e.metrics?.phase==='end') proxy.commit=label(e.metrics.outcome);
    }
    if (!active||native||local) return;
    if (current && epoch && e.gestureEpoch===epoch &&
        ['ela.preview.displayed','parameter-preview.frame'].includes(e.kind)) {
      proxy.computed++;
      tracking?.preview(proxy.computed);
      proxy.firstComputeMs??=now()-start;
      pending=e.lastAdmittedInput??{};
    }
    // Runtime diagnostics intentionally redact adaptive tokens. The isolated
    // workspace has just this tool, so count only a matching post-frame ACK.
    if (pending && e.kind==='parameter-preview.adaptive' && e.metrics?.key?.startsWith(focus)) {
      proxy.presented++;
      proxy.firstPresentationMs??=now()-start;
      if (pending.clock==='performance.now' && pending.observedAt>=start && pending.observedAt<=now()){
        lastPresentationInput=pending.observedAt;
        proxy.firstInputToPresentationMs??=now()-pending.observedAt;
      }
      pending=null;
    }
  });
  try {
    pointer(control,'pointerdown',0);
    try {
      for (const [i,value] of values.entries()) {
        if (expired(deadline)) break;
        if (control.disabled || !control.isConnected) break;
        pointer(control,'pointermove',i+1);
        control.value=String(value);
        if (!control.checkValidity() || Number(control.value)!==value) break;
        lastInputAt=now();
        control.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
        proxy.inputs++;
        proxy.values.push({value,atMs:now()-start});
        await delay(95);
        sawProvisional ||= !get().hasResult;
      }
      if(collect&&proxy.inputs!==values.length)throw new GestureIssue('INPUT_INTERRUPTED');
      // Field runs release once a timestamped presentation includes the last input.
      // Keep the historical fixed-duration workload reproducible in the lab.
      if (!local && !native){
        if(collect){
          // Pointer hold is part of the gesture, not a result deadline.
          const begin=now(),limit=deadline===null?begin+900:Math.min(begin+900,deadline);
          while(now()<limit&&!(lastPresentationInput>=lastInputAt)){
            const failure=check(get());
            if(failure)throw new GestureIssue(failure);
            await delay(Math.max(0,Math.min(20,limit-now())));
          }
          proxy.holdAfterInputsMs=now()-begin;
          proxy.lastInputPresented=lastPresentationInput>=lastInputAt;
          proxy.lastInputMs=lastInputAt-start;
          proxy.lastPresentationInputMs=lastPresentationInput===undefined?null:lastPresentationInput-start;
          proxy.holdLimitMs=900;
        }else await delay(Math.max(0,Math.min(900,deadline-now())));
      }
    } finally {
      releasedAt=now();
      active=false;
      if(collect)proxy.heldMs=releasedAt-start;
      pointer(control,'pointerup',values.length);
    }
    proxy.heldMs=releasedAt-start;
    proxy.settingsObserved=settings()?.[field]===values.at(-1);
    if (!local) {
      proxy.finalObserved=await until(()=>{
        const state=get();
        tracking?.sample('final-result',state);
        if(collect){
          const failure=check(state);
          if(failure)throw new GestureIssue(failure);
        }
        sawBusy ||= state.busy;
        sawProvisional ||= !state.hasResult;
        const idle=!state.busy&&!state.previewPending&&!state.sherloqScheduling.active&&!state.sherloqScheduling.pending;
        const settled=native ? nativeAck : (sawBusy||sawProvisional)&&proxy.commit==='commit-intention';
        return settled&&idle&&state.hasReport&&state.hasResult&&(collect||settings()?.[field]===values.at(-1));
      },deadline);
      if (proxy.finalObserved) proxy.finalMs=now()-releasedAt;
    }
    proxy.settingsObserved=settings()?.[field]===values.at(-1);
    if(collect){
      const current=settings()?.[field];
      proxy.finalSetting=Number.isFinite(current)?current:null;
    }
    proxy.receipt=local?'stored-setting':native?'presentation-ack':'guarded-adaptive-report';
    if(!collect)proxy.passed=proxy.inputs===values.length && proxy.settingsObserved && !proxy.errors.length &&
      (local || proxy.finalObserved&&(native||proxy.presented>0));
    return proxy;
  } finally {unsubscribe();}
}

export async function testProxy({row,modes,attempt,sample,timeout,collect:requestedCollection},doubles) {
  const collect=requestedCollection===true;
  if(!validUiTimeout(timeout,collect))throw RangeError('Invalid gesture timeout');
  const start=now(),deadline=timeout===null?null:start+timeout;
  const signal=detail=>globalThis.labProgress(attempt,detail);
  const base={id:row.id,config:row.config,operation:row.operation,sizeMP:row.sizeMP,fixture:row.fixture};
  const results=modes.map(requested=>({requested,functional:'not-run',acceleration:'unchecked',
    actual:'unknown',reason:'ui-defaults-only',numerical:'unchecked',outputs:[],...(collect&&{phase:'admission'})}));
  const output=results.find(r=>r.requested==='auto');
  if (!output) return {...base,results};
  if (!row.runnable || !Object.hasOwn(fields,row.config) || row.operation!==row.config ||
      fields[row.config]!==row.gesture?.field || !Array.isArray(row.gesture.values) ||
      row.gesture.values.length<2 || row.gesture.values.length>64 || !row.gesture.values.every(Number.isFinite)) {
    output.reason='unsupported-gesture';
    return {...base,results};
  }
  delete output.reason;
  delete output.phase;
  output.functional='failed';
  let workspace,tracking,phase='starting';
  if(!collect)await signal({requested:'auto',phase});
  try {
    if(collect)await signal({requested:'auto',phase});
    phase='input';
    const input=await (doubles?.makeInputs??makeInputs)(row,sample);
    if (input?.files?.length!==1) throw new GestureIssue(collect?'NO_TEST_INPUT':'A gesture needs one source');
    base.inputs=input.hashes;
    base.truth=input.truth;
    phase='workspace';
    workspace=await (doubles?.openWorkspace??openWorkspace)();
    const {runtimeContext}=doubles??await import(root+'runtime-context.js');
    if(collect)tracking=trackPanel(attempt);
    phase='open';
    await signal({requested:'auto',phase});
    await workspace.openImage(input.files[0],{requestedTool:row.config});
    const record=workspace.state.documents.get(row.config);
    const ctl=record?.controller;
    if (!ctl || workspace.state.active!==row.config) throw new GestureIssue(collect?'TOOL_NOT_OPEN':'Tool did not open');
    const {source,hash}=ctl.input();
    if (hash!==input.hashes[0] || source.width*source.height!==row.sizeMP*1e6)
      throw new GestureIssue(collect?'WRONG_INPUT':'Wrong source in tool');
    phase='initial-result';
    if(collect)await signal({requested:'auto',phase});
    const check=collect?terminalUiCheck(record):null;
    const initial=await until(()=>{
      const state=ctl.snapshot(),failure=check?.(state);
      tracking?.sample(phase,state);
      if(failure)throw new GestureIssue(failure);
      return state.hasResult&&!state.busy;
    },deadline);
    if (!initial) throw Error('Initial result timeout');
    const id=row.config==='ela.classic'?'scale':'tool-param-'+row.gesture.field;
    const control=record.panel.shadowRoot.getElementById(id);
    if (!control?.getClientRects().length || control.disabled)
      throw new GestureIssue(collect?'INACTIVE_CONTROL':'Missing or inactive control');
    phase='gesture';
    await signal({requested:'auto',phase});
    output.proxy=await gesture(row,record,control,runtimeContext,deadline,collect,output,check,tracking);
    if(collect){
      if(expired(deadline))throw new GestureIssue('TIMEOUT');
      output.functional='reported';
    }else{
      if (!output.proxy.passed) throw Error('Missing control, preview or final acknowledgement');
      output.functional='passed';
    }
  } catch (e) {
    output.error=collect?{phase,code:expired(deadline)?'TIMEOUT':e instanceof GestureIssue?e.message:'UI_ERROR'}:
      {phase,code:expired(deadline)?'TIMEOUT':'UI_CHECK',message:String(e.message).slice(0,160)};
  } finally {
    tracking?.stop?.();
    try {
      await workspace?.closeAll();
      if(collect&&workspace&&workspace.state.documents.size!==0)output.cleanupError={code:'UI_NOT_CLOSED'};
    } catch { output.cleanupError={code:'UI_CLOSE'}; }
    if(collect&&output.cleanupError){
      output.functional='failed';
      output.error??={phase:'cleanup',code:output.cleanupError.code};
    }
    output.elapsedMs=now()-start;
  }
  return {...base,results,elapsedMs:now()-start};
}
