// Local phase coordinates derived from UI traces. Scores, file contents and
// source names never enter the timing model.
const table={
 'ai.clones.d2prl':{'strict-fragment-preparation':[0,.009],'strict-fragment-descriptors':[.009,.16],
  'strict-fragment-patchmatch':[.16,.239],'strict-fragment-patchmatch-report':[.239,.24],
  'strict-fragment-union':[.24,.275],'strict-fragment-unet':[.275,.915],'strict-roles':[.915,.993],
  'strict-native-job-complete':[.993,.997],'strict-fragment-projection':[.997,1]},
 'ela.energy':{'panel-palette':[0,.08],'panel-components':[.08,.22],'panel-colors':[.08,.22],
  'energy-valid':[.455,.51],'energy-quantile-prefix':[.51,.54],'energy-quantile-suffix':[.54,.56],
  'energy-panel-mean':[.56,.63],'energy-panel-variance':[.56,.65],'energy-panel-scores':[.65,.67],
  'energy-score-gpu-submitted':[.67,.88],'energy-segmentation':[.88,.97]},
 'ela.auto':{'auto-calibration-jpeg-encode':[0,.40],'auto-calibration-jpeg-render':[.40,.89],'auto-calibration-complete':[.89,.94]},
 'file.export':{'export-download':[.67,1]}, 
 'comparison.image':{'original-sha256':[0,.04],'source-preview':[.04,.42],decode:[.42,.49],'comparison-reference':[.49,.97]},
 'noise.prnu':{fingerprints:[0,.40],'prnu-hdf5-write':[.40,.79],'prnu-hdf5-hash':[.79,.84],'prnu-matching':[.94,1]},
 'composite':{'statistics-load':[0,.52],'composite-gray':[.52,.55],quality:[.55,.65],'model-load':[.65,.73],
  inference:[.73,.76],noiseprint:[.76,.81],'composite-features':[.81,.83],'composite-covariance':[.83,.85],
  'composite-global-em':[.85,.88],fit:[.88,.995]},
 'inspection.sherloq7c':{'rgb16-proxy-resampling':[.02,.08],'native-implicit-prepare':[.08,.12],
  'native-gpu-initialize':[.12,.21],'native-implicit-target':[.21,.92],'native-pixel-projection':[.92,1]},
 'colors.plots':{'plots-pyrdown':[0,.3],'plots-values':[.3,.51]},
 'ela.bitrate':{'elabitrate-global-histogram':[0,.39],'elabitrate-lookup':[.39,.68]},
 'jpeg.quality':{'model-load':[0,.06],'jpeg-scanlines':[.06,.96]},
 'jpeg.multiple':{'dct-coefficients':[0,.65],'dct-histograms':[.65,.71],'dct-lattice':[.71,1]},
 'jpeg.ghosts':{'ghost-gpu-source':[0,.08],'ghost-jpeg-gpu-submitted':[.08,.53],'ghost-quality':[.53,.81]},
 'noise.noisesniffer':{'noisesniffer-extrema':[0,.105],'noisesniffer-dct':[.105,.22],
  'noisesniffer-sort':[.22,.95],'noisesniffer-select':[.22,.95],'noisesniffer-regions':[.95,.96],
  'noisesniffer-distribution':[.96,.985],'noisesniffer-render':[.985,1]},
 'various.stereogram':{'stereo-search-gpu':[0,.61],'stereo-pattern':[.61,.80]},
 'm2.splicebuster':{features:[.05,.35],fit:[.35,.96]},
 'm2.cfa':{'model-load':[0,.095],inference:[.095,.19],'cfa-tiles':[.19,1]},
 'jpeg.comprint':{inference:[.035,.068],'comprint-network':[.068,.09],'fingerprint-sha256':[.09,.1],
  'comprint-runtime':[.10,.565],'comprint-stream-features':[.565,.65],'comprint-stream-covariance':[.65,.69],
  'comprint-stream-projection':[.69,.72],'comprint-stream-em':[.72,.99]},
 'various.median':{'model-load':[0,.78],kernel:[.78,1]},
 'various.ocr':{'ocr-detection':[0,.07],'model-load':[.07,.75],inference:[.75,.9],
  'ocr-orientation':[.9,.94],'ocr-recognition':[.94,1]},
 'ai.generation.bfree':{preprocess:[0,.028],'model-load':[.028,.845],inference:[.845,.996]},
 'ai.text.doctamper':{'model-load':[0,.62],inference:[.62,.99]},
 'tampering.resampling':{'em-original-gray':[0,.009],'em-gray-extrema':[.009,.017]}
};
const zeroStages={
 'zero-luminance':[0,.055],'zero-gpu-blocks-submitted':[.055,.17],'zero-gpu-votes-submitted':[.17,.23],
 'zero-votes':[.23,.27],'zero-regions':[.27,.33],'zero-closing':[.33,.36],
 'jpeg-encode':[.36,.54],'jpeg-render':[.54,.72]
};

const clamp=n=>Math.min(1,Math.max(0,n));
// The algorithm may converge far before its hard maximum. Give later,
// unconfirmed iterations a diminishing share without ever reaching 100%.
function iterative(phase,e,f,state){
 if(phase==='em-iteration')return;
 if(!(phase==='em-weights'||phase==='em-coefficients')||!(e.iteration>0))return;
 const post=phase==='em-coefficients';
 const n=e.iteration;
 state.cycles=Math.max(state.cycles??0,n);
 const predicted=Math.max(2,Math.min(100,state.priorCycles??11));
 const boundary=i=>.017+.975*(i<=predicted?.9*i/predicted:1-.10*predicted/i);
 const start=boundary(n-1),end=boundary(n);
 const split=start+(end-start)*.74;
 return {key:phase+'-'+n,a:post?split:start,b:post?end:split,f,unit:phase};
}
// The third encoder stage contains eighteen attention units. Count completed
// units, not messages (a single unit can be split into many query windows).
const ritaBlocks=[3,4,18,3],ritaFractions=[0,.23,.36,.83,.94];
function ritaStep(key,e,f,state){
 if(key==='rita-autoregressive-step')return {key:'rita-result-'+e.completed,
  a:e.allEos?.99:boundary(e.completed),b:e.allEos?1:Math.min(1,boundary(e.completed)+.002),f:0};
 if(!Number.isInteger(e.iteration)||e.iteration<0||!key.startsWith('rita-'))return;
 const i=e.iteration;
 // The first pass includes importing the encoder. Later masks can stop at EOS.
 function boundary(n){return n===0?.025:1-.28/(1+.85*(n-1));}
 const start=boundary(i),span=boundary(i+1)-start;
 if(state.iteration!==i){state.stage=state.blocks=0;state.iteration=i;}
 if(key==='rita-encoder-stage'&&Number.isInteger(e.completed)&&e.completed>=1&&e.completed<=4){
  state.stage=e.completed;state.blocks=0;
  return {key:key+i,a:start,b:start+span,f:ritaFractions[e.completed]};
 }
 if(key!=='rita-global-attention'||state.stage>=4||f===null)return;
 const s=state.stage,units=ritaBlocks[s];
 const done=Math.min(1,(state.blocks+f)/units);
 if(f===1)state.blocks=Math.min(units,state.blocks+1);
 return {key:key+i+'-'+s,a:start+span*ritaFractions[s],b:start+span*ritaFractions[s+1],f:done,unit:key+'-'+s};
}
// The dual HRNet reports a completed local operator only on its final row.
// Fourteen fusions delimit RGB, DCT and joined stages, then one output head.
// Counts agree across the three small CAT-Net traces, including the cold run.
const operators=[7,10,9,9,9,17,16,16,7,4,4,10,9,20,1];
const boundaries=[.06,.12,.17,.22,.27,.325,.425,.525,.625,.70,.725,.75,.824,.897,.99,.999];
function catStep(key,e,f,state){
 const start=state.catSetup??0;
 const part=(name,a,b,fraction)=>({key:name,a:start+(1-start)*a,b:start+(1-start)*b,f:fraction,fixed:true});
 if(key==='original-sha256')return part(key,0,.005,f);
 if(key==='decode')return part(key,.005,.025,null);
 if(key==='catnet-companion-encode')return part(key,.005,.015,f);
 if(key==='catnet-companion-decode')return part(key,.015,.025,f);
 if(key==='catnet-original-coefficients')return part(key,.025,.032,f);
 if(key==='catnet-native-contexts')return part(key,.032,.999,f);
 if(!state.catStarted&&key==='model-load')return part('catnet-initial-load',.032,.06,null);
 if(!state.catStarted&&key==='inference'){
  state.catStarted=true;
  return part('catnet-stage-0',boundaries[0],boundaries[1],0);
 }
 if(key==='catnet-high-resolution-fusion'){
  if(f!==1||state.fusions>=operators.length-1||e.model&&e.model===state.lastFusion)return;
  state.lastFusion=e.model;
  state.fusions=(state.fusions??0)+1;
  state.localDone=0;
  state.lastLocal=undefined;
 }else if(key!=='catnet-local-rows'||f===null||e.model&&e.model===state.lastLocal)return;
 state.catStarted=true;
 const i=state.fusions??0;
 const done=(state.localDone??0)+(key==='catnet-local-rows'?f:0);
 if(key==='catnet-local-rows'&&f===1){
  state.lastLocal=e.model;
  state.localDone=Math.min(done,operators[i]);
 }
 return part('catnet-stage-'+i,boundaries[i],boundaries[i+1],clamp(done/operators[i]));
}
// The fixed U-Net mixes inexpensive moves and long convolutions. Each
// pair gives a completed node and cumulative work in ten-thousandths.
// Median timeline of three runs of the 892-node graph. Other graphs
// retain their own counters. No signal is inferred from this schedule.
const unet=[[0,0],[15,262],[61,691],[85,1053],[174,1966],[198,2302],[199,2412],[320,3630],[330,3813],[384,4286],[439,4913],[464,5073],[487,5398],[576,6221],[631,6863],[672,7204],[774,8273],[775,8363],[776,8364],[777,8650],[792,8816],[793,8905],[808,9078],[809,9169],[820,9241],[821,9384],[823,9385],[824,9481],[892,10000]];
function unetPosition(node){
 let lo=0,hi=unet.length-1;
 while(hi-lo>1){
  const k=(hi+lo)>>1;
  if(unet[k][0]<=node)lo=k;else hi=k;
 }
 const [a,x]=unet[lo],[b,y]=unet[hi];
 return (x+(y-x)*(node-a)/(b-a))/10000;
}
// D2PRL walks all fragments for descriptors, then all for PatchMatch,
// then union + U-Net per fragment. Finally each role visits every fragment.
const roleEnds=[0,.70,.75,.765,.8,.99,1];
function strictStep(key,e,f,band){
 const {fragmentIndex:i,fragments:n}=e;
 if(key==='strict-roles'&&f!==null){
  const stage=Math.min(5,Math.floor(f*6));
  f=roleEnds[stage]+(roleEnds[stage+1]-roleEnds[stage])*(f*6-stage);
  return {key,a:band[0],b:band[1],f,fixed:true};
 }
 if(key==='strict-fragment-unet'&&f===1&&(!n||n===1||i===n-1))
  return {key:'role-features',a:.915,b:.915+.078*roleEnds[1],f:null,fixed:true,mapped:true};
 if(!key.startsWith('strict-fragment-')||!Number.isInteger(i)||!Number.isSafeInteger(n)||i<0||i>=n||n<2)return;
 const [a,b]=band;
 const [first,end]=a<.16?[0,.16]:a<.24?[.16,.24]:a<.915?[.24,.915]:[.997,1];
 const position=x=>first+((end-first)*i+x-first)/n;
 return {key:i+'|'+key,a:position(a),b:position(b),f,fixed:true,mapped:true};
}
// SPAI counts N encoded patches, then one aggregation. Worker initialization
// is reported separately for each network and is skipped when still resident.
function spai(key,e,f,state){
 if(key==='pipeline-queued')return {key,a:0,b:.01,f:null};
 if(key==='preprocess')return {key,a:.01,b:.035,f};
 if(key!=='model-load'&&key!=='inference')return;
 if(key==='model-load'&&!state.encoded)state.opened=true;
 const ratio=state.loadRatio??1;
 const start=.035+(state.opened?.725*ratio:0),end=.976-.066*ratio;
 if(key==='model-load')return state.encoded?{key:'aggregator-load',a:end,b:.976,f:null,loading:true}:
  {key:'encoder-load',a:.035,b:start,f:null,loading:true};
 if(Number.isFinite(e.completed)&&Number.isFinite(e.total)&&e.total>1){
  if(e.completed===e.total)return {key:'aggregated',a:.976,b:.995,f:1};
  state.encoded=e.completed===e.total-1;
  return {key:'encoder',a:start,b:end,f:clamp(e.completed/(e.total-1))};
 }
 if(state.encoded)return {key:'aggregate',a:.976,b:.995,f:null};
 return {key:'encoder',a:start,b:end,f};
}
export function counter(operation,key,e,f,state){
 if(operation==='ai.generation.spai')return spai(key,e,f,state);
 if(operation==='ela.energy'&&key.startsWith('jpeg-')){
  if(!state.jpeg||state.jpeg!==key){state.jpeg=key;state.passes=(state.passes??0)+1;}
  const pass=Math.min(5,state.passes);
  return {key:key+pass,a:.22+.046*(pass-1),b:.22+.046*pass,f,unit:key};
 }
 if(operation==='m2.cfa'&&key==='cfa-tiles')return {key,a:.19,b:1,f,limit:.055};
 if(operation==='tampering.resampling'&&key.startsWith('em-')){
  const part=iterative(key,e,f,state);
  if(part)return part;
 }
 if(operation==='jpeg.zero'&&Object.hasOwn(zeroStages,key)){
  if(key==='jpeg-render')state.secondPass=true;
  const again=state.secondPass&&key.startsWith('zero-');
  const [a,b]=zeroStages[key];
  return {key:key+(again?'-again':''),a:again?.72+a*.75:a,b:again?.72+b*.75:b,f};
 }
 if(operation==='m2.rita'){
  const part=ritaStep(key,e,f,state);
  if(part)return part;
 }
 if(operation==='m2.catnet')return catStep(key,e,f,state);
 if(operation==='noise.prnu'){
  if(key==='prnu-hdf5-hash')state.trained=true;
  if(/^prnu-(?:gray|gpu-correlation|statistics|noise|residual)$/.test(key)){
   const a=state.trained?.84:0;
   return {key:state.trained?'residual':'prnu',a,b:state.trained?.94:.17,f};
  }
 }
 if(operation==='file.digest'){
  if(key==='original-bytes')return {key,a:0,b:.045,f};
  if(key==='perceptual-hashes')return {key,a:.045,b:.998,f:f==null?null:clamp((f-.8)*5)};
 }
 if(key==='exiftool'||key==='thumbnail-extraction'){
  if(f!=null&&f>=.5)return {key:'parse-output',a:.94,b:1,f:(f-.5)*2};
  if(f!=null&&f>=.35)return {key:'parse-metadata',a:.18,b:.94,f:null};
  return {key,a:0,b:.18,f};
 }
 if(key==='c2pa-validation')return {key,a:0,b:.99,f};
 if(operation==='ai.sources.safire'||operation==='ai.localization.focal'||operation==='ai.localization.adaifl'){
  const encoder=operation==='ai.sources.safire'?.30:.02;
  if(key==='research-preparation')return {key,a:0,b:encoder,f:null};
  if(key==='rendering')return {key,a:.98,b:1,f:null};
  if(/^(?:safire|focal|adaifl)-/.test(key))return {key:'network',a:encoder,b:.985,f};
 }
 const band=Object.hasOwn(table,operation)&&table[operation][key];
 if(operation==='ai.clones.d2prl'&&Array.isArray(band)){
  if(key==='strict-fragment-unet'&&e.total===892&&Number.isInteger(e.completed)&&
   e.completed>=0&&e.completed<892&&f===e.completed/892){
   const work=unetPosition(e.completed);
   const item=strictStep(key,e,work,band)??{key,a:band[0],b:band[1],f:work};
   return {...item,increment:unetPosition(e.completed+1)-work,weighted:true,fixed:true};
  }
  const positioned=strictStep(key,e,f,band);
  if(positioned)return positioned;
 }
 if(Array.isArray(band))return {key,a:band[0],b:band[1],f};
}
