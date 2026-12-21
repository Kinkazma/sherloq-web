// Mini 2P only. Each session consumes the original ONNX nodes and tensors
// between two native fusion points. Only boundary tensors survive a release.
import {loadSource,retireSource,withFragment,names} from './weights.mjs';
import {inputs,outputs,sourceSha256,planSha256,tiles} from './plan.mjs';
import {byRows,retireOutput} from './bandes.mjs';
import {deviceState} from './queue.mjs';
import {fragmentHeap,heapBytes} from '../ort/factory.phone.mjs';
import * as flow from '../ort/file.mjs';

const matches=(actual,expected)=>actual.length===expected.length&&expected.every(k=>actual.includes(k));
const lastUse=new Map(inputs.flatMap((list,i)=>list.map(key=>[key,i])));
const finals=outputs.at(-1);

export async function openPhone({ort,url,settings,bytes,digest,budget,signal,onProgress}){
  if(sourceSha256!==digest||!names.length||[inputs,outputs,tiles].some(a=>a.length!==names.length))
    throw Error('Wrong Mini2-P plan');
  flow.attach(budget,heapBytes);
  const graph={url:url.href,bytes,sha256:digest};
  onProgress?.({phase:'mini2p-graph',completed:0,total:bytes});
  const source=await loadSource(graph,budget,signal,{windowed:true,onProgress});
  try{
    onProgress?.({phase:'mini2p-graph',completed:bytes,total:bytes});
    return makeHost(ort,settings,source,budget);
  }catch(error){
    await retireSource(source);
    throw error;
  }
}

// Do not capture the first image, its AbortSignal, or its progress observer.
function makeHost(ort,settings,source,budget){
  let closed=false;
  const loader={planSha256,weightStorage:source.backend};
  function keep(bank,key,tensor){
    const release=budget.reserve(tensor.data.byteLength);
    bank.set(key,{tensor,release});
  }
  function drop(bank,key){
    const entry=bank.get(key);
    if(!entry)return;
    bank.delete(key);
    try{retireOutput(entry.tensor);}finally{entry.release();}
  }
  async function runParts(feeds,{signal,onProgress}){
    if(closed)throw Error('Closed Mini2-P source');
    const bank=new Map();
    const counts={modelReadBytes:0,directFragments:0,directFragmentBytes:0,stagedFragmentBytes:0,
                  sessionRuns:0,retired:0,strips:0,steps:[]};
    let returned;
    const create=data=>ort.InferenceSession.create(data,{...settings,
      executionProviders:[{name:'webgpu',storageBufferCacheMode:'bucket'}]});
    try{
      for(const [index,name] of names.entries()){
        signal?.throwIfAborted();
        const tick=phase=>onProgress?.({phase,completed:index,total:names.length});
        tick('mini2p-onnx');
        const session=await withFragment(source,name,budget,signal,counts,create,fragmentHeap());
        const stats={submitted:0,confirmed:0};
        let next;
        try{
          if(!matches(session.inputNames,inputs[index])||!matches(session.outputNames,outputs[index]))
            throw Error('Wrong Mini2-P boundary '+name);
          flow.syncHeap();
          signal?.throwIfAborted();
          const args=Object.fromEntries(inputs[index].map(k=>[k,feeds[k]??bank.get(k)?.tensor]));
          tick('mini2p-inference');
          const device=ort.env.webgpu.device;
          const state=deviceState(device);
          const run=async feeds=>{
            const batch={};
            const data=await flow.pacedRun(session,feeds,device,batch,{state});
            stats.submitted+=batch.submitted;
            stats.confirmed+=batch.confirmed;
            counts.sessionRuns++;
            return data;
          };
          next=tiles[index]?await byRows(ort,run,tiles[index],args,budget,signal,counts):await run(args);
          flow.syncHeap();
          signal?.throwIfAborted();
          for(const k of inputs[index])if(lastUse.get(k)===index)drop(bank,k);
          if(index===names.length-1){
            returned=next;
            next=null;
          }else{
            for(const k of outputs[index]){
              keep(bank,k,next[k]);
              delete next[k];
            }
          }
        }finally{
          try{if(next)for(const tensor of Object.values(next))tensor.dispose();}
          finally{await session.release();counts.retired++;}
        }
        counts.steps.push({heap:heapBytes(),gpu:flow.gpuBytes(),...flow.stepBytes(),
          submitted:stats.submitted,confirmed:stats.confirmed});
        onProgress?.({phase:'mini2p-inference',completed:index+1,total:names.length,
          miniStep:{...counts.steps.at(-1),storage:source.backend,runs:counts.sessionRuns,strips:counts.strips}});
      }
      if(bank.size||!returned)throw Error('Incomplete Mini2-P boundary chain');
      Object.assign(loader,counts);
      return returned;
    }catch(error){
      if(returned)for(const value of Object.values(returned))value.dispose();
      throw flow.refusal()??error;
    }finally{
      for(const key of bank.keys())drop(bank,key);
    }
  }
  const session={inputNames:inputs[0],outputNames:finals,runParts,
    async release(){if(!closed){closed=true;await retireSource(source);}}};
  return {session,loader};
}
