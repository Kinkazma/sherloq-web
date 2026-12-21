// Batch collection only. Never return arbitrary archive paths, raw tensors,
// their metadata or model-specific decisions. Payloads pass through hashBlocks once.
import {hashBlocks,hashFile} from '../browser/inputs.mjs';
import {npzLayout} from './npz-layout.mjs';
import {createFieldTrace,MIN_AREA} from './field-trace.mjs';
import {regionReader,regionOmitted} from './plane-regions.mjs';
import {openHash} from './scientific.mjs';

const schema='sherloq.numeric-planes/1';
export const planePriority=[
  'map','conf','neuron333_activation','anomaly','fingerprint','noise','native_map',
  'foreground','valid','analyzed','mask','source','target','official_mask','np++','source_labels',
  'noiseprint_pp','raster','score','energy_low_score','energy_high_score','energy_scope',
  'geometric','luminance','luminance_jpeg','mask_f','mask_f_reg','mask_m','mask_m_reg',
  'points','pairs','root_result_points','root_result_pairs','field_0_selected','field_1_selected',
  'root_result_dense_maps_0_consistent_mask','root_result_dense_maps_1_consistent_mask'
];

// candidates is not another image plane. Its meaning depends on the D2PRL
// projection that wrote it. Never infer that meaning from the bytes (even all 0).
const candidateSchema='sherloq.d2prl-candidates/1';
const unknown=reason=>({schema:candidateSchema,convention:'unknown',reason});
const strict='sherloq.d2prl-strict-projection/1',ordinary='output-only-native-d2prl';
const meaning='Exact Original/ceiling/scientific candidate membership; gate supplements the already strict upstream model';
function readMetadata(bytes){
  // Scalar NPY <U, UTF-32LE. Never include the raw text or an arbitrary key.
  const view=new DataView(bytes.buffer);
  let text='';
  for(let i=0;i<bytes.length;i+=4)text+=String.fromCodePoint(view.getUint32(i,true));
  const m=JSON.parse(text);
  // The engine writes JSON.stringify records. In particular, do not let
  // a repeated key silently replace a contradictory projection marker.
  if(!m||typeof m!=='object'||Array.isArray(m)||JSON.stringify(m)!==text)return null;
  return m;
}
function convention(bytes,width,height){
  const m=readMetadata(bytes);
  if(!m)return unknown('metadata');
  if(m.exclusion_policy===ordinary&&
     !['schema','strictProjection','strictSourceContext','candidateFingerprint'].some(k=>Object.hasOwn(m,k)))
    return {schema:candidateSchema,convention:'legacy-placeholder',marker:ordinary};
  if(m.schema!==strict||m.strictProjection?.candidatesMeaning!==meaning||Object.hasOwn(m,'exclusion_policy'))
    return unknown('markers');
  const {origin,originalGrid,candidateFingerprint,sourceSha256}=m;
  const pair=v=>Array.isArray(v)&&v.length===2&&v.every(n=>Number.isSafeInteger(n)&&n>=0);
  if(!pair(origin)||!pair(originalGrid)||origin[0]+width>originalGrid[0]||origin[1]+height>originalGrid[1]||
     ![candidateFingerprint,sourceSha256].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))
    return unknown('domain');
  return {schema:candidateSchema,convention:'strict-membership',marker:strict,
    origin,originalGrid,candidateFingerprint,sourceSha256};
}

async function candidateReader(byName,span){
  const c=byName.get('candidates'),{width,height}=c??{};
  const types={map:'<f4',target:'<f4',source:'<f4',mask:'|u1',analyzed:'|u1',candidates:'|u1'};
  if(!width||!height||width>65535||height>65535||!Object.entries(types).every(([name,type])=>{
    const f=byName.get(name);
    return f&&f.dtype===type&&f.width===width&&f.height===height;
  }))return null;
  const metadata=span&&span.bytes<=256*1024?new Uint8Array(span.bytes):null;
  const hash=await openHash();
  let ones=0,nonBinary=0;
  return {
    add(bytes,offset){
      if(metadata){
        const a=Math.max(0,span.offset-offset),b=Math.min(bytes.length,span.offset+span.bytes-offset);
        if(a<b)metadata.set(bytes.subarray(a,b),offset+a-span.offset);
      }
      const a=Math.max(0,c.offset-offset),b=Math.min(bytes.length,c.offset+c.bytes-offset);
      if(a>=b)return;
      hash.update(bytes.subarray(a,b));
      for(let i=a;i<b;i++){
        if(bytes[i]===1)ones++;
        else if(bytes[i]!==0)nonBinary++;
      }
    },
    finish(){
      let tag=unknown(span&&!metadata?'metadata-limit':'metadata');
      if(metadata)try{tag=convention(metadata,width,height);}catch{/* unrecognized metadata */}
      return {...tag,width,height,sha256:hash.digest('hex'),ones,nonBinary};
    }
  };
}

export async function inspectNpz(file,quota,{composite=false,d2prl=false,regions}={}){
  const spatial=regions&&!composite&&!d2prl;
  const skip=async omitted=>({hash:await hashFile(file),planes:{schema,omitted},
    ...(spatial&&{planeRegions:regionOmitted(omitted==='mode-limit'?'mode-limit':
      omitted==='no-supported-plane'?'layout':omitted==='trace-init'?'trace':'archive')}),
    ...(d2prl&&{d2prlCandidates:unknown('archive')})});
  if(!Number.isInteger(quota.planes)||quota.planes<=0)return skip('mode-limit');
  let layout,offsetOfModel,metadata;
  try{layout=await npzLayout(file,composite?offset=>{offsetOfModel=offset;}:undefined,
    d2prl||spatial?span=>{metadata=span;}:undefined);}
  catch(e){return skip(/^NPZ_[A-Z0-9_]{1,32}$/.test(e?.code)?e.code:'unsupported-archive');}
  const byName=new Map(layout.map(f=>[f.name,f]));
  const chosen=planePriority.map(name=>byName.get(name)).filter(f=>
    f&&f.width>0&&f.height>0&&f.width<=65535&&f.height<=65535&&
    (f.name!=='source_labels'||['|u1','<u4'].includes(f.dtype))&&
    (!['points','root_result_points'].includes(f.name)||f.width===7&&['<f4','<f8'].includes(f.dtype))&&
    (!['pairs','root_result_pairs'].includes(f.name)||f.width===4&&['<f4','<f8'].includes(f.dtype))&&
    (!f.name.endsWith('_consistent_mask')||f.dtype==='|b1')&&
    (!f.name.startsWith('field_')||f.dtype==='|u1'));
  if(!chosen.length)return skip('no-supported-plane');
  // Keep the relative priority within each group. A tiny diagnostic mask
  // with only a digest must not displace a comparable full-resolution map.
  chosen.sort((a,b)=>Number(b.width*b.height>=MIN_AREA)-Number(a.width*a.height>=MIN_AREA));
  const readers=[],selected=chosen.slice(0,Math.min(quota.planes,4));
  let region,regionMetadata;
  if(spatial)try{
    const available=metadata?.bytes>0&&metadata.bytes<=256*1024;
    region=regionReader(regions,byName,selected,available);
    if(region.visitors)regionMetadata=new Uint8Array(metadata.bytes);
  }catch{region=undefined;}
  try{
    for(const plane of selected){
      const trace=await createFieldTrace(plane,region?.visitors?.[plane.name]);
      readers.push({start:plane.offset,stop:plane.offset+plane.bytes,trace});
    }
  }catch{return skip('trace-init');}
  quota.planes-=readers.length;
  let failed=false;
  let candidates,candidateError='layout';
  if(d2prl)try{candidates=await candidateReader(byName,metadata);}catch{candidateError='trace';}
  const model=offsetOfModel===undefined?null:new Uint8Array(8);
  const hash=await hashBlocks(file,(bytes,offset)=>{
    if(candidates)try{candidates.add(bytes,offset);}catch{candidates=null;candidateError='trace';}
    if(regionMetadata){
      const a=Math.max(0,metadata.offset-offset),b=Math.min(bytes.length,metadata.offset+metadata.bytes-offset);
      if(a<b)regionMetadata.set(bytes.subarray(a,b),offset+a-metadata.offset);
    }
    if(model){
      const a=Math.max(0,offsetOfModel-offset),b=Math.min(bytes.length,offsetOfModel+8-offset);
      if(a<b)model.set(bytes.subarray(a,b),offset+a-offsetOfModel);
    }
    if(failed)return;
    try{
      for(const {start,stop,trace} of readers){
        const a=Math.max(0,start-offset),b=Math.min(bytes.length,stop-offset);
        if(a<b)trace.add(bytes.subarray(a,b));
      }
    }catch{failed=true;}
  });
  const key=model&&new DataView(model.buffer).getBigInt64(0,true);
  const result={hash};
  if(spatial)result.planeRegions=regionOmitted('trace');
  if(d2prl){
    try{result.d2prlCandidates=candidates?.finish()??unknown(candidateError);}
    catch{result.d2prlCandidates=unknown('trace');}
  }
  if(key>=51n&&key<=101n)result.noiseprintQuality=Number(key);
  // An optional measurement failure must not discard the file's digest.
  if(!failed){
    try{
      const fields=readers.map(({trace})=>trace.finish());
      if(region){
        try{result.planeRegions=region.finish(regionMetadata&&readMetadata(regionMetadata));}
        catch{result.planeRegions=regionOmitted('metadata');}
      }
      return {...result,planes:{schema,fields,eligible:chosen.length,unselected:layout.length-fields.length}};
    }catch{failed=true;}
  }
  return {...result,planes:{schema,omitted:'trace-unavailable'}};
}
