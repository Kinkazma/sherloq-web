// Selector vocabulary only. The plan compiler authorizes a scenario against the
// inventory of the edition actually under test. Never expand a historical plan.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>readFileSync(new URL(name,import.meta.url));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const base=read('../plans/catalog.json');
const delta=read('../probes/menus/catalog-dinolizer.json');
if(sha(delta)!=='50519103e8108a38a194f3e2d926f6dc97d3913b283ac9a098d2935c8105a95e')
  throw Error('Unverified selector list');
const {tools,addedDeclarations,base:old}=JSON.parse(delta);
if(sha(base)!==old)throw Error('Different selector base');
export const catalog={tools,batch:[...JSON.parse(base).batch,...addedDeclarations]};
