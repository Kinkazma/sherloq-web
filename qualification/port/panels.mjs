// One short-lived encoded copy per active sample, no staging directory.
import {open,realpath} from 'node:fs/promises';
import {isAbsolute,resolve,extname} from 'node:path';
import {createHash} from 'node:crypto';
import {panelEntries} from './registry.mjs';
import {pairedEntries} from './paired.mjs';
import {attachment} from './sources.mjs';

function check(ok){if(!ok)throw Error('Registered input unavailable');}

// Only an operator-supplied path is usable. No path is accepted from a job.
export function auxiliary(source){
  check(isAbsolute(source));
  return async row=>{
    const binding=attachment(row),ext=extname(source).toLowerCase();
    check(binding?.extensions.includes(ext));
    let handle;
    try{
      check(await realpath(source)===source);
      handle=await open(source,'r');
      const info=await handle.stat();
      check(info.isFile()&&info.size>0);
      const sha=createHash('sha256');
      const buffer=Buffer.alloc(64*1024);
      for(let offset=0;offset<info.size;){
        const {bytesRead}=await handle.read(buffer,0,Math.min(buffer.length,info.size-offset),offset);
        check(bytesRead>0);
        sha.update(buffer.subarray(0,bytesRead));
        offset+=bytesRead;
      }
      buffer.fill(0);
      check(sha.digest('hex')===binding.sha256&&(await handle.stat()).size===info.size);
      return {...binding,handle,size:info.size,ext};
    }catch{
      await handle?.close();
      throw Error('Registered attachment unavailable');
    }
  };
}
export function batch(folder,{pairs=false}={}) {
  check(folder===null||(!pairs&&isAbsolute(folder)));
  const entries=new Map(pairs?pairedEntries:panelEntries);
  const root=folder===null?null:resolve(folder);
  return async function stage(row,part,encoded) {
    const entry=entries.get(row.sample);
    check(entry&&row.inputHashes?.length===1);
    const [sha,ext,width,height,size]=entry;
    const name=row.sample+ext;
    check(row.inputHashes[0]===sha&&row.native?.[0]===width&&row.native?.[1]===height&&
      part.sha256===sha&&part.path==='artifacts/'+name&&size>0&&size<=1_000_000);
    let bytes,file;
    try{
      if(root===null){
        check(typeof encoded==='string'&&encoded.length===4*Math.ceil(size/3));
        bytes=Buffer.from(encoded,'base64');
        check(bytes.length===size&&createHash('sha256').update(bytes).digest('hex')===sha);
        return bytes;
      }
      check(encoded===undefined);
      const source=resolve(root,name);
      check(await realpath(source)===source);
      file=await open(source,'r');
      const info=await file.stat();
      check(info.isFile()&&info.size===size);
      bytes=Buffer.alloc(size);
      let offset=0;
      while(offset<size){
        const {bytesRead}=await file.read(bytes,offset,size-offset,offset);
        check(bytesRead>0);
        offset+=bytesRead;
      }
      check((await file.stat()).size===size&&createHash('sha256').update(bytes).digest('hex')===sha);
      return bytes;
    }catch{
      bytes?.fill(0);
      throw Error('Registered input unavailable');
    }finally{
      await file?.close();
    }
  };
}
