import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=file=>readFileSync(new URL(file,import.meta.url));
const pin='caf44c578e2fd5528139b2759b411c135d27905ac66747f42df5aeeb4d25ac33';
function check(ok){if(!ok)throw Error('Unregistered edition');}
export function panelCatalogue(){
  const raw=read('catalog-dinolizer.json'),dependency=process.env.SQ_DINOLIZER_EDITION;
  check(process.env.SQ_DINOLIZER==='1'&&digest(raw)===pin);
  const base=JSON.parse(raw);
  check(dependency===undefined||dependency===base.identity.dependency);
  return base;
}
