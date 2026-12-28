// Called only for SHERLOQ's encoded, derived rasters. Never decode or transcode a plane here.
import {attachItem} from './export-xmp-items.js?v=0.38.0';

const utf8=new TextEncoder();
const code=(bytes,offset)=>String.fromCharCode(...bytes.slice(offset,offset+4));
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const align=n=>n+(n&1);
const bytesAt=async(blob,start,length)=>{
 if(start<0||length<0||start+length>blob.size)throw Error('Incomplete raster container.');
 const bytes=new Uint8Array(await blob.slice(start,start+length).arrayBuffer());
 if(bytes.length!==length)throw Error('Incomplete raster header.');
 return bytes;
};
function xml(value){
 return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,char=>'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'))
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
export function processingPacket(recipe){
 const json=JSON.stringify(recipe);
 const content='<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'+
  '<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:shq="urn:sherloq:processing:1/" xmp:CreatorTool="SHERLOQ Web">'+
  '<dc:description><rdf:Alt><rdf:li xml:lang="x-default">'+xml(recipe.summary)+'</rdf:li></rdf:Alt></dc:description>'+
  '<shq:Processing>'+xml(json)+'</shq:Processing></rdf:Description></rdf:RDF></x:xmpmeta>';
 return utf8.encode('<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>\n'+content+'\n<?xpacket end="w"?>');
}
function crc32(bytes){
 let crc=0xffffffff;
 for(const byte of bytes){
  crc^=byte;
  for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
 }
 return (crc^0xffffffff)>>>0;
}
async function png(blob,packet){
 const head=await bytesAt(blob,0,33);
 if(view(head).getUint32(0)!==0x89504e47||view(head).getUint32(4)!==0x0d0a1a0a||
    view(head).getUint32(8)!==13||code(head,12)!=='IHDR')throw Error('Invalid PNG output.');
 const prefix=utf8.encode('iTXtXML:com.adobe.xmp\0\0\0\0\0');
 const block=new Uint8Array(8+prefix.length+packet.length);
 view(block).setUint32(0,block.length-12);
 block.set(prefix,4);
 block.set(packet,4+prefix.length);
 view(block).setUint32(block.length-4,crc32(block.subarray(4,-4)));
 return [head,block,blob.slice(33)];
}
async function webp(blob,packet){
 const head=await bytesAt(blob,0,Math.min(30,blob.size)),v=view(head);
 if(code(head,0)!=='RIFF'||code(head,8)!=='WEBP'||v.getUint32(4,true)!==blob.size-8)throw Error('Invalid WebP output.');
 const kind=code(head,12),extended=kind==='VP8X';
 const prefix=new Uint8Array(30);
 if(extended){
  if(v.getUint32(16,true)!==10||head[20]&4)throw Error('Unexpected WebP features.');
  prefix.set(head);
 }else{
  prefix.set(utf8.encode('RIFF    WEBPVP8X'));
  view(prefix).setUint32(16,10,true);
  let width,height;
  if(kind==='VP8L'&&head[20]===47){
   const flags=v.getUint32(21,true);
   width=flags&16383;height=(flags>>>14)&16383;
   if(flags&0x10000000)prefix[20]|=16;
  }else if(kind==='VP8 '&&head[23]===157&&head[24]===1&&head[25]===42){
   width=(v.getUint16(26,true)&16383)-1;height=(v.getUint16(28,true)&16383)-1;
   if(width<0||height<0)throw Error('Invalid WebP dimensions.');
  }else throw Error('Unsupported WebP payload.');
  view(prefix).setUint16(24,width,true);view(prefix).setUint16(27,height,true);
 }
 prefix[20]|=4;
 const chunk=Uint8Array.of(88,77,80,32,0,0,0,0);
 view(chunk).setUint32(4,packet.length,true);
 const size=blob.size+(extended?0:18)+align(packet.length);
 if(size>0xffffffff)throw Error('WebP exceeds RIFF capacity.');
 view(prefix).setUint32(4,size,true);
 return [prefix,blob.slice(extended?30:12),chunk,packet,new Uint8Array(packet.length&1)];
}
async function tiff(blob,packet){
 const header=await bytesAt(blob,0,8),little=header[0]===73,h=view(header);
 if((!little&&header[0]!==77)||header[1]!==header[0]||h.getUint16(2,little)!==42)throw Error('Invalid TIFF output.');
 const first=h.getUint32(4,little);
 if(first<8)throw Error('Invalid TIFF directory.');
 const count=view(await bytesAt(blob,first,2)).getUint16(0,little);
 if(count===65535)throw Error('Full TIFF directory.');
 const old=await bytesAt(blob,first+2,count*12+4),directory=new Uint8Array(old.length+14),d=view(directory);
 // The existing strip, tile, ICC and auxiliary offsets remain absolute.
 const offset=align(blob.size);
 if(offset+directory.length+packet.length>0xffffffff)throw Error('TIFF exceeds classic TIFF capacity.');
 let pos=0;
 while(pos<count*12&&view(old).getUint16(pos,little)<700)pos+=12;
 if(pos<count*12&&view(old).getUint16(pos,little)===700)throw Error('Unexpected XMP in raster output.');
 h.setUint32(4,offset,little);
 d.setUint16(0,count+1,little);
 directory.set(old.subarray(0,pos),2);
 d.setUint16(2+pos,700,little);d.setUint16(4+pos,1,little);
 d.setUint32(6+pos,packet.length,little);
 d.setUint32(10+pos,offset+directory.length,little);
 directory.set(old.subarray(pos),pos+14);
 return [header,blob.slice(8),new Uint8Array(blob.size&1),directory,packet];
}

export async function embedProcessing(blob,recipe,signal){
 signal?.throwIfAborted();
 const format=recipe.output.format;
 const encode=({png,webp,tiff,heic:attachItem,avif:attachItem})[format];
 if(typeof encode!=='function')throw Error('Unsupported raster output.');
 const parts=await encode(blob,processingPacket(recipe),signal);
 signal?.throwIfAborted();
 return new Blob(parts,{type:'image/'+format});
}
