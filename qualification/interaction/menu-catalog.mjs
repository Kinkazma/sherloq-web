// Selector vocabulary only. The plan compiler authorizes a scenario against the
// inventory of the edition actually under test. Never expand a historical plan.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>readFileSync(new URL(name,import.meta.url));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const base=read('../plans/catalog.json');
const delta=read('../probes/menus/catalog-dinolizer.json');
if(sha(delta)!=='9c293c01ef4c6405981c3fafff6d836c55dbe4c03e4ac469b0eb3785862eef25')
  throw Error('Unverified selector list');
const {tools,addedDeclarations,base:old}=JSON.parse(delta);
if(sha(base)!==old)throw Error('Different selector base');
export const catalog={tools,batch:[...JSON.parse(base).batch,...addedDeclarations]};
