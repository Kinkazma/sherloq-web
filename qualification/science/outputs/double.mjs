// Local numerical test doubles. Their identities refer only to this protocol.
// No provider, network model, source file or annotation is involved.
import {createHash} from 'node:crypto';
import {compareOutputResults,createMemoryOutputResult} from './adapter.mjs';
import {OUTPUT_CONTRACT} from './compare.mjs';

export const sha256=value=>createHash('sha256').update(value).digest('hex');
const tag=s=>sha256('sherloq.synthetic-output/1/'+s);
export const grid=Object.freeze({width:3,height:2});
export const fields=Object.freeze(['map','confidence','score']);
const sides=['reference','candidate'];
const fp32=fields.slice(0,2);
const vector=[0,.25,.5,.75,.875,1];
const confidence=[1,.25,.375,.5,.875,.125];

// Predicted diagnostic outcomes are independent of the comparison code.
// Expected negative controls must not be counted as agreements.
const same=['AGREEMENT','PASSED','UNCHANGED'];
const unknown=['INCONCLUSIVE','INCONCLUSIVE','INCONCLUSIVE'];
export const expectations={
  exact:same,
  boundary:same,
  'decision-only':['DIFFERENCE','PASSED','CHANGED'],
  localized:['DIFFERENCE','FAILED_NUMERICAL','CHANGED'],
  constant:same,
  'invalid-candidate':['DIFFERENCE','FAILED_NUMERICAL','INCONCLUSIVE',
    'map.candidate.invalid-values','score.candidate.invalid-values'],
  'invalid-reference':[...unknown,'confidence.reference.invalid-values'],
  'different-domain':[...unknown,'mismatch-domainSha256'],
  'wrong-hash':[...unknown,'confidence.candidate.hash-mismatch'],
  'missing-fields':[...unknown,'missing-fields'],
  'short-read':[...unknown,'map.candidate.hash-mismatch','map.candidate.invalid-values'],
  interrupted:[...unknown,'interrupted'],
  'release-error':[...unknown,'release-error']
};
for(const expected of Object.values(expectations))Object.freeze(expected);
Object.freeze(expectations);

export function contractForDouble(){
  const variant=side=>({modelSha256:tag('placeholder-model/'+side),graphSha256:tag('placeholder-graph/'+side)});
  const rule=()=>({tolerance:2**-10,thresholds:[.5,.75],range:'unit'});
  return {schema:OUTPUT_CONTRACT,variantSha256:tag('placeholder-variant'),
    variants:{reference:variant('reference'),candidate:variant('candidate')},
    map:rule(),confidence:rule(),score:rule()};
}

// One 96-byte workspace is recycled only after both asynchronous owners close.
export function workspace(){
  const all=new Float32Array(24);
  const slot=i=>({...grid,map:all.subarray(i,i+6),confidence:all.subarray(i+6,i+12)});
  return {reference:slot(0),candidate:slot(12)};
}

function reset(id,values){
  const {reference:a,candidate:b}=values;
  for(const x of [a,b]){x.map.set(vector);x.confidence.set(confidence);x.score=.5;}
  if(id==='boundary')b.map[1]+=2**-10;
  if(id==='decision-only'){
    b.map[2]=.5-2**-25;
    a.confidence[3]=.5-2**-25;
    b.score=.5-2**-54; // next lower FP64, indistinguishable after an FP32 conversion
  }
  if(id==='localized')b.map[5]=.125; // one element flips both cuts
  if(id==='constant')for(const x of [a,b])x.confidence.fill(.25);
  if(id==='invalid-candidate'){b.map[4]=NaN;b.score=1.125;}
  if(id==='invalid-reference')a.confidence[1]=-Infinity;
}

// Independent byte encoder. The comparator itself hashes the borrowed subviews.
function fingerprint(x){
  const field=v=>{
    const bytes=Buffer.alloc(4*v.length);
    v.forEach((value,i)=>bytes.writeFloatLE(value,4*i));
    return sha256(bytes);
  };
  const score=Buffer.alloc(8);score.writeDoubleLE(x.score);
  return {map:field(x.map),confidence:field(x.confidence),score:sha256(score)};
}

function failureCode(error,abort,cleanup){
  if(error===abort)return 'interrupted';
  if(error instanceof AggregateError && error.errors.length===1 && error.errors[0]===cleanup)
    return 'release-error';
  if(error instanceof RangeError && error.message==='Invalid scalar FP32 output field')
    return 'missing-fields';
  return 'unexpected-error';
}

export async function exercise(id,contract,values,blockElements){
  if(!Object.hasOwn(expectations,id))throw RangeError('unknown-control');
  reset(id,values);
  const abort=Error(), cleanup=Error(), controller=new AbortController();
  const readers=[], buffers=new Set(), marks={}, fingerprints={};
  const calls={reference:0,candidate:0}, settled={reference:0,candidate:0};
  let reads=0, windowsValid=true, rejected=0;
  function side(name){
    const x=values[name], candidate=name==='candidate', missing=candidate&&id==='missing-fields';
    const hashes=fingerprints[name]=missing?null:fingerprint(x);
    const descriptor={role:'current',...grid,...contract.variants[name],runSha256:tag(id+'/'+name),
      variantSha256:contract.variantSha256,inputSha256:tag('vector'),rgbSha256:tag('placeholder-rgb'),
      domainSha256:tag(candidate&&id==='different-domain'?'other-grid':'grid'),
      noiseprintPpSha256:tag('placeholder-residual'),preprocessingSha256:tag('pre'),
      postprocessingSha256:tag('post'),hashes:hashes?{map:hashes.map,confidence:hashes.confidence}:{}};
    if(candidate&&id==='wrong-hash')descriptor.hashes.confidence=tag('wrong-hash');
    const result=missing?{data:{...grid,score:x.score},release(){}}:createMemoryOutputResult(x);
    if(!missing)for(const field of fp32){
      const f=result.data[field], key=name+'/'+field;
      readers.push(f);marks[key]=0;
      result.data[field]={...f,async readInto(target,offset,options){
        reads++;buffers.add(target.buffer);
        windowsValid&&=offset===marks[key] && target.length===Math.min(blockElements,f.length-offset);
        marks[key]+=target.length;
        const short=candidate && field==='map' && id==='short-read' &&
          offset+target.length===f.length;
        await f.readInto(short?target.subarray(0,target.length-1):target,offset,options);
        if(candidate && field==='map' && id==='interrupted')controller.abort(abort);
        return target;
      }};
    }
    const close=result.release;
    result.release=async()=>{
      calls[name]++;
      try{
        await Promise.resolve();
        await close();
        if(candidate && id==='release-error'){rejected++;throw cleanup;}
      }finally{settled[name]++;}
    };
    return {result,descriptor};
  }

  let report=null, error=null;
  const reference=side('reference'), candidate=side('candidate');
  try{
    report=await compareOutputResults({contract,reference,candidate,blockElements,signal:controller.signal});
  }catch(e){error=failureCode(e,abort,cleanup);}
  const synchronized=sides.every(s=>calls[s]===1 && settled[s]===1);
  let closed=0;
  for(const reader of readers){
    try{await reader.readInto(new Float32Array(1),0);}
    catch(e){if(e instanceof RangeError)closed++;}
  }
  const empty=['different-domain','missing-fields'].includes(id);
  const expectedReads=empty?0:id==='interrupted'?2:4*Math.ceil(6/blockElements);
  const resources={reads,buffers:buffers.size,closed,rejected,
    valid:synchronized && windowsValid && readers.length===(id==='missing-fields'?2:4) &&
      closed===readers.length && rejected===Number(id==='release-error') &&
      reads===expectedReads && buffers.size===(empty?0:2)};
  return {report,error,resources,fingerprints,vectorSha256:sha256(JSON.stringify(fingerprints))};
}
