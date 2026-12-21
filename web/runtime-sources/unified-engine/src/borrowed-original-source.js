import "../../runtime-context.js?v=0.33.3";
import {EngineError,requireValue,checkAbort,createCooperator} from './errors.js';
import {allocateOwnedTypedArray} from './allocation.js';
import {createRgbSurface} from './rgb-surface.js';
import {displayGeometry} from './display-sampling.js';
import {validateOriginalSourceLoanDescriptor} from './original-source-loan.js';
const LIMIT=1024**2;
/** A remote byte view of the canonical, already oriented Original. No RGB bank,
 * decoder, CMS pass or new SHA computation is created in the borrower. */
export function createBorrowedOriginalRecord({reader,blob,budget}){
 const d=validateOriginalSourceLoanDescriptor(reader?.descriptor);requireValue(blob instanceof Blob&&blob.size===d.byteLength&&budget&&typeof reader.readWindow==='function'&&typeof reader.readOriginal==='function'&&typeof reader.dispose==='function','An admitted Original reader and its encoded Blob are required.');
 let closed=false,disposing,readQueue=Promise.resolve();const alive=()=>{if(closed)throw new EngineError('DISPOSED','Borrowed Original is closed.');};
 async function useRead(method,request,signal,consume){const task=readQueue.then(async()=>{alive();checkAbort(signal);const part=await reader[method](request,{signal});try{return consume(part);}finally{await part.release();}});readQueue=task.catch(()=>{});return task;}
 const store={byteLength:d.width*d.height*3,storage:'borrowed-original',async readInto(target,offset=0,{signal}={}){alive();requireValue(target instanceof Uint8Array&&Number.isSafeInteger(offset)&&offset>=0&&offset<=this.byteLength-target.byteLength,'Invalid borrowed RGB byte range.');let done=0;const cooperate=createCooperator(signal);while(done<target.length){await cooperate();alive();const at=offset+done,pixel=Math.floor(at/3),skip=at%3,y=Math.floor(pixel/d.width),x=pixel%d.width,left=target.length-done,rowBytes=d.width*3;let rect;if(rowBytes<=LIMIT&&x===0&&skip===0&&left>=rowBytes){rect={x:0,y,width:d.width,height:Math.min(d.height-y,Math.floor(left/rowBytes),Math.max(1,Math.floor(LIMIT/rowBytes)))};}else rect={x,y,width:Math.min(d.width-x,Math.ceil((left+skip)/3),Math.floor(LIMIT/3)),height:1};await useRead('readWindow',rect,signal,part=>{const count=Math.min(left,part.pixels.data.length-skip);target.set(part.pixels.data.subarray(skip,skip+count),done);done+=count;});}checkAbort(signal);return target;},dispose(){}};
 // The borrower has an oriented RGB8 grid. Keep the 2D request through the
 // existing channel, including its one-live-loan rule and release ACK.
 store.rgbRectLimit=LIMIT;
 store.readRgbRectInto=async function(out,{x,y,w,h,rowBytes},signal,surfaceAlive,read){
  let rowsPerRead=Math.floor(LIMIT/rowBytes),reduced=false;
  for(let offset=0;offset<h;){
   await read.checkpoint();alive();surfaceAlive();
   const room=Number.isFinite(budget.limit)&&typeof budget.total==='function'?
    Math.max(0,budget.limit-budget.total()):LIMIT;
   const rows=Math.min(h-offset,rowsPerRead,Math.max(1,Math.floor(room/rowBytes)));
   let received=false;
   try{
    await read.wait(()=>useRead('readWindow',{x,y:y+offset,width:w,height:rows},signal,part=>{
     received=true;checkAbort(signal);alive();surfaceAlive();
     const pixels=part.pixels;
     requireValue(pixels?.width===w&&pixels.height===rows&&pixels.format==='rgb8'&&
      pixels.data instanceof Uint8Array&&pixels.data.byteLength===rowBytes*rows,
      'Borrowed Original rectangle differs from its requested grid.');
     out.set(pixels.data,offset*rowBytes);
    }));
   }catch(error){
    // Never retry a failed ACK, an unknown debt or a cancelled read.
    if(received||rows===1||signal?.aborted||error?.code!=='MEMORY_LIMIT'||
       error.cleanupError||error.cleanupErrors?.length||error.cleanupOwner||
       error.details?.originalLoanLeaseId||error.details?.ownershipUnknown||
       error.details?.recovery?.loopDetected||error.details?.admissionScope==='fixed')throw error;
    // ToolClient first requests 2 × payload plus fixed costs. Leave room
    // for the donor's output and row scratch too. If the refusing allocator
    // is unknown try one smaller band, then use the historical single row.
    const {requestedBytes,availableBytes}=error.details??{};
    const fixed=requestedBytes-2*rows*rowBytes;
    const estimate=Number.isSafeInteger(fixed)&&fixed>=65536&&Number.isSafeInteger(availableBytes)?
     Math.floor((availableBytes-fixed-rowBytes)/(3*rowBytes)):Math.floor(rows/2);
    rowsPerRead=reduced?1:Math.max(1,Math.min(rows-1,estimate));
    reduced=true;
    continue;
   }
   checkAbort(signal);alive();surfaceAlive();offset+=rows;
  }
 };

 const surface=createRgbSurface(store,{width:d.width,height:d.height,orientation:1,budget,ownsStore:false});
 surface.readSampledWindow=async(tile,{signal}={})=>{alive();const g=displayGeometry(d,tile),out=allocateOwnedTypedArray(Uint8Array,g.width*g.height*3,{budget,label:'borrowed-original-display'}),cooperate=createCooperator(signal),columns=Math.min(g.width,Math.floor(LIMIT/3)),rows=Math.max(1,Math.floor(LIMIT/(columns*3)));try{for(let y=0;y<g.height;y+=rows)for(let x=0;x<g.width;x+=columns){await cooperate();alive();const count=Math.min(rows,g.height-y),width=Math.min(columns,g.width-x);await useRead('readSampledWindow',{x:g.x+x*g.step,y:g.y+y*g.step,w:Math.min(g.w-x*g.step,width*g.step),h:Math.min(g.h-y*g.step,count*g.step),step:g.step},signal,part=>{requireValue(part.pixels.width===width&&part.pixels.height===count,'Borrowed sampled Original has another grid.');if(width===g.width)out.data.set(part.pixels.data,y*g.width*3);else for(let row=0;row<count;row++)out.data.set(part.pixels.data.subarray(row*width*3,(row+1)*width*3),((y+row)*g.width+x)*3);});}checkAbort(signal);return{pixels:{width:g.width,height:g.height,format:'rgb8',data:out.data},release:out.release,metrics:{sourceBytes:out.data.length,borrowedOriginal:true}};}catch(error){out.release();throw error;}};
 const source={byteLength:d.byteLength,blob(){alive();return blob;},sha256:async({signal}={})=>{alive();checkAbort(signal);return d.sha256;},verificationMetrics:()=>({identity:'canonical-parent-owned-source',sha256:d.sha256}),async read(offset,length,{signal}={}){alive();requireValue([offset,length].every(Number.isSafeInteger)&&offset>=0&&length>=0&&offset<=d.byteLength-length,'Invalid borrowed encoded range.');const out=allocateOwnedTypedArray(Uint8Array,length,{budget,label:'borrowed-original-encoded'}),cooperate=createCooperator(signal);try{for(let done=0;done<length;done+=LIMIT){await cooperate();alive();await useRead('readOriginal',{offset:offset+done,length:Math.min(LIMIT,length-done)},signal,part=>out.data.set(part.bytes,done));}checkAbort(signal);return{bytes:out.data,release:out.release};}catch(error){out.release();throw error;}},dispose(){if(disposing)return disposing;closed=true;const task=readQueue.then(()=>reader.dispose());disposing=task;void task.catch(()=>{if(disposing===task)disposing=null;});return task;}};
 return{kind:'image',segmented:true,source,store,surface,blob,sha256:d.sha256,provenance:{...structuredClone(d.provenance??{}),sourceFormat:d.sourceFormat,format:d.sourceFormat,analysisDepth:8,orientationApplied:true,sourceLoan:{schema:d.schema,loanId:d.loanId,sourceSurfaceId:d.sourceSurfaceId,sourceRevision:d.sourceRevision,sha256:d.sha256,projection:'canonical-parent-sdr-rgb8',pixelDecode:false,colorConversion:false,sha256Recomputed:false}},sourceFile:structuredClone(d.file??{}),retainedBytes:0,metrics:{storage:'borrowed-original',path:'borrowed-canonical-original',pixelDecode:false,colorConversion:false,sha256Recomputed:false,originalBlobBytes:d.byteLength,borrowedRgbBytes:d.width*d.height*3}};
}
