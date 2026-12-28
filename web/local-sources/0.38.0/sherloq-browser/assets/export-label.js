// File hints are deliberately shorter than the full machine-readable XMP recipe.
import {gradientWords} from './export-gradient.js?v=0.38.0';
import {methodWords,displayWord} from './export-methods.js?v=0.38.0';
import {detectorWord,layerWord,operationWord,recompressionWords} from './export-words.js?v=0.38.0';
const numeric=value=>typeof value==='number'&&Number.isFinite(value);
const token=value=>String(value??'').replace(/^-(?=\d)/,'minus').normalize('NFKD').replace(/\p{M}/gu,'')
 .replace(/[^A-Za-z0-9._+-]+/g,'-').replace(/^[.-]+|[.-]+$/g,'').slice(0,40);
const abbreviations={
 algorithm:'',variant:'',method:'',profile:'',modelId:'',mode:'',view:'',wavelet:'',stage:'',
 quality:'Q',scale:'S',contrast:'C',intensity:'I',radius:'R',threshold:'T',sigma:'Sigma',channel:'Ch',bit:'Bit',
 patch:'Patch',iterations:'Iter',inputSide:'Grid',tile:'Tile',model:'',eps:'Eps',groups:'Groups',block:'B',blockSize:'B',level:'L',levels:'Levels',filter:'F',split:'Split',smooth:'Smooth',space:'',
 saturation:'Sat',brightness:'Bright',gamma:'Gamma',hue:'Hue',percent:'Pct',window:'Window',minimum:'Min',
 maximum:'Max',removed:'Bits',start:'Start',end:'End',step:'Step',low:'Low',high:'High',size:'Size'
};
const isSimple=value=>numeric(value)||typeof value==='string';
function suffix(recipe){
 // Non-security fingerprint only for distinguishing compacted settings in a file list.
 let h=0x811c9dc5;
 for(const c of JSON.stringify(recipe))h=Math.imul(h^c.codePointAt(0),0x01000193);
 return (h>>>0).toString(16).padStart(8,'0');
}
function humanFields(p,used){
 const out=[];
 for(const [key,prefix] of Object.entries(abbreviations)){
  if(!Object.hasOwn(p,key)||!isSimple(p[key])||used.has(key))continue;
  const value=key==='view'&&numeric(p[key])?'View'+(p[key]+1):token(p[key]);
  if(!value)continue;
  out.push((key!=='view'&&numeric(p[key])&&!prefix?key:prefix)+value);used.add(key);
  if(out.length>=5)break;
 }
 return out;
}
// Convert the zero-based selectors exposed by the UI into short, stable
// names. The original values still travel in the processing record.
const color=['Red','Green','Blue','White','Black'];
const channel=['Luma','Red','Green','Blue','RGBNorm'];
const choices={
 'noise.planes':{channel,filter:['NoFilter','Median','Gaussian']},
 'noise.minmax':{channel,minimum:color.map(s=>'Min'+s),maximum:color.map(s=>'Max'+s)},
 'noise.separation':{mode:['Median','Gaussian','Mean','Bilateral','Nonlocal']},
 'tampering.contrast':{mode:['HistogramError','ChannelSimilarity','Joint']},
 'various.illuminant':{method:['GrayWorld','ShadesOfGray6','WhitePatch'],mode:['Color','Deviation','ValidPixels']},
 'various.stereogram':{mode:['Pattern','Silhouette','Disparity','Shading']},
 'pixels.defects':{kind:['HotDead','Hot','Dead'],mode:['Overlay','Mask','Corrected']},
 'inspection.adjust':{equalize:['','Histogram','CLAHE1','CLAHE2','CLAHE3','CLAHE4']}
};
// The automatic tools may submit the entire frame as one polygon. Do not
// infer the source size from a resized export or the extent of the crop.
function fullFrame(regions,size){
 if(!size||regions?.length!==1)return false;
 const {width:w,height:h}=size,region=regions[0];
 if(region?.kind==='region'&&Object.keys(region).every(k=>k==='kind'||k==='bounds')){
  const b=region.bounds;
  return b?.length===4&&b[0]===0&&b[1]===0&&b[2]===w&&b[3]===h;
 }
 if(!Array.isArray(region)||region.length!==4)return false;
 // Consecutive corners have to share an edge. A bow-tie is not a rectangle.
 const corners=[[0,0],[w,0],[w,h],[0,h]];
 const path=region.map(p=>corners.findIndex(([x,y])=>p?.length===2&&x===p[0]&&y===p[1]));
 return !path.includes(-1)&&new Set(path).size===4&&path.every((v,i)=>(v+path[(i+1)%4])%2===1);
}
// Some batch inputs carry an inherited full-frame limit. Keep the complete
// geometry in XMP, but do not label it as a crop or use the resized output.
function wholeDomain(scope){
 const {width:w,height:h}=scope;
 if(![w,h].every(n=>Number.isSafeInteger(n)&&n>0)||!Number.isSafeInteger(w*h))return false;
 for(let current=scope;current;current=current.ceiling){
  const area=current.snapshot??current,rect=current.rect,origin=current.origin;
  if(area.enabled!==false||area.positiveMode!=='whole'||!Array.isArray(area.zones)||area.zones.length||
     area.width!==w||area.height!==h||current.width!==w||current.height!==h||
     rect?.x0!==0||rect.y0!==0||rect.x1!==w||rect.y1!==h||
     origin?.length!==2||origin[0]!==0||origin[1]!==0||
     (current!==scope||current.countIncluded!=null)&&current.countIncluded!==w*h)return false;
 }
 return true;
}
function restricted(recipe){
 const {scope,selection,regions,sourceSize}=recipe;
 if(scope&&!wholeDomain(scope)||regions?.length&&!fullFrame(regions,sourceSize))return true;
 return selection?.regions?.length&&(!fullFrame(selection.regions,sourceSize)||selection.envelope||selection.disabled?.length);
}
// Keep the method and output size readable even after a long gradient or
// recompression description. The full parent settings remain in the XMP.
function sherloqEffect(eq,run){
 const settings=eq.sherloq7c??{},mode=run?.effectiveMode??settings.computationMode;
 const method=mode==='mini'?'Mini':mode==='fast'?'7C-fast':mode==='precision'?'7C-precision':'Sherloq';
 const size=settings.maxSide??run?.maxSide;
 return ['Eq',method,mode==='precision'&&run?.requestedMode==='fast'?'FromFast':'',
  size==='native'?'NativeSize':numeric(size)?'Max'+token(size):'',
  numeric(eq.value)?'Reveal'+token(eq.value):'',numeric(settings.micro)?'Micro'+token(settings.micro):''
 ].filter(Boolean).join('-');
}
export function processingLabel(recipe){
 const {operation,params:p={},preview,postProcessing:post,view}=recipe;
 const used=new Set(),words=[],extra=new Set(Object.keys(recipe));
 const detector=detectorWord(operation,p.method);
 // The denoised layer bypasses presentation equalization entirely.
 const effect=p.equalization?.method==='sherloq7c'&&!(operation==='noise.separation'&&p.denoised)?
  sherloqEffect(p.equalization,recipe.sherloq):'';
 const mini=operation==='inspection.sherloq7c'&&(recipe.sherloq?.effectiveMode??p.computationMode)==='mini';
 if(detector)used.add('method');
 const windows=recipe.cloneWindowMode??recipe.requestedCloneWindowMode;
 if(windows==='global'||windows==='independent'){
  const label=windows==='global'?'GlobalWindows':'IndependentWindows';
  words.push(recipe.cloneWindowMode?label:'Requested'+label);
 }
 for(const k of ['operation','params'])extra.delete(k);
 const field=(k,prefix,transform=token)=>{
  if(isSimple(p[k])){words.push(prefix+transform(p[k]));used.add(k);}
 };
 const flag=(k,on,off='')=>{
  if(!used.has(k)&&typeof p[k]==='boolean'){if(p[k]||off)words.push(p[k]?on:off);used.add(k);}
 };
 if(Object.hasOwn(choices,operation))for(const [key,labels] of Object.entries(choices[operation])){
  if(effect&&key==='equalize'){used.add(key);continue;}
  const index=p[key];
  if(!Number.isInteger(index)||!Object.hasOwn(labels,index))continue;
  if(labels[index])words.push(labels[index]);
  used.add(key);
 }
 if(operation==='detail.gradient'){
  words.push(...gradientWords(recipe,used,token));
  if(p.view==='coherence')used.add('invert');
 }else words.push(...methodWords(recipe,used,token));
 if(operation==='jpeg.zero'&&p.missing===false)used.add('recompression');
 else if(!operation.startsWith('ela.')&&p.recompression){
  words.push(...recompressionWords(p.recompression,token));
  if(typeof p.recompression==='string'||Object.keys(p.recompression).every(key=>['quality','codec','format','lossless'].includes(key)))used.add('recompression');
 }
 if(operation==='colors.space'){
  field('space','');
  field('channel','Ch',v=>numeric(v)?v+1:token(v));
 }else if(operation==='colors.pca'){
  field('component','PC',v=>numeric(v)?v+1:token(v));
  field('mode','');
 }else if(operation.startsWith('ela.')){
  if(recipe.automatic)words.push('Auto');
  if(recipe.synthesis)words.push('Synthesis');
  if(recipe.mode)words.push(token(recipe.mode));
  if(p.recompression)words.push(token(p.recompression.format??p.recompression.codec??p.recompression.method??p.recompression));
  if(p.quality===0&&operation==='ela.energy'){used.add('quality');}else field('quality','Q');
  field('scale','S');field('contrast','C');
  if(recipe.presentation?.view&&recipe.presentation.view!==recipe.mode)words.push(token(recipe.presentation.view));
  if(numeric(recipe.presentation?.opacity))words.push('Opacity'+token(recipe.presentation.opacity));
  flag('linear','Linear','Nonlinear');flag('grayscale','Gray','RGB');
  if(post?.operation==='ela.bitrate')words.push('Rad'+token(post.params?.removed)+'bit');
  if(p.radicalisation?.removed!=null)words.push('Rad'+token(p.radicalisation.removed)+'bit');
 }else if(operation==='tampering.copyMove.dense'){
  field('profile','',v=>token(String(v).replaceAll('PatchMatch ','').replaceAll(' + ','+')));
  field('patch','Patch');field('iterations','Iter');field('model','');
  flag('flip',p.profile?.includes('Mirror')?'':'Mirror');
 }else if(operation==='inspection.histogram'){
  field('scope','');field('curve','');
  if(p.space?.toLowerCase()===p.curve)used.add('space');else field('space','');
  if(p.curve)used.add('channel');
  if(p.start===0&&p.end===255){used.add('start');used.add('end');}
  for(const key of ['cumulative','logarithmic','normalized'])flag(key,key);
  if(p.scope==='local'&&p.rect)words.push('x'+token(p.rect.x),'y'+token(p.rect.y),token(p.rect.width)+'x'+token(p.rect.height));
 }
 if(operation==='noise.separation')flag('denoised','Denoised','Noise');
 if(operation==='pixels.defects')field('spread','Spread');
 if(operation==='colors.stats')flag('inclusive','Inclusive');
 if(operation==='comparison.image'){flag('metrics','Metrics');if(!effect)flag('equalized','Eq');}
 words.push(...humanFields(p,used));
 flag('invert','Inv');flag('grayscale','Gray');flag('linear','Linear');
 if(p.equalization?.method&&p.equalization.method!=='none'){
  const eq=p.equalization;
  if(eq.method!=='sherloq7c')words.push('Eq-'+token(eq.method)+(numeric(eq.value)?eq.value:''));
 }else flag('equalize','Eq');
 const displayValue=value=>token(layerWord(operation,value)??displayWord(operation,value)??value);
 const visible=value=>{const word=displayValue(value);if(word&&!words.includes(word))words.push(word);};
 if(isSimple(view)&&view!==p.view)visible(view);
 else if(view&&typeof view==='object'){
  const mode=view.layer??view.mode??view.map??view.kind??view.display??view.presentation??view.tab;
  if(isSimple(mode))visible(mode);
  else if(numeric(view.index)&&(view.index!==p.view||operation==='jpeg.zero')&&!numeric(view.quality)){
   const word=displayWord(operation,view.index);
   words.push(word?token(word):'View'+(view.index+1));
  }
  if(numeric(view.quality))words.push('Q'+token(view.quality));
  if(numeric(view.threshold)&&view.threshold!==p.threshold)words.push('T'+token(view.threshold));
  if(numeric(view.opacity)&&(!view.layer||!operation.startsWith('analysis.')||view.layer==='corroboration'))words.push('Opacity'+token(view.opacity));
  if(Object.keys(view).length===1&&layerWord(operation,view.layer))extra.delete('view');
 }
 if(operation==='analysis.complete'||operation==='analysis.clones'){
  const filter=recipe.filters??{};
  if(numeric(filter.d2Minimum))words.push('D2min'+filter.d2Minimum);
  if(operation==='analysis.complete'&&numeric(filter.elaThreshold))words.push('ELA-T'+filter.elaThreshold);
 }
 if(restricted(recipe))words.push('ROI');
 const depth=recipe.precision?.effectiveWorkingDepth??recipe.workingDepth;
 if(numeric(depth)&&depth!==8)words.push(depth+'bit');
 if(recipe.display&&!words.includes(token(recipe.display)))words.push(token(recipe.display));
 if(preview)words.push(token(preview));
 // An explicit model or ROI, secondary postprocessing, or a truncated label
 // carries more information than the human-readable fragment can represent.
 for(const k of ['workingDepth','precision'])extra.delete(k);
 const compact=words.filter(Boolean).join('-');
 const short=compact.slice(0,effect?Math.max(0,98-effect.length):99).replace(/[.-]+$/,'');
 extra.delete('sherloq');
 const abbreviated=compact!==short||extra.size||operation.length>40||
  Object.keys(p).some(key=>!used.has(key)||typeof p[key]==='string'&&
   (p[key].length>40||token(p[key])!==p[key]));
 const name=mini?'Mini':detector??operationWord(operation);
 return [token(name),short,effect,abbreviated?suffix(recipe):''].filter(Boolean).join('-');
}
export function processingStem(recipe,options={}){
 const resize=options.resize;
 const shape=resize?[resize.width,resize.height].map(v=>numeric(v)?v:'auto').join('x'):'';
 return ['SHERLOQ',processingLabel(recipe),shape].filter(Boolean).join('-');
}
