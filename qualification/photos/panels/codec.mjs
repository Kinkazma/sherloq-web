// Numerical generation only. No temporary images or external sources.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const document=value=>Buffer.from(JSON.stringify(value)+'\n');
const maxBuffer=12_000_000;
function magick(args,input) {
  const cmd=spawnSync('magick',args,{input,maxBuffer,env:{...process.env,
    MAGICK_THREAD_LIMIT:'1',MAGICK_DISK_LIMIT:'0'}});
  if(cmd.status!==0)throw Error('ImageMagick 7 with JPEG, PNG and WebP support required');
  return cmd.stdout;
}
export function version(){
  return magick(['-version']).toString().split('\n')[0].split(' https:')[0];
}
export function decode(encoded,format,width,height){
  const data=magick([format+':-','-colorspace','sRGB','-depth','8','rgb:-'],encoded);
  assert(data.length===width*height*3);
  return {data,width,height};
}
export function encode(image,{format,quality}){
  const {width,height,data}=image;
  const codec=format==='png'?['-define','png:exclude-chunks=date,time','png24:-']:
    ['-quality',String(quality),...(format==='webp'?['-define','webp:method=4']:[]),format+':-'];
  const buf=magick(['-size',width+'x'+height,'-depth','8','rgb:-','-strip',...codec],data);
  if(format==='webp')assert(buf.subarray(12,16).toString()==='VP8 ','Lossy WebP required');
  return buf;
}

export function changed(reference,candidate,width,rect){
  assert(reference.length===candidate.length);
  let inside=0,outside=0;
  for(let i=0;i<reference.length;i+=3){
    if(reference[i]===candidate[i]&&reference[i+1]===candidate[i+1]&&reference[i+2]===candidate[i+2])continue;
    const x=(i/3)%width,y=Math.floor(i/3/width);
    if(rect&&x>=rect[0]&&x<rect[2]&&y>=rect[1]&&y<rect[3])inside++;else outside++;
  }
  return {inside,outside};
}
