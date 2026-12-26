// Only doubles of the owner, browser and standard input. No server, worker or product launch.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {PassThrough} from 'node:stream';
import {prefix} from '../../browser/server.mjs';
import {runParameter,settings} from './worker.mjs';

const tools=['./cases.json','../controls/cases.json'].flatMap(
  name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8')).cases);
const origin='http://127.0.0.1:39100',schema='sherloq.panel-gesture/1';
const job={type:'witness',attempt:'a'.repeat(32),requested:'auto',interaction:'parameter-'+tools[0].tool};
const reply=(scenario=job.interaction)=>({schema,scenario,status:'finished',step:'finished'});
const code=Buffer.from('local script text'),digest=createHash('sha256').update(code).digest('hex');
function fixture(options={}){
  const page=new EventEmitter(),context=new EventEmitter(),messages=[],closes=[];
  const input=new PassThrough(),lines=createInterface({input,crlfDelay:Infinity});
  const counts={calls:0,mount:0};
  let url,settings,allocated=false,ended=false;
  const request={url:()=>origin+prefix+'tool-workspace.js?private',method:()=>'GET',
    resourceType:()=>'script',headers:()=>({})};
  Object.assign(page,{
    context:()=>context,url:()=>url,isClosed:()=>ended,
    goto:async root=>{url=root;return {ok:()=>!options.badPage};},
    setViewportSize:async size=>{counts.viewport=size;},
    async evaluate(fn,arg){
      if(arg===prefix){if(options.query)url+=options.query;return digest;}
      if(fn.name==='readActivity')return {attached:true,pending:1,retryButtons:1};
      if(fn.name!=='mount')return {assets:{},hardware:{}};
      counts.mount++;
      page.emit('response',{request:()=>request,url:request.url,status:()=>200,body:async()=>{
        if(options.scriptLost)throw Error('private');
        return code;
      }});
      if(options.moved)url=origin+'/elsewhere';
    }
  });
  if(options.dependency)Object.assign(page,{
    mainFrame:()=>page,async addInitScript(){},
    async exposeBinding(name,callback){page.wake=()=>callback({page,frame:page});}
  });
  Object.assign(context,{
    async route(_,handle){context.check=handle;},
    async routeWebSocket(_,handle){context.socket=handle;},
    newPage:async()=>page,pages:()=>[page],
    async close(){
      closes.push('context');
      if(options.refused==='context')throw Error('private');
      if(options.missing!=='page'){ended=true;page.emit('close');}
      if(options.missing!=='context')context.emit('close');
    }
  });
  const browser={contexts:()=>allocated?[context]:[],version:()=>'1.0',async newContext(opts){
    settings=opts;allocated=true;return context;
  }};
  const stop=target=>async()=>{closes.push(target);if(options.refused===target)throw Error('private');};
  const owner={ready:Promise.resolve(browser),close:stop('browser')};
  const server={origin,inputs:null,headers:{'x-qualification':'private'},close:stop('server'),...options.server};
  const emit=async frame=>{
    if(options.drop&&frame.detail?.phase===options.drop)throw Error('private');
    messages.push(frame);
    if(frame.type==='ready'){
      // Synchronous host write before the readiness callback returns.
      if(options.idle)input.end();
      else input.write((options.raw??JSON.stringify(options.command??job))+'\n');
    }
  };
  const measure=async(p,name,progress)=>{
    counts.calls++;
    return options.action?options.action(p,name,progress,input):reply(name);
  };
  const run=()=>runParameter({owner,server,target:options.target??'chromium',gpu:!!options.gpu,lines,emit,measure});
  return {run,messages,counts,closes,options:()=>settings};
}

test('only an isolated local gesture environment, including Firefox home and Chromium acceleration',()=>{
  const tmp=resolve('.work-abc_1'),home=join(tmp,'home');
  const env={TMPDIR:tmp,TEMP:tmp,TMP:tmp,SHERLOQ_PARAMETER:'1',SHERLOQ_OBSERVE_UI:'1',
    SHERLOQ_ASSETS:resolve('local-assets'),HOME:home,CFFIXED_USER_HOME:home};
  for(const name of ['chromium','firefox','webkit'])assert.equal(settings(name,env,'darwin').gpu,false);
  assert.ok(settings('chromium',{...env,SHERLOQ_LAUNCH_GPU:'enabled'}).gpu);
  for(const changed of [{SHERLOQ_OBSERVE_UI:'0'},{SHERLOQ_PARAMETER:'0'},{TMP:'elsewhere'},
    {SHERLOQ_PLAYWRIGHT:'relative'},{SHERLOQ_ASSETS:'relative'},{SHERLOQ_OBSERVE_SERIES:'photos'},
    {SHERLOQ_INPUTS:'other'},{SHERLOQ_MENU_NAMES:'[]'},{SHERLOQ_OBSERVE_DOWNLOAD:'1'}])
    assert.throws(()=>settings('chromium',{...env,...changed}));
  assert.throws(()=>settings('chrome',env));
  assert.throws(()=>settings('firefox',{...env,HOME:tmp},'darwin'));
  assert.throws(()=>settings('webkit',{...env,SHERLOQ_LAUNCH_GPU:'enabled'}));
});

test('each declared tool runs once and binds the attempt, actual script digest and both releases',async()=>{
  assert.equal(new Set(tools.map(s=>s.tool)).size,39);
  for(const [i,{tool}] of tools.entries()){
    const scenario='parameter-'+tool,target=['chromium','firefox','webkit'][i%3];
    const run=fixture({target,gpu:target==='chromium',command:{...job,interaction:scenario}});
    assert.equal(await run.run(),0);
    assert.deepEqual(run.counts,{mount:1,calls:1,viewport:{width:1440,height:900}});
    assert.equal(run.options().acceptDownloads,false);
    assert.equal(run.options().serviceWorkers,'block');
    const [ready,mount,mounted,end]=run.messages;
    assert.equal(ready.target,target);
    assert.equal(ready.inputs,null);
    assert.equal(ready.hardware.gpuLaunch,target==='chromium'?'enabled':undefined);
    assert.equal(ready.assets['tool-workspace.js'],digest);
    assert.deepEqual([mount.detail.phase,mounted.detail.phase],['mount','mounted']);
    assert.ok(run.messages.slice(1).every(frame=>frame.attempt===job.attempt));
    assert.equal(end.type,'observed');
    assert.deepEqual(end.answer,reply(scenario));
    assert.deepEqual(end.guard.workspaceScripts,[{status:200,sha256:digest}]);
    assert.deepEqual(end.guard.parameterContext,{pageClosed:true,closeEvent:true});
    assert.equal(end.guard.closed,true);
    assert.deepEqual(run.closes,['context','browser','server']);
    assert.doesNotMatch(JSON.stringify(run.messages),/private|local script text/);
  }
});

test('extraneous command fields, duplicate keys and unknown tools cannot reach the workspace',async()=>{
  const text=JSON.stringify(job);
  for(const raw of ['{',text.replace('{','{"requested":"mixed",'),text+' '.repeat(512),
    ...[{requested:'cpu'},{attempt:'a'.repeat(31)},{type:'run'},{interaction:'parameter-file.similarity'},
      {interaction:'menu-'+tools[0].tool},{source:'private'},{field:'other'},{session:{}}]
      .map(change=>JSON.stringify({...job,...change}))]){
    const run=fixture({raw});
    await assert.rejects(run.run());
    assert.deepEqual(run.counts,{mount:0,calls:0});
    assert.deepEqual(run.closes,['context','browser','server']);
  }
  const duplicate=fixture({raw:text+'\n'+text});
  assert.equal(await duplicate.run(),0);
  assert.equal(duplicate.counts.calls,0);
  assert.equal(duplicate.messages.at(-1).answer.reason,'unexpected-command');
});

test('preflight refusal and EOF never create a gesture observation',async()=>{
  for(const server of [{inputs:digest},{origin:'https://invalid.invalid'}]){
    const run=fixture({server});
    await assert.rejects(run.run());
    assert.deepEqual(run.closes,['browser','server']);
  }
  const failed=fixture({badPage:true});
  await assert.rejects(failed.run());
  assert.deepEqual(failed.closes,['context','browser','server']);
  const idle=fixture({idle:true});
  assert.equal(await idle.run(),0);
  assert.deepEqual(idle.messages.map(m=>m.type),['ready']);
  const moved=fixture({moved:true});
  assert.equal(await moved.run(),0);
  assert.equal(moved.counts.calls,0);
  assert.equal(moved.messages.at(-1).answer.reason,'workspace-moved');
});

test('only an exact local tool and field can select the optional command family',async()=>{
  const {validatedCases}=await import('../fields/recipes.mjs');
  const doc=JSON.parse(readFileSync(new URL('../fields/cases.json',import.meta.url)));
  const fields=validatedCases(doc);
  assert.equal(fields.size,doc.cases.length);
  for(const sample of [doc.cases.find(c=>c.field.includes('.')),doc.cases.find(c=>c.widget==='equalization'),
    doc.cases.find(c=>c.experimental===true),doc.cases.find(c=>c.setup?.length)]){
    const interaction='parameter-'+sample.tool+'--'+sample.field;
    const run=fixture({command:{...job,interaction}});
    assert.equal(await run.run(),0);
    assert.equal(run.counts.calls,1);
    assert.equal(run.messages.at(-1).answer.scenario,interaction);
    assert.deepEqual(run.closes,['context','browser','server']);
  }
  for(const interaction of ['parameter-file.similarity--url','parameter-original--field',
    'parameter-file.hex--length--extra','parameter-colors.stats--equalization',
    'parameter-tampering.resampling--fourier-window','parameter-noise.prnu--training']){
    const run=fixture({command:{...job,interaction}});
    await assert.rejects(run.run(),/Invalid parameter command/);
    assert.equal(run.counts.calls,0);assert.equal(run.counts.mount,0);
    assert.deepEqual(run.closes,['context','browser','server']);
  }
});

test('setup and main fields are validated under the same whitelist',async()=>{
  const {validatedCases}=await import('../fields/recipes.mjs');
  const stage={field:'mode',widget:'select',before:'a',after:'b'};
  const main={field:'fourier.gamma',widget:'number',before:0.2,after:0.25};
  const row={tool:'tampering.resampling',...main,setup:[stage]};
  const doc={schema:'sherloq.panel-fields/1',cases:[row],omitted:[]};
  assert.equal(validatedCases(doc).size,1);
  for(const extra of [{field:'__proto__'},{field:'path[0]'},{field:'foo--bar'},
    {widget:'files'},{widget:'number',before:false},{after:{}},{after:NaN},
    {action:'override'},{widget:'equalization',field:'equalization',before:'none',after:'unknown'}]){
    for(const invalid of [{...row,...extra},{...row,setup:[{...stage,...extra}]}])
      assert.throws(()=>validatedCases({...doc,cases:[invalid]}),/Invalid panel field/);
  }
  for(const invalid of [{...row,setup:[stage,stage]},{...row,setup:[main]},
    {...row,setup:[{...stage,setup:[main]}]},{...row,experimental:false},{...row,tool:'file.similarity'}])
    assert.throws(()=>validatedCases({...doc,cases:[invalid]}),/Invalid panel field/);
  assert.throws(()=>validatedCases({...doc,cases:[row,row]}),/Invalid panel field/);
});

test('only the single optional session UUID installed by the workspace is allowed',async()=>{
  const query='?sherloqSession=676908c0-79a4-4a63-9b01-f1cb588a60bf';
  for(const entry of [query,'?private=yes','?sherloqSession=x',query+'&foo=1',query+'#x',query+query]){
    const run=fixture({query:entry});
    assert.equal(await run.run(),0);
    assert.equal(run.counts.calls,Number(entry===query));
    if(entry!==query)assert.equal(run.messages.at(-1).answer.reason,'mount-address');
    assert.doesNotMatch(JSON.stringify(run.messages),/private=yes|sherloqSession|676908c0/);
  }
});

test('blocked route, socket and download remain observable, no data leaves the page',async()=>{
  let cancelled=0;
  const run=fixture({scriptLost:true,async action(page,id,progress){
    const context=page.context();
    const cancel=()=>{cancelled++;};
    await context.check({request:()=>({url:()=>'https://invalid.invalid/private',resourceType:()=>'fetch',
      method:()=>'GET',headers:()=>({})}),abort:cancel});
    context.socket({close:cancel});
    page.emit('download',{cancel:async()=>cancel()});
    await progress('control',{checked:false});
    return {...reply(id),status:'excluded',reason:'unavailable'};
  }});
  assert.equal(await run.run(),0);
  assert.equal(cancelled,3);
  const {answer,guard}=run.messages.at(-1);
  assert.equal(answer.status,'excluded');
  assert.equal(guard.blocked,3);
  assert.deepEqual(guard.workspaceScripts,[{status:200,sha256:null}]);
  assert.deepEqual(run.messages.at(-2).detail.observation.pageEvents.map(e=>e.code),['route','websocket','download']);
  assert.doesNotMatch(JSON.stringify(run.messages),/private|invalid\.invalid/);
});

test('page loss interrupts a pending measurement and preserves its last phase',async()=>{
  const run=fixture({async action(page,id,progress){
    await progress('value-before',{n:1});
    page.emit('crash');
    return new Promise(()=>{});
  }});
  assert.equal(await run.run(),0);
  const loss=run.messages.at(-2);
  assert.equal(loss.detail.phase,'page-loss');
  assert.equal(loss.detail.observation.pageEvents[0].phase,'value-before');
  assert.equal(loss.detail.observation.pageEvents[0].kind,'crash');
  assert.deepEqual(run.messages.at(-1).answer,{schema,scenario:job.interaction,status:'failed',
    step:'value-before',reason:'page-loss'});
});

test('a rejected milestone allows release without suppressing page loss or a confirmed dependency wait',async()=>{
  for(const event of ['idle','crash','dependency']){
    const crash=event==='crash',dependency=event==='dependency';
    let entered,retire;
    const waiting=new Promise(resolve=>{entered=resolve;});
    const release=new Promise(resolve=>{retire=resolve;});
    const run=fixture({drop:'immediate',dependency,async action(page,id,progress){
      try{await progress('immediate',{busy:true});}
      catch{return {...reply(id),status:'failed',reason:'progress',release:{
        signal:'idle',seenBusy:true,seenPending:false,unused:'private'}};}
      finally{entered(page);await release;}
    }});
    const running=run.run();
    const page=await waiting;
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(run.closes,[]);
    if(crash)page.emit('crash');
    else if(dependency)page.wake();
    else retire();
    assert.equal(await running,0);
    retire();
    assert.equal(run.counts.calls,1);
    assert.deepEqual(run.closes,['context','browser','server']);
    const {answer,guard}=run.messages.at(-1);
    assert.equal(answer.reason,'milestone');
    assert.equal(answer.step,'immediate');
    assert.equal(guard.trace.events.some(e=>e.kind==='crash'),crash);
    assert.equal(!!guard.runtime?.pending,dependency);
    if(event==='idle')assert.deepEqual(answer.release,{signal:'idle',seenBusy:true,seenPending:false});
    else assert.equal(answer.release,undefined);
    assert.doesNotMatch(JSON.stringify(run.messages),/private/);
  }
});

test('misbound results, arbitrary errors and oversized or nonfinite data are never emitted',async()=>{
  for(const [reason,action] of [
    ['reply-unbound',()=>reply('private')],['reply-unbound',()=>({...reply(),status:'passed'})],
    ['reply-invalid',()=>({...reply(),data:'private'.repeat(40000)})],
    ['reply-invalid',()=>({...reply(),v:NaN})],['driver',()=>{throw Error('private');}],
    ['milestone',(_,id,progress)=>progress('private path')],
    ['milestone',(_,id,progress)=>progress('large',{v:'é'.repeat(2050)})],
    ['milestone',(_,id,progress)=>progress('forged',{pageEvents:[{type:'private'}]})]
  ]){
    const run=fixture({action});
    assert.equal(await run.run(),0);
    const {answer}=run.messages.at(-1);
    assert.equal(answer.status,'failed');
    assert.equal(answer.reason,reason);
    assert.doesNotMatch(JSON.stringify(run.messages),/private/);
  }
});

test('the 180th progress slot is reserved for a loss and cannot be stolen by extra milestones',async()=>{
  for(const crash of [true,false]){
    const run=fixture({async action(page,id,progress){
      for(let n=0;n<177;n++)await progress('busy',{n});
      if(crash)page.emit('crash');else await progress('excess');
      return reply(id);
    }});
    await run.run();
    assert.equal(run.messages.at(-2).detail.index,crash?180:179);
    assert.equal(run.messages.at(-1).answer.reason,crash?'page-loss':'milestone');
  }
});

test('measurements survive a refused or unconfirmed physical closure, exit 75',async()=>{
  for(const options of [{refused:'server'},{refused:'browser'},{refused:'context'},
    {missing:'context'},{missing:'page'}]){
    const run=fixture(options);
    assert.equal(await run.run(),75);
    const {guard,answer}=run.messages.at(-1);
    assert.equal(guard.closed,false);
    assert.deepEqual(answer,reply());
    assert.deepEqual(run.closes,['context','browser','server']);
    assert.doesNotMatch(JSON.stringify(run.messages),/private/);
  }
});
