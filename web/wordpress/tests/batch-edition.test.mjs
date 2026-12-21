// Ordonnanceur monté en mémoire, outils simulés. Le dernier contrôle utilise
// aussi le service worker livré. Aucun accès réseau ni fichier exporté.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
import {runInNewContext} from 'node:vm';

const roots=[fileURLToPath(new URL('../sherloq-browser/assets/',import.meta.url))];
const source=readFileSync(join(roots[0],'batch-runner.js'),'utf8');
const pin=JSON.parse(readFileSync(join(roots[0],'dependency-config.json'))).manifest;
const base='https://local.invalid/assets/';
const mounted=key=>roots.map(r=>join(r,key)).find(f=>existsSync(f));
const hook=registerHooks({
  resolve(spec,ctx,next){
    if(spec.startsWith(base)||ctx.parentURL?.startsWith(base)&&spec.startsWith('.')){
      const url=new URL(spec,ctx.parentURL);
      assert.ok(url.href.startsWith(base));
      return {url:url.href,format:'module',shortCircuit:true};
    }
    return next(spec,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(base))return next(url,ctx);
    const key=new URL(url).pathname.slice('/assets/'.length);
    assert.match(key,/\.m?js$/);
    return {format:'module',source:key==='batch-runner.js'?source:readFileSync(mounted(key),'utf8'),shortCircuit:true};
  }
});
const previous=globalThis.fetch,descriptor=Object.getOwnPropertyDescriptor(navigator,'serviceWorker');
const sha=x=>createHash('sha256').update(x).digest('hex');
const other=sha('autre édition'),a='fixture.a',b='fixture.b';
const recipes=[a,b].map(id=>({id,fr:id,operation:id,params:{},signal:{},kind:'summary',backend:'cpu'}));
const sw={controller:null};
Object.defineProperty(navigator,'serviceWorker',{value:sw,configurable:true});
let config,reads=0,sequence=0,onIntegrated;
const web=(manifest=pin,extra={})=>({schema:'sherloq.dependency-config/1',manifest,...extra});
globalThis.fetch=async input=>{
  const url=new URL(input);
  assert.equal(url.origin,'https://local.invalid');
  if(sw.controller?.intercept)return sw.controller.intercept(url);
  if(url.pathname==='/assets/dependency-config.json'){
    reads++;
    if(!config)throw Error('Lecture indisponible');
    return Response.json(config);
  }
  assert.equal(url.pathname,'/assets/integrated-config.json');
  onIntegrated?.();
  return Response.json({engineVersion:'0.35',engineCommit:'commun',runtimeSourceIncrementSha256:sha('constant')});
};
after(()=>{
  hook.deregister();globalThis.fetch=previous;
  if(descriptor)Object.defineProperty(navigator,'serviceWorker',descriptor);
  else delete navigator.serviceWorker;
});

async function open(data=web(),controller=null){
  config=data;sw.controller=controller;
  const before=reads;
  const {createBatchRunner}=await import(base+'batch-runner.js?session='+(++sequence));
  assert.equal(reads,before,'aucune lecture de configuration à l’import du module');
  const {Budget}=await import(base+'unified-engine/src/cache.js');
  const calls=[];
  let stop=false;
  const runner=createBatchRunner({scientificFiltering:false,
    evidenceFactory:()=>({budget:new Budget(1024**2),maximum:async()=>0,dispose(){}}),
    toolFactory:async()=>{
      let source;
      return {get source(){return source;},
        async load({id,blob}){source={id,sha256:sha(await blob.text())};},
        async run(task){
          calls.push(task.operation);
          if(stop&&task.operation===b){runner.cancel();throw Error('Interruption');}
          return {operation:task.operation,data:{},provenance:{originalSha256:source.sha256}};
        },
        async export(){return new Blob([JSON.stringify({number:sequence})],{type:'application/json'});},
        dispose(){},cancel(){}};
    }
  });
  await new Promise(resolve=>setImmediate(resolve));
  return {calls,can:model=>runner.canResume(model,recipes),
    run(model,options={}){stop=options.interrupt;return runner.run(model,recipes,options);}};
}
function fixture(){
  const image={id:'image-'+sha('pixels').slice(0,24),name:'test.png',width:8,height:8,selected:true,hash:sha('pixels'),
    blob:new Blob(['original']),sourceSha256:sha('original'),runs:[],state:'ready',occurrences:[{studyId:'s'}]};
  return {images:[image],studies:[{id:'s',name:image.name,kind:'image',blob:image.blob,errors:[]}],artifacts:new Map()};
}
async function roundtrip(model){
  const {batchArchive}=await import(base+'batch-export.js');
  const {writeBatchZip}=await import(base+'batch-zip.js');
  const {createBatchImporter}=await import(base+'batch-import.js');
  const libraryLoader=async()=>({});
  const archive=await batchArchive(model,{dependencies:{
    libraryLoader,report:async()=>new Blob(['doc']),
    imageExporterFactory:()=>({convert:async blob=>({blob,conversion:{scientificSourceCompatible:true}}),dispose(){}}),
    async zipWriter(rows){
      const buffer=new Uint8Array(65536);
      let offset=0;
      await writeBatchZip(rows,{
        seek(at){offset=at;},close(){},abort(){},
        write(bytes){
          if(bytes.type==='write'){offset=bytes.position;bytes=bytes.data;}
          buffer.set(bytes,offset);offset+=bytes.length;
        }
      },{compress:false});
      return new File([buffer.subarray(0,offset)],'lot.zip');
    }
  }});
  const restored=await createBatchImporter({libraryLoader,artifactStoreFactory:()=>new Map(),
    identify:async blob=>({hash:sha('pixels'),width:8,height:8,thumbnail:blob})});
  await restored.import([archive]);
  assert.deepEqual(restored.errors,[]);
  assert.equal(restored.images.length,1);
  return restored;
}
const files=async model=>Promise.all([...model.artifacts].map(async([name,file])=>
  [name,sha(new Uint8Array(await file.arrayBuffer()))]));
const refuse=async(host,model)=>{
  const before=await files(model),count=host.calls.length;
  await assert.rejects(host.run(model,{resume:true}),{code:'BATCH_RESUME_MISMATCH'});
  assert.equal(host.calls.length,count);assert.deepEqual(await files(model),before);
};
const worker=(pinned,script=pin)=>({scriptURL:base+'dependency-sw.js?manifest='+script,
  postMessage(message,[port]){
    assert.equal(message.type,'dependency-identity');port.postMessage({manifest:pinned});port.close();
  }});

test('import du dialogue sans accès réseau',async()=>{
  const {mountBatchUI}=await import(base+'batch-ui.js');
  assert.equal(typeof mountBatchUI,'function');assert.equal(reads,0);
});

test('interruption, nouvelle page de même édition, reprise de la seule cellule manquante',async()=>{
  const model=fixture(),first=await open();
  const n=reads;
  await first.run(model,{interrupt:true});
  assert.equal(reads-n,1);
  assert.equal(model.cancelled,true);assert.equal(model.engine.dependencyManifest,pin);
  assert.equal(model.resumePlan.engine.dependencyManifest,pin);
  const key=model.images[0].runs[0].files[0],file=model.artifacts.get(key);
  const next=await open();
  assert.equal(next.can(model),true);
  await next.run(model,{resume:true});
  assert.deepEqual(next.calls,[b]);assert.equal(model.artifacts.get(key),file);
  const again=await open();await again.run(model,{reuse:true});
  assert.deepEqual(again.calls,[]);assert.ok(model.images[0].reused);
});

test('aller-retour ZIP en mémoire après interruption puis après reprise',async()=>{
  const model=fixture(),initial=await open();
  await initial.run(model,{interrupt:true});
  const restored=await roundtrip(model);
  assert.equal(restored.engine.dependencyManifest,pin);
  assert.equal(restored.resumePlan.engine.dependencyManifest,pin);
  assert.equal(restored.cancelled,true);
  await refuse(await open(web(other)),restored);
  const same=await open();
  assert.ok(same.can(restored));
  await same.run(restored,{resume:true});
  assert.deepEqual(same.calls,[b]);
  const complete=await roundtrip(restored),next=await open();
  assert.equal(complete.images[0].restored.engine.dependencyManifest,pin);
  await next.run(complete,{reuse:true});assert.deepEqual(next.calls,[]);
});

for(const legacy of [false,true])test(legacy?'ancien lot sans preuve':'autre édition',async()=>{
  const model=fixture(),old=await open(legacy?null:web(other));
  await old.run(model);
  assert.equal(model.engine.dependencyManifest,legacy?undefined:other);
  const active=await open();
  assert.equal(active.can(model),false);
  await refuse(active,model);
  const oldPath=model.images[0].runs[0].files[0],text=await model.artifacts.get(oldPath).text();
  await active.run(model,{reuse:true});
  assert.deepEqual(active.calls,[a,b]);
  const prior=model.images[0].history.at(-1),archived=prior.runs[0].files[0];
  assert.equal(prior.engine.dependencyManifest,legacy?undefined:other);
  assert.equal(await model.artifacts.get(archived).text(),text);
  assert.notEqual(await model.artifacts.get(oldPath).text(),text);
});

test('échec transitoire, nouvelle lecture et interdiction de changer de montage en place',async()=>{
  const model=fixture(),first=await open();
  await first.run(model,{interrupt:true});
  const next=await open(null);
  await refuse(next,model);
  config=web();
  await next.run(model,{resume:true});assert.deepEqual(next.calls,[b]);
  config=web(other);
  await refuse(next,model);
});

test('la version attribuée à la fenêtre prime sur le nom du service worker',async()=>{
  const model=fixture(),initial=await open();await initial.run(model,{interrupt:true});
  const mismatch=await open(web(),worker(other));
  assert.equal(mismatch.can(model),false);
  await refuse(mismatch,model);
  const coexisting=await open(web(),worker(pin,other));
  // La réponse par MessagePort est asynchrone.
  for(let i=0;i<20&&!coexisting.can(model);i++)await new Promise(resolve=>setImmediate(resolve));
  const cached=reads;
  assert.ok(coexisting.can(model));await coexisting.run(model,{resume:true});
  assert.deepEqual(coexisting.calls,[b]);
  assert.equal(reads,cached);
  sw.controller=worker(other);
  assert.equal(coexisting.can(model),false);
  await refuse(coexisting,model);
});

test('configuration hors ligne, configuration invalide et contrôleur inconnu',async()=>{
  const model=fixture(),initial=await open();
  await initial.run(model,{interrupt:true});
  for(const [data,controller] of [[web('incorrect'),null],[web(),{scriptURL:base+'absent.js'}]]){
    const current=await open(data,controller);await refuse(current,model);
  }
  const local=await open(web(pin,{offline:true}),{scriptURL:base+'offline-browser-sw.js?shell='+other});
  await local.run(model,{resume:true});
  assert.deepEqual(local.calls,[b]);
});

test('contrôleur remplacé pendant la lecture du profil, aucun réemploi implicite',async()=>{
  const model=fixture(),host=await open(web(),worker(pin));
  await host.run(model);
  host.calls.length=0;
  onIntegrated=()=>queueMicrotask(()=>{sw.controller=worker(other);});
  try{await host.run(model,{reuse:true});}
  finally{onIntegrated=null;}
  assert.deepEqual(host.calls,[a,b]);
  assert.equal(model.engine.dependencyManifest,undefined);
  assert.equal(host.can(model),false);
});

test('service worker livré, fenêtre courante, ancienne et inconnue',async()=>{
  const bootstrap=JSON.parse(readFileSync(mounted('dependency-config.json'),'utf8'));
  assert.equal(bootstrap.manifest,pin);
  const scriptURL=base+'dependency-sw.js?manifest='+pin+'&release='+bootstrap.workerVersion;
  const listeners={},storage=new Map(),clients=new Map(),messages=[],loads=[],unexpected=[];
  const alternate=JSON.stringify({schema:'sherloq.dependencies/1',slots:[],files:{},chunks:{},remoteBase:null});
  const prior=sha(alternate);
  const self={location:new URL(scriptURL),clients,
    addEventListener(type,listener){(listeners[type]??=[]).push(listener);}};
  // Le worker effectue ses contrôles d'intégrité sur les vrais octets du
  // manifeste. Le deuxième inventaire, vide, représente une ancienne édition.
  const fetch=async request=>{
    const url=new URL(request.url??request);
    const key=url.pathname.slice('/assets/'.length);
    if(url.href.startsWith(base)){
      if(key==='dependency-config.json'||key==='integrated-config.json')
        return new Response(readFileSync(mounted(key)));
      if(key==='dependency-manifest-'+pin+'.json'){loads.push(pin);return new Response(readFileSync(mounted(key)));}
      if(key==='dependency-manifest-'+prior+'.json'){loads.push(prior);return new Response(alternate);}
    }
    unexpected.push(key);throw Error('Ressource hors test');
  };
  const caches={async open(name){
    if(!storage.has(name))storage.set(name,new Map());
    const cache=storage.get(name);
    return {async put(k,v){cache.set(String(k),v);},async match(k){return cache.get(String(k))?.clone();}};
  }};
  runInNewContext(readFileSync(mounted('dependency-sw.js'),'utf8'),{
    self,clients,fetch,caches,MessageChannel,URL,Request,Response,Headers,
    TextDecoder,TextEncoder,AbortController,setTimeout,clearTimeout,crypto
  },{filename:'dependency-sw.js'});
  const windowFor=id=>{
    const client={id,type:'window',url:base+'index.html'};
    clients.set(id,client);
    const controller={scriptURL,
      intercept(url){
        let response;
        const event={clientId:id,request:new Request(url),respondWith:value=>{response=value;}};
        for(const listen of listeners.fetch)listen(event);
        assert.ok(response);
        return response;
      },
      postMessage(data,ports){
        const tasks=[],event={source:client,data,ports:structuredClone(ports,{transfer:ports}),
          waitUntil:task=>tasks.push(task)};
        messages.push([id,data.type]);
        for(const listen of listeners.message)listen(event);
        assert.equal(tasks.length,1);
        Promise.all(tasks).catch(error=>unexpected.push(error.message));
      }
    };
    const ask=data=>new Promise((resolve,reject)=>{
      const {port1,port2}=new MessageChannel();
      const timer=setTimeout(()=>{port1.close();reject(Error('Aucune réponse du worker'));},2000);
      port1.onmessage=event=>{clearTimeout(timer);port1.close();resolve(event.data);};
      controller.postMessage(data,[port2]);
    });
    const bind=async manifest=>assert.deepEqual(
      await ask({type:'dependency-session',session:crypto.randomUUID(),manifest}),{ready:true,manifest});
    return {controller,bind,identity:()=>ask({type:'dependency-identity'})};
  };
  const current=windowFor('courante'),stale=windowFor('ancienne'),unknown=windowFor('inconnue');
  await current.bind(pin);await stale.bind(prior);
  const model=fixture(),first=await open(null,current.controller);
  await first.run(model,{interrupt:true});
  assert.equal(model.engine.dependencyManifest,pin);
  assert.deepEqual(messages.filter(([,type])=>type==='dependency-identity'),[['courante','dependency-identity']]);
  // Le même script sert des inventaires différents selon la fenêtre.
  assert.equal((await stale.identity()).manifest,prior);
  const mismatch=await open(null,stale.controller);
  await refuse(mismatch,model);assert.equal(mismatch.can(model),false);
  // Le message seul renvoie l'édition par défaut pour une fenêtre inconnue.
  // L'accès aux métadonnées via le vrai gestionnaire fetch doit être refusé.
  assert.equal((await unknown.identity()).manifest,pin);
  assert.equal((await unknown.controller.intercept(base+'dependency-config.json')).status,503);
  const absent=await open(null,unknown.controller),before=await files(model);
  await assert.rejects(absent.run(model,{resume:true}),/Configuration du moteur indisponible/);
  assert.equal(absent.can(model),false);assert.deepEqual(absent.calls,[]);
  assert.deepEqual(await files(model),before);
  await unknown.bind(pin);
  await absent.run(model,{resume:true});
  assert.deepEqual(absent.calls,[b]);
  assert.deepEqual(loads,[pin,prior]);assert.deepEqual(unexpected,[]);
});
