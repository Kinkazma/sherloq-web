import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acceptsStudio,studioPassed,testStudio} from './studio.mjs';

const edited='6a9ccf18055dca0879f6f2aa03ce0c6ed21b18b9da1ca3b6e4cc9b17c0e9f840';
const sourceSha256='1'.repeat(64);
const resizeJob={row:{kind:'studio',config:'inspection.histogram',operation:'inspection.histogram',
  fixture:'color-chart',sizeMP:1,params:{scenario:'resize'}},modes:['auto'],timeout:60000};
const pcaJob={...resizeJob,row:{...resizeJob.row,config:'colors.pca',operation:'colors.pca',
  params:{scenario:'pca-3d'}}};
const experimentalJob={...resizeJob,row:{...resizeJob.row,config:'ela.bitrate',operation:'ela.bitrate',
  params:{scenario:'experimental'}}};
const lessonJob={...resizeJob,row:{kind:'studio',config:'ela.classic',operation:'ela.classic',
  fixture:'tutorial-ela',sizeMP:5284*3523/1e6,native:[5284,3523],inputHashes:[edited],
  params:{scenario:'tutorial-ela'}}};
const common={schema:'sherloq.studio/1',driver:'synthetic-dom',trusted:false,closed:true};
const chart={...common,sourceSha256,width:1000,height:1000,sourceStable:true};
const experimental={...chart,scenario:'experimental',operation:'ela.bitrate',draws:1,
  initialOff:true,enabled:true,available:true,finalOff:true,removed:true,restored:true,
  recompression:{before:false,during:true,after:false,enabledChoices:3}};
const resize={...chart,scenario:'resize',minimum:[300,220],grown:[350,270],restored:[350,270],
  availableWidth:1021,maximumWidth:1021,tabsLocked:true,contentStable:true,samples:1000000};
const pca={...chart,scenario:'pca-3d',renderer:'webgl2',faces:6,varianceTerms:3,total:1000000,
  returnedTo2D:true,drawCounts:[125000,125000,125000],canvas:[489,499],rotationDelta:3.27,returnDelta:0};
const lesson={...common,scenario:'tutorial-ela',sourceSha256:edited,width:5284,height:3523,
  originalSha256:'c3b956b65baa95b15b096d153d35b689a04519a6153366bd40b16262254f850d',
  outlinesSha256:'9aeebfae7f6e293d17da8c7dfa9f8f2c27a057d820f4b9d950cfa506618a95d3',
  steps:['1','2','3','4.1','4.2','5.1','5.2','6.1','6.2'],runClicks:1,painted:true,
  settingsMatched:true,comparisons:3,maskToggled:true,completed:true};

function rejectChanges(evidence,changes){
  assert.equal(studioPassed(evidence),true);
  for(const [key,value] of Object.entries(changes)){
    assert.equal(studioPassed({...evidence,passed:true,[key]:value}),false,evidence.scenario+' '+key);
  }
}

test('studio accepts only the four local scenarios and auto',async()=>{
  for(const job of [resizeJob,pcaJob,lessonJob,experimentalJob])assert.equal(acceptsStudio(job),true);
  for(const changes of [{sample:{}},{modes:['auto','cpu']},{modes:['mixed']},{timeout:0},{timeout:NaN}]){
    await assert.rejects(testStudio({...resizeJob,...changes}),RangeError);
  }
  for(const changes of [{kind:'analysis'},{config:'colors.pca'},{operation:'colors.pca'},
    {params:{scenario:'resize',width:50}},{params:{scenario:'toString'}},{params:{scenario:['resize']}},
    {sample:'A'},{series:[1,2]},{seed:0},{runnable:false},{portableControl:true},{sizeMP:10},
    {inputHashes:[edited]},{expectedReferences:[{}]},{fixture:'photo'}]){
    assert.equal(acceptsStudio({...resizeJob,row:{...resizeJob.row,...changes}}),false);
  }
  for(const changes of [{inputHashes:[sourceSha256]},{native:[3523,5284]},{sizeMP:1},{fixture:'jpeg-edit'}]){
    assert.equal(acceptsStudio({...lessonJob,row:{...lessonJob.row,...changes}}),false);
  }
});

test('studio never promotes an incomplete or unbound observation',()=>{
  for(const evidence of [lesson,pca,resize,experimental])rejectChanges(evidence,{
    closed:1,driver:'unknown',schema:'sherloq.studio/2',trusted:true,sourceSha256:[sourceSha256],
    width:0,height:NaN,scenario:'unknown'
  });
});

test('experimental requires a new bitrate draw, menu gating and restoration of the ordinary tool',()=>{
  rejectChanges(experimental,{initialOff:false,enabled:false,available:false,removed:false,restored:false,
    finalOff:false,sourceStable:false,draws:0,operation:'ela.classic',recompression:null});
  for(const diff of [{before:true},{during:false},{after:true},{enabledChoices:1},{enabledChoices:'3'}]){
    assert.equal(studioPassed({...experimental,recompression:{...experimental.recompression,...diff}}),false);
  }
  for(const diff of [{sizeMP:10},{operation:'ela.classic'},{fixture:'jpeg-edit'}]){
    assert.equal(acceptsStudio({...experimentalJob,row:{...experimentalJob.row,...diff}}),false);
  }
});

test('resize verifies both clamps, restoration and histogram stability',()=>{
  rejectChanges(resize,{minimum:[300,218],grown:[300,270],maximumWidth:1023,
    availableWidth:'1021',restored:[350,220],tabsLocked:false,samples:999999,
    contentStable:false,sourceStable:false});
  assert.equal(studioPassed({...resize,maximumWidth:1020.25}),true);
});

test('recorded histogram counts and geometry remain available even if the historical predicate would reject them',async t=>{
  const controls={};
  const overrides={labProgress:async()=>{},getComputedStyle:()=>({visibility:'visible'}),
    requestAnimationFrame:fn=>queueMicrotask(fn),KeyboardEvent:class {
      constructor(_,data){Object.assign(this,data);}
    },document:{getElementById:name=>controls[name]}};
  for(const [key,value] of Object.entries(overrides)){
    const saved=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>{if(saved)Object.defineProperty(globalThis,key,saved);else delete globalThis[key];});
    Object.defineProperty(globalThis,key,{configurable:true,value});
  }
  const operation=resizeJob.row.operation;
  async function simulate(fault){
    let width=500,height=370;
    const state={active:operation,documents:new Map(),layout:'tabs'};
    const desk=controls['workspace-desk']={dataset:{layout:'tabs'},getBoundingClientRect:()=>({right:800})};
    const visible={isConnected:true,closest:()=>null,getBoundingClientRect:()=>({width,height,left:0})};
    for(const layout of ['tabs','cascade'])controls['layout-'+layout]={...visible,click(){
      state.layout=desk.dataset.layout=layout;
    }};
    const handle={...visible,get hidden(){return state.layout==='tabs';},dispatchEvent(e){
      if(this.hidden)return;
      e.defaultPrevented=true;
      if(e.key==='ArrowRight')width=Math.min(800,width+50);
      if(e.key==='ArrowLeft')width=Math.max(300,width-50);
      if(e.key==='ArrowDown')height+=50;
      if(e.key==='ArrowUp')height=Math.max(220,height-50);
    }};
    const panel={...visible,dataset:{samples:'999998',count:'999999',scope:'whole',means:'known'},
      querySelector:id=>id==='canvas'?visible:{rows:[{}],textContent:'fixed'}};
    const record={element:{...visible,querySelector:()=>handle},panel:{shadowRoot:{querySelector:()=>panel,
      getElementById:id=>id==='provenance'?{textContent:JSON.stringify({status:fault==='terminal'?'error':'ok'})}:
        {value:'whole'}}},controller:{input:()=>({hash:sourceSha256,source:{width:1000,height:1000}}),
          snapshot:()=>({hasResult:fault!=='terminal',hasReport:true})}};
    const output=await testStudio({...resizeJob,collect:true},{
      mount:()=>({state,openImage:async()=>state.documents.set(operation,record),
        closeAll:async()=>{if(fault!=='cleanup')state.documents.clear();}}),
      makeInputs:()=>({files:fault==='missing'?[]:[{}],hashes:[sourceSha256],truth:{synthetic:true}})
    });
    const [mode]=output.results;
    assert.equal('passed' in mode.studio,false);
    return mode;
  }
  const mode=await simulate();
  assert.equal(mode.functional,'reported');
  assert.deepEqual(mode.studio.minimum,[300,220]);
  assert.deepEqual(mode.studio.restored,[350,270]);
  assert.equal(mode.studio.samples,999998);
  assert.equal(mode.studio.count,999999);
  assert.equal(studioPassed(mode.studio),false);
  for(const [fault,phase,code] of [['cleanup','cleanup','STUDIO_NOT_CLOSED'],['missing','open','NO_TEST_INPUT'],
    ['terminal','initial-result','REPORT_ERROR']]){
    const failed=await simulate(fault);
    assert.equal(failed.functional,'failed');
    assert.deepEqual(failed.error,{phase,code});
    if(fault==='cleanup')assert.equal(failed.studio.count,999999);
  }
});

test('PCA requires a finite reversible rotation and a nonempty draw at each step',()=>{
  rejectChanges(pca,{renderer:'unknown',faces:5,varianceTerms:2,total:999999,canvas:'ab',
    returnedTo2D:false,drawCounts:[2,0,2],rotationDelta:1,returnDelta:null,sourceStable:false});
  for(const drawCounts of [[1,2],[1,1,1000001],new Array(3),'abc']){
    assert.equal(studioPassed({...pca,drawCounts}),false);
  }
  assert.equal(studioPassed({...pca,returnDelta:1e-5}),false);
  assert.equal(studioPassed({...pca,rotationDelta:Infinity}),false);
  assert.equal(studioPassed({...pca,renderer:'canvas2d',drawCounts:[234,234,234]}),true);
});

test('PCA accepts the other chart sizes only with the native shape and matching total',()=>{
  for(const [sizeMP,width,height] of [[10,4000,2500],[30,6000,5000]]){
    assert.equal(acceptsStudio({...pcaJob,row:{...pcaJob.row,sizeMP}}),true);
    const s={...pca,width,height,total:sizeMP*1e6};
    assert.equal(studioPassed(s),true);
    assert.equal(studioPassed({...s,width:height,height:width}),false);
    assert.equal(studioPassed({...s,total:pca.total}),false);
  }
  assert.equal(acceptsStudio({...pcaJob,row:{...pcaJob.row,sizeMP:5}}),false);
});

test('lesson requires the native media, all steps in order, and completion',()=>{
  rejectChanges(lesson,{sourceSha256,originalSha256:edited,outlinesSha256:edited,
    width:3523,steps:lesson.steps.slice(1),runClicks:2,painted:false,settingsMatched:false,
    comparisons:2,maskToggled:false,completed:false});
  assert.equal(studioPassed({...lesson,steps:[...lesson.steps].reverse()}),false);
});

test('collection records actual lesson controls and continues through display differences',async t=>{
  let step=0;
  const state={documents:new Map(),active:'tutorial.ela'};
  const node={isConnected:true,closest:()=>null,getBoundingClientRect:()=>({width:1,height:1}),click(){}};
  const record={course:true,element:{...node},controller:{
    tutorial:{result:()=>false,geometry:()=>({})},snapshot:()=>({hasReport:false}),
    input:()=>({file:{},hash:edited,source:{width:5284,height:3523}}),
    settings:()=>({current:{quality:94,scale:44,contrast:76,linear:false,equalization:{method:'none'}}})}};
  const button={...node,textContent:'ELA',click(){state.documents.set('tutorial.ela',record);}};
  const controls={
    progress:{get textContent(){return lesson.steps[step]+' / 6';}},status:{hidden:true},
    sample:{...node,currentSrc:'',complete:false,naturalWidth:0,naturalHeight:0},
    overlay:{childElementCount:0,getAttribute:()=>null,querySelector:()=>null},
    next:{...node,getAttribute:()=>null,click(){
      if(++step===lesson.steps.length){state.documents.clear();record.element.isConnected=false;}
    }}
  };
  record.panel={shadowRoot:{getElementById:()=>({addEventListener(){}}),
    querySelector:id=>controls[id.replace('.ela-course-','')]}};
  const overrides={labProgress:async()=>{},getComputedStyle:()=>({visibility:'visible'}),
    document:{getElementById:()=>node,querySelector:id=>id.endsWith('button')?button:node}};
  for(const [key,value] of Object.entries(overrides)){
    const saved=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>{if(saved)Object.defineProperty(globalThis,key,saved);else delete globalThis[key];});
    Object.defineProperty(globalThis,key,{configurable:true,value});
  }
  const doubles={mount:()=>({state,closeAll:async()=>state.documents.clear()}),hashFile:async()=>edited,
    pinAsset:async(_,digest)=>digest};
  const [mode]=(await testStudio({...lessonJob,collect:true,timeout:500},doubles)).results;
  const s=mode.studio;
  assert.equal(mode.functional,'reported');
  assert.deepEqual(s.settings,{quality:94,scale:44,contrast:76,linear:false,equalization:'none'});
  assert.equal(s.hasReport,false);assert.equal(s.runClicks,0);assert.equal(s.painted,false);
  assert.deepEqual(s.steps,lesson.steps);
  assert.equal(s.mask.length,1);assert.equal(s.samples.length,3);assert.equal(s.overlays[2].children,0);
  assert.equal(s.completed,true);assert.equal(s.finalMark,false);
  assert.equal('passed' in s||'settingsMatched' in s||'originalSha256' in s,false);
  step=0;record.element.isConnected=true;
  const [control]=(await testStudio({...lessonJob,timeout:500},doubles)).results;
  assert.deepEqual(control.error,{phase:'lesson-3',code:'LESSON_RESULT'});
});

test('interruption before workspace creation remains a bounded failed observation',async()=>{
  const saved=globalThis.labProgress;
  try {
    globalThis.labProgress=async()=>{throw Error('not-for-diagnostics');};
    const report=await testStudio(resizeJob);
    assert.equal(report.results.length,1);
    const mode=report.results[0];
    assert.equal(mode.functional,'failed');
    assert.equal(mode.studio.passed,false);
    assert.equal(mode.studio.closed,false);
    assert.deepEqual(mode.error,{phase:'starting',code:'STUDIO_ERROR'});
    assert.doesNotMatch(JSON.stringify(report),/not-for-diagnostics/);
  } finally {
    if(saved===undefined)delete globalThis.labProgress;
    else globalThis.labProgress=saved;
  }
});
