// The only listener is an ephemeral, authenticated loopback origin. The
// assets come from the standard read-only server and its existing allowlist.
import {createServer,request} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {prefix} from '../browser/server.mjs';
import {temporaryPath,photoManifest,panelManifest} from './sources.mjs';
import {pairedManifest} from './paired.mjs';

const guard=Object.freeze({
  'Cache-Control':'no-store','Cross-Origin-Opener-Policy':'same-origin',
  'Cross-Origin-Resource-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; connect-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
});
const maximum=2*1024*1024;
const text=(r,n,s='',mime='text/plain')=>{
  if(!r.destroyed&&!r.headersSent){r.writeHead(n,{...guard,'Content-Type':mime});r.end(s);}
};
const html=name=>'<!doctype html><html lang="fr"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width, initial-scale=1">'+
  '<link rel="icon" href="data:,"><title>SHERLOQ · Pilote local</title>'+
  '<script type="module" src="/lab/port/'+name+'.mjs"></script></head><body></body></html>';

export function localAsset(path){
  return typeof path==='string' && (path.startsWith(prefix)||path.startsWith('/lab/')) &&
      !/[\r\n\\#]/.test(path) && !path.includes('/../');
}

async function body(req){
  if(req.headers['content-type']!=='application/json'||
     !/^\d+$/.test(req.headers['content-length']||'')||Number(req.headers['content-length'])>maximum)
    throw Error('Body refused');
  const chunks=[];
  let n=0;
  for await(const b of req){
    if((n+=b.length)>maximum)throw Error('Body too long');
    chunks.push(b);
  }
  if(n!==Number(req.headers['content-length']))throw Error('Short body');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
}

function forward(input,res,base){
  const local=new URL(base.origin);
  const headers={...base.headers};
  if(input.headers.range)headers.range=input.headers.range;
  const upstream=request({host:'127.0.0.1',port:local.port,path:input.url,method:input.method,headers},up=>{
    if(res.destroyed){up.destroy();return;}
    const reply={...guard};
    for(const k of ['content-type','content-length','content-range','accept-ranges'])
      if(up.headers[k]!=null)reply[k]=up.headers[k];
    res.writeHead(up.statusCode,reply);
    up.on('error',()=>res.destroy());
    up.pipe(res);
  });
  upstream.on('error',()=>{if(res.headersSent)res.destroy();else text(res,502);});
  res.on('close',()=>{if(!res.writableFinished)upstream.destroy();});
  upstream.end();
}

export async function gateway(base,channel,album=null){
  const upstream=new URL(base.origin);
  if(upstream.protocol!=='http:'||upstream.hostname!=='127.0.0.1'||!upstream.port)throw Error('Nonlocal upstream');
  const nonce=()=>randomBytes(24).toString('hex');
  let ticket='/start/'+nonce(),origin;
  const cookie='sherloq_'+nonce()+'='+nonce();
  // Only authenticated start-up requests, before the first assignment.
  // A finished HTTP error response is not proof of what stopped the page.
  const http=[];
  let omitted=0;
  const observe=(url,res)=>{
    const path=url.split('?',1)[0];
    const scope=path==='/port/hello'?'hello':path.startsWith('/lab/')?'lab':
      path.startsWith(prefix)?'asset':null;
    if(!scope)return;
    res.once('finish',()=>{
      const status=res.statusCode;
      if(channel.greeting||status<400||status>599)return;
      if(http.length>=6){omitted++;return;}
      const fact={scope,status};
      // The receiver resolves only names of modules present in the lab.
      // Never pass a request path, query, local filename or header downstream.
      if(/^\/lab\/(browser|science|port)\/[a-z][a-z0-9-]{0,62}\.mjs$/.test(path))
        fact.nameSha256=createHash('sha256').update(path.slice(5)).digest('hex');
      http.push(fact);
    });
  };
  const startup=()=>http.length?{http:http.slice(),...(omitted?{omitted}:{})}:{};
  const modules=new Map();
  for(const name of ['page','frame','sources','registry'])modules.set('/lab/port/'+name+'.mjs',await readFile(new URL('./'+name+'.mjs',import.meta.url)));
  // The page and the file decoder both use the same registry. No annotations are served.
  if(album){
    if(album.digest!==base.inputs)throw Error('Private manifest mismatch');
    modules.set('/lab/port/registry.mjs',album.source);
    modules.set('/lab/port/paired.mjs','export const pairedEntries=[];');
  }else if(base.inputs===pairedManifest){
    modules.set('/lab/port/paired.mjs',await readFile(new URL('./paired.mjs',import.meta.url)));
    modules.set('/lab/port/registry.mjs','export {pairedManifest as panelManifest,pairedEntries as panelEntries} from "./paired.mjs";');
  }else modules.set('/lab/port/paired.mjs','export const pairedEntries=[];');
  const handle=async(req,res)=>{
    const {url,method,headers}=req;
    if('http://'+headers.host!==origin||headers.origin&&headers.origin!==origin||
       headers['sec-fetch-site']==='cross-site')return text(res,403);
    if(ticket&&method==='GET'&&url===ticket){
      ticket=null;
      res.writeHead(303,{...guard,Location:'/lab/','Set-Cookie':cookie+'; HttpOnly; SameSite=Strict; Path=/'});
      res.end();return;
    }
    if(!headers.cookie?.split(/;\s*/).includes(cookie))return text(res,403);
    if(!channel.greeting)observe(url,res);
    if(method==='POST'){
      if(headers.origin!==origin||!['/port/hello','/port/next','/port/event','/port/confirm'].includes(url))
        return text(res,403);
      const message=await body(req);
      const response=url==='/port/hello'?channel.open(message):
        url==='/port/next'?channel.delivery(message):
        url==='/port/confirm'?channel.delivered(message):await channel.event(message);
      if(response.cut){res.destroy();return;}
      if(url==='/port/event' && response.link && channel.inject==='lost-reply' &&
         message.body?.detail?.receipt){
        channel.disrupt('lost-reply');
        res.destroy();return;
      }
      return text(res,200,JSON.stringify(response),'application/json');
    }
    if(!['GET','HEAD'].includes(method))return text(res,405);
    if(url==='/lab/'||url==='/lab/frame/')return text(res,200,html(url==='/lab/'?'page':'frame'),'text/html');
    if(modules.has(url))return text(res,200,modules.get(url),'text/javascript');
    if(!localAsset(url)&&!((album||[photoManifest,panelManifest,pairedManifest].includes(base.inputs))&&temporaryPath(url)))return text(res,404);
    return forward(req,res,base);
  };
  const server=createServer((req,res)=>handle(req,res).catch(()=>text(res,409)));
  server.maxConnections=128;
  server.headersTimeout=8000;
  server.requestTimeout=15000;
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  origin='http://127.0.0.1:'+server.address().port;
  const start=origin+ticket;
  return {origin,start,startup,close:()=>new Promise(done=>{server.close(done);server.closeAllConnections();})};
}
