import "../../runtime-context.js?v=0.33.3";
import {linkResultStores} from './result-residency.js';
import {sampleStoredPixels} from './display-sampling.js';
import {EngineError,requireValue,checkAbort} from './errors.js';
import {createReadCooperation} from './read-cooperation.js';
import {allocateOwnedTypedArray} from './allocation.js';
import {sampleStoredNumericPlane} from './numeric-plane-sampling.js';
// Scientific stores already use oriented, full-resolution image coordinates.
// Window data is owned by the caller; no writable view of cached stores escapes.
export function createNumericSurface(store,{width,height,format,budget,semantics,dispose=()=>store.dispose()}={}){
 const Type=({float32:Float32Array,float64:Float64Array,int32:Int32Array})[format],elementBytes=Type?.BYTES_PER_ELEMENT;
 requireValue([width,height].every(n=>Number.isSafeInteger(n)&&n>0)&&Number.isSafeInteger(width*height*elementBytes)&&store.byteLength===width*height*elementBytes&&Type&&budget&&typeof semantics==='string','Scientific plane geometry, type and semantics required.');
 const id=crypto.randomUUID();let closed=false,disposing;
 const reads=createReadCooperation();
 const alive=()=>{if(closed)throw new EngineError('DISPOSED','Scientific surface disposed.');};
 return linkResultStores({descriptor:Object.freeze({id,revision:1,width,height,format,semantics,coordinates:'full-resolution',storage:store.storage??'segmented'}),
  readSampledWindow(tile,options={}){alive();return sampleStoredPixels(store,{width,height,format},tile,{budget,...options,alive});},
  samplePlane(request,options={}){alive();return sampleStoredNumericPlane(store,{width,height,format},request,{budget,...options,alive});},
  async readWindow({x=0,y=0,width:w=width,height:h=height}={}, {signal,cooperate:providedCooperate}={}){
   alive();checkAbort(signal);requireValue(providedCooperate===undefined||typeof providedCooperate==='function','Invalid local numeric read cooperator.');requireValue([x,y,w,h].every(Number.isSafeInteger)&&x>=0&&y>=0&&w>0&&h>0&&x<=width-w&&y<=height-h,'Scientific window is outside the full-resolution surface.');const output=allocateOwnedTypedArray(Type,w*h,{budget,label:'scientific-window'}),release=()=>output.release();
   // Share useful CPU credit across windows. Time spent awaiting storage or
   // another scientific plane must not trigger a pause on every next read.
   const read=reads.begin(signal),cooperate=async()=>{checkAbort(signal);await (providedCooperate?providedCooperate():read.checkpoint());checkAbort(signal);};
   try{const data=output.data,bytes=new Uint8Array(data.buffer);if(x===0&&w===width){for(let at=0;at<bytes.length;at+=1024**2){await cooperate();alive();await read.wait(()=>store.readInto(bytes.subarray(at,Math.min(bytes.length,at+1024**2)),y*width*elementBytes+at,{signal}));}}
    else for(let row=0;row<h;row++){if(row%32===0){await cooperate();alive();}await read.wait(()=>store.readInto(bytes.subarray(row*w*elementBytes,(row+1)*w*elementBytes),((y+row)*width+x)*elementBytes,{signal}));}
    alive();checkAbort(signal);return {surfaceId:id,revision:1,origin:[x,y],pixels:{width:w,height:h,format,data},release};
   }catch(error){release();throw error;}finally{read.finish();}
  },
  dispose(){
   if(disposing)return disposing;
   closed=true;
   const task=Promise.resolve().then(dispose).then(value=>{
    if(value===false||value===0)throw new EngineError('STORAGE_IO','Scientific plane retirement refused.');
    return value;
   });
   disposing=task;
   void task.catch(()=>{if(disposing===task)disposing=null;});
   return task;
  }
 },store);
}
