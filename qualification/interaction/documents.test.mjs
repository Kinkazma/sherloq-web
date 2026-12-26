import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,readFile,writeFile,symlink,link,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {binding} from './document-verify.mjs';
import {batchLifecycle,documentScenario,pathsFor,runBatch,verifyDocuments} from './documents.mjs';
import {allowed} from '../probes/observed/worker.mjs';

const single='private-document-001',batch='private-batch';
const file={key:'document-001',ext:'png',size:4,sha256:'a'.repeat(64)};
const base={schema:'sherloq.original-files/1',count:1,intact:true,status:'finished',elapsedMs:2800};

test('Only a regular read-only file in the correct slot can reach the picker',async t=>{
  const dir=await realpath(await mkdtemp(join(tmpdir(),'files-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,file.key+'.png');
  await writeFile(path,'file',{mode:0o400});
  for(const s of [single,batch])assert.deepEqual(await pathsFor(s,[file],dir),[path]);
  for(const s of ['000','513','001/..'])assert.equal(documentScenario('private-document-'+s),false);
  for(const patch of [{size:5},{key:'document-002'},{key:'../document-001'},{sha256:''},
                       ...['../png','html','svg','pdf','PNG'].map(ext=>({ext}))]){
    await assert.rejects(pathsFor(single,[{...file,...patch}],dir));
  }
  for(const ext of ['zip','svg','html','png/..','DNG']){
    if(!ext.includes('/'))await writeFile(join(dir,file.key+'.'+ext),'file',{mode:0o400});
    await assert.rejects(pathsFor(batch,[{...file,ext}],dir),/Bad input descriptor/);
  }
  await symlink(path,join(dir,file.key+'.jpg'));
  await assert.rejects(pathsFor(single,[{...file,ext:'jpg'}],dir));
  for(const mode of [0o600,0o444,0o500]){
    await chmod(path,mode);
    await assert.rejects(pathsFor(single,[file],dir));
  }
  await chmod(path,0o400);
  await link(path,join(dir,'copy'));
  await assert.rejects(pathsFor(single,[file],dir));
});

test('Batch admits the complete original-file registry and PDF in one ordered selection',async t=>{
  const dir=await realpath(await mkdtemp(join(tmpdir(),'batch-files-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const extensions=JSON.parse(await readFile(new URL('../port/image-extensions.json',import.meta.url)));
  assert.ok(extensions.includes('dng')&&extensions.includes('jpe')&&!extensions.includes('pdf'));
  const files=[...extensions,'pdf'].map((ext,i)=>({...file,ext,
    key:'document-'+String(i+1).padStart(3,'0'),sha256:i.toString(16).padStart(64,'0')}));
  const paths=files.map(({key,ext})=>join(dir,key+'.'+ext));
  for(const path of paths)await writeFile(path,'file',{mode:0o400});
  assert.deepEqual(await pathsFor(batch,files,dir),paths);
  await assert.rejects(pathsFor(batch,[...files].reverse(),dir),/Bad input descriptor/);
  await assert.rejects(pathsFor(batch,[files[0],{...files[1],sha256:files[0].sha256}],dir),/Bad input descriptor/);
});

test('An opening must match the order, confirmed source and visible dimensions',()=>{
  const valid={...base,scenario:single,step:'original',binding:binding([file]),
    original:{width:8,height:2,sameSource:true,visible:true},sourceSha256:file.sha256};
  assert.ok(verifyDocuments(single,valid,[file]));
  for(const other of [undefined,[],[{...file,size:8}],[{...file,sha256:'f'.repeat(64)}]])
    assert.equal(verifyDocuments(single,valid,other),false);
  for(const patch of [{sourceSha256:''},{intact:false},{reason:'opening-error'},{count:2},
                      ...[{width:0},{visible:false},{sameSource:false},{fault:true}].map(o=>({original:{...valid.original,...o}}))])
    assert.equal(verifyDocuments(single,{...valid,...patch},[file]),false);
});

const files=['pdf','pdf','png'].map((ext,i)=>({ext,key:'document-00'+(i+1),size:i+1,sha256:String(i).repeat(64)}));
function receipt(){
  const records=['ready','excluded','text-review'].map((state,i)=>({
    width:8,height:6,scope:'d'.repeat(64),pixels:String(i+5).repeat(64),state,selected:i===0,
    encoding:['pdf-decoded-png','embedded-jpeg','original'][i],
    places:[[[1,1,1],[1,2,2]],[[1,1,1]],[[3,0,1]]][i]}));
  const imported={items:[[1,2,2],[2,1,0],[3,0,1]],images:3,busy:false,errors:0,records,
    selected:1,excluded:1,review:1,decodedPdf:1,embeddedJpeg:1};
  const results={studies:3,completed:2,outputs:2,errors:0,sift:1,orb:1,flagged:0};
  const runs=['clone-0','clone-4'].map(tool=>({tool,image:1,status:'done',ms:200,actual:'cpu',
    source:'metrics+provenance',signals:{backend:'cpu',provenance:{backend:'cpu'}},fallback:false,flagged:false}));
  return {...base,binding:binding(files),count:3,scenario:batch,closed:true,selected:1,pdf:[1,2],
    imported,results,runs,step:'close',unchanged:true,views:[{image:1,width:8,height:6,visibleMs:1000,decodeMs:15}],
    backends:runs.map(({tool})=>({id:tool,requested:'auto'}))};
}

test('A text-only PDF does not suppress valid acquisitions in other documents',()=>{
  assert.equal(verifyDocuments(batch,receipt(),files),true);
  for(const expected of [undefined,files.slice(0,1),[...files].reverse(),files.map(f=>({...f,ext:'png'}))])
    assert.equal(verifyDocuments(batch,receipt(),expected),false);
});

test('A mixed receipt binds every original suffix and rejects non-image entries',async()=>{
  const extensions=JSON.parse(await readFile(new URL('../port/image-extensions.json',import.meta.url)));
  for(const ext of [...extensions,'html','zip','svg']){
    const changed=[files[0],files[1],{...files[2],ext}];
    const result={...receipt(),binding:binding(changed)};
    assert.equal(verifyDocuments(batch,result,changed),extensions.includes(ext),ext);
    if(ext!=='png')assert.equal(verifyDocuments(batch,result,files),false);
  }
});

test('A refused middle document preserves both neighbours and never produces a clean batch',async()=>{
  for(const missing of [false,true]){
    const docs=files.map((f,i)=>({...f,ext:['jpg',missing?'pdf':'dng','png'][i]}));
    const imported={images:2,errors:1,refused:[{document:2,errors:1,missing}],
      records:[1,3].map(id=>({selected:true,state:'ready',places:[[id,0,1]]}))};
    const runs=[1,2].flatMap(image=>['clone-0','clone-4'].map(tool=>({tool,image,status:'done'})));
    let enabled=0,starts=0;
    const selector=s=>({
      locator:selector,first(){return this;},
      async click({trial}={}){
        if(!trial&&s.startsWith('input'))enabled++;
        if(!trial&&s.includes('word="start"'))starts++;
      },
      count:()=>s.includes(':checked')?enabled:s.startsWith('select')?1:0,
      inputValue:()=>'auto',selectOption(){},
      evaluate:()=>s.startsWith('select')?true:s.includes('batch-result-inspection')?
        {width:8,height:6,visibleMs:1000,decodeMs:4}:{
        importErrors:1,errors:0,busy:false,documents:3-Number(missing),images:2,selected:2,
        outputs:starts*4,completed:starts*4,studies:starts*2
      },
      evaluateAll:()=>[1,2],nth:i=>({locator:()=>({count:()=>1,click:()=>{if(i===0)throw Error('preview');}})})
    });
    const page={locator:selector,
      waitForEvent:()=>({isMultiple:()=>true,setFiles(){},element:()=>({evaluateHandle:()=>({
        evaluate:()=>true,dispose(){}
      })})}),
      evaluate:(_f,arg)=>arg===docs?imported:runs};
    const report={};
    await runBatch(page,docs,[],report,async(step,read)=>step==='view'?{ready:true}:read(),async()=>{});
    assert.equal(starts,1);
    assert.equal(report.reason,'import-error');
    assert.equal(report.selected,2);
    assert.equal(report.runs.length,4);
    assert.deepEqual(report.views,[{image:1,error:'inspection-error'},
      {image:2,width:8,height:6,visibleMs:1000,decodeMs:4}]);
    assert.equal(report.imported.refused[0].document,2);
  }
});

test('A direct backend takes priority unless it is unknown, keeping attribution distinct',()=>{
  const r=receipt(),run=r.runs[0];
  run.signals.usefulWork={actualBackend:'unknown'};
  assert.ok(verifyDocuments(batch,r,files));
  run.signals.provenance.backend='webgpu';
  assert.equal(verifyDocuments(batch,r,files),false);
  run.actual='unknown';
  run.source='usefulWork.actualBackend';
  assert.ok(verifyDocuments(batch,r,files));
  run.signals.usefulWork.actualBackend='wasm-simd';
  run.actual='cpu';
  assert.ok(verifyDocuments(batch,r,files));
  run.source='metrics+provenance';
  assert.equal(verifyDocuments(batch,r,files),false);
  delete run.source;
  assert.ok(verifyDocuments(batch,r,files)); // historical receipt
});

test('Fallback evidence is bounded, vocabulary-only, and optional in historical receipts',()=>{
  const r=receipt(),run=r.runs[0];
  run.fallback=true;
  assert.ok(verifyDocuments(batch,r,files));
  const detail={owner:'metrics',field:'backendFallback',from:'webgpu',to:'cpu',reason:'MEMORY_LIMIT'};
  run.fallbacks=[detail,{owner:'runner',field:'cpu-retry',to:'cpu'}];
  assert.ok(verifyDocuments(batch,r,files));
  for(const list of [[],[detail,detail],[{...detail,path:'private'}],[{...detail,reason:'private'}],
                     [{...detail,owner:'runner'}],[{...detail,policy:'private'}]]){
    run.fallbacks=list;
    assert.equal(verifyDocuments(batch,r,files),false);
  }
  run.fallbacks=[detail];
  run.fallback=false;
  assert.equal(verifyDocuments(batch,r,files),false);
});

test('A failed display and the UI close outcome survive independently',async()=>{
  for(const state of ['ok','refused','unknown']){
    const report={step:'view'};
    let clicks=0;
    const button={first:()=>button,click:async()=>{clicks++;if(state==='unknown')throw Error('close');}};
    const dialog={locator:()=>button,isVisible:async()=>state==='refused'};
    const page={locator:s=>s==='#batch-dialog'?dialog:{count:async()=>0}};
    await batchLifecycle(page,report,async()=>{throw Error('display');});
    assert.equal(clicks,1);
    assert.equal(report.reason,'interaction');
    assert.equal(report.step,'view');
    assert.equal(report.closed,state==='unknown'?undefined:state==='ok');
    assert.equal(!!report.closeUnconfirmed,state==='unknown');
  }
});

test('Reject incompatible claims about order, provenance, scope, coverage or rendering',()=>{
  for(const mutate of [
    r=>r.count=1,r=>r.pdf=[],r=>r.pdf=[1,1],r=>r.closed=false,r=>r.selected=0,
    r=>r.backends=[],r=>r.reason='batch-errors',r=>r.unchanged=false,r=>r.binding='d'.repeat(64),
    r=>r.imported.busy=true,r=>r.imported.errors=1,r=>r.imported.excluded=3,
    r=>r.imported.refused=[{document:2,errors:1,missing:false}],
    r=>r.imported.items[0][2]=200,r=>r.imported.items[1][1]=0,r=>r.imported.items.pop(),
    r=>r.imported.records[0].places[0][1]=3,r=>r.imported.records[2].places[0][1]=2,
    r=>r.imported.records[0].state='text-review',r=>r.imported.records[0].places.push([1,1,1]),
    r=>r.imported.records[2].selected=true,r=>r.imported.records[0].encoding='original',
    r=>r.imported.decodedPdf++,r=>r.imported.records[1].pixels=r.imported.records[0].pixels,
    r=>r.results.completed--,r=>r.results.studies--,r=>r.results.errors++,
    r=>r.results.sift=2,r=>r.runs[1].tool='clone-0',r=>r.runs[0].image=3,r=>r.runs[0].status='failed',
    r=>r.runs[0].actual='webgpu',r=>r.runs[1].flagged=true,r=>r.views=[],r=>r.views[0].image=2,
    r=>r.views[0].visibleMs=999,r=>r.views[0].height=5,r=>r.elapsedMs=10]){
    const r=receipt();
    mutate(r);
    assert.equal(verifyDocuments(batch,r,files),false,String(mutate));
  }
});

test('Only same-origin image previews are admitted for these file operations',()=>{
  const origin='http://127.0.0.1:8123';
  const req=(url,type='image',verb='GET')=>({url:()=>url,resourceType:()=>type,method:()=>verb});
  const blob='blob:'+origin+'/a0b1c2d3-0123-4567-89ab-0123456789ab';
  for(const s of [single,batch]){
    assert.equal(allowed(req(blob),origin,s),true);
    for(const bad of [req(blob,'script'),req(blob,'image','POST'),req(blob+'?x'),
                     req(blob.replace('8123','8124')),req('https://example.org/'),req('file:///tmp/x')])
      assert.equal(allowed(bad,origin,s),false);
  }
  assert.equal(allowed(req(blob),origin,'menu-original'),false);
});
