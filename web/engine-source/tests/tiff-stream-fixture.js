import {migrationWorkspaceBytes} from '../src/migration-workspace.js';
import {createSHA256} from '../vendor/hash-wasm/hashes.js';
export async function checkTiffStream(engine,blob,ref,{storage}={}){
 const assert=(ok,message)=>{if(!ok)throw Error(message);},loaded=await engine.loadBlob({id:'tiff',blob});assert(loaded.provenance.layout==='segmented-strips-tiles'&&loaded.provenance.format==='tiff','TIFF not segmented');if(storage)assert(loaded.metrics.storage===storage,'Unexpected TIFF storage');assert(loaded.sha256===ref.sourceSha256,'Original TIFF SHA');assert(loaded.provenance.orientation===ref.orientation&&loaded.surface.orientation===1,'Native orientation already applied');
 const state=await createSHA256();for(let y=0;y<ref.height;y+=32){const part=await engine.readPixels({surfaceId:loaded.surface.id,revision:loaded.surface.revision,rect:{x:0,y,width:ref.width,height:Math.min(32,ref.height-y)}});state.update(part.pixels.data);}assert(state.digest('hex')===ref.rgbSha256,'Native full TIFF RGB SHA mismatch');
 const digest=await engine.run({id:'hash',imageId:'tiff',operation:'file.digest'});for(const [name,values]of Object.entries(ref.hashes))assert(digest.data.imageHashes[name].every((v,i)=>v===values[i]),ref.file+'/'+name+' mismatch: '+JSON.stringify([...digest.data.imageHashes[name]])+' expected '+JSON.stringify(values));assert(digest.data.hashes['SHA2-256']===ref.sourceSha256,'Digest source bytes');
 const memory=(await engine.capabilities()).memory;
 // An in-memory RGB store owns its migration window until unload.
 const expected=loaded.metrics.storage==='memory'?migrationWorkspaceBytes(ref.width*ref.height*3):0;
 assert(memory.activeReservationBytes===expected,'Unexpected TIFF working reservation');
 await engine.unload('tiff');
 const released=(await engine.capabilities()).memory;
 assert(released.activeReservationBytes===0&&released.retainedBytes===0,'TIFF reservation leak after unload');
 return {dimensions:[ref.width,ref.height],orientation:ref.orientation,bigTiff:ref.bigTiff,storage:loaded.metrics.storage,temporaryBackend:loaded.metrics.temporaryBackend,blocks:loaded.metrics.blocks,blockSize:[loaded.metrics.blockWidth,loaded.metrics.blockHeight],codecHeapMaximumBytes:loaded.metrics.codecHeapMaximumBytes,codecHeapCapacityBytes:loaded.metrics.codecHeapCapacityBytes,encodedReadCalls:loaded.metrics.encodedReadCalls,fullNativeRgbSha:ref.rgbSha256,sixPerceptualHashes:true,peakAccountedBytes:memory.peakAccountedBytes};
}
