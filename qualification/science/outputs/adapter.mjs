// Final outputs only. No inference, provider selection or rendered image.
import {createOutputComparison} from './compare.mjs';

const FIELDS=['map','confidence'];
const MAX_BLOCK=262144;
const memorySources=new WeakMap();
const requireValue=(ok,message)=>{if(!ok)throw new RangeError(message)};
const positive=n=>Number.isSafeInteger(n)&&n>0;
const sameIfPresent=(expected,...observed)=>observed.every(x=>x===undefined||x===expected);

function checkAbort(signal){
  if(signal?.aborted)throw signal.reason??Object.assign(Error('Comparison aborted'),{name:'AbortError'});
}

function countFor(width,height){
  requireValue(positive(width)&&positive(height)&&positive(4*width*height),'Invalid output extent');
  return width*height;
}

// Reconcile the descriptor with the observations available before release.
// Logical identity, run identities and stream hashes are checked by compare.mjs.
function inspect(side){
  const {result,descriptor}=side??{};
  const data=result?.data;
  requireValue(data&&descriptor&&typeof result.release==='function','Missing output or release');
  requireValue(!result.partial&&!result.error&&!result.stale&&result.complete!==false,'Incomplete output');
  const {width,height,score,metadata:m}=data;
  const count=countFor(width,height);
  requireValue(width===descriptor.width&&height===descriptor.height,'Output extent mismatch');
  requireValue(typeof score==='number'&&(!Object.hasOwn(descriptor,'score')||Object.is(score,descriptor.score)),
    'Output score mismatch');
  const v=result.provenance?.truforV3,e=result.metrics?.execution;
  requireValue(sameIfPresent(descriptor.graphSha256,m?.graphSha256,v?.graphSha256,e?.graphVerifiedSha256)
    &&sameIfPresent(descriptor.rgbSha256,e?.rgb8Sha256)
    &&sameIfPresent(true,e?.outputResidualBitwiseEqual),'Contradictory execution identity');
  if(m?.imgsize!==undefined)requireValue(Array.isArray(m.imgsize)&&m.imgsize.length===2
    &&m.imgsize[0]===height&&m.imgsize[1]===width,'Contradictory native shape');
  if(v&&m)requireValue((v.version===undefined||sameIfPresent(v.version,m.modelVersion))
    &&(v.id===undefined||sameIfPresent(v.id,m.model)),'Contradictory model version');
  const fields={};
  for(const name of FIELDS){
    const f=data[name];
    requireValue(f?.width===width&&f.height===height&&f.channels===1&&f.length===count
      &&f.elementType==='Float32Array'&&f.byteLength===4*count&&typeof f.readInto==='function',
      'Invalid scalar FP32 output field');
    fields[name]=f;
  }
  return {descriptor:{...descriptor,score},fields,count,
    coordinateSpace:m?.coordinateSpace,rgbDivisor:m?.rgbDivisor};
}

async function read(field,buffer,offset,length,signal){
  checkAbort(signal);
  // A reader returning after a short write must never reuse valid earlier values.
  const window=buffer.subarray(0,length).fill(NaN);
  const returned=await field.readInto(window,offset,{signal});
  checkAbort(signal);
  requireValue(returned===window&&window.length===length,'Unexpected output window');
  return window;
}

function distinctFields(fields){
  if(new Set(fields).size!==fields.length)return false;
  const views=fields.map(f=>memorySources.get(f)).filter(Boolean);
  return views.every((a,i)=>views.slice(i+1).every(b=>a.buffer!==b.buffer||
    a.byteOffset+a.byteLength<=b.byteOffset||b.byteOffset+b.byteLength<=a.byteOffset));
}

/**
 * Takes ownership of both results. A reader must honour offset in elements,
 * fill and return the supplied Float32Array, and stop using it on resolution.
 */
export async function compareOutputResults({contract,reference,candidate,blockElements=MAX_BLOCK,signal}={}){
  const results=new Set([reference?.result,candidate?.result]);
  let failed=false,failure;
  try{
    checkAbort(signal);
    requireValue(positive(blockElements)&&blockElements<=MAX_BLOCK,'Invalid comparison block size');
    requireValue(contract?.schema==='sherloq.trufor-v3-comparison/1','Unsupported comparison version');
    const a=inspect(reference),b=inspect(candidate);
    requireValue(results.size===2&&distinctFields([...Object.values(a.fields),...Object.values(b.fields)]),
      'Reused output or field');
    for(const key of ['coordinateSpace','rgbDivisor'])
      requireValue(a[key]===undefined||sameIfPresent(a[key],b[key]),'Contradictory output domain or RGB scaling');
    const c=await createOutputComparison({contract,reference:a.descriptor,candidate:b.descriptor});
    checkAbort(signal);
    if(!c.comparable)return c.finish();
    requireValue(a.count===b.count,'Unpaired output sizes');
    const capacity=Math.min(a.count,blockElements);
    const left=new Float32Array(capacity),right=new Float32Array(capacity);
    let nextYield=signal?performance.now()+32:0;
    for(const name of FIELDS){
      for(let offset=0;offset<a.count;){
        const length=Math.min(capacity,a.count-offset);
        const first=await read(a.fields[name],left,offset,length,signal);
        const second=await read(b.fields[name],right,offset,length,signal);
        checkAbort(signal);
        c.add(name,offset,first,second);
        offset+=length;
        // An in-memory reader resolves immediately. Allow timer-driven aborts too.
        if(signal&&performance.now()>=nextYield){
          await new Promise(resolve=>setTimeout(resolve,0));
          checkAbort(signal);
          nextYield=performance.now()+32;
        }
      }
    }
    checkAbort(signal);
    return c.finish();
  }catch(error){
    failed=true;
    failure=error;
    throw error;
  }finally{
    const settled=await Promise.allSettled([...results].map(async result=>{
      if(typeof result?.release==='function')await result.release();
    }));
    const errors=settled.filter(s=>s.status==='rejected').map(s=>s.reason);
    if(errors.length)throw new AggregateError(failed?[failure,...errors]:errors,'Output release failed');
  }
}

// Local fixtures or already available final outputs. Borrow the arrays without
// copying them. Release drops the reader's references, never the owner's bytes.
export function createMemoryOutputResult({width,height,score,map,confidence}={}){
  const count=countFor(width,height);
  requireValue(typeof score==='number','Expected a numeric score');
  function field(values){
    requireValue(values instanceof Float32Array&&values.buffer instanceof ArrayBuffer&&values.length===count,
      'Expected an FP32 field at native size');
    const reader=Object.freeze({width,height,channels:1,length:count,byteLength:4*count,
      storage:'memory',elementType:'Float32Array',
      async readInto(target,offset=0,{signal}={}){
        checkAbort(signal);
        const source=memorySources.get(reader);
        requireValue(source?.length===count&&target instanceof Float32Array&&Number.isSafeInteger(offset)
          &&offset>=0&&offset+target.length<=count,'Invalid or released output window');
        target.set(source.subarray(offset,offset+target.length));
        return target;
      }});
    memorySources.set(reader,values);
    return reader;
  }
  const a=field(map),b=field(confidence);
  return {data:{width,height,score,map:a,confidence:b},
    release(){memorySources.delete(a);memorySources.delete(b)}};
}
