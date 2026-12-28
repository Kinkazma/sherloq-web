// Display numbers are zero-based. Only use ordinals whose meaning is fixed
// by the producer. Model-dependent panels must supply their selected code.
const cloneViews={
 overlay:'Overlay',map:'RawMap',mask:'FilteredMask',source:'Source',target:'Target',
 candidates:'Suggestions',branch_microscopy:'Microscopy',branch_blots:'Blots',
 branch_lanes:'Lanes',geometric:'GeometricMatches'
};
const ordinals={
 'm2.cfa':['Overlay','Map','Grids'],
 // Unlike CFA, CAT-Net has no grid data. Its last two slots both render a map.
 'm2.catnet':['Overlay','Map','Map2'],
 'inspection.sherloq7c':['RGB','Intensity','RGB16'],
 'jpeg.zero':['Result','ForeignMask','ForeignRegions','MissingMask','MissingRegions'],
 'noise.planes':['Display','RawPlane'],
 'noise.minmax':['Display','MinMask','MaxMask'],
 'pixels.defects':['Display','CandidateMask'],
 'various.median':['Display'],
 'ai.clones.d2prl':['Overlay','RawMap','FilteredMask'],
 'ai.clones.segmentation':['Overlay','RawMap','FilteredMask'],
 'm2.forgeryscope':['Overlay','RawMap','FilteredMask']
};
const cloneTools=new Set(['ai.clones.d2prl','ai.clones.segmentation','m2.forgeryscope']);
const layerNames={
 'inspection.sherloq7c':{sherloq7c:'RGB',intensity:'Intensity',rgb16:'RGB16'},
 'jpeg.zero':{'zero-view':'Result',mask_f:'ForeignMask',mask_f_reg:'ForeignRegions',mask_m:'MissingMask',mask_m_reg:'MissingRegions'},
 'noise.planes':{plane:'RawPlane'},
 'noise.minmax':{minimum:'MinMask',maximum:'MaxMask'},
 'pixels.defects':{candidates:'CandidateMask'},
 'various.median':{'median-view':'Display',valid:'ValidMask',decisions:'Decisions'},
 'jpeg.ghosts':{original:'Original'}
};
export function displayWord(operation,value){
 if(typeof value==='string'&&/^[0-9]$/.test(value))value=Number(value);
 if(Number.isInteger(value))return Object.hasOwn(ordinals,operation)?ordinals[operation][value]:undefined;
 if(typeof value!=='string')return;
 const labels=cloneTools.has(operation)?cloneViews:Object.hasOwn(layerNames,operation)?layerNames[operation]:null;
 if(labels&&Object.hasOwn(labels,value))return labels[value];
}

const zeroModes=['Regions','GridVotes','JPEG99Votes','ForeignGrids','MissingGrids'];
const defaults=[
 ['gamma','Gamma',10],['saturation','Sat',0],['brightness','Bright',0],['hue','Hue',0],
 ['threshold','T',255],['highlights','Highlights',0],['shadows','Shadows',0],['sharpen','Sharpen',0]
];
// Only consume a field when it was described, is at its documented default,
// or is inactive for the applied method. Leave unrecognized options, regions
// and composite settings to the caller's full-recipe suffix.
export function methodWords(recipe,used,token){
 const {operation,params:p={}}=recipe,words=[];
 const available=k=>Object.hasOwn(p,k)&&!used.has(k);
 const add=(k,label)=>{
  if(!available(k)||label===undefined)return;
  if(label)words.push(label);
  used.add(k);
 };
 const number=(k,prefix,scale=1)=>{
  if(Number.isFinite(p[k]))add(k,prefix+token(p[k]/scale));
 };
 const word=(k,prefix='')=>{
  if(typeof p[k]==='string'&&token(p[k]))add(k,prefix+token(p[k]));
 };
 const flag=(k,on,off='')=>{if(typeof p[k]==='boolean')add(k,p[k]?on:off);};
 const omit=(...keys)=>{for(const key of keys)add(key,'');};
 switch(operation){
  case 'ai.sources.safire':
   if(p.kind==='kmeans'){
    add('kind','KMeans');omit('eps','minimum');
    if(p.binary===true)omit('groups');else number('groups','Groups');
   }else if(p.kind==='dbscan'){
    add('kind','DBSCAN');omit('groups');number('eps','Eps');number('minimum','Min');
   }
   flag('binary','Binary');number('side','Side');
   break;
  case 'various.ocr':
   if(p.algorithm==='tesseract'){
    add('algorithm','Tesseract');word('language');number('psm','PSM');
    omit('orientationCorrection','bitmapThreshold','boxThreshold','unclipRatio');
   }else if(p.algorithm==='ppocr-medium'){
    add('algorithm','PP-OCRv6-Medium');omit('language','psm');
    flag('orientationCorrection','AutoRotate','NoRotate');
    number('bitmapThreshold','Mask');number('boxThreshold','Box');number('unclipRatio','Margin');
   }
   word('view');number('threshold','Confidence');
   break;
  case 'ai.clones.d2prl':
   number('inputSide','Grid');number('minimum','Min');
   break;
  case 'm2.cfa':
   if(p.variant==='JPEG 95')add('variant','JPEG95');
   else if(p.variant==='Sans JPEG')add('variant','NoJPEG');
   else word('variant');
   number('block','B');
   if(p.tile===0)add('tile','Untiled');else number('tile','Tile');
   break;
  case 'inspection.sherloq7c':{
   const mode=recipe.sherloq?.effectiveMode??p.computationMode;
   if(mode==='mini')omit('computationMode'); // The tool word itself is Mini.
   else if(mode==='precision'&&recipe.sherloq?.requestedMode==='fast'){
    words.push('precision','FromFast');omit('computationMode');
   }else if(mode){words.push(token(mode));omit('computationMode');}
   number('revelation','Reveal');number('micro','Micro');
   const side=p.maxSide??recipe.sherloq?.maxSide;
   if(side==='native'||Number.isFinite(side)){
    words.push(side==='native'?'NativeSize':'Max'+token(side));omit('maxSide');
   }
   if(mode==='mini'||recipe.sherloq?.approximate===true)omit('precision');
   else if(p.precision==='reference')add('precision','Reference');else word('precision','Tol');
   break;
  }
  case 'inspection.magnifier':
   if(p.equalization?.method==='sherloq7c')omit('mode','percent','channel');
   break;
  case 'inspection.adjust':
   for(const [k,prefix,neutral]of defaults){
    if(p[k]===neutral)omit(k);else number(k,prefix,k==='gamma'?10:1);
   }
   if(p.width===255)omit('width','sweep');
   else{number('width','Width');number('sweep','Center');}
   // equalize is mapped by the caller before this function.
   if(!words.length&&!p.equalize&&!p.invert&&(!p.equalization||p.equalization.method==='none'))words.push('Default');
   break;
  case 'jpeg.zero':
   // The analysis selector is separate from the exported display/mask.
   if(Number.isInteger(p.view))add('view',p.view===2&&(p.recompression||p.missing===false)?'CompanionVotes':zeroModes[p.view]);
   flag('missing','CheckMissing','NoMissingCheck');
   break;
  case 'jpeg.ghosts':
   number('low','Low');number('high','High');number('step','Step');
   number('x','X');number('y','Y');flag('includeOriginal','WithOriginal');
   break;
  case 'noise.noisesniffer':
   word('view');number('blockSize','B');number('cellSize','Cell');
   number('samplesPerBin','PerBin');number('lowFrequencyFraction','LowFreq');number('lowNoiseFraction','LowNoise');
   break;
  case 'noise.minmax':
   if(p.filter===0)add('filter','Extrema');else number('filter','Density');
   break;
  case 'noise.separation':
   if([0,1,2,4].includes(p.mode))omit('sigma');
   if(p.denoised===true||p.equalization?.method==='sherloq7c')omit('levels');
   else if(p.levels===0)add('levels','EqHistogram');
   break;
  case 'detail.wavelets':
   if(p.threshold===0||p.level===0){
    words.push('NoThreshold');omit('threshold','level','mode');
   }else if(p.level===null)add('level','AutoLevel');
   break;
  case 'various.median':
   flag('showScore','Scores','Decisions');number('variance','Var');number('threshold','T');
   flag('speckle','Despeckle','NoDespeckle');
   break;
  case 'various.illuminant':
   flag('exclude','ExcludeClipped','AllSamples');
   break;
  case 'composite':
   if(p.quality===0)add('quality','AutoQ');
   // Both layers can be taken from a single map calculation.
   if(['map','noise'].includes(recipe.view?.layer)&&['map','noise'].includes(p.stage))add('stage','');
   break;
  case 'comparison.image':{
   const names={normal:'Reference',difference:'Difference',ssim:'SSIM',butter:'Butteraugli'};
   if(Object.hasOwn(names,p.view))add('view',names[p.view]);
   break;
  }
  case 'inspection.histogram':
   if(p.depth>8)number('depth','Depth');
   if(p.space==='SENSOR'||['ahd','bilinear','dcb'].includes(p.rawMode))word('rawMode');
   break;
  case 'tampering.copyMove.dense':
   // The caller supplies the profile, patch size, iterations and mirror.
   flag('compare','Compare');flag('auto','AutoR');flag('compact','Compact');number('texture','Tex');
   break;
  case 'tampering.copyMove.sparse':{
   const algorithm=p.algorithm;
   word('algorithm');flag('compare','Compare');
   if(algorithm==='SSG'){
    number('normalizationLongEdge','Norm');number('minimumDistance','Dist');number('spatialK','K');
    number('ratio','Ratio');number('absolute','Abs');number('maskThreshold','Mask');
    number('minimumArea','Area');number('salienceSigma','Sigma');number('roiRadius','ROI');
    number('ssimRadius','SSIM');number('ssimOpening','Open');number('rngSeed','Seed');
    omit('model','minimum','radius','threshold','patch','iterations');
    break;
   }
   if(typeof algorithm!=='string')break;
   if(algorithm.startsWith('ALIKED')){
    number('alikedInputSide','Side');number('alikedDetectionThreshold','Detect');
   }
   if(algorithm==='EfficientLoFTR'){
    number('longSide','Side');omit('radius');
    if(Array.isArray(p.rotations)&&p.rotations.length&&p.rotations.every(x=>[0,90,180,270].includes(x)))
     add('rotations','Rot'+p.rotations.join('+'));
    else word('rotationMode','Rot');
   }else{
    // Without a region the manual radius can still apply when AutoR is on.
    flag('autoRadius','AutoR');flag('compact','Compact');
    if(algorithm==='SIFT + G2NN + RANSAC')flag('independent','PerRegion','Joint');
   }
   flag('reflections','Mirror');omit('patch','iterations');
   number('threshold','T');number('limit','Max');number('minimum','Min');
   if(p.model&&p.model!=='None'){number('geometricThreshold','Err');number('geometricMinimum','Inliers');}
   number('tolerance','Proximity');
   break;
  }
  case 'tampering.resampling':
   word('stage');number('size','Size');
   if(p.stage==='fourier'&&p.fourier){
    const f=p.fourier;
    if(typeof f.window==='string')words.push('Window'+token(f.window));
    if(typeof f.highpass==='string')words.push('Highpass'+token(f.highpass));
    if(Number.isFinite(f.gamma))words.push('Gamma'+token(f.gamma));
    if(f.center)words.push('Center');
    if(f.rescale)words.push('Rescale');
    if(f.upsample)words.push('Upsample');
   }
   break;
  case 'file.hex':
   number('offset','Offset');number('length','Bytes');
   break;
  case 'file.digest':
   flag('imageHashes','ImageHashes');
   break;
  case 'colors.plots':{
   const channels=['R','G','B','H','S','V'];
   word('kind');
   for(const k of ['x','y','z']){
    if(k==='z'&&p.kind==='2d')omit(k);
    else if(Number.isInteger(p[k])&&channels[p[k]])add(k,k.toUpperCase()+channels[p[k]]);
   }
   flag('colored','Color','Mono');number('alpha','Alpha');
   break;
  }
 }
 return words;
}
