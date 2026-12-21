// Loaded only for explicit field scenarios. No command supplies a selector,
// an input value, a URL, a script name or a replacement for the local recipes.
import {readFileSync} from 'node:fs';

const valid=ok=>{if(!ok)throw Error('Invalid panel field recipe');};
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const token=x=>typeof x==='string'&&x.length<=75&&/^[a-zA-Z][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+)*$/.test(x)&&
  !x.includes('--')&&!x.split('.').some(k=>['constructor','prototype','__proto__'].includes(k));
const numeric=x=>Number.isFinite(x)&&Math.abs(x)<=Number.MAX_SAFE_INTEGER;
const scalar=x=>typeof x==='boolean'||numeric(x)||typeof x==='string'&&x.length<=100&&!/[\x00-\x1f]/.test(x);
const fields=['field','widget','before','after'];

function step(row,main=false){
  valid(object(row)&&Object.keys(row).every(k=>fields.includes(k)||main&&['tool','setup','experimental'].includes(k)));
  const {field,widget,before,after}=row;
  valid(token(field)&&before!==after&&((field==='equalization')===(widget==='equalization')));
  if(widget==='checkbox')valid(typeof before==='boolean'&&typeof after==='boolean');
  else if(widget==='select')valid(scalar(before)&&scalar(after));
  else if(widget==='number')valid((before===null||numeric(before))&&numeric(after));
  else valid(widget==='equalization'&&[before,after].every(v=>['none','histogram'].includes(v)));
}

export function validatedCases(doc){
  valid(doc?.schema==='sherloq.panel-fields/1'&&Array.isArray(doc.cases)&&doc.cases.length>0&&
    Array.isArray(doc.omitted)&&Object.keys(doc).length===3);
  const names=new Set(),cases=new Map();
  for(const item of [...doc.cases,...doc.omitted]){
    valid(object(item)&&token(item.tool)&&!['original','file.similarity'].includes(item.tool)&&token(item.field));
    const name='parameter-'+item.tool+'--'+item.field;
    valid(!names.has(name)&&name.length<=120);
    names.add(name);
    if(cases.size>=doc.cases.length){
      valid(typeof item.reason==='string'&&item.reason.length>0&&Object.keys(item).length===3);
      continue;
    }
    valid((!Object.hasOwn(item,'experimental')||item.experimental===true)&&
      (!Object.hasOwn(item,'setup')||Array.isArray(item.setup)&&item.setup.length>0&&item.setup.length<=4));
    step(item,true);
    const setup=item.setup??[];
    for(const prerequisite of setup)step(prerequisite);
    valid(new Set([...setup,item].map(s=>s.field)).size===setup.length+1);
    cases.set(name,item);
  }
  return cases;
}

let loaded;
export function fieldCase(name){
  loaded??=validatedCases(JSON.parse(readFileSync(new URL('./cases.json',import.meta.url),'utf8')));
  return loaded.get(name);
}
