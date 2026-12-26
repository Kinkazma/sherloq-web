import {fixture} from './fixtures.mjs';

export const sha = async bytes => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  b=>b.toString(16).padStart(2,'0')
).join('');
export async function hashFile(file) {
  if(!(file instanceof Blob))throw TypeError('Expected an input or output Blob');
  if(file.size<=4*1024**2)return sha(await file.arrayBuffer());
  return hashBlocks(file);
}
export async function hashBlocks(file,observe) {
  const chunk=1024**2;
  const {openHash}=await import('../science/scientific.mjs');
  const digest=await openHash();
  // Never bring a very large export into a single ArrayBuffer to identify it.
  for(let offset=0;offset<file.size;offset+=chunk){
    const block=await file.slice(offset,offset+chunk).arrayBuffer();
    if(block.byteLength!==Math.min(chunk,file.size-offset))throw Error('Incomplete file during hashing');
    const bytes=new Uint8Array(block);
    digest.update(bytes);
    if(observe)observe(bytes,offset);
  }
  return digest.digest('hex');
}

async function pinned(source,index) {
  const response = await fetch(source.path);
  if (!response.ok) throw Error('Input unavailable');
  const blob = await response.blob();
  if (await hashFile(blob) !== source.sha256) throw Error('Input digest mismatch');
  return new File([blob],'sample-'+index+source.ext,{type:blob.type,lastModified:0});
}

// Album files are immutable and digest-checked by pinned(). Reuse that binding
// and the product's own reader without a second full-file read or conversion.
export async function importAnalysis(model,row,input,createState,registry){
  const [file]=input.files;
  if(!/^album-[0-9]{3}$/.test(row.sample??''))return model.import(input.files);
  const [width,height]=row.native??[],sourceSha256=input.hashes?.[0];
  if(input.files.length!==1||input.regions||row.kind!=='analysis'||
     !/^sample-0\.[a-z0-9]+$/.test(file?.name)||!/^[a-f0-9]{64}$/.test(sourceSha256)||
     row.inputHashes?.length!==1||row.inputHashes[0]!==sourceSha256||
     ![width,height].every(x=>Number.isSafeInteger(x)&&x>0&&x<=65535)||width*height>150000000)
    throw Error('Unbound original for analysis');
  const {isImportImage}=await registry();
  if(isImportImage!==undefined){
    if(!isImportImage(file.name))throw Error('Album format unavailable in the batch reader');
    const receipt=await model.import(input.files);
    if(!receipt.errors.length){
      const [image]=model.images;
      if(model.images.length!==1||image.blob!==file||image.width!==width||image.height!==height)
        throw Error('Original analysis grid or digest changed');
    }
    return receipt;
  }
  // Historical builds predate the shared registry. Never retry a failed or
  // refused import through this compatibility path.
  const state=await createState({sourceSha256,width,height});
  const image=await model.importSource({file,sourceRegions:state.snapshot()});
  if(image.sourceSha256!==sourceSha256||image.width!==width||image.height!==height)
    throw Error('Original analysis grid or digest changed');
  return {errors:model.errors,automaticOriginal:true};
}

export async function makeInputs(row,sample) {
  let input;
  if (sample) {
    input={files:[],hashes:[],regions:sample.regions,truth:{fixture:row.fixture,synthetic:false}};
    if(row.sample?.startsWith('lab35-')&&sample.files.length===1){
      const {panelEntries}=await import('../port/registry.mjs');
      const record=panelEntries.find(([id,entry])=>id===row.sample&&entry[0]===sample.files[0].sha256);
      if(record)Object.assign(input.truth,{controlled:true,synthetic:record[1][5]==='simulation'});
    }
    for (const [index,entry] of sample.files.entries()) {
      // pinned verifies the exact bytes used for this immutable File.
      input.files.push(await pinned(entry,index));
      input.hashes.push(entry.sha256);
    }
    for (const name of ['reference','median','database']) if (sample[name]) input[name]=await pinned(sample[name],name);
  } else if (row.sample !== undefined) {
    throw Error('Requested sample not found');
  } else if (row.series !== undefined) {
    const seeds=row.series;
    if (!Array.isArray(seeds) || seeds.length<2 || seeds.length>16 ||
        seeds.some(seed=>!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff) ||
        new Set(seeds).size!==seeds.length) throw Error('Invalid series seeds');
    input={files:[],truths:[]};
    for (const seed of seeds) {
      const current=await fixture({...row,seed});
      if (!current) return null;
      if (current.files.length!==1 || current.reference)
        throw Error('A series requires independent, single-image fixtures');
      input.files.push(current.files[0]);
      input.truths.push(current.truth);
      input.regions=current.regions;
    }
  } else input=await fixture(row);
  if (!input) return null;
  input.truths ??= input.files.map(()=>input.truth);
  if(!sample){
    input.hashes=[];
    for (const f of input.files) input.hashes.push(await hashFile(f));
  }
  if (new Set(input.hashes).size!==input.files.length) throw Error('Duplicate series input');
  return input;
}
