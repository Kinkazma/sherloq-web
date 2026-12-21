// Playwright can report requestfailed after delivering response headers.
// A status is scoped to the same Request. Neither signal proves body delivery.
import {prefix} from '../browser/server.mjs';

const types = new Set(('document stylesheet image media font script texttrack xhr fetch '+
  'eventsource websocket manifest other').split(' '));
const kinds = /\.(js|mjs|wasm|json|onnx|ort|css|wgsl|bin|pte|whl|zip|gz|py|data|pack|f32|txt|params)$/i;
const codes=new Set(('ERR_FAILED ERR_BLOCKED_BY_CLIENT ERR_BLOCKED_BY_RESPONSE ERR_INTERNET_DISCONNECTED '+
  'ERR_NETWORK_CHANGED ERR_CONNECTION_CLOSED ERR_CONNECTION_REFUSED ERR_CONNECTION_RESET '+
  'ERR_HTTP_RESPONSE_CODE_FAILURE ERR_INSUFFICIENT_RESOURCES ERR_TIMED_OUT ERR_FILE_NOT_FOUND '+
  'ERR_INVALID_RESPONSE ERR_CONTENT_LENGTH_MISMATCH ERR_INCOMPLETE_CHUNKED_ENCODING NS_ERROR_FAILURE '+
  'NS_ERROR_NET_RESET NS_ERROR_NET_TIMEOUT NS_ERROR_CONNECTION_REFUSED NS_ERROR_DOM_BAD_URI').split(' '));

function resource(raw,origin){
  const u=new URL(raw);
  if(u.origin!==origin||u.protocol!=='http:'||u.username||u.password||
      !u.pathname.startsWith(prefix))return {file:'[resource]',assetKind:'other'};
  const parts=u.pathname.slice(prefix.length).split('/');
  if(parts.some(s=>!s||s.startsWith('.')||s.startsWith('private-')||s==='private'))
    return {file:'[resource]',assetKind:'other'};
  const name=parts.at(-1);
  const ext=kinds.exec(name)?.[1]?.toLowerCase();
  // Only a public module basename from the local asset tree can be an example.
  const file=ext&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.[A-Za-z0-9]+$/.test(name)?name:'[resource]';
  return {file,assetKind:ext??'other'};
}

export function requestEvents(origin,{record,warn}){
  const statuses=new WeakMap(),seen=new WeakSet();
  function transport(raw){
    const u=new URL(raw);
    return u.origin===origin&&(u.pathname.startsWith('/port/')||u.pathname.startsWith('/start/'));
  }
  function response(r){
    const status=r.status();
    if(Number.isInteger(status)&&status>=100&&status<=599)statuses.set(r.request(),status);
    if(status>=400&&!transport(r.url()))record({kind:'response',...resource(r.url(),origin),status});
  }
  function failed(request){
    if(transport(request.url())||seen.has(request))return;
    seen.add(request);
    const cause=String(request.failure()?.errorText),method=request.method(),type=request.resourceType();
    const item={kind:'request',...resource(request.url(),origin),status:statuses.get(request)??null,
      type:types.has(type)?type:'unknown',method:['GET','HEAD','POST','OPTIONS'].includes(method)?method:'other',
      range:'range' in request.headers()};
    const cancelled=cause.match(/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i);
    if(cancelled)warn({...item,cause:'aborted',code:cancelled[0].toUpperCase()});
    else {
      const code=cause.match(/\b(?:ERR_|NS_ERROR_)[A-Z_]{1,70}\b/)?.[0];
      record({...item,cause:codes.has(code)?code:'not-reported'});
    }
  }
  return {response,failed};
}

// The supervisor requires immutable prefixes and at most 64 scalar-only
// entries per stream. Keep examples immediately. At each receipt publish
// only NEW groups. Reserve one overflow count per mode (lab.plan.MODES
// has five) and one for the final message, even after a noisy first mode.
export function compactEvents(samples,omission){
  const items=[],pending=new Map();
  let excess=0;
  function add(event){
    if(items.length<samples){items.push(event);return;}
    const {status,assetKind,method,type,range,cause,code}=event;
    const facts=event.kind==='request'?{source:'request',status,assetKind,method,type,range,cause,code}:
      event.kind==='response'?{source:'response',status,assetKind}:{};
    const key=JSON.stringify(facts),group=pending.get(key);
    if(group){
      group.count++;
      if(group.file!==event.file)delete group.file;
    }else if(items.length+pending.size<58){
      pending.set(key,{kind:omission,count:1,...facts,...(facts.source&&{file:event.file})});
    }else excess++;
  }
  function snapshot(boundary='terminal'){
    if(boundary!=='pulse'){
      items.push(...pending.values());
      pending.clear();
      if(excess&&items.length<(boundary==='terminal'?64:63)){
        items.push({kind:omission,count:excess,detail:'limit'});
        excess=0;
      }
    }
    return items.slice();
  }
  function clear(){items.length=0;pending.clear();excess=0;}
  return {add,snapshot,clear};
}
