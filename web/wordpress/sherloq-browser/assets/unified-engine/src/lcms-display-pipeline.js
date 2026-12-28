import "../../runtime-context.js?v=0.33.3";
import {requireValue,checkAbort,EngineError} from './errors.js';
// Executes the *optimized* LittleCMS2.19 integer stages, not an independently
// reconstructed ICC transform. Its tetrahedral rounding follows cmsintrp.c
// (LittleCMS, MIT; see vendor/color-managed-native/LICENSE).
export function validateLcmsDisplayPipeline(value,{maximumBytes}={}){
 requireValue(value?.library===2190&&value.inputFormat===262170&&value.outputFormat===262169&&value.evaluationMode==='optimized-integer'&&value.inputChannels===3&&value.outputChannels===3&&Array.isArray(value.stages)&&value.stages.length>0&&Number.isSafeInteger(maximumBytes)&&maximumBytes>0,'An admitted LittleCMS RGB16-to-RGB8 pipeline is required.');let bytes=0,cluts=0;
 const stages=value.stages.map(stage=>{requireValue(stage?.data instanceof Uint16Array,'Owned integer LittleCMS stage data required.');bytes+=stage.data.byteLength;requireValue(Number.isSafeInteger(bytes)&&bytes<=maximumBytes,'The LittleCMS stages exceed their admitted model extent.');
  if(stage.kind==='curves16'){requireValue(stage.data.length===3*65536,'A complete uint16 curve domain is required.');return{kind:stage.kind,data:stage.data};}
  requireValue(stage.kind==='tetrahedral16'&&stage.flags===0&&Array.isArray(stage.grid)&&stage.grid.length===3&&stage.grid.every(n=>Number.isInteger(n)&&n>=2&&n<=32768),'This LittleCMS interpolation stage has no qualified integer adapter.');const [a,b,c]=stage.grid,n=a*b*c*3;requireValue(Number.isSafeInteger(n)&&n===stage.data.length,'The LittleCMS CLUT extent differs from its grid.');cluts++;return{kind:stage.kind,data:stage.data,grid:[a,b,c],domain:[a-1,b-1,c-1],opta:[3,3*c,3*b*c]};
 });requireValue(cluts<=1,'Only one optimized LittleCMS CLUT is qualified.');return{library:2190,inputChannels:3,outputChannels:3,stages,byteLength:bytes,outputFormat:'rgb8'};
}
function tetra(stage,input,out){const {domain,opta,data}=stage,axis=[opta[2],opta[1],opta[0]],fraction=[0,0,0],step=[0,0,0];let base=0;for(let c=0;c<3;c++){const product=input[c]*domain[c],fixed=product+Math.floor((product+32767)/65535);base+=(fixed>>16)*axis[c];fraction[c]=fixed&65535;step[c]=input[c]===65535?0:axis[c];}const [rx,ry,rz]=fraction,order=rx>=ry?(ry>=rz?[0,1,2]:rz>=rx?[2,0,1]:[0,2,1]):rx>=rz?[1,0,2]:ry>=rz?[1,2,0]:[2,1,0],a=order[0],b=order[1],c=order[2],v1=base+step[a],v2=v1+step[b],v3=v2+step[c];for(let channel=0;channel<3;channel++){const zero=data[base+channel],one=data[v1+channel],two=data[v2+channel],three=data[v3+channel],rest=(Math.imul(one-zero,fraction[a])+Math.imul(two-one,fraction[b])+Math.imul(three-two,fraction[c])+0x8001)|0;out[channel]=(zero+(((rest+(rest>>16))|0)>>16))&65535;}}
export function evaluateLcmsDisplayPipeline(pipeline,samples,{signal,outputDepth=8}={}){
 checkAbort(signal);requireValue(samples instanceof Uint16Array&&samples.length>0&&samples.length%3===0&&[8,16].includes(outputDepth),'Native RGB16 samples and output precision required.');const result=outputDepth===8?new Uint8Array(samples.length):new Uint16Array(samples.length),v=new Uint16Array(3),temporary=new Uint16Array(3);
 for(let i=0;i<samples.length;i+=3){v[0]=samples[i];v[1]=samples[i+1];v[2]=samples[i+2];for(const stage of pipeline.stages){if(stage.kind==='curves16'){v[0]=stage.data[v[0]];v[1]=stage.data[65536+v[1]];v[2]=stage.data[131072+v[2]];}else if(stage.kind==='tetrahedral16'){tetra(stage,v,temporary);v.set(temporary);}else throw new EngineError('UNSUPPORTED_COLOR_PIPELINE','The exact LittleCMS stage is not qualified.');}for(let c=0;c<3;c++)result[i+c]=outputDepth===16?v[c]:((v[c]*65281+8388608)>>>24)&255;if(i%12288===0)checkAbort(signal);}checkAbort(signal);return result;
}
export function lcmsDisplayPipelineShader(pipeline){let offset=0;const stages=pipeline.stages.map(stage=>{const at=offset;offset+=stage.data.length;if(stage.kind==='curves16')return`v=vec3<u32>(table(${at}u+v.x),table(${at+65536}u+v.y),table(${at+131072}u+v.z));`;return`v=tetra(v,${at}u,vec3<u32>(${stage.domain.map(n=>n+'u').join(',')}),vec3<u32>(${[stage.opta[2],stage.opta[1],stage.opta[0]].map(n=>n+'u').join(',')}));`;});
 return`@group(0) @binding(0) var<storage,read> input:array<u32>;
@group(0) @binding(1) var<storage,read> tables:array<u32>;
@group(0) @binding(2) var<storage,read_write> output:array<u32>;
@group(0) @binding(3) var<uniform> shape:vec4<u32>;
fn table(i:u32)->u32{return(tables[i>>1u]>>((i&1u)*16u))&65535u;}
fn sample(i:u32)->u32{return(input[i>>1u]>>((i&1u)*16u))&65535u;}
fn tetra(v:vec3<u32>,at:u32,domain:vec3<u32>,axis:vec3<u32>)->vec3<u32>{
 let product=v*domain;let fixed=product+(product+vec3<u32>(32767u))/vec3<u32>(65535u);let coordinate=fixed>>vec3<u32>(16u);let f=fixed&vec3<u32>(65535u);let base=at+coordinate.x*axis.x+coordinate.y*axis.y+coordinate.z*axis.z;let step=select(axis,vec3<u32>(0u),v==vec3<u32>(65535u));var order:vec3<u32>;
 if(f.x>=f.y){if(f.y>=f.z){order=vec3<u32>(0u,1u,2u);}else if(f.z>=f.x){order=vec3<u32>(2u,0u,1u);}else{order=vec3<u32>(0u,2u,1u);}}else{if(f.x>=f.z){order=vec3<u32>(1u,0u,2u);}else if(f.y>=f.z){order=vec3<u32>(1u,2u,0u);}else{order=vec3<u32>(2u,1u,0u);}}
 let a=order.x;let b=order.y;let c=order.z;let v1=base+step[a];let v2=v1+step[b];let v3=v2+step[c];var result:vec3<u32>;
 for(var ch=0u;ch<3u;ch++){let z=i32(table(base+ch));let one=i32(table(v1+ch));let two=i32(table(v2+ch));let three=i32(table(v3+ch));let rest=(one-z)*i32(f[a])+(two-one)*i32(f[b])+(three-two)*i32(f[c])+32769;result[ch]=u32(z+((rest+(rest>>16u))>>16u))&65535u;}return result;
}
fn pack16(v:u32)->u32{return((v*65281u+8388608u)>>24u)&255u;}
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id:vec3<u32>){if(id.x>=shape.x){return;}let i=id.x*3u;var v=vec3<u32>(sample(i),sample(i+1u),sample(i+2u));${stages.join('\n')}output[id.x]=pack16(v.x)|(pack16(v.y)<<8u)|(pack16(v.z)<<16u)|4278190080u;}`;
}

/** A described LCMS float pipeline: linear RGB input, its actual matrix, and
 * the standard IEC sRGB output curves. No profile-name qualification or sparse
 * colour calibration is used. The native16 source is never rewritten. */
export function createLcmsLinearRgbModel(pipeline,{maximumBytes,maximumEncodedError=1e-4,sharedLinearInput=false}={}){
 requireValue(pipeline?.library===2190&&pipeline.inputFormat===262170&&pipeline.outputFormat===262169&&pipeline.evaluationMode==='float-stages'&&pipeline.stages?.length===3&&Number.isSafeInteger(maximumBytes)&&maximumBytes>0&&maximumEncodedError>0&&maximumEncodedError<=1e-4,'A bounded LCMS linear RGB-to-sRGB float pipeline is required.');
 const [input,matrix,output]=pipeline.stages,expected=[2.4,1/1.055,.055/1.055,1/12.92,.04045];requireValue(input.kind==='curves16'&&output.kind==='curves16'&&matrix.kind==='matrix'&&input.floatData instanceof Float32Array&&input.floatData.length===196608&&output.floatData instanceof Float32Array&&output.floatData.length===196608&&matrix.coefficients?.length===9&&matrix.offset?.length===3&&[...matrix.coefficients,...matrix.offset].every(Number.isFinite),'The complete LCMS matrix and float curve domains are required.');
 requireValue(input.parametricTypes?.length===3&&input.parametricTypes.every(n=>n===1)&&input.parametricParameters?.length===3&&input.parametricParameters.every(p=>p.length===1&&p[0]===1)&&output.parametricTypes?.length===3&&output.parametricTypes.every(n=>n===-4)&&output.parametricParameters?.length===3&&output.parametricParameters.every(p=>p.length===5&&p.every((v,i)=>Math.abs(v-expected[i])<=1e-14)),'Only linear RGB and the described IEC sRGB output curve are qualified.');
 for(let i=0;i<65536;i++){const v=Math.fround(i/65535);requireValue(input.floatData[i]===v&&input.floatData[65536+i]===v&&input.floatData[131072+i]===v&&output.floatData[i]===output.floatData[65536+i]&&output.floatData[i]===output.floatData[131072+i]&&Number.isFinite(output.floatData[i]),'The complete float curves do not have the declared linear/sRGB domain.');}
 const epsilon=2**-24,gamma12=12*epsilon/(1-12*epsilon),linearBound=Math.max(...Array.from({length:3},(_,row)=>{const c=matrix.coefficients.slice(row*3,row*3+3),offset=matrix.offset[row];return c.reduce((s,v)=>s+Math.abs(v-Math.fround(v)),0)+Math.abs(offset-Math.fround(offset))+gamma12*(c.reduce((s,v)=>s+Math.abs(Math.fround(v)),0)+Math.abs(Math.fround(offset)));})),threshold=expected[3]*expected[4],secondDerivative=Math.abs((1/expected[0])*(1/expected[0]-1)/expected[1]*threshold**(1/expected[0]-2)),jump=Math.abs((threshold**(1/expected[0])-expected[2])/expected[1]-expected[4]),lookupBound=secondDerivative/(8*65535**2)+jump+20*epsilon,encodedErrorBound=linearBound*12.92+lookupBound;
 requireValue(encodedErrorBound<=maximumEncodedError,'This LCMS matrix exceeds the admitted float presentation error bound.');
 // The packed display shader reads a single input table. Sharing is lossless
 // only after checking every channel above. A zero stride also keeps the
 // reference evaluator valid. The general model retains separate tables.
 const inputLength=sharedLinearInput?65536:196608;
 const atBase=32,atGain=atBase+inputLength,atOutput=atGain+6;requireValue((atOutput+65536)*4<=maximumBytes,'The LCMS matrix model exceeds its admitted extent.');const model=new Float32Array(atOutput+65536);model[0]=65535;model[1]=1;model[3]=sharedLinearInput?0:65536;model.set(matrix.coefficients,5);model.set([1,0,0,0,1,0,0,0,1],14);model.set(matrix.offset.map(v=>-v),26);model[29]=atBase;model[30]=atGain;model[31]=atOutput;model.set(input.floatData.subarray(0,inputLength),atBase);model.fill(1,atGain,atOutput);model.set(output.floatData.subarray(0,65536),atOutput);
 return{model,byteLength:model.byteLength,numerics:{sourceSamplesPreserved:true,pipeline:'LCMS linear-RGB/matrix/IEC-sRGB',encodedErrorBound,maximumSdrCodeError:Math.ceil((encodedErrorBound*65535+2)/257),native16Error:0}};
}
export function evaluateLcmsLinearRgbModel(value,samples,{signal,outputDepth=8}={}){
 checkAbort(signal);requireValue(value?.model instanceof Float32Array&&samples instanceof Uint16Array&&samples.length>0&&samples.length%3===0&&[8,16].includes(outputDepth),'A described LCMS model and native RGB16 samples are required.');const m=value.model,result=outputDepth===8?new Uint8Array(samples.length):new Uint16Array(samples.length),at=m[29],stride=m[3],encoded=m[31],f=Math.fround;
 for(let i=0;i<samples.length;i+=3){const r=m[at+samples[i]],g=m[at+stride+samples[i+1]],b=m[at+2*stride+samples[i+2]];for(let c=0;c<3;c++){const k=5+c*3,v=f(f(f(f(m[k]*r)+f(m[k+1]*g))+f(m[k+2]*b))-m[26+c]),x=f(Math.max(0,Math.min(1,v))*65535),j=Math.floor(x),y=f(m[encoded+j]+f(f(m[encoded+Math.min(j+1,65535)]-m[encoded+j])*f(x-j))),word=Math.max(0,Math.min(65535,Math.floor(f(y*65535)+.5)));result[i+c]=outputDepth===16?word:((word*65281+8388608)>>>24)&255;}if(i%12288===0)checkAbort(signal);}checkAbort(signal);return result;
}
