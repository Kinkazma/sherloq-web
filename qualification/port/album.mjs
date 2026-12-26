// Only the isolated recorder creates this manifest. Never use a host filename.
import {createHash} from 'node:crypto';
import {readFile,realpath,lstat} from 'node:fs/promises';
import {dirname,join,basename,isAbsolute} from 'node:path';

const check=ok=>{if(!ok)throw Error('Unbound private input');};
const exact=(obj,keys)=>obj&&Object.keys(obj).sort().join(',')===keys;
const digest=data=>createHash('sha256').update(data).digest('hex');
import {readFileSync} from 'node:fs';
const formats=new Set(JSON.parse(readFileSync(new URL('./image-extensions.json',import.meta.url),'utf8')));
export const imageExtension=ext=>formats.has(ext);

export async function albumRegistry(path,expected){
  check(isAbsolute(path)&&basename(path)==='album.json'&&await realpath(path)===path);
  const info=await lstat(path);
  check(info.isFile()&&info.size<=256*1024);
  const raw=await readFile(path);
  check(digest(raw)===expected);
  const doc=JSON.parse(raw.toString('utf8'));
  check(exact(doc,'samples,schema')&&doc.schema==='sherloq.inputs/1'&&Array.isArray(doc.samples)&&
    doc.samples.length>0&&doc.samples.length<=512);
  const entries=[],seen=new Set();
  let total=0;
  for(const [index,sample] of doc.samples.entries()){
    const id='album-'+String(index+1).padStart(3,'0');
    check(exact(sample,'files,fixture,id,native,sizeMP')&&sample.id===id&&sample.fixture==='photograph'&&
      Array.isArray(sample.files)&&sample.files.length===1&&Array.isArray(sample.native)&&sample.native.length===2);
    const [w,h]=sample.native,part=sample.files[0];
    check([w,h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=65535)&&w*h<=150000000&&sample.sizeMP===w*h/1e6);
    check(exact(part,'path,sha256')&&typeof part.path==='string'&&typeof part.sha256==='string'&&
      /^[a-f0-9]{64}$/.test(part.sha256)&&!seen.has(part.sha256));
    seen.add(part.sha256);
    const ext=part.path.split('.').at(-1);
    check(imageExtension(ext)&&part.path===id+'.'+ext);
    const file=join(dirname(path),part.path),meta=await lstat(file);
    check(meta.isFile()&&meta.nlink===1&&meta.size>0&&await realpath(file)===file);
    total+=meta.size;
    check(total<=200*1024**2);
    entries.push([id,[part.sha256,'.'+ext,w,h,meta.size,'photograph']]);
  }
  // Serve data-only literals reconstructed from validated fields. No file paths or labels.
  return {digest:expected,registry:new Map(entries),source:'export const panelManifest='+JSON.stringify(expected)+
    '; export const panelEntries='+JSON.stringify(entries)+';'};
}
