// Two packaged CC0 fixtures for the attachment controls only. Their provenance
// does not establish a shared camera or make them a PRNU training set.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('../../photos/',import.meta.url)));
const sources=[
  ['chelsea.png',240512,'596aa1e7cb875eb79f437e310381d26b338a81c2da23439704a73c4651e8c4bb'],
  ['coffee.png',466706,'cc02f8ca188b167c775a7101b5d767d1e71792cf762c33d6fa15a4599b5a8de7']
];
export const digests=Object.freeze(sources.map(([, ,digest])=>digest));

async function load([file,bytes,digest]){
  const path=join(root,file),entry=await fs.lstat(path);
  if(!entry.isFile()||entry.size!==bytes)throw Error();
  const handle=await fs.open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const opened=await handle.stat();
    if(!opened.isFile()||opened.dev!==entry.dev||opened.ino!==entry.ino||
       opened.size!==bytes||await fs.realpath(path)!==path)throw Error();
    // One bounded buffer goes directly into Playwright, even on short reads.
    const buffer=Buffer.alloc(bytes);
    for(let offset=0;offset<bytes;){
      const {bytesRead}=await handle.read(buffer,offset,bytes-offset,offset);
      if(!bytesRead)throw Error();
      offset+=bytesRead;
    }
    if((await handle.stat()).size!==bytes||createHash('sha256').update(buffer).digest('hex')!==digest)
      throw Error();
    return buffer;
  }finally{await handle.close();}
}

export async function files(){
  try{
    if(arguments.length||!(await fs.lstat(root)).isDirectory()||await fs.realpath(root)!==root)throw Error();
    const result=[];
    for(const source of sources)result.push({
      name:'fixture-'+(result.length+1)+'.png',mimeType:'image/png',buffer:await load(source)
    });
    return result;
  }catch{
    // A native I/O exception may include a private installation path.
    throw Error('Packaged attachments unavailable');
  }
}
