import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=file=>readFileSync(new URL(file,import.meta.url));
const pin='52241bf60318da9de67459e9ddb019850e0f4cae9e0c554c95300fd93584cce2';
function check(ok){if(!ok)throw Error('Unregistered edition');}
export function panelCatalogue(){
  const raw=read('catalog-dinolizer.json'),dependency=process.env.SQ_DINOLIZER_EDITION;
  check(process.env.SQ_DINOLIZER==='1'&&digest(raw)===pin);
  const base=JSON.parse(raw);
  check(dependency===undefined||dependency===base.identity.dependency);
  return base;
}
