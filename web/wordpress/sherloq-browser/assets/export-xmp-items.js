// Still-image ISO BMFF produced by the AVIF and HEIC encoders. Keep color,
// auxiliary planes, associations and primary item unchanged. XMP is a new MIME
// item describing that primary item, stored in a separate mdat at the end.
const text=s=>new TextEncoder().encode(s);
const requireShape=value=>{if(!value)throw Error('Unsupported encoded image item layout.');};
const bytes=n=>new Uint8Array(n);
function join(...parts){
 const out=bytes(parts.reduce((n,p)=>n+p.length,0));
 let at=0;
 for(const part of parts){out.set(part,at);at+=part.length;}
 return out;
}
function get(data,pos,width){
 requireShape(width<=8&&pos>=0&&pos+width<=data.length);
 let value=0;
 for(let i=0;i<width;i++)value=value*256+data[pos+i];
 requireShape(Number.isSafeInteger(value));
 return value;
}
function set(data,pos,width,value){
 requireShape(Number.isSafeInteger(value)&&value>=0&&pos+width<=data.length);
 for(let i=width-1;i>=0;i--){data[pos+i]=value%256;value=Math.floor(value/256);}
 requireShape(value===0);
 return data;
}
const number=(n,width=4)=>set(bytes(width),0,width,n);
const typeAt=(data,k)=>String.fromCharCode(...data.subarray(k+4,k+8));
const box=(name,...payload)=>join(number(payload.reduce((n,p)=>n+p.length,8)),text(name),...payload);
function children(data,start){
 const all=[];
 while(start<data.length){
  const n=get(data,start,4);
  requireShape(n>=8&&start+n<=data.length);
  all.push({type:typeAt(data,start),raw:data.subarray(start,start+n)});
  start+=n;
 }
 return all;
}
function locations(raw,id,offset,length,shift,firstMoved){
 const copy=raw.slice(),version=copy[8];
 requireShape(version<=2);
 const idSize=version===2?4:2;
 const off=copy[12]>>4,len=copy[12]&15,base=copy[13]>>4,index=version?copy[13]&15:0;
 const count=get(copy,14,idSize);
 set(copy,14,idSize,count+1);
 let at=14+idSize;
 for(let i=0;i<count;i++){
  at+=idSize;
  const method=version?get(copy,at,2)&15:0;
  if(version)at+=2;
  requireShape(method<=1&&get(copy,at,2)===0);
  at+=2;
  const start=get(copy,at,base);
  if(!method&&start>=firstMoved)set(copy,at,base,start+shift);
  at+=base;
  const extents=get(copy,at,2);
  at+=2;
  for(let n=0;n<extents;n++){
   at+=index;
   const relative=get(copy,at,off);
   if(!method&&start<firstMoved&&start+relative>=firstMoved)set(copy,at,off,relative+shift);
   at+=off+len;
  }
 }
 requireShape(at===copy.length&&len>0&&(off||base));
 const item=join(number(id,idSize),bytes(version?4:2),number(base?offset:0,base),
  number(1,2),bytes(index),number(base?0:offset,off),number(length,len));
 return box('iloc',copy.subarray(8),item);
}
function withMetadata(meta,offset,length,firstMoved){
 const all=children(meta,12);
 const item=name=>all.find(child=>child.type===name)?.raw;
 const pitm=item('pitm'),iinf=item('iinf'),iloc=item('iloc'),iref=item('iref');
 requireShape(pitm&&iinf&&iloc&&pitm[8]<=1);
 const primary=get(pitm,12,pitm[8]?4:2),countSize=iinf[8]?4:2;
 const entries=children(iinf,12+countSize),ids=new Set();
 requireShape(entries.length===get(iinf,12,countSize));
 for(const {type,raw} of entries){
  requireShape(type==='infe'&&raw[8]<=3);
  ids.add(get(raw,12,raw[8]===3?4:2));
 }
 requireShape(ids.has(primary));
 let id=1;while(ids.has(id))id++;
 const refSize=iref?(iref[8]?4:2):(primary>65535||id>65535?4:2);
 const assoc=box('cdsc',number(id,refSize),number(1,2),number(primary,refSize));
 const refs=box('iref',iref?iref.subarray(8):number(refSize===4?0x1000000:0),assoc);
 const info=box('infe',number(id>65535?0x3000000:0x2000000),number(id,id>65535?4:2),bytes(2),
  text('mimeXMP\0application/rdf+xml\0'));
 const table=box('iinf',iinf.subarray(8,12),number(entries.length+1,countSize),iinf.subarray(12+countSize),info);
 const moved=table.length-iinf.length+refs.length-(iref?.length??0)
  +locations(iloc,id,0,length,0,firstMoved).length-iloc.length;
 const records=locations(iloc,id,offset+moved,length,moved,firstMoved);
 const replacements={iref:refs,iinf:table,iloc:records};
 const parts=all.map(({raw,type})=>Object.hasOwn(replacements,type)?replacements[type]:raw);
 if(!iref)parts.push(refs);
 const result=box('meta',meta.subarray(8,12),...parts);
 requireShape(result.length===meta.length+moved);
 return result;
}
export async function attachItem(blob,packet,signal){
 let at=0;
 while(at<blob.size){
  signal?.throwIfAborted();
  const head=new Uint8Array(await blob.slice(at,at+16).arrayBuffer());
  let n=get(head,0,4);
  if(n===1)n=get(head,8,8);
  requireShape(n>=8&&at+n<=blob.size);
  if(typeAt(head,0)==='meta'){
   const raw=new Uint8Array(await blob.slice(at,at+n).arrayBuffer());
   const meta=withMetadata(raw,blob.size+8,packet.length,at+n);
   return [blob.slice(0,at),meta,blob.slice(at+n),number(packet.length+8),text('mdat'),packet];
  }
  at+=n;
 }
 throw Error('Missing image item table.');
}
