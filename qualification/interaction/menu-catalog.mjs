// Selector vocabulary only. The plan compiler authorizes a scenario against the
// inventory of the edition actually under test. Never expand a historical plan.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>readFileSync(new URL(name,import.meta.url));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const base=read('../plans/catalog.json');
const delta=read('../probes/menus/catalog-dinolizer.json');
if(sha(delta)!=='638fddaada7d0209d5a6abebf02b850b361e2550e9a3cedced54a048e4e6c351')
  throw Error('Unverified selector list');
const {tools,addedDeclarations,base:old}=JSON.parse(delta);
if(sha(base)!==old)throw Error('Different selector base');
export const catalog={tools,batch:[...JSON.parse(base).batch,...addedDeclarations]};
