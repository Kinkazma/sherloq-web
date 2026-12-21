import {d2prlInputSide} from './input-side.js';
import {loadRoleModel} from './role-model.js';
import {validateRoleRuntime,validateRoleFactory,validateRoleHeap} from './role-runtime.js';
import {strictRoleContract,validateStrictRoleFeeds} from './strict-role-contract.js';
import {D2PRL_FRAGMENT_ROLE_GRAPHS} from '../../src/d2prl-fragment-role-graph.js';
import {D2PRL_FRAGMENT_ROLE_ROUTING_GRAPHS} from '../../src/d2prl-fragment-role-routing-graph.js';
import {installWorkerMessageProtocol} from '../../src/worker-message-protocol.js';
import {requireValue,serializeEngineError} from '../../src/errors.js';
let inputSide=448,model,ort,runtime,bound,session,part,heapBytes=0,busy=false;
import {readOnnxGraph,onnxInput} from '../../src/onnx-scoped-graph.js';
import {d2prlRoleSource} from './role-spatial.js';
let roleSource=null;
async function readOwnedRoles(bytes,source,side){
 requireValue(model?.data===bytes&&inputSide===side,'Foreign role model');
 if(roleSource){
  requireValue(roleSource.graph.bytes===bytes&&roleSource.sha===source.sha256,'Changed role model');
  return roleSource;
 }
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');requireValue(sha===source.sha256,'D2PRL role graph source SHA-256 differs');
 const graph=readOnnxGraph(bytes);requireValue(graph.nodes.length===source.nodes&&graph.initializers.length===source.initializers&&JSON.stringify(graph.inputs)===JSON.stringify(['rgb','x_cor','y_cor','x_cor2','y_cor2','union']),'Pinned D2PRL role topology required');
 // Seules des vues empruntées et la topologie servent aux découpes suivantes.
 // Les champs protobuf détaillés de chaque nœud ne sont plus nécessaires.
 for(const node of graph.nodes)node.fields=undefined;
 return roleSource={graph,sha};
}
const adaptD2PRLFragmentRoleGraph=(()=>{
function varint(value){requireValue(Number.isSafeInteger(value)&&value>=0,'Bounded ONNX field size required');const values=[];do{const v=value%128;value=Math.floor(value/128);values.push(v|(value?128:0));}while(value);return Uint8Array.from(values);}
function field(number,raw){return[varint(number*8+2),varint(raw.length),raw];}
function concat(parts){const length=parts.reduce((n,p)=>n+p.length,0);requireValue(Number.isSafeInteger(length),'ONNX graph size overflow');const bytes=new Uint8Array(length);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}return bytes;}
/** A dependency cut of the pinned original roles graph. Every selected node and
 * initializer is copied verbatim, including native resize and BN arithmetic.
 * The caller supplies native per-fragment features/samples; no role sampling,
 * inferred output, mask or altered learned coefficient is injected here. */
return async function adaptD2PRLFragmentRoleGraph(bytes,{part,inputSide=448}={}){
 const side=d2prlInputSide(inputSide),source=d2prlRoleSource(side),base=D2PRL_FRAGMENT_ROLE_GRAPHS[part],contract=base&&{...base,inputShape:base.inputShape.map((v,i)=>i>=2?v*side/448:v),outputShape:base.outputShape.map((v,i)=>i>=2?v*side/448:v)};requireValue(contract&&bytes instanceof Uint8Array&&bytes.length===source.bytes,'Pinned D2PRL role source and named graph part required');
 const {graph,sha:sha}=await readOwnedRoles(bytes,source,side);
 const producers=new Map(),initializers=new Map(graph.initializers.map(value=>[value.name,value])),neededNodes=new Set(),neededInitializers=new Set(),visiting=new Set();
 for(const node of graph.nodes)for(const output of node.outputs){requireValue(output&&!producers.has(output)&&!initializers.has(output),'Unique original D2PRL tensor producers required');producers.set(output,node);}
 function visit(name){if(!name||name===contract.input)return;if(initializers.has(name)){neededInitializers.add(name);return;}const node=producers.get(name);requireValue(node,'D2PRL role cut depends on an unavailable input: '+name);if(neededNodes.has(node))return;requireValue(!visiting.has(node),'D2PRL role dependency cycle');visiting.add(node);for(const input of node.inputs)visit(input);visiting.delete(node);neededNodes.add(node);}
 visit(contract.output);
 const input=onnxInput(contract.input,1,contract.inputShape),output=onnxInput(contract.output,1,contract.outputShape),parts=[];let ni=0,ii=0;
 for(const f of graph.fields){if(f.number===1){const node=graph.nodes[ni++];if(neededNodes.has(node))parts.push(f.raw);}else if(f.number===5){const initializer=graph.initializers[ii++];if(neededInitializers.has(initializer.name))parts.push(f.raw);}else if(![11,12,13].includes(f.number))parts.push(f.raw);}
 parts.push(...field(11,input),...field(12,output));const graphLength=parts.reduce((n,p)=>n+p.length,0),header=concat([varint(58),varint(graphLength)]),modelParts=graph.modelFields.flatMap(f=>f.number===7?[header,...parts]:[f.raw]),size=modelParts.reduce((n,p)=>n+p.length,0);requireValue(size<=bytes.length,'A D2PRL dependency cut must not grow its admitted source graph');
 const adapted=concat(modelParts);return{bytes:adapted,metadata:{policy:contract.policy,part,sourceSha256:sha,input:contract.input,inputShape:[...contract.inputShape],output:contract.output,outputShape:[...contract.outputShape],nodes:neededNodes.size,initializers:neededInitializers.size,learnedWeights:'Original initializer protobuf payloads and operator nodes retained byte for byte',scope:'Dependency extraction only; complete fragment inference and role sampling require separate qualification'}};
};
})();
const adaptD2PRLFragmentRoleRoutingGraph=(()=>{
function varint(value){requireValue(Number.isSafeInteger(value)&&value>=0,'Bounded ONNX field size required');const values=[];do{const v=value%128;value=Math.floor(value/128);values.push(v|(value?128:0));}while(value);return Uint8Array.from(values);}
const field=(number,raw)=>[varint(number*8+2),varint(raw.length),raw];
function concat(parts){const n=parts.reduce((n,p)=>n+p.length,0);requireValue(Number.isSafeInteger(n),'ONNX graph size overflow');const bytes=new Uint8Array(n);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}return bytes;}
return async function adaptD2PRLFragmentRoleRoutingGraph(bytes,{part,inputSide=448}={}){
 const side=d2prlInputSide(inputSide),source=d2prlRoleSource(side),base=Object.hasOwn(D2PRL_FRAGMENT_ROLE_ROUTING_GRAPHS,part)?D2PRL_FRAGMENT_ROLE_ROUTING_GRAPHS[part]:null,c=base&&{...base,inputs:base.inputs.map(p=>({...p,shape:p.shape.map((v,i)=>p.shape[3]===2?(i===1||i===2?v*side/448:v):(i>=2?v*side/448:v))})),outputs:base.outputs.map(p=>({...p,shape:p.shape.map((v,i)=>p.shape[3]===2?(i===1||i===2?v*side/448:v):(i>=2?v*side/448:v))}))};requireValue(c&&bytes instanceof Uint8Array&&bytes.length===source.bytes,'Pinned D2PRL role source and named routing part required');
 const {graph,sha:sourceSha256}=await readOwnedRoles(bytes,source,side);
 const boundary=new Set(c.inputs.map(p=>p.name)),initializers=new Map(graph.initializers.map(v=>[v.name,v])),producers=new Map(),nodes=new Set(),weights=new Set(),visiting=new Set(),usedInputs=new Set();
 for(const node of graph.nodes)for(const output of node.outputs){requireValue(output&&!producers.has(output)&&!initializers.has(output),'Unique original D2PRL tensor producers required');producers.set(output,node);}
 function visit(name){if(!name)return;if(boundary.has(name)){usedInputs.add(name);return;}if(initializers.has(name)){weights.add(name);return;}const n=producers.get(name);requireValue(n,'D2PRL routing cut depends on an unavailable tensor: '+name);if(nodes.has(n))return;requireValue(!visiting.has(n),'D2PRL role dependency cycle');visiting.add(n);for(const input of n.inputs)visit(input);visiting.delete(n);nodes.add(n);}
 for(const out of c.outputs)visit(out.name);requireValue(usedInputs.size===boundary.size,'Every declared native routing boundary must feed its outputs');
 const pieces=[];let ni=0,ii=0;for(const f of graph.fields){if(f.number===1){if(nodes.has(graph.nodes[ni++]))pieces.push(f.raw);}else if(f.number===5){if(weights.has(graph.initializers[ii++].name))pieces.push(f.raw);}else if(![11,12,13].includes(f.number))pieces.push(f.raw);}
 for(const p of c.inputs)pieces.push(...field(11,onnxInput(p.name,1,p.shape)));for(const p of c.outputs)pieces.push(...field(12,onnxInput(p.name,1,p.shape)));
 const header=concat([varint(58),varint(pieces.reduce((n,p)=>n+p.length,0))]),adapted=concat(graph.modelFields.flatMap(f=>f.number===7?[header,...pieces]:[f.raw]));requireValue(adapted.length<=bytes.length,'A dependency cut must not grow its pinned source model');
 return{bytes:adapted,metadata:{policy:c.policy,part,sourceSha256,inputs:c.inputs.map(p=>({name:p.name,shape:[...p.shape]})),outputs:c.outputs.map(p=>({name:p.name,shape:[...p.shape]})),nodes:nodes.size,initializers:weights.size,learnedWeights:'Original initializer payloads and operator nodes byte-identical',scope:'Dependency cut only; numerical fragment inference and cross-fragment sampling require separate qualification'}};
};
})();
const reportHeap=()=>{const bytes=runtime?.heapBytes()??0;if(bytes&&bytes!==heapBytes){validateRoleHeap(bound,bytes);self.postMessage({phase:'parameter-backing',backing:{id:Number.MAX_SAFE_INTEGER,action:heapBytes?'resize':'allocate',kind:'wasm',bytes,label:'strict-role-ort'}});heapBytes=bytes;}};
installWorkerMessageProtocol(self,async data=>{
 const feeds={},outputs={};let response;
 try{
  requireValue(!busy,'Strict role worker is busy.');busy=true;
  if(data.type==='init'){requireValue(!model,'Strict role worker was already initialized.');inputSide=d2prlInputSide(data.inputSide);bound=validateRoleRuntime(data.roleRuntime,{modelBytes:data.modelBytes,modelSha256:data.modelSha256,inputs:data.modelInputs,outputs:data.modelOutputs});runtime=await import(data.runtimeFactoryUrl);validateRoleFactory(bound,runtime);ort=await import(data.ortUrl);ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=data.wasmPath;model=await loadRoleModel({modelUrl:data.modelUrl,modelBytes:data.modelBytes,modelSha256:data.modelSha256,onBacking:backing=>self.postMessage({phase:'parameter-backing',backing}),onRecovery:event=>self.postMessage({...event,phase:'resource-recovery'})});}
  else if(data.type==='run'){
   requireValue(model,'Strict role worker is not initialized.');const c=validateStrictRoleFeeds(data.part,data.feeds,inputSide);
   if(part!==data.part){await session?.release();session=null;part=null;const adapted=Object.hasOwn(D2PRL_FRAGMENT_ROLE_GRAPHS,data.part)?await adaptD2PRLFragmentRoleGraph(model.data,{part:data.part,inputSide}):await adaptD2PRLFragmentRoleRoutingGraph(model.data,{part:data.part,inputSide});session=await ort.InferenceSession.create(adapted.bytes,{executionProviders:['wasm'],graphOptimizationLevel:'disabled',enableCpuMemArena:false,enableMemPattern:false});part=data.part;reportHeap();}
   for(const p of c.inputs){const values=data.feeds[p.name];if(!strictFiniteWords(values,false,'Nonfinite strict role stage input.'))for(const value of values)requireValue(Number.isFinite(value),'Nonfinite strict role stage input.');feeds[p.name]=new ort.Tensor('float32',values,p.shape);}
   Object.assign(outputs,await session.run(feeds));reportHeap();const values={},take=roleReply(feeds,outputs);for(const p of c.outputs){const t=outputs[p.name];requireValue(t?.data instanceof Float32Array&&t.data.length===p.shape.reduce((n,v)=>n*v,1),'Strict role output differs from its native tensor boundary.');if(!strictFiniteWords(t.data,false,'Nonfinite strict role stage output.'))for(const v of t.data)requireValue(Number.isFinite(v),'Nonfinite strict role stage output.');values[p.name]=take(t);}response={values,part,heapBytes,ort:ort.env.versions};
  }else if(data.type==='dispose'){await session?.release();session=null;part=null;roleSource=null;model?.release();model=null;reportHeap();}
  else requireValue(false,'Unknown strict role worker request.');
  if(response)self.postMessage({id:data.id,ok:true,...response},Object.values(response.values).map(v=>v.buffer));else self.postMessage({id:data.id,ok:true,heapBytes});
 }catch(error){try{reportHeap();}catch(cause){error=cause;}self.postMessage({id:data.id,ok:false,error:serializeEngineError(error)});}
 finally{for(const t of Object.values(feeds))t.dispose();for(const t of Object.values(outputs))t.dispose();busy=false;}
},{label:'d2prl-strict-roles',onFailure:error=>self.postMessage({protocolFailure:true,ok:false,error:serializeEngineError(error)})});

// Only the fixed, ordinary view can be read as words. The caller retains
// the original iterator and error path for other views, including detached ones.
function strictFiniteWords(view,half,message){
 const type=half?Uint16Array:Float32Array;
 if(!ArrayBuffer.isView(view)||Object.getPrototypeOf(view)!==type.prototype||
    Object.hasOwn(view,'length')||view.length<256||Object.hasOwn(view,'buffer')||
    Object.hasOwn(view,'byteOffset')||Object.hasOwn(view,Symbol.iterator)||
    type.prototype[Symbol.iterator]!==type.prototype.values||
    !(view.buffer instanceof ArrayBuffer)||view.buffer.resizable)return false;
 // Add one exponent unit. Only an all-ones exponent carries into the sign bit.
 let flags=0;
 if(half){
  for(let i=0,n=view.length;i<n;i++)flags|=(view[i]&0x7c00)+0x0400;
  if(flags&0x8000)requireValue(false,message);
 }else{
  const words=new Uint32Array(view.buffer,view.byteOffset,view.length);
  for(let i=0,n=words.length;i<n;i++)flags|=(words[i]&0x7f800000)+0x00800000;
  if(flags<0)requireValue(false,message);
 }
 return true;
}

// Only complete, private ORT WASM results can be transferred as-is.
// Preserve copies for input aliases, sibling views and shared storage.
function roleReply(feeds,outputs){
  const blocked=new Set(Object.values(feeds).map(t=>t.data.buffer)),seen=new Set();
  for(const tensor of Object.values(outputs)){
    const b=tensor.data.buffer;
    if(seen.has(b))blocked.add(b);
    seen.add(b);
  }
  return tensor=>{
    const v=tensor.data,b=v.buffer;
    if(tensor.location==='cpu'&&tensor.type==='float32'&&Object.getPrototypeOf(v)===Float32Array.prototype&&
       b instanceof ArrayBuffer&&!b.resizable&&v.byteOffset===0&&v.byteLength>0&&v.byteLength===b.byteLength&&!blocked.has(b)){
      blocked.add(b);
      return v;
    }
    return v.slice();
  };
}
