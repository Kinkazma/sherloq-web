import "../../runtime-context.js?v=0.33.3";
import {frontStrip,FRONTS,PIPELINE_FEE} from './dense-front-plan.js';
import {checkAbort} from './errors.js';

// A table of 8 floats per native histogram, then one RGBA texel per
// normalization triplet and orientation. Neither plane uses eligible ranks.
export function siftAtlas(plan,first,second,budget,test=false,cached=false){
  const banks=plan.same?[first]:[first,second];
  const movable=new Set(banks.flatMap(b=>[b.hist,b.norms,b.turns,b.diverse]));
  const reclaimable=[...movable].reduce((n,s)=>n+(s.storage==='memory'&&s.spill?s.byteLength:0),0);
  const held=Math.max(0,(budget.retained??0)-reclaimable);
  const ceiling=budget.limit-Math.max(9*plan.n,budget.active)-held-(cached?0:PIPELINE_FEE);
  // A device opened at the baseline has 16 sampled textures. Keep the
  // expanded shader when its smallest strip fits the working-set ceiling.
  if(!test&&plan.textures<=16&&frontStrip(plan,FRONTS).extra<=ceiling)return plan;
  const histSize=Math.max(...banks.map(b=>b.hist.byteLength/16));
  const normSize=Math.max(...banks.map(b=>b.norms.byteLength/12));
  if(histSize>0xffffffff||normSize>0xffffffff)return plan;
  const rowSlots=2048,rows=Math.min(128,Math.ceil(histSize/rowSlots));
  const pageSlots=rows*rowSlots,pageBytes=pageSlots*16;
  const histPages=Math.ceil(histSize/pageSlots),normPages=Math.ceil(normSize/pageSlots);
  const pages=histPages+normPages,layers=Math.min(64,pages);
  const perBank=Math.ceil(pages/layers),textures=perBank*plan.banks;
  const textureBytes=pages*pageBytes*plan.banks;
  if((!test&&textureBytes>=plan.textureBytes)||histPages*pageSlots+normSize>0xffffffff)return plan;
  const hasTurns=banks.some(b=>b.quarter);
  const params=new Uint32Array(16),weights=new Float32Array(params.buffer);
  for(const [i,b] of [first,second].entries()){
    params.set([b.width,b.patch,b.offset,+b.mirror+2*b.quarter],8*i);
    weights.set(b.weights,8*i+4);
  }
  const key=['sift-hist',plan.key,rows,perBank,+hasTurns].join('/');
  return {...plan,key,rowSlots,rows,pageSlots,pageBytes,pages,layers,perBank,textures,textureBytes,
    texels:1,histPages,histOffset:histPages*pageSlots,params,hasTurns,turnBytes:hasTurns?pageSlots:0};
}

const validHist=v=>v===0||(Math.abs(v)>=2**-55&&Math.abs(v)<=2**48);
const validNorm=v=>v>=2**-48&&v<=2**48;

// Upload whole, contiguous pages. Expand triplets backwards in the same
// staging page. All checks precede publication, including the final GPU
// range check on the reconstructed active vectors.
export async function uploadSiftAtlas(io,bank,plan,textures,scratch,turns){
  const {metrics,signal}=io;
  const {pageSlots,pageBytes,histPages,pages,rowSlots,rows,layers}=plan;
  const staging=scratch.subarray(0,pageBytes);
  const floats=new Float32Array(staging.buffer,staging.byteOffset,pageSlots*4);
  const words=new Uint32Array(staging.buffer,staging.byteOffset,pageSlots*4);
  const read=async(store,bytes,offset)=>{
    await store.readInto(bytes,offset);
    metrics.sourceStoreReadBytes+=bytes.length;metrics.sourceStoreReadCalls++;
    checkAbort(signal);
  };
  if(!bank.weights.every(x=>x>=2**-10&&x<=2**10))return false;
  for(let page=0;page<pages;page++){
    checkAbort(signal);
    const hist=page<histPages,store=hist?bank.hist:bank.norms;
    const start=(hist?page:page-histPages)*pageSlots,stride=hist?16:12;
    const size=Math.min(pageSlots,store.byteLength/stride-start);
    if(size<=0)continue;
    await read(store,staging.subarray(0,size*stride),start*stride);
    if(hist){
      if(!floats.subarray(0,size*4).every(validHist))return false;
    }else{
      if(bank.quarter)await read(bank.turns,turns.subarray(0,size),start);
      for(let i=size-1;i>=0;i--){
        const turn=bank.quarter?turns[i]:0;
        const a=floats[3*i],b=floats[3*i+1],c=floats[3*i+2];
        if(!(validNorm(a)&&validNorm(b)&&validNorm(c)&&turn<4))return false;
        floats[4*i]=a;floats[4*i+1]=b;floats[4*i+2]=c;words[4*i+3]=turn;
      }
    }
    if(size<pageSlots)staging.fill(0,size*16);
    await io.uploadLayer(textures[Math.floor(page/layers)],page%layers,staging,rowSlots,rows);
    metrics.bankUploads++;metrics.bankUploadBytes+=staging.length;
  }
  return true;
}
