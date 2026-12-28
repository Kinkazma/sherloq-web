import "../../runtime-context.js?v=0.33.3";
import {EngineError,requireValue} from './errors.js';
import {sourceImageFormat} from './media-format.js';
import {captureOwnedSourcePrefixIntegrity} from './source-prefix-integrity.js';

// Only this worker owns the encoded array. Keep it private between prefix
// capture, inspection and development. Decoder heaps receive separate copies.
const loans=new WeakMap();
export function rawInputCopy(token,blob,sha256){
 function current(){
  const source=loans.get(token);
  if(!source||source.blob!==blob||source.capture.manifest.sha256!==sha256||
     source.capture.manifest.byteLength!==blob.size||source.bytes.length!==blob.size)
   throw new EngineError('SOURCE_CHANGED','RAW input does not match the live encoded owner.');
  return source.bytes;
 }
 return {length:current().length,copyTo(target,offset){Uint8Array.prototype.set.call(target,current(),offset);}};
}

export async function decodeOwnedCameraRaw({blob,name,sourceSha256,colorBackend},{decode,request,onProgress,onPreview}){
 if(!(blob instanceof Blob))return null;
 const proto=Object.getPrototypeOf(blob),read=Blob.prototype.arrayBuffer;
 // Untrusted readers must still attest every read independently.
 if((proto!==Blob.prototype&&(typeof File==='undefined'||proto!==File.prototype))||
    Object.hasOwn(blob,'arrayBuffer')||blob.arrayBuffer!==read)return null;
 const buffer=await read.call(blob);
 requireValue(buffer instanceof ArrayBuffer&&buffer.byteLength===blob.size&&!buffer.resizable,'Invalid private RAW source buffer.');
 const bytes=new Uint8Array(buffer);
 const capture=await captureOwnedSourcePrefixIntegrity(bytes,{reserveMemory:()=>()=>{},
  onProgress:fraction=>onProgress({phase:'original-sha256',fraction})});
 const sha256=capture.manifest.sha256,rawInput=Object.freeze({});
 let retained=false;
 try{
  if(sourceSha256!==undefined){
   requireValue(typeof sourceSha256==='string'&&/^[a-f0-9]{64}$/i.test(sourceSha256),'Invalid encoded source identity.');
   if(sha256!==sourceSha256.toLowerCase())throw new EngineError('SOURCE_CHANGED','The RAW bytes differ from the loaded original source.');
  }
  const format=sourceImageFormat(bytes,name)??'raw';
  loans.set(rawInput,{blob,bytes,capture});
  const result=await decode({blob,sourceSha256:sha256,colorBackend},{rawInput,onProgress,onPreview,
   async request(action,value,transfer){
    if(action!=='decode-header')return request(action,value,transfer);
    value.format=value.sourceFormat=format;
    const admission=await request(action,value,transfer);retained=!!admission.retainOriginal;return admission;
   }});
  return {...result,provenance:{...result.provenance,format,sourceFormat:format},sourceIntegrity:capture.manifest,...(retained?{originalBytes:bytes}:{})};
 }finally{loans.delete(rawInput);capture.release();}
}
