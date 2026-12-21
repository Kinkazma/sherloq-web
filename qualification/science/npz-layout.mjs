// Index the STORE archives emitted by SHERLOQ. Read only ZIP and NPY headers.
// The two CRC declarations must agree. Verifying the payload belongs to its reader.
const MAX_ENTRIES=4096, MAX_NAME=1024, MAX_HEADER=1024, U32=0xffffffff;
const u16=(v,i)=>v.getUint16(i,true), u32=(v,i)=>v.getUint32(i,true);
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});

function check(ok,code){
  if(!ok)throw Object.assign(new Error(code),{code});
}
function u64(view,i){
  const n=Number(view.getBigUint64(i,true));
  check(Number.isSafeInteger(n),'NPZ_RANGE');
  return n;
}
async function header(blob,start,size,limit=blob.size){
  check(Number.isSafeInteger(start)&&start>=0&&size>0&&start<=limit-size,'NPZ_RANGE');
  let bytes;
  try{bytes=await blob.slice(start,start+size).arrayBuffer();}
  catch{check(false,'NPZ_READ');}
  check(bytes.byteLength===size,'NPZ_READ');
  return new DataView(bytes);
}
function text(view,length=view.byteLength){
  try{return utf8.decode(new Uint8Array(view.buffer,view.byteOffset,length));}
  catch{check(false,'NPZ_TEXT');}
}

// Both writeNpz and the streaming writers end with a single-disk directory,
// no comment. scientificZipEnd writes a fixed ZIP64 record when necessary.
async function directory(blob){
  let end=blob.size-22;
  const last=await header(blob,end,22);
  check(u32(last,0)===0x06054b50&&!u32(last,4)&&!u16(last,20)&&
    u16(last,8)===u16(last,10),'NPZ_END');
  let count=u16(last,10),size=u32(last,12),start=u32(last,16);
  const zip64=count===65535;
  if(zip64){
    check(size===U32&&start===U32,'NPZ_ZIP64');
    end-=76;
    const z=await header(blob,end,76);
    check(u32(z,0)===0x06064b50&&u64(z,4)===44&&!u32(z,16)&&!u32(z,20)&&
      u64(z,24)===u64(z,32)&&u32(z,56)===0x07064b50&&!u32(z,60)&&
      u64(z,64)===end&&u32(z,72)===1,'NPZ_ZIP64');
    count=u64(z,32);size=u64(z,40);start=u64(z,48);
  }
  check(count>0&&count<=MAX_ENTRIES&&size<=count*(46+MAX_NAME+28),'NPZ_LIMIT');
  check(size>=count*46&&start===end-size,'NPZ_DIRECTORY');
  return {count,start,end,zip64};
}

// No data descriptors. The only possible extra field is the ZIP64 size pair
// and/or a local-header offset. An offset alone affects only the central entry.
function values(view,nameLength,size,offset){
  const wide=size===U32,far=offset===U32;
  if(wide||far){
    let p=nameLength;
    check(u16(view,p)===1&&u16(view,p+2)===view.byteLength-p-4,'NPZ_ZIP64');
    p+=4;
    if(wide){
      size=u64(view,p);
      check(size===u64(view,p+8),'NPZ_SIZE');
      p+=16;
    }
    if(far)offset=u64(view,p);
  }
  return {size,offset};
}

// NPY 1.0, C order. Validate scalar scores, integer side tables, Unicode
// metadata and higher-rank tensors too, but never turn them into image planes.
async function plane(blob,name,start,end,modelOffset,metadataSpan){
  const prefix=await header(blob,start,10,end);
  check(u32(prefix,0)===0x4d554e93&&u16(prefix,4)===0x5950&&u16(prefix,6)===1,'NPZ_NPY');
  const length=u16(prefix,8),offset=start+10+length;
  check(length<=MAX_HEADER&&(length+10)%16===0,'NPZ_HEADER');
  const dict=text(await header(blob,start+10,length,end));
  const entry=/^\{'descr': '(<f[48]|[<|][iu][1248]|\|b1|<U[0-9]+)', 'fortran_order': False, 'shape': \(([0-9, ]*)\),?\} *\n$/.exec(dict);
  check(entry,'NPZ_NPY');
  const [,dtype,shape]=entry;
  const dims=shape?shape.split(',').map(s=>s.trim()):[];
  check(dims.length!==1,'NPZ_SHAPE');
  if(dims.at(-1)==='')dims.pop();
  check(dims.length<=32&&dims.every(s=>/^(0|[1-9][0-9]*)$/.test(s)&&
    Number.isSafeInteger(Number(s))),'NPZ_SHAPE');
  let bytes=Number(dtype.slice(2))*(dtype.startsWith('<U')?4:1);
  check(Number.isSafeInteger(bytes)&&bytes>0,'NPZ_SIZE');
  for(const dim of dims){
    bytes*=Number(dim);
    check(Number.isSafeInteger(bytes),'NPZ_SIZE');
  }
  check(bytes===end-offset,'NPZ_SIZE');
  // Composite stores the selected Noiseprint model in a scalar <i8.
  // Report its span only. No payload reads during the directory walk.
  if(name==='model'&&dtype==='<i8'&&!dims.length)modelOffset?.(offset);
  if(name==='metadata_json'&&dtype.startsWith('<U')&&!dims.length)metadataSpan?.({offset,bytes});
  if(dims.length===2&&(['<f4','<f8','|u1'].includes(dtype)||name==='source_labels'&&dtype==='<u4'||
     /^root_result_dense_maps_[01]_consistent_mask$/.test(name)&&dtype==='|b1')){
    const [height,width]=dims.map(Number);
    return {name,width,height,dtype,offset,bytes};
  }
}

/** Absolute byte offsets in the original Blob. No extraction or array conversion. */
export async function npzLayout(blob,modelOffset,metadataSpan){
  check(blob instanceof Blob&&Number.isSafeInteger(blob.size),'NPZ_BLOB');
  const {count,start,end,zip64}=await directory(blob);
  const seen=new Set(),planes=[];
  let at=start,local=0;
  for(let i=0;i<count;i++){
    const c=await header(blob,at,46,end);
    const flags=u16(c,8),size=u32(c,20),offset=u32(c,42);
    const n=u16(c,28),extra=u16(c,30);
    check(u32(c,0)===0x02014b50&&!u16(c,32)&&!u16(c,34),'NPZ_DIRECTORY');
    check((flags===0||flags===0x800)&&u16(c,10)===0,'NPZ_STORE');
    check(n>4&&n<=MAX_NAME,'NPZ_NAME');
    check(size===u32(c,24),'NPZ_SIZE');
    const wide=size===U32,far=offset===U32;
    check((!wide&&!far&&extra===0)||(zip64&&(wide||far)&&
      extra===4+(wide?16:0)+(far?8:0)),'NPZ_ZIP64');
    const tail=await header(blob,at+46,n+extra,end);
    const member=values(tail,n,size,offset);
    check(member.offset===local,'NPZ_OFFSET');
    const file=text(tail,n),name=file.slice(0,-4);
    check(file.endsWith('.npy')&&name!=='.'&&name!=='..'&&!/[\x00-\x1f\x7f/\\:]/.test(name)&&
      (flags||/^[\x20-\x7e]+$/.test(name))&&!seen.has(name.normalize('NFC')),'NPZ_NAME');
    seen.add(name.normalize('NFC'));
    at+=46+n+extra;

    const l=await header(blob,local,30,start),localExtra=wide?20:0;
    check(u32(l,0)===0x04034b50&&u16(l,6)===flags&&!u16(l,8)&&u32(l,14)===u32(c,16)&&
      u32(l,18)===size&&u32(l,22)===size&&u16(l,26)===n&&u16(l,28)===localExtra,'NPZ_LOCAL');
    const localTail=await header(blob,local+30,n+localExtra,start);
    check(text(localTail,n)===file&&values(localTail,n,size).size===member.size,'NPZ_LOCAL');
    const data=local+30+n+localExtra;
    check(member.size<=start-data,'NPZ_SIZE');
    local=data+member.size;
    const item=await plane(blob,name,data,local,modelOffset,metadataSpan);
    if(item)planes.push(item);
  }
  check(at===end&&local===start,'NPZ_DIRECTORY');
  return planes;
}
