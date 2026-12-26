// Stream the repeated fields of a large Batch observation. The journal transport
// already compresses each authenticated slice. Keep JSON visible to its checks.
export async function splitDocuments(answer,attempt,emit){
  if(answer?.scenario!=='private-batch'||answer.schema!=='sherloq.original-files/1')return answer;
  const records=answer.imported?.records;
  if(!Array.isArray(records))return answer;
  if(records.length<256 && records.reduce((n,r)=>n+r.places.length,0)<4096 &&
     Buffer.byteLength(JSON.stringify(answer))<1024*1024)return answer;

  const counts={},head={...answer,imported:{...answer.imported}};
  delete head.imported.records;
  let index=0;
  async function send(field,rows){
    const part={index,field,offset:counts[field],rows};
    // Keep headroom for the event header and canonical number encoding.
    if(Buffer.byteLength(JSON.stringify(part))>512*1024){
      if(rows.length===1)throw Error('Oversized observation entry');
      const mid=rows.length>>1;
      await send(field,rows.slice(0,mid));
      return send(field,rows.slice(mid));
    }
    await emit({type:'document-part',attempt,part});
    counts[field]+=rows.length;
    index++;
  }
  async function section(field,rows,size){
    counts[field]=0;
    for(let i=0;i<rows.length;i+=size)await send(field,rows.slice(i,i+size));
  }
  await section('records',records.map(({places,...r})=>({...r,placeCount:places.length})),256);
  counts.places=0;
  let sites=[];
  for(const [id,r] of records.entries()){
    for(const place of r.places){
      sites.push([id,...place]);
      if(sites.length===4096){await send('places',sites);sites=[];}
    }
  }
  if(sites.length)await send('places',sites);
  for(const field of ['runs','views']){
    if(Array.isArray(answer[field])){
      await section(field,answer[field],256);
      delete head[field];
    }
  }
  return {...head,documentParts:{version:1,parts:index,counts}};
}
