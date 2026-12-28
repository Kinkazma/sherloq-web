// File names stay stable if the interface language changes. The original
// identifiers stay in the processing record, for importers and exact lookup.
const labels={
 'ai.clones.segmentation':'CloneSegmentation','m2.forgeryscope':'ForgeryScope','file.similarity':'Similarity',
 'batch.final':'Batch-Final','batch.view':'Batch-View','pixels.defects':'PixelDefects','ai.generation.detect':'Generation',
 'm2.trufor-v3':'TruFor-V3','m2.trufor-mini2p':'TruFor-Mini2P',
 'm2.dinolizer':'DinoLizer','m2.dinolizer-mini':'DinoLizer-Mini',
 'm2.rita':'RITA','m2.catnet':'CAT-Net-v2','m2.cfa':'CFA','m2.splicebuster':'Splicebuster',
 'ai.sources.safire':'SAFIRE','ai.localization.focal':'FOCAL','ai.localization.adaifl':'AdaIFL',
 'ai.clones.d2prl':'D2PRL','ai.text.doctamper':'DocTamper',
 'ai.generation.dda':'DDA','ai.generation.gapl':'GAPL','ai.generation.spai':'SPAI',
 'ai.generation.prl':'PRL','ai.generation.community-forensics':'Community-Forensics-384','ai.generation.bfree':'B-Free',
 'detail.gradient':'Gradient','detail.wavelets':'Wavelets','detail.frequency':'Frequency','detail.echo':'Echo',
 'colors.pca':'PCA','colors.space':'ColorSpace','colors.stats':'PixelStats','colors.plots':'ColorPlots',
 'composite':'Noiseprint','analysis.complete':'Auto-Complete','analysis.clones':'Auto-Clones',
 'comparison.image':'Compare','inspection.histogram':'Histogram','inspection.sherloq7c':'7C',
 'inspection.adjust':'Adjust','inspection.magnifier':'Magnifier','jpeg.comprint':'Comprint',
 'jpeg.zero':'ZERO','jpeg.quality':'JPEG-Quality','jpeg.ghosts':'JPEG-Ghosts','jpeg.multiple':'JPEG-Multiple',
 'noise.planes':'BitPlanes','noise.minmax':'MinMax','noise.separation':'NoiseSeparation',
 'noise.blocking':'Blocking','noise.noisesniffer':'Noisesniffer','noise.prnu':'PRNU',
 'tampering.copyMove.sparse':'Clones','tampering.copyMove.dense':'PatchMatch',
 'tampering.contrast':'Contrast','tampering.resampling':'Resampling',
 'various.ocr':'OCR','various.median':'Median','various.illuminant':'Illuminant','various.stereogram':'Stereogram',
 'file.digest':'Digests','file.hex':'Hex','metadata.thumbnail':'Thumbnail','metadata.exiftool':'EXIF',
 'metadata.structure':'FileStructure','metadata.c2pa':'C2PA','metadata.location':'Location'
};
const trufor={map:'AnomalyMap',confidence:'Confidence',noiseprint_pp:'Noiseprint++',
 neuron333:'Channel333',map_alternative:'Heatmap'};
const automatic={corroboration:'Corroboration','ela-preview':'ELA-Preview','energy-low':'Energy-Low','energy-high':'Energy-High'};
const noiseprint={map:'ForgeryMap',noise:'Residual'};
const masks={map:'Map',probability:'Scores',mask:'Mask',overlay:'Overlay',heatmap:'Heatmap'};
const get=(table,name)=>Object.hasOwn(table,name)?table[name]:undefined;
export const operationWord=operation=>get(labels,operation)??operation.replace(/^ela\./,'ELA-');
export function detectorWord(operation,method){
 if(operation==='ai.generation.detect'&&typeof method==='string'&&method!=='detect')
  return get(labels,'ai.generation.'+method);
}
export function layerWord(operation,value){
 switch(operation){
  case 'm2.trufor-v3':case 'm2.trufor-mini2p':return get(trufor,value);
  case 'composite':return get(noiseprint,value);
  case 'analysis.complete':case 'analysis.clones':return get(automatic,value);
  case 'm2.dinolizer':case 'm2.dinolizer-mini':case 'm2.rita':return get(masks,value);
 }
}
export function recompressionWords(options,token){
 const format=typeof options==='string'?options:options?.codec??options?.format??options?.method;
 if(!format||format==='none')return [];
 const words=[token(String(format).toUpperCase())];
 if(options.lossless===true)words.push('Lossless');
 else if(Number.isFinite(options.quality))words.push('Q'+token(options.quality));
 return words;
}
