// Fetch the next byte range only when the staged reader has consumed the prior
// one. Servers ignoring Range may return one complete, verified stream.
export async function boundedResponse(asset,chunk=8*1024**2,request=fetch){
  const size=asset.bytes;
  if(!Number.isSafeInteger(chunk)||chunk<=0||!Number.isSafeInteger(size)||size<=0)
    throw Error('Invalid staged graph size');
  let offset=0,limit=0,reader=null,closed=false;
  async function next(){
    limit=Math.min(size,offset+chunk);
    const response=await request(asset.url,{headers:{Range:'bytes='+offset+'-'+(limit-1)}});
    if(response.status===200&&offset===0)return response;
    const range=response.headers.get('Content-Range');
    if(response.status!==206||range!=='bytes '+offset+'-'+(limit-1)+'/'+size||!response.body){
      await response.body?.cancel();
      throw Error('Unexpected range while reading staged graph');
    }
    reader=response.body.getReader();
    return null;
  }
  async function close(){
    closed=true;
    const current=reader;reader=null;
    if(current)try{await current.cancel()}finally{current.releaseLock()}
  }
  const whole=await next();
  if(whole)return whole;
  const body=new ReadableStream({
    async pull(controller){
      try{
        while(!closed){
          if(!reader)await next();
          if(closed)return close();
          const item=await reader.read();
          if(closed)return;
          if(item.done){
            reader.releaseLock();reader=null;
            if(offset!==limit)throw Error('Short staged graph range');
            if(offset===size){closed=true;controller.close();return}
          }else{
            offset+=item.value.byteLength;
            if(offset>limit||!item.value.length)throw Error('Invalid staged graph range length');
            controller.enqueue(item.value);
            return;
          }
        }
      }catch(error){await close();throw error}
    },
    cancel:close,
  },{highWaterMark:0});
  return {ok:true,body};
}
