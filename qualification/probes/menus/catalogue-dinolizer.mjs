import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=file=>readFileSync(new URL(file,import.meta.url));
const pin='69bb083c0a6ac05805b748dfbc19c4f242d4d03ed88b0b6acd98a3a10e496db5';
function check(ok){if(!ok)throw Error('Unregistered edition');}
export function panelCatalogue(){
  const raw=read('catalog-dinolizer.json'),dependency=process.env.SQ_DINOLIZER_EDITION;
  check(process.env.SQ_DINOLIZER==='1'&&digest(raw)===pin);
  const base=JSON.parse(raw);
  check(dependency===undefined||dependency===base.identity.dependency);
  return base;
}
