// Only the explicitly selected blob can pass, once, on an otherwise empty
// temporary download host. No stream content or names enter a measurement.
import {createHash} from 'node:crypto';
import {lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';

export function createTransfer(origin,directory,{waitMs=6000,budgetMs=null,releaseMs=2000}={}){
  let spent=false,armed=null;
  const head='blob:'+origin+'/';
  function accept(file){
    if(!armed||file.url()!==armed.url)return false;
    const slot=armed;
    armed=null;
    slot.send(file);
    return true;
  }
  async function save(handle,key,progress=async()=>{}){
    const from=performance.now();
    const record={key,received:false,delivered:false};
    let phase='preparation',file,stream;
    const end=budgetMs===null?Infinity:from+budgetMs,stop=end-releaseMs;
    async function bounded(operation,until=stop){
      const left=until-performance.now();
      if(left===Infinity)return operation();
      if(left<=0)throw Error();
      let alarm;
      try{
        return await Promise.race([Promise.resolve().then(operation),
          new Promise((_,reject)=>{alarm=setTimeout(()=>reject(Error()),left);})]);
      }finally{clearTimeout(alarm);}
    }
    async function mark(name,until){
      phase=name;
      await bounded(()=>progress('host-'+phase,{...record}),until);
    }
    try{
      if(spent)throw Error();
      spent=true;
      const url=await bounded(()=>handle.evaluate((s,id)=>s.target(id),key));
      if(typeof url!=='string'||!url.startsWith(head)||
          !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(url.slice(head.length)))throw Error();
      phase='destination';
      if(!(await bounded(()=>lstat(directory))).isDirectory()||
          (await bounded(()=>readdir(directory))).length)throw Error();
      await mark('dispatch');
      const seen=new Promise(resolve=>{armed={url,send:d=>{file=d;resolve();}};});
      record.attempts=await bounded(()=>handle.evaluate((s,id)=>s.dispatch(id),key));
      await mark('download-event');
      await bounded(()=>seen,Math.min(stop,performance.now()+waitMs));
      record.received=true;
      await mark('browser-write');
      if(await bounded(()=>file.failure())!==null)throw Error();
      record.delivered=true;
      phase='directory-read';
      const names=await bounded(()=>readdir(directory));
      record.entries=names.length;
      if(names.length===1){
        const info=await bounded(()=>lstat(join(directory,names[0])));
        if(info.isFile())record.diskBytes=info.size;
      }
      await mark('readback');
      stream=await bounded(()=>file.createReadStream());
      const digest=createHash('sha256');
      let bytes=0;
      await bounded(async()=>{
        for await(const part of stream){
          bytes+=part.byteLength;
          if(bytes>16*1024**2)throw Error();
          digest.update(part);
        }
      });
      record.bytes=bytes;
      record.sha256=digest.digest('hex');
    }catch{record.error=phase;}
    finally{
      stream?.destroy?.();
      armed=null;
      if(file){
        record.received=true;
        const exit=Math.min(end,performance.now()+releaseMs);
        try{await mark('delete',exit);}catch{record.notificationError=true;}
        try{await bounded(()=>file.delete(),exit);record.deleted=true;}
        catch{record.deleted=false;}
      }
      try{record.remaining=(await bounded(()=>readdir(directory),end)).length;}
      catch{record.remaining=null;}
      record.ms=performance.now()-from;
    }
    return record;
  }
  return {accept,save};
}
