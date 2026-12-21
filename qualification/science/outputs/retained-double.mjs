// Node-only, non-visual doubles. Stream an analytic field on the actual 1 Mpx
// grid accepted by browser/views.mjs, never materializing a raster or canvas.
import {createHash} from 'node:crypto';
import {watchDraws} from '../../browser/views.mjs';
import {contractForDouble,sha256} from './double.mjs';
import {checkRetainedOutputs,retainedNames,retainedPin} from './retained.mjs';

const tag=key=>sha256('sherloq.retained-double/1/'+key);
const size=1000,count=size*size,changed=12345;
const layers=['Anomaly map','Heatmap — alternative palette','Channel 333 — diagnostic response'];
const normal=.25,hidden=Math.fround(.2515);
const hashes=new Map();
const base=name=>name==='map'?normal:.875;
const first=name=>name==='map' ? .75 : .125;

// Independent little-endian encoder for the declared output fingerprints.
function fieldHash(name,drift){
  const key=name+String(drift);
  if(!hashes.has(key)){
    const digest=createHash('sha256'),word=Buffer.alloc(4),block=Buffer.alloc(65536);
    word.writeFloatLE(base(name));
    for(let i=0;i<count;i+=block.length/4){
      const bytes=Math.min(block.length,4*(count-i));
      block.fill(word);
      if(!i)block.writeFloatLE(first(name));
      if(drift&&i<=changed&&changed<i+bytes/4)block.writeFloatLE(hidden,4*(changed-i));
      digest.update(block.subarray(0,bytes));
    }
    hashes.set(key,digest.digest('hex'));
  }
  return hashes.get(key);
}

// A deliberate many-to-one stand-in for two palettes. Code 333 is an
// independent opaque marker, unrelated to either scalar field.
function displayed(drift){
  const codes=[first('map'),normal,drift?hidden:normal].map(x=>Math.round(x*255));
  return {map:tag('palette-a/'+codes),map_alternative:tag('palette-b/'+codes.map(x=>255-x)),
    neuron333:tag('fixed-opaque-control')};
}

export async function simulateRetained(id,blockElements=65536){
  const contract=contractForDouble();
  for(const name of ['map','confidence','score'])Object.assign(contract[name],{thresholds:[.5],tolerance:.001});
  const evidence=new TextEncoder().encode('test-double: no model, reference or network');
  const source=tag('hypothetical-source');
  const totals={reference:0,candidate:0,reads:0,elements:0,workspace:0};
  const ctrl=new AbortController();
  const drift=['same-display','release-and-drift'].includes(id);
  function output(name){
    const candidate=name==='candidate',shift=candidate&&drift;
    let closed=false;
    const score=id==='decision' ? (candidate ? .5004 : .4996) :
      (candidate&&id==='score-drift' ? .501 : .499);
    const descriptor={role:candidate?'current':'qualified-web',...contract.variants[name],score,
      ...(candidate?{}:{evidenceSha256:sha256(evidence)}),variantSha256:contract.variantSha256,
      inputSha256:source,rgbSha256:tag('rgb'),noiseprintPpSha256:tag('declared-control'),
      preprocessingSha256:tag('pre'),postprocessingSha256:tag('post'),domainSha256:tag('whole'),
      runSha256:tag(name),width:size,height:size,hashes:{map:fieldHash('map',shift),confidence:fieldHash('confidence',false)}};
    function field(which){
      let next=0;
      return {width:size,height:size,channels:1,elementType:'Float32Array',length:count,byteLength:4*count,
        async readInto(view,offset){
          if(closed||offset!==next||view.length>blockElements)throw Error('wrong-window');
          next+=view.length;
          totals.reads++;totals.elements+=view.length;
          view.fill(base(which));
          if(!offset)view[0]=first(which);
          if(which==='map'&&shift&&offset<=changed&&changed<next)view[changed-offset]=hidden;
          if(id==='interrupted')ctrl.abort();
          return view;
        }};
    }
    const result={data:{width:size,height:size,score,map:field('map'),confidence:field('confidence')},
      provenance:{originalSha256:source,truforV3:{graphSha256:descriptor.graphSha256}},
      async release(){
        totals[name]++;
        await Promise.resolve();
        closed=true;
        if(candidate&&['release-failure','release-and-drift'].includes(id))throw Error('private');
        if(!candidate&&id==='false-release')return false;
      }};
    return {descriptor,result};
  }
  const reference=output('reference'),candidate=output('candidate');
  const referencePin=await retainedPin(contract,reference.descriptor);
  if(id==='model-drift')candidate.descriptor.modelSha256=tag('other-weights');
  if(id==='graph-drift')candidate.descriptor.graphSha256=tag('other-graph');
  if(id==='domain-drift')candidate.descriptor.domainSha256=tag('cropped');
  if(id==='threshold-drift')contract.map.tolerance=.01;
  if(id==='reference-drift')reference.descriptor.hashes.map=tag('other-reference');
  if(id==='different-score')reference.result.data.score=.51;
  if(id==='same-run')candidate.descriptor.runSha256=reference.descriptor.runSha256;
  if(id==='current-reference')reference.descriptor.role='current';
  if(id==='stream-drift')candidate.descriptor.hashes.map=tag('unverified');
  if(id==='missing-field')delete candidate.result.data.confidence;
  if(id==='evidence-drift')evidence[0]^=1;
  if(id==='provenance-drift')candidate.result.provenance.truforV3.modelSha256=tag('other-weights');
  if(id==='no-release')delete candidate.result.release;

  const mode={schema:'sherloq.views/1',scenario:'trufor',driver:'synthetic-dom',trusted:false,
    sourceSha256:source,width:size,height:size,requested:[...retainedNames]};
  const initial={id:'synthetic-report',status:'ok',operation:'m2.trufor-v3',provenance:{originalSha256:source}};
  const options=layers.map((textContent,i)=>({textContent,value:String(i)}));
  if(id==='partial')options.pop();
  const surfaces=retainedNames.map(()=>({})),tokens=displayed(drift),drawn={};
  const ctx={drawImage(surface){
    const name=retainedNames[surfaces.indexOf(surface)];
    drawn[name]=tokens[name];
  }},draw=watchDraws(ctx,()=>true);
  const control={isConnected:true,options,getClientRects:()=>[{width:20,height:30}],closest:()=>null,
    dispatchEvent(){
      this.selectedOptions=[options[this.value]];
      ctx.drawImage(surfaces[id==='surface-reused'?0:this.value]);
    }};
  const elements={'tool-layer':control,'task-run':new EventTarget(),provenance:{}};
  const stillLive=()=>!(id==='late-change'&&totals.elements===count*4);
  const ui={v:mode,initial,draw,get:key=>elements[key],report:()=>initial,
    phase(){},wait(ready){if(!ready())throw Error('no draw')},
    ctl:{settings:()=>({individual:{uiOptions:{truforView:retainedNames[control.value]}}})},
    current(){return {predictions:id==='rerun'?2:1,runSha256:candidate.descriptor.runSha256,
      reportId:initial.id,result:id==='swapped-owner'&&control.value==='1'?{}:candidate.result}},
    sourceStable:stillLive,async close(){totals.workspace++;draw.restore();return id!=='workspace-failure'}};
  const oldStyle=globalThis.getComputedStyle,oldObserver=globalThis.MutationObserver;
  if(oldStyle||oldObserver)throw Error('Use an isolated Node process');
  globalThis.getComputedStyle=()=>({visibility:'visible'});
  globalThis.MutationObserver=class{observe(){}disconnect(){}};
  try{
    const diagnostic=await checkRetainedOutputs({contract,reference,candidate,ui,
      referenceEvidence:id==='no-evidence'?null:evidence,
      referencePin:id==='no-pin'?null:referencePin,blockElements,signal:ctrl.signal});
    return {diagnostic,totals,codes:{reference:displayed(false),candidate:drawn}};
  }finally{delete globalThis.getComputedStyle;delete globalThis.MutationObserver;}
}
