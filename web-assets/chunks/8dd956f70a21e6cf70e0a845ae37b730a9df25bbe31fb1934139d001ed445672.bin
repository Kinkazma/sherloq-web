import "../../runtime-context.js?v=0.33.3";
import {checkAbort,requireValue} from './errors.js';
import {normalizedBanksCooperative} from './dense-pm-validation.js';

// 128 binary32 values per slot, four untouched words per rgba32uint texel.
const slotBytes=512,rowSlots=128,rowBytes=rowSlots*slotBytes;

export async function uploadBank({device,texture,store,activeIndices,count,n,signal,api,asyncApi,bytes,metrics,pageRows=0}){
  const check=()=>checkAbort(signal);
  check();
  requireValue(Number.isSafeInteger(n)&&n>0&&n<0x7fffffff&&store.byteLength===n*slotBytes&&
    Number.isInteger(count)&&count>0&&count<=n,'Strict SIFT bank extent');
  requireValue(bytes instanceof Uint8Array&&bytes.byteOffset%4===0&&bytes.length>=rowBytes,'SIFT transfer window');
  requireValue(activeIndices===undefined?count===n:
    activeIndices instanceof Int32Array&&activeIndices.length===count&&
    activeIndices.every((id,i)=>id>=0&&id<n&&(!i||activeIndices[i-1]<id)),'SIFT active indices');
  const capacity=Math.min(128,Math.floor(bytes.length/rowBytes))*rowSlots;
  requireValue(Number.isInteger(pageRows)&&pageRows>=0&&pageRows*rowSlots<=capacity,'Invalid SIFT layer height');
  for(const name of ['sourceStoreReadBytes','sourceStoreReadCalls','bankUploadBytes','bankUploads'])metrics[name]??=0;
  let next=0,used=0,uploaded=0;
  async function send(slots){
    const length=slots*slotBytes,words=new Float32Array(bytes.buffer,bytes.byteOffset,length/4);
    if(!await normalizedBanksCooperative(words,words,{check}))return false;
    check();
    const width=Math.min(slots,rowSlots)*32,height=Math.ceil(slots/rowSlots);
    for(let row=0;row<height;){
      const start=uploaded/rowSlots+row;
      const origin=pageRows?{x:0,y:start%pageRows,z:Math.floor(start/pageRows)}:{x:0,y:start};
      const lines=Math.min(height-row,pageRows?pageRows-origin.y:height);
      const part=bytes.subarray(row*rowBytes,Math.min(length,(row+lines)*rowBytes));
      api(()=>device.queue.writeTexture({texture,origin},part,{bytesPerRow:rowBytes},{width,height:lines}));
      metrics.bankUploads++;
      metrics.bankUploadBytes+=part.byteLength;
      row+=lines;
    }
    await asyncApi(()=>device.queue.onSubmittedWorkDone());
    check();
    uploaded+=slots;
    used-=slots;
    if(used)bytes.copyWithin(0,length,length+used*slotBytes);
    return true;
  }
  while(next<count){
    check();
    const free=capacity-used,first=activeIndices?activeIndices[next]:next;
    let end=Math.min(count,next+free);
    if(activeIndices){
      end=next+1;
      while(end<count&&activeIndices[end]-first<free)end++;
    }
    // Read the span once. Sorted indices make each in-place move leftward.
    const span=activeIndices?activeIndices[end-1]-first+1:end-next;
    const start=used*slotBytes,length=span*slotBytes;
    await store.readInto(bytes.subarray(start,start+length),first*slotBytes);
    metrics.sourceStoreReadCalls++;
    metrics.sourceStoreReadBytes+=length;
    check();
    if(span!==end-next){
      for(let i=next;i<end;){
        let j=i+1;
        while(j<end&&activeIndices[j]===activeIndices[i]+j-i)j++;
        const from=start+(activeIndices[i]-first)*slotBytes;
        bytes.copyWithin(start+(i-next)*slotBytes,from,from+(j-i)*slotBytes);
        i=j;
      }
    }
    used+=end-next;
    next=end;
    // Keep room for the next sparse read. Only the very last row can be short.
    if(used>=capacity/2||next===count){
      // Start each transfer on a layer boundary when possible. A partial
      // first write can force the driver to clear the whole subresource.
      const multiple=pageRows&&next<count?pageRows*rowSlots:rowSlots;
      const full=used-used%multiple;
      if(full&&!await send(full))return false;
    }
  }
  return used===0||await send(used);
}
