import {foldAdapters} from '../window-fold.js';
import {EngineError,checkAbort,requireValue} from '../../errors.js';
import {getExecutionScheduler} from '../../execution-scheduler.js';
import {initializeGpuOwner,openOwnedGpuDevice,retireOwnedGpuDevice,disposeGpuOwner,gpuOwnerAsync,gpuOwnerSync} from '../../gpu-context-owner.js';
import {gpuTransaction,attachGpuCleanup} from '../../gpu-ack-retirement.js';
import {geometry,tiler,starts} from '../tiles.js';
import {linear,platform,schedule} from './dinolizer-linear.js';
import * as S from '../dinolizer-wgsl.js';

export const OPERATION='m2.dinolizer';
export const MODEL_SHA256='96cb26f2536919d67b75a5aff195b683a1d8590fe596e6f1260ab7950883e2a2';
const LAYOUT_SHA256='4339b4eac9909ed772bc52fcfec8d77325a35320fdf89729a8a8885ef27394af';
const LIMIT=3999999999, MiB=1024**2, now=()=>performance.now();
async function checked(url,hash,max,signal,exact=true){
  const res=await fetch(url,{signal,credentials:'same-origin',redirect:'error'});
  if(!res.ok||!res.body)throw new EngineError('MODEL_UNAVAILABLE','DinoLizer resource unavailable.');
  const bytes=new Uint8Array(max),reader=res.body.getReader();
  let length=0;
  try{
    while(true){
      checkAbort(signal);
      const {done,value}=await reader.read();if(done)break;
      if(length+value.length>max)throw new EngineError('MODEL_INTEGRITY','DinoLizer part too large.');
      bytes.set(value,length);length+=value.length;
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const view=bytes.subarray(0,length);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',view)),x=>x.toString(16).padStart(2,'0')).join('');
  if((exact&&length!==max)||digest!==hash)throw new EngineError('MODEL_INTEGRITY','DinoLizer SHA-256 or size mismatch.');
  checkAbort(signal);
  return view;
}
function plan(variant,tuning,batch){
  const packed=!!tuning||variant==='packed'||variant==='compact';
  const kernels={norm:S.norm,embed:S.embed,softmax:S.softmax,head:S.classify};
  if(!packed)kernels.split=S.split;
  function gemm(id,k,n,kind=''){
    if(tuning&&id!=='patch'){
      kernels[id]=linear(S,id,{k,n,kind},tuning[id]??tuning.main,tuning.paired,batch);
      return;
    }
    const options=tuning?{w:16,h:16}:variant==='tuned'?{w:16,h:16,bk:kind==='attn'?8:32}:['square','flow','pipelined','single','stack','packed','compact'].includes(variant)?{w:16,h:16}:variant==='algebra'?{w:16,h:16,plain:true}:variant==='initial'?{}:variant==='wide'?{rows:8,cols:8}:variant==='long'?{rows:8,cols:4}:variant==='broad'?{rows:4,cols:8}:{};
    kernels[id]=S.matrix({k,n,kind,...options});
  }
  gemm('patch',588,768,'bias');gemm('qkv',768,2304,packed?'qkv':'bias');
  gemm('down',768,64);gemm('up',64,768);
  gemm('attention',64,S.PAD,'attn');gemm('values',S.PAD,64,'values');
  gemm('project',768,768,'residual');gemm('expand',768,3072,'gelu');gemm('reduce',3072,768,'residual');
  if(batch>1){
    kernels.embed=S.batchEmbed;
    kernels.norm=S.batchNorm;
    kernels.head=S.batchHead;
  }
  return kernels;
}
const sizeOf=spec=>4*spec.shape.reduce((a,b)=>a*b,1);
const P=S.PAD,D=P*768, OUT=36*36*3*4;
const sizes={input:P*588,x:D,y:D,norm:D,qkv:3*D,rank:P*64,lq:D,lv:D,q:D,k:D,v:D,
             scores:P*P*12,inner:4*D,logits:3888};
const bufferBytes=Object.values(sizes).reduce((a,b)=>a+b*4,OUT);
const pipelineAllowance=32*MiB,uploadAllowance=112*MiB;
const WEIGHTS=355550464;
export const RESIDENT=WEIGHTS+bufferBytes+pipelineAllowance;

export class DinoLizer {
  constructor({budget,modelURL,variant='auto'}){
    requireValue(budget?.reserve&&modelURL,'Shared budget and local DinoLizer manifest required.');
    requireValue(['auto','initial','long','wide','broad','tuned','square','algebra','flow','pipelined','single','stack','packed','compact'].includes(variant),'Unknown DinoLizer schedule.');
    initializeGpuOwner(this,budget,'dinolizer');
    this.scheduler=getExecutionScheduler(budget);
    this.url=new URL(modelURL,globalThis.location.href);
    requireValue(this.url.origin===location.origin,'Use same-origin verified DinoLizer parts.');
    this.variant=variant;
    this.depth=({auto:2,flow:2,pipelined:3,stack:4,packed:2,compact:2})[variant]??1;
    this.uploadMapped=['auto','flow','pipelined','single','stack','packed','compact'].includes(variant);
    this.compact=variant==='auto'||variant==='compact';
    this.packed=variant==='packed'||this.compact;
    this.extra=(this.depth-1)*OUT-(this.packed?3*D*4:0)-(this.compact?(7*D+sizes.input)*4:0);
    this.retirePipelines=()=>{
      this.stopListening?.();this.stopListening=null;
      this.graph=null;this.record=null;this.failure=null;
    };
  }
  async open(signal){
    const t=now();
    if(this.graph&&!this.lost&&!this.failure)return 0;
    if(this.device||this.retirementNeeded)await retireOwnedGpuDevice(this);
    const actualResident=RESIDENT-(globalThis.studyPackedFile?WEIGHTS-180962560:0);
    if(this.budget.total()+actualResident+this.extra+uploadAllowance>LIMIT)throw new EngineError('MEMORY_LIMIT','DinoLizer model exceeds process budget.');
    const release=this.budget.reserve(actualResident+this.extra+uploadAllowance);
    const rec=gpuTransaction(this);
    rec.workspace=release.split(actualResident+this.extra);
    this.record=rec;
    try{
      const meta=JSON.parse(new TextDecoder().decode(await checked(this.url,LAYOUT_SHA256,128*1024,signal,false)));
      if(meta.checkpointSha256!==MODEL_SHA256||meta.parts.length!==13||meta.parts.reduce((s,p)=>s+p.bytes,0)!==(globalThis.studyPackedFile?180962560:WEIGHTS))
        throw new EngineError('MODEL_INTEGRITY','Unexpected DinoLizer model.');
      // Keep at most three independent windows in a grid. This fits one
      // score buffer within 256 MiB. Keep a single-window path for smaller
      // device limits or a constrained scheduler budget.
      let batch=1,profile=this.variant,tuning;
      const bytesPerWindow=bufferBytes+this.extra;
      const dev=await openOwnedGpuDevice(this,signal,adapter=>{
        const i=adapter.info||{};
        this.adapter={vendor:i.vendor,architecture:i.architecture,description:i.description,fallback:i.isFallbackAdapter};
        if(i.isFallbackAdapter)throw new EngineError('GPU_UNAVAILABLE','Software GPU refused.');
        profile=this.variant==='auto'?platform(this.adapter,navigator.userAgent):this.variant;
        tuning=schedule(profile);
        if(tuning){
          const capacity=Math.min(adapter.limits.maxStorageBufferBindingSize,adapter.limits.maxBufferSize);
          const room=Math.min(LIMIT,this.budget.limit)-this.budget.total();
          const cost=bytesPerWindow+this.depth*sizes.input*4;
          batch=Math.max(1,Math.min(tuning.batch??3,Math.floor(capacity/(sizes.scores*4)),1+Math.floor(room/cost)));
          if(batch>1){
            rec.outputFree=this.budget.reserve((batch-1)*cost);
            return {maxStorageBufferBindingSize:sizes.scores*4*batch};
          }
        }
        return {};
      });
      rec.device=dev;
      const capture=event=>{if(this.device===dev)this.failure=event.error;};
      dev.addEventListener('uncapturederror',capture);
      this.stopListening=()=>dev.removeEventListener('uncapturederror',capture);
      for(const type of ['out-of-memory','validation']){dev.pushErrorScope(type);rec.scopes++;}
      const U=GPUBufferUsage;
      const make=(label,size,usage=U.STORAGE,mappedAtCreation=false)=>{
        if(size>dev.limits.maxBufferSize||size>dev.limits.maxStorageBufferBindingSize)throw new EngineError('GPU_LIMIT','Buffer over device limit.');
        const b=gpuOwnerSync(this,()=>dev.createBuffer({label:'dinolizer/'+label,size,usage,mappedAtCreation}),signal);
        rec.buffers.set(b,{bytes:size,release:()=>size});
        return b;
      };
      const paired=tuning?.paired;
      const kernels=plan(profile,tuning,batch),pipes={},precise={};
      if(globalThis.studyActivations){
        if(globalThis.studySafety||!globalThis.studyPack)throw Error('Packed intermediates require a dedicated packed graph');
        kernels.normHalf={...kernels.norm,axis:0,code:'enable f16;\nalias H=vec4<f16>;\n'+kernels.norm.code
          .replace('outp:array<V>','outp:array<H>').replace(/(outp\[[^\]]+\])=([^;]+);/g,'$1=H($2);')};
      }
      const jobs=Object.entries(kernels).map(async([name,kernel])=>{
        const module=dev.createShaderModule({label:'DinoLizer '+name,code:kernel.code});
        try{
          pipes[name]=await dev.createComputePipelineAsync({label:name,layout:'auto',compute:{module,entryPoint:'main'}});
          if(globalThis.studySafety&&kernel.code.includes('var acc0_0=V(0.0);')&&kernel.code.includes('for(var start=0u;')){
            const module32=dev.createShaderModule({label:'Precise '+name,code:kernel.code});
            precise[name]=await dev.createComputePipelineAsync({label:'Precise '+name,layout:'auto',compute:{module:module32,entryPoint:'main'}});
          }
        }catch(e){const log=await module.getCompilationInfo?.();throw new EngineError('GPU_FAILED',name+' '+e.message+' '+(log?.messages?.map(m=>m.message).join(' ')||''));}
      });
      const result=await Promise.allSettled(jobs);
      for(const item of result)if(item.status==='rejected')throw item.reason;
      const fields=[],foldCache=new Map();
      for(const part of meta.parts){
        const bytes=await checked(new URL(part.file,this.url),part.sha256,part.bytes,signal);
        if(globalThis.studyPack&&!globalThis.studyPackedFile&&part.fields['attn.qkv.qkv.weight']){
          if(globalThis.studyFold||globalThis.studySafety)throw Error('Packed weights require a dedicated mixed graph');
          for(const [name,field] of Object.entries(part.fields)){
            if(field.shape.length!==2||!name.endsWith('.weight'))continue;
            const size=field.shape[0]*field.shape[1],offset=bytes.byteOffset+field.offset*4;
            const f32=new Float32Array(bytes.buffer,offset,size),f16=new Float16Array(bytes.buffer,offset,size);
            // Writes trail reads in the same allocation. Keep the original file and check its hash first.
            for(let i=0;i<size;i++)f16[i]=f32[i];
          }
        }
        const b=make(part.file,part.bytes,U.STORAGE|U.COPY_DST|(globalThis.studyFold?U.COPY_SRC:0),this.uploadMapped);
        if(this.uploadMapped){
          try{new Uint8Array(b.getMappedRange()).set(bytes);}finally{b.unmap();}
        }else{
          dev.queue.writeBuffer(b,0,bytes);
          await gpuOwnerAsync(this,()=>dev.queue.onSubmittedWorkDone(),signal);
        }
        if(globalThis.studyFold&&part.fields['attn.qkv.qkv.weight'])await foldAdapters(dev,part,b,bytes,foldCache);
        fields.push(Object.fromEntries(Object.entries(part.fields).map(([k,s])=>[k,{buffer:b,offset:s.offsetBytes??s.offset*4,size:sizeOf(s)/(s.storage==="f16"?2:1)}])));
        checkAbort(signal);
      }
      const a={};
      // The attention scores are dead during embedding, LoRA and the MLP.
      // Distinct regions for y and inner at reduce, lq and lv at qkv. The
      // single-branch path uses its own rank buffer. Paired ranks share QKV.
      const offsets=this.compact?{input:0,lq:0,lv:D,inner:0,y:4*D}:{};
      for(const [k,n] of Object.entries(sizes)){
        if((this.packed&&['q','k','v'].includes(k))||Object.hasOwn(offsets,k)||(paired&&k==='rank'))continue;
        const copy=k==='input'||(this.compact&&k==='scores')?U.COPY_DST:k==='logits'?U.COPY_SRC:0;
        a[k]={buffer:make(k,batch*n*4,U.STORAGE|copy)};
      }
      for(const [k,s] of Object.entries(offsets)){
        requireValue(s+sizes[k]<=sizes.scores,'DinoLizer scratch overflow.');
        a[k]={buffer:a.scores.buffer,offset:s*4*batch,size:sizes[k]*4*batch};
      }
      if(this.packed)for(const [i,name] of ['q','k','v'].entries())a[name]={buffer:a.qkv.buffer,offset:i*D*(globalThis.studyPackedQKV?2:4)*batch,size:D*(globalThis.studyPackedQKV?2:4)*batch};
      // Before QKV the packed destination is idle. Two separate 64-wide
      // rank planes fit in it. The paired up projection finishes before QKV.
      if(paired){
        a.rank={buffer:a.qkv.buffer,offset:0,size:2*sizes.rank*4*batch};
        a.deltas={buffer:a.lq.buffer,offset:a.lq.offset,size:2*D*4*batch};
      }
      const readback=Array.from({length:this.depth},()=>make('readback',batch*OUT,U.COPY_DST|U.MAP_READ));
      const commands=[],preciseCommands=[];
      const call=(name,...args)=>{
        const pipe=pipes[name];
        const group=dev.createBindGroup({label:name,layout:pipe.getBindGroupLayout(0),entries:args.map((resource,binding)=>({binding,resource}))});
        const {dispatch,axis=['norm','embed','head'].includes(name)?0:1}=kernels[name];
        // Last grid is shortened. No duplicated or absent edge windows.
        const grids=Array.from({length:batch},(_,i)=>dispatch.map((d,j)=>j===axis?d*(i+1):d));
        const cmd={name,pipe,group,grids};commands.push(cmd);
        if(globalThis.studySafety){
          if(precise[name]){
            const p=precise[name],g=dev.createBindGroup({layout:p.getBindGroupLayout(0),entries:args.map((resource,binding)=>({binding,resource}))});
            preciseCommands.push({name,pipe:p,group:g,grids});
          }else preciseCommands.push(cmd);
        }
      };
      const e=fields[0];
      const embedded=this.compact?a.norm:a.y;
      call('patch',a.input,e['patch_embed.proj.weight'],embedded,e['patch_embed.proj.bias']);
      call('embed',embedded,e.pos_embed,e.cls_token,e.reg_token,a.x);
      for(const w of fields.slice(1)){
        call(globalThis.studyActivations?'normHalf':'norm',a.x,w['norm1.weight'],w['norm1.bias'],a.norm);
        if(!this.packed)call('qkv',a.norm,w['attn.qkv.qkv.weight'],a.qkv,w['attn.qkv.qkv.bias']);
        if(globalThis.studyFold){if(!paired||!this.packed)throw Error('Unsupported folded schedule');}
        else if(paired){
          call('down',a.norm,w['attn.qkv.linear_a_q.weight'],w['attn.qkv.linear_a_v.weight'],a.rank);
          call('up',a.rank,w['attn.qkv.linear_b_q.weight'],w['attn.qkv.linear_b_v.weight'],a.deltas);
        }else for(const m of ['q','v']){
          call('down',a.norm,w['attn.qkv.linear_a_'+m+'.weight'],a.rank);
          call('up',a.rank,w['attn.qkv.linear_b_'+m+'.weight'],a['l'+m]);
        }
        if(this.packed)call('qkv',a.norm,w['attn.qkv.qkv.weight'],a.qkv,w['attn.qkv.qkv.bias'],...(globalThis.studyFold?[]:[a.lq,a.lv]));
        else call('split',a.qkv,a.lq,a.lv,a.q,a.k,a.v);
        call('attention',a.q,a.k,a.scores);
        call('softmax',a.scores);
        call('values',a.scores,a.v,a.norm);
        call('project',a.norm,w['attn.proj.weight'],a.y,w['attn.proj.bias'],w['ls1.gamma'],a.x);
        call(globalThis.studyActivations?'normHalf':'norm',a.y,w['norm2.weight'],w['norm2.bias'],a.norm);
        call('expand',a.norm,w['mlp.fc1.weight'],a.inner,w['mlp.fc1.bias']);
        call('reduce',a.inner,w['mlp.fc2.weight'],a.x,w['mlp.fc2.bias'],w['ls2.gamma'],a.y);
      }
      call('norm',a.x,e['norm.weight'],e['norm.bias'],a.norm);
      call('head',a.norm,e['cls_head.weight'],e['cls_head.bias'],a.logits);
      await this.checkScopes();
      this.graph={a,commands,preciseCommands,readback,profile,paired,batch};
      return now()-t;
    }finally{release();}
  }
  async checkScopes(){
    while(this.record.scopes){
      const error=await this.device.popErrorScope();
      this.record.scopes--;
      if(error)throw new EngineError('GPU_FAILED',error.message);
    }
    if(this.failure||this.lost)throw new EngineError('GPU_FAILED',this.failure?.message||'DinoLizer GPU device lost');
  }
  async tile(count,signal,slot){
    const dev=this.device,{a}=this.graph,commands=globalThis.studyFallback?this.graph.preciseCommands:this.graph.commands,readback=this.graph.readback[slot];
    const enc=dev.createCommandEncoder();
    const pass=enc.beginComputePass();
    for(const {pipe,group,grids} of commands){
      pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.dispatchWorkgroups(...grids[count-1]);
    }
    pass.end();enc.copyBufferToBuffer(a.logits.buffer,0,readback,0,count*OUT);
    dev.queue.submit([enc.finish()]);
    await gpuOwnerAsync(this,()=>readback.mapAsync(GPUMapMode.READ),signal);
    this.record.mapping={buffer:readback,mapped:true};
    try{
      checkAbort(signal);
      if(this.lost||this.failure)throw new EngineError('GPU_FAILED',this.failure?.message||'WebGPU lost');
      return new Float32Array(readback.getMappedRange(0,count*OUT).slice(0));
    }finally{readback.unmap();this.record.mapping=null;}
  }
  async run({width,height,rgb,signal,onProgress}){
    if(this.closed)throw new EngineError('DISPOSED','DinoLizer disposed.');
    if(this.busy)throw new EngineError('BUSY','DinoLizer busy.');
    const g=geometry(width,height);
    requireValue(rgb instanceof Uint8Array&&rgb.byteLength===width*height*3,'DinoLizer requires native RGB8.');
    checkAbort(signal);
    this.busy=true;
    let lease,free;
    try{
      lease=await this.scheduler.acquire({cpu:1,gpu:1,signal,resourceOwner:'dinolizer',label:'dinolizer-native-map'});
      const started=now();
      // A warm model must not lock out a later image that fits with fewer windows.
      if(this.graph?.batch>1&&this.budget.total()+g.scratchBytes+g.outputBytes>Math.min(LIMIT,this.budget.limit))
        await retireOwnedGpuDevice(this);
      if(this.budget.total()+g.scratchBytes+g.outputBytes+(this.graph?0:RESIDENT+this.extra+uploadAllowance)>LIMIT)
        throw new EngineError('MEMORY_LIMIT','DinoLizer request above 4 GB ceiling');
      free=this.budget.reserve(g.scratchBytes+g.outputBytes);
      const loadMs=await this.open(signal);
      const hot=now();
      const worker=tiler(rgb,width,height,true),{X,Y}=worker,total=X.length*Y.length;
      let done=0,gpuWaitMs=0,inputMs=0;
      for(const type of ['out-of-memory','validation']){this.device.pushErrorScope(type);this.record.scopes++;}
      // Same queue and scratch for every submission, distinct readbacks. Commit
      // output strictly in the reference order, even when maps resolve out of order.
      const pending=[],batch=this.graph.batch;
      let sent=0;
      try{
        while(done<total){
          checkAbort(signal);
          while(sent<total&&pending.length<this.depth){
            const start=sent,count=Math.min(batch,total-sent),t=now();
            for(let q=0;q<count;q++){
              const data=worker.prepare(X[Math.floor(sent/Y.length)],Y[sent%Y.length]);
              this.device.queue.writeBuffer(this.graph.a.input.buffer,q*sizes.input*4,data);
              sent++;
            }
            inputMs+=now()-t;
            pending.push(this.tile(count,signal,(start/batch)%this.depth).then(logits=>({logits,count}),error=>({error})));
          }
          const t=now(),reply=await pending.shift();
          gpuWaitMs+=now()-t;
          if(reply.error)throw reply.error;
          for(let q=0;q<reply.count;q++){
            checkAbort(signal);
            const j=Math.floor(done/Y.length), x=X[j],y=Y[done%Y.length];
            worker.add(x,y,reply.logits.subarray(q*sizes.logits,(q+1)*sizes.logits));
            done++;
            if(done%Y.length===0)worker.flush(x,X[j+1]??worker.width);
            onProgress?.({done,total});
          }
        }
      }finally{await Promise.allSettled(pending);}
      await this.checkScopes();
      checkAbort(signal);
      const result=worker.finish();
      const end=now();
      const metrics={backend:'webgpu',adapter:this.adapter,variant:this.graph.profile,loadMs,computeMs:end-hot,totalMs:end-started,
        inputMs,gpuWaitMs,tiles:done,batch,dispatches:Math.ceil(done/batch)*this.graph.commands.length,readbackBytes:done*OUT,
        gpuBuffers:(globalThis.studyPackedFile?180962560:WEIGHTS)+batch*(bufferBytes+this.extra-(this.graph.paired?sizes.rank*4:0)),depth:this.depth,chargedPeakBytes:this.budget.peak,modelBytes:globalThis.studyPackedFile?180962560:WEIGHTS};
      return {...result,operation:OPERATION,width,height,metrics,release:free.split(g.outputBytes),
              provenance:{checkpointSha256:MODEL_SHA256,layout:LAYOUT_SHA256,precision:'FP32',window:504,stride:globalThis.panelStride??128,threshold:'class2 > 0.5',scaledInput:g.resized}};
    }catch(error){
      if(this.record||this.device)try{await retireOwnedGpuDevice(this);}catch(e){attachGpuCleanup(error,e);}
      if(signal?.aborted)checkAbort(signal);
      throw error;
    }finally{free?.();lease?.release();this.busy=false;}
  }
  dispose(){return disposeGpuOwner(this);}
}
