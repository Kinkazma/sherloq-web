// Selector vocabulary only. The plan compiler authorizes a scenario against the
// inventory of the edition actually under test. Never expand a historical plan.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>readFileSync(new URL(name,import.meta.url));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const base=read('../plans/catalog.json');
const delta=read('../probes/menus/catalog-dinolizer.json');
if(sha(delta)!=='caf44c578e2fd5528139b2759b411c135d27905ac66747f42df5aeeb4d25ac33')
  throw Error('Unverified selector list');
const {tools,addedDeclarations,base:old}=JSON.parse(delta);
if(sha(base)!==old)throw Error('Different selector base');
export const catalog={tools,batch:[...JSON.parse(base).batch,...addedDeclarations]};
