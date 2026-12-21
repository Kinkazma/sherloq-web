// Only the Acorn copy built into this Node binary is evaluated. Client files
// are read as UTF-8 data and passed to parse(). There is no import fallback.
import {compileFunction} from 'node:vm';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync,openSync,closeSync,constants,fstatSync} from 'node:fs';
import {join} from 'node:path';
import {prefix} from '../browser/server.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const builtin=process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'];
if(typeof builtin!=='string')throw Error('Missing built-in parser');
const acorn={};
// Parse in this realm. Sending each node of a large AST through a vm
// context boundary adds no isolation for the trusted built-in parser.
compileFunction(builtin,['module','exports'])({exports:acorn},acorn);
if(typeof acorn.parse!=='function')throw Error('Missing Acorn');
const parser={name:'node-bundled-acorn',version:acorn.version,sha256:hash(builtin),node:process.version};

function literal(node){
  if(node?.type==='Literal'&&typeof node.value==='string')return node.value;
  if(node?.type==='TemplateLiteral'&&node.expressions.length===0)return node.quasis[0].value.cooked;
}

function metaURL(node){
  return node?.type==='MemberExpression'&&!node.computed&&node.property?.name==='url'&&
    node.object?.type==='MetaProperty'&&node.object.meta.name==='import'&&node.object.property.name==='meta';
}

function references(text,tree){
  const found=[],stack=[tree];
  while(stack.length){
    const node=stack.pop();
    let kind,spec;
    switch(node.type){
      case 'ImportDeclaration': kind='import';spec=node.source;break;
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration': if(node.source){kind='export';spec=node.source;}break;
      case 'ImportExpression': kind='dynamic-import';spec=node.source;break;
      case 'NewExpression':
        if(node.callee.type==='Identifier'&&node.callee.name==='URL'&&metaURL(node.arguments[1])){
          kind='url';spec=node.arguments[0];
        }
        break;
    }
    if(kind){
      found.push({offset:node.start,kind,value:literal(spec)});
    }
    for(const k in node){
      const v=node[k];
      if(Array.isArray(v)){for(const child of v)if(child?.type)stack.push(child);}
      else if(v?.type)stack.push(v);
    }
  }
  // Locate the sorted offsets in one forward scan. Re-reading a multi-MiB
  // bundle from byte zero for every URL is quadratic in the reference count.
  if(!found.length)return found;
  const breaks=/\r\n?|[\n\u2028\u2029]/g;
  let next=breaks.exec(text),line=1,start=0;
  for(const entry of found.sort((a,b)=>a.offset-b.offset)){
    while(next&&next.index<entry.offset){
      line++;start=breaks.lastIndex;
      next=breaks.exec(text);
    }
    entry.line=line;
    entry.column=entry.offset-start+1;
  }
  return found;
}

function parse(bytes,classic){
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}
  catch{return {state:'invalid-utf8',references:[]};}
  let first;
  for(const mode of classic?['module','script']:['module']){
    try{
      const tree=acorn.parse(text,{sourceType:mode,ecmaVersion:'latest'});
      return {state:mode,references:references(text,tree)};
    }catch(error){
      if(error.name!=='SyntaxError')return {state:'parser-error',references:[]};
      first??={line:error.loc.line,column:error.loc.column+1};
    }
  }
  return {state:'syntax-error',...first,references:[]};
}

// Use the browser URL algorithm before decoding the request path once,
// just as the loopback server does. No literal, query or host is returned.
const origin='http://127.0.0.1';
function resolve(name,{kind,value,line,column}){
  const base={kind,line,column},skip=reason=>({...base,reason});
  if(value===undefined)return skip('computed');
  if(/[\u0000-\u001f\\]/.test(value))return skip('unsafe');
  if(/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value))return skip('nonlocal');
  if(kind!=='url'&&!/^(?:\.\.?\/|\/)/.test(value))return skip('bare');
  try{
    const u=new URL(value,origin+prefix+name.split('/').map(encodeURIComponent).join('/'));
    if(u.origin!==origin)return skip('nonlocal');
    const path=decodeURIComponent(u.pathname);
    if(!path.startsWith(prefix))return skip('outside-assets');
    if(path.endsWith('/'))return skip('directory');
    return {...base,target:path.slice(prefix.length)};
  }catch{return skip('unsafe');}
}

const {roots,requests}=JSON.parse(readFileSync(0,'utf8'));
const cache=new Map(),modules=Object.create(null);
for(const {name,root,relative,size} of requests){
  const file=join(roots[root],relative);
  let fd;
  try{
    // The coordinator sends only canonical public .js/.mjs names. A moved
    // file or a substituted link invalidates this observation.
    if(realpathSync(file)!==file)throw Error();
    fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
    const info=fstatSync(fd);
    if(!info.isFile()||info.size!==size)throw Error();
    const bytes=readFileSync(fd);
    if(bytes.length!==size)throw Error();
    const sha256=hash(bytes),classic=/\.js$/i.test(name);
    const key=sha256+classic;
    if(!cache.has(key))cache.set(key,parse(bytes,classic));
    const {references:refs,...summary}=cache.get(key);
    modules[name]={...summary,sha256,references:refs.map(ref=>resolve(name,ref))};
  }catch{modules[name]={state:'read-error',references:[]};}
  finally{if(fd!==undefined)closeSync(fd);}
}
process.stdout.write(JSON.stringify({parser,modules}));
