// Match the operators and active controls in gradient-field-parameters.js.
const operators={
 krawetz:'Krawetz',sobel:'Sobel',disk:'WeightedDisk',central:'CentralDiff',
 prewitt:'Prewitt',scharr:'Scharr',farid:'FaridSimoncelli',gaussian:'GaussianDerivative',kirsch:'Kirsch'
};
const views={native:'RGB',angle:'Angle',coherence:'Coherence'};
const blue=['NoBlue','ConstantBlue','Absolute','Norm'];
const luma={bt601:'BT601',linear709:'Linear709'};
const borders={reflect:'Reflect',nearest:'Nearest',omit:'Omit'};

export function gradientWords(recipe,used,token){
 const p=recipe.params??{},method=p.method??'sobel',view=p.view??'native';
 if(!Object.hasOwn(operators,method)||!Object.hasOwn(views,view))return [];
 const words=[operators[method],views[view]];
 // Historical Sobel and Krawetz recipes omit the field controls entirely.
 const take=key=>{if(!Object.hasOwn(p,key))return false;used.add(key);return true;};
 take('method');take('view');
 if(take('mode')&&view==='native'&&method!=='krawetz')words.push(Number.isInteger(p.mode)&&Object.hasOwn(blue,p.mode)?blue[p.mode]:'Mode'+token(p.mode));
 if(take('kernelSize')&&!['central','scharr','kirsch','krawetz'].includes(method))words.push('K'+token(p.kernelSize));
 if(take('sigma')&&method==='gaussian')words.push('Sigma'+token(p.sigma));
 if(take('diskFill')&&method==='disk')words.push('Fill'+token(p.diskFill));
 if(take('sampleStep'))words.push('Step'+token(p.sampleStep));
 if(take('luma'))words.push(Object.hasOwn(luma,p.luma)?luma[p.luma]:token(p.luma));
 if(take('border'))words.push(Object.hasOwn(borders,p.border)?borders[p.border]:token(p.border));
 const smoothing=(key,label,active)=>{
  const size=take(key+'Size'),sigma=take(key+'Sigma');
  if(active&&(size||sigma))words.push(label+(size?token(p[key+'Size']):'')+(sigma?'s'+token(p[key+'Sigma']):''));
 };
 smoothing('pre','Pre',p.preSigma>0);
 smoothing('tensor','Tensor',view==='coherence');
 if(take('intensity')&&p.intensity>0&&(!p.equalize||p.toneBeforeEqualize))words.push('I'+token(p.intensity));
 return words;
}
