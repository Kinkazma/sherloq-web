import {createTemporarySession} from '../temporary-storage.js';
import {checkAbort,controlCheckpoint} from '../errors.js';
import {paintDino,dinoThickness} from './display.js';

const bytes=view=>new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
const pageBytes=128*1024,blockBytes=4*1024**2;

// One session, one commit. Keep the originals authoritative until all three
// native planes are durable. A rejected cleanup remains owned for retry.
export async function retireDinoStorage(result){
  const stage=result?.storage;
  if(!stage)return;
  if(stage.bank){await stage.bank.dispose();stage.bank=null;}
  await stage.session.dispose();
  result.storage=null;
}
export async function pageDinoResult(result,budget,signal){
  await retireDinoStorage(result);
  checkAbort(signal);
  const size=result.width*result.height;
  const session=await createTemporarySession({signal,budget,pageBytes,readCache:false,maximumBytes:8*size});
  const stage=result.storage={session};
  try{
    const bank=stage.bank=await session.create(8*size,{signal});
    let offset=0;
    for(const key of ['probability','rgb','mask']){
      const source=bytes(result[key]);
      for(let pos=0;pos<source.length;pos+=blockBytes){
        checkAbort(signal);
        await bank.write(source.subarray(pos,pos+blockBytes),offset+pos);
        if(pos&&pos%(4*blockBytes)===0)await controlCheckpoint(signal);
      }
      offset+=source.length;
    }
    await bank.flush();
    checkAbort(signal);
    result.probability=result.rgb=result.mask=null;
    return offset;
  }catch(error){
    await retireDinoStorage(result);
    throw error;
  }
}
export async function readDinoPlane(r,mask,start,count){
  const data=mask?new Uint8Array(count):new Float32Array(count);
  await r.storage.bank.readInto(bytes(data),mask?7*r.width*r.height+start:4*start);
  return data;
}

// Bound each batch to 256 Ki source pixels, including native neighbours.
// The hot path and the paged path call the same painter for all five views.
export async function paintStoredDino(r,view,g,budget){
  const {x,y,width,height,step}=g,sourceWidth=r.width,sourceHeight=r.height;
  const halo=view==='overlay'?dinoThickness(sourceWidth,sourceHeight):0;
  const color=view==='overlay'||view==='intensity',score=view==='probability'||view==='intensity';
  const columns=Math.min(width,1+Math.floor((8191-2*halo)/step));
  const span=Math.min(sourceWidth,(columns-1)*step+1+2*halo);
  const rows=Math.min(height,1+Math.floor((Math.floor(262144/span)-1-2*halo)/step));
  const capacity=span*Math.min(sourceHeight,(rows-1)*step+1+2*halo);
  const release=budget.reserve(capacity*((color?3:0)+(score?4:1)));
  try{
    const data=new Uint8Array(3*width*height),size=sourceWidth*sourceHeight;
    const input={sourceWidth,sourceHeight,rgb:color?new Uint8Array(3*capacity):undefined,
      probability:score?new Float32Array(capacity):undefined,mask:score?undefined:new Uint8Array(capacity)};
    const {bank}=r.storage;
    for(let i=0;i<width;i+=columns)for(let j=0;j<height;j+=rows){
      const w=Math.min(columns,width-i),h=Math.min(rows,height-j),u=x+i*step,v=y+j*step;
      const left=Math.max(0,u-halo),top=Math.max(0,v-halo);
      const stride=Math.min(sourceWidth,u+(w-1)*step+1+halo)-left;
      const count=Math.min(sourceHeight,v+(h-1)*step+1+halo)-top;
      async function fill(target,base,scale){
        const out=bytes(target),line=stride*scale,first=base+(top*sourceWidth+left)*scale;
        if(stride===sourceWidth)return bank.readInto(out.subarray(0,line*count),first);
        for(let row=0;row<count;row++)
          await bank.readInto(out.subarray(row*line,(row+1)*line),first+row*sourceWidth*scale);
      }
      if(color)await fill(input.rgb,4*size,3);
      if(score)await fill(input.probability,0,4);
      else await fill(input.mask,7*size,1);
      Object.assign(input,{width:stride,top,left});
      paintDino(input,view,{width:w,height:h,x:u,y:v,step},data,3*(j*width+i),width);
    }
    return {width,height,data,format:'rgb8'};
  }finally{release();}
}
