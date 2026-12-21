// In-memory final batch evidence only. No imports, product, media or test registration.
const SPARSE='tampering.copyMove.sparse', DENSE='tampering.copyMove.dense';
const Z='PatchMatch Zernike', S='PatchMatch SIFT';
const recipes={0:['SIFT'],4:['ORB'],5:[Z],6:[S],14:[Z,S]};
const copy=x=>structuredClone(x);
const box=(x,y,n=200)=>[[x,y],[x+n-1,y],[x+n-1,y+n-1],[x,y+n-1]];
const source=()=>box(80,80), target=()=>box(470,470);
const idx=start=>Array.from({length:6},(_,i)=>start+i);
const table=(type,length)=>({type,length});

function example(id=0,periodic=false,owners=recipes[id]) {
  const methods=recipes[id], dense=id>=5;
  const config='clone-'+id, variant=periodic?'repeated':'default';
  const algorithm=methods.join(' + '), operation=dense?DENSE:SPARSE;
  const common={limit:6000,radius:600,minimum:7,threshold:id===4?.12:.3,tolerance:50,
    model:'Similarity',geometricThreshold:3,geometricMinimum:6,compare:false,compact:true};
  const requested={...common,algorithm,reflections:false,autoRadius:true,independent:true,
    iterations:8,texture:2,patch:8};
  const params={...common,regions:[],guides:[],excluded:[],...(dense?
    {profile:algorithm,patch:8,iterations:8,texture:2,flip:false,auto:true}:
    {algorithm,reflections:false,autoRadius:true,independent:false})};
  const row={id:config+'-'+variant+'-1mp',config,variant,kind:'analysis',sizeMP:1,
    fixture:periodic?'repeated-pattern':'copy-move',fixtureSource:'synthetic',
    params:copy(params),operation,catalogOperation:SPARSE};
  const truth={synthetic:true,fixture:row.fixture,width:1000,height:1000,coordinates:'xyxy-exclusive',
    seed:112,...(periodic?{period:[64,64]}:{source:[80,80,280,280],target:[470,470,670,670],
      transform:'translate',annotationStage:'before final encoding'})};
  const inputSha256='7'.repeat(64);
  const fields=methods.map((name,i)=>({
    width:name===Z?1000:976,height:name===Z?1000:976,shift:name===Z?0:12,
    pass:{algorithm:name,method:name===Z?0:1,id:i,patch:8,targetPatch:8,stage:'base',
      descriptorFrame:'normal',requireTransform:false,requireReflection:false,requireDetail:false,
      reflection:false,quarterTurn:false},
    context:{id:'global:0',origin:[0,0],pairSearchRegion:0,compare:false,regions:[]}
  }));
  const stages={features:false,matches:false,groups:false,fits:false};
  if(id===0) stages.normalized=false;
  const metrics=dense?{
    fieldExecutions:fields.map((f,i)=>({pass:i,context:copy(f.context),reusedField:false,
      matching:{backend:'native-cpu'}})),
    completedJobs:fields.length,completedGpuJobs:0,cache:{field:false,refilter:false,result:false}
  }:{cache:{stages:copy(stages),result:false}};
  const entries=owners.map((owner,i)=>({id:'sensitive-'+i,methodKey:owner,count:6,
    source:dense?owner:'SIFT + G2NN + RANSAC + Panels + Text',label:'sensitive',
    provenance:{group:i,search_context:'whole-image'},polygons:[source(),target()]}));
  const models=owners.map((owner,i)=>({
    source_point_indices:idx(i*12),destination_point_indices:idx(i*12+6),
    distinct_centres:[6,6],inliers:6,median_error_px:0,maximum_error_px:0,
    model:'Similarity',matrix:[[1,0,390],[0,1,390],[0,0,1]],
    ...(id===14&&{algorithm:owner})
  }));
  const data={status:'ok',params:copy(params),regions:[],compare:false,models,
    points:table('Float32Array',84*owners.length),pairs:table('Float64Array',24*owners.length),
    candidate_comparisons:'9007199254740993',groups:owners.map(()=>table('Uint32Array',6)),
    ...(dense?{
      dense_fields:fields,group_algorithms:owners.slice(),group_variants:owners.map(()=>'normal'),
      group_frames:owners.map(()=>'normal'),extension_bins:[],mirror_policy:null,
      geometry:{model:'Similarity',minimum:6,tolerance:50,threshold:3},
      dense_count:24,dense_consistent_count:6*owners.length,
      metadata:{method:'dense',profile:algorithm,result_reused:false}
    }:{
      hypotheses:owners.length, metadata:{method:'sparse',extraction:{family:algorithm},
        stageCache:stages,counts:{detections:1,matchings:1,groupings:1,ocr:0}}
    })
  };
  const path='sensitive/example';
  const run={status:'done',toolId:config,operation:SPARSE,effectiveParams:copy(params),
    params:requested,effectiveView:{style:'hulls'},entries,metrics,cloneMaximum:new Set(owners).size,
    positive:entries.length>0,files:['.json','.npz','.png','-reprise.json'].map(ext=>path+ext),
    provenance:{coordinates:'original-pixel-centres',originalSha256:inputSha256,
      operation,params:copy(params)}};
  const doc={schema:'sherloq.batch-evidence/1',operation:SPARSE,params:copy(requested),
    effectiveParams:copy(params),effectiveView:copy(run.effectiveView),metadata:data,
    scientificArrays:path+'.npz',provenance:copy(run.provenance),derivedEntries:copy(entries),
    positive:run.positive};
  const calls=[];
  const artifacts={async get(key) {
    calls.push(key);
    if(key!==path+'.json')throw Error('sensitive');
    return new Blob([JSON.stringify(doc)]);
  }};
  const sync=()=>{doc.derivedEntries=copy(run.entries);doc.positive=run.positive;};
  return {row,run,truth,width:1000,height:1000,artifacts,inputSha256,calls,doc,data,sync};
}

function extendedExample(ids=Array.from({length:11},(_,i)=>i)) {
  const algorithm='Extended: PatchMatch Zernike + PatchMatch SIFT + Mirror';
  const layout=[[Z,8,0],[S,8,12],[S,6,12],[S,8,12],[S,10,15],[S,12,18],
    [Z,8,0],[S,8,12],[S,6,12],[S,10,15],[S,12,18]];
  const ex=example(14,false,ids.map(i=>layout[i][0]));
  const {run,row,doc,data}=ex;
  row.config=run.toolId='clone-19';
  row.id='clone-19-default-1mp';
  run.params.algorithm=doc.params.algorithm=algorithm;
  for (const p of [row.params,run.effectiveParams,run.provenance.params,doc.effectiveParams,
    doc.provenance.params,data.params])Object.assign(p,{profile:algorithm,flip:true});
  Object.assign(data.metadata,{profile:algorithm,fieldStorage:'worker-owned; full fields in NPZ'});
  data.extension_bins=[6,8,10,12];
  data.mirror_policy={normal_preserved:true,base_pair_count:ids.filter(i=>i<6).length*6,
    maximum_overlap:.8,overlap_filter_stage:'display',detail:{enabled:true,minimum_ncc:.8,
      minimum_samples:6,maximum_samples:32,patch_width:9,alignment_radius:1,alignment_step:.5,
      highpass_sigma:1.2}};
  data.pair_algorithms=table('Uint8Array',ids.length*6);
  data.pair_search_regions=table('Int32Array',ids.length*6);
  data.dense_count=ids.length*6;
  data.dense_fields=layout.map(([owner,patch,shift],id)=>{
    const side=1000-2*shift,quarterTurn=id>=2&&id!==6;
    return {width:side,height:side,shift,context:copy(data.dense_fields[0].context),
      pass:{id,algorithm:owner,method:owner===Z?0:1,patch:8,targetPatch:patch,
        stage:id<2?'base':id<6?'extended':'mirror',requireReflection:id>=6,reflection:id>=6,
        requireTransform:[2,3,4,5,8,9,10].includes(id),requireDetail:id>=2,quarterTurn,
        descriptorFrame:quarterTurn?'quarter_turn/bin='+patch:'normal'}};
  });
  run.metrics.fieldExecutions=data.dense_fields.map((f,i)=>({pass:i,context:copy(f.context),
    reusedField:false,descriptors:'native-cpu',coherence:'native-cpu',matching:{backend:'native-cpu'}}));
  run.metrics.completedJobs=11;
  data.group_frames=ids.map(id=>data.dense_fields[id].pass.descriptorFrame);
  data.group_variants=ids.map(id=>id>=6?'reflection':'normal');
  data.models.forEach((m,k)=>{
    const id=ids[k],scale=layout[id][1]/8,dir=id>=6?-1:1;
    if(id>=2)Object.assign(m,{descriptor_frame:data.group_frames[k],
      detail_corroboration:{samples:6,accepted:true,ncc:.9}});
    if(id>=6)m.variant='reflection';
    m.matrix=id===3?[[0,-1,749],[1,0,390],[0,0,1]]:[[dir*scale,0,569.5-dir*scale*179.5],
      [0,scale,569.5-scale*179.5],[0,0,1]];
  });
  return ex;
}

function withReplay(ex, reportedBytes=42195948) {
  const {run,inputSha256}=ex;
  run.signal={minimumCount:1};run.backend='cpu';run.view={low:0,high:100};
  const recipeSignature=JSON.stringify({view:run.view,backend:run.backend,
    signal:run.signal,params:run.params,operation:run.operation});
  const identity={schema:'sherloq.batch-resume-evidence/1',version:1,width:1000,height:1000,
    pixelHash:'a'.repeat(64),sourceSha256:inputSha256,scopeFingerprint:null,recipeSignature};
  run.resumeEvidence={...identity,files:{metadata:run.files[3]}};
  ex.replay={...identity,entries:copy(run.entries)};
  const normal=ex.artifacts.get;
  ex.largeReads=0;
  class Large extends Blob {
    get size(){return reportedBytes;}
    async arrayBuffer(){ex.largeReads++;throw Error('sensitive');}
  }
  ex.artifacts.get=async path=>{
    if(path===run.files[3]){
      ex.calls.push(path);
      return new Blob([JSON.stringify(ex.replay)]);
    }
    if(!reportedBytes)return normal(path);
    ex.calls.push(path);
    if(path!==run.files[0])throw Error('sensitive');
    return new Large();
  };
  return ex;
}

export function chartExample(variant,{reverse=false,ids}={}) {
  const [owner,x,y,n,affine,inverse]={
    shift:[1,360,80,200,[[1,0,280],[0,1,0]],[[1,0,-280],[0,1,0]]],
    'mirror-x':[7,360,80,200,[[-1,0,639],[0,1,0]],[[-1,0,639],[0,1,0]]],
    'rotate-90':[3,360,80,200,[[0,-1,639],[1,0,0]],[[0,1,0],[-1,0,639]]],
    'scale-125':[4,335,55,250,[[1.25,0,235.125],[0,1.25,-44.875]],[[.8,0,-188.1],[0,.8,35.9]]]
  }[variant];
  ids??=[owner];
  const ex=extendedExample(ids);
  Object.assign(ex.row,{id:'clone-19-'+variant+'-1mp',variant});
  Object.assign(ex.truth,{affine:copy(affine),transform:variant==='shift'?'translate':variant,
    target:[x,y,x+n,y+n],sampling:n===200?'exact':'bilinear-clamp-u8'});
  ex.run.entries.forEach((entry,k)=>{
    const dst=box(x,y,n);
    entry.polygons=reverse?[dst,source()]:[source(),dst];
    if(ids[k]===owner)ex.data.models[k].matrix=[...(reverse?inverse:affine),[0,0,1]];
  });
  ex.sync();
  return ex;
}

export {SPARSE,DENSE,Z,S,recipes,copy,box,source,target,table,example,extendedExample,withReplay};
