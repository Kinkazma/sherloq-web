// Only known method codes and numeric display settings may enter the XMP.
// In particular, never attach the original batch record or its source fields.
import {CLONE_ALGORITHMS} from './clone-methods.js?v=0.33.2';
import {CLONE_SOURCES} from './unified-engine/src/clone-relations.js';

const methods=new Set([...CLONE_ALGORITHMS,...CLONE_SOURCES,
 'analysis.clones','analysis.complete','ai.clones.d2prl',
 'cmseg-generalization','cmseg-addnoise','mgcfdn','mgcfdn-st','mgcfdn-16',
 'mgcfdn-effnet','mgcfdn-mpdn','mgcfdn-tnt','mgcfdn-vig','selfdm-map','selfdm-proposal']);
const validOpacity=value=>Number.isFinite(value)&&value>=0&&value<=1;
function paletteOf(palette){
 const buckets=palette?.buckets;
 if(!Array.isArray(buckets)||buckets.length!==4||!buckets.every((b,i)=>
  b?.count===i&&validOpacity(b.opacity)&&Array.isArray(b.rgb)&&b.rgb.length===3&&
  b.rgb.every(n=>Number.isInteger(n)&&n>=0&&n<=255)))return;
 return buckets.map(({count,rgb,opacity})=>({count,colorRGB:rgb.slice(),opacity}));
}

// Comparisons in restored archives can carry arbitrary source information.
// Preserve the two-image matching settings and original-coordinate polygons.
function scalarOptions(value,keys){
 const options={};
 for(const key of keys.split(' ')){
  const field=value?.[key];
  if(Number.isFinite(field)||typeof field==='boolean')options[key]=field;
 }
 return options;
}
function comparison(record){
 const p=record.params??{},v=record.view??{};
 const params=scalarOptions(p,'limit radius minimum threshold tolerance geometricThreshold geometricMinimum compare reflections autoRadius compact independent');
 if(CLONE_ALGORITHMS.includes(p.algorithm))params.algorithm=p.algorithm;
 if(['None','Affine','Similarity','Homography'].includes(p.model))params.model=p.model;
 for(const key of ['regions','excluded']){
  const polygons=p[key];
  if(Array.isArray(polygons)&&polygons.every(poly=>Array.isArray(poly)&&
   poly.every(point=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite))))params[key]=polygons;
 }
 const view=scalarOptions(v,'low high minimum circles lines points areas textExclusions traceOverlap maxBiomeArea circleScale clipLinesToCircles');
 if(v.biomeMethod==='paired-local')view.biomeMethod=v.biomeMethod;
 return {operation:'tampering.copyMove.sparse',params,view};
}

export function batchViewRecord(record,role){
 if(role==='comparison'){
  if(record.kind!=='geometric-matches')return record;
  return comparison(record);
 }
 const chosen=role==='batch.view';
 const source=chosen?record.presentation:record;
 const mode=record.mode??record.kind;
 const view={},params={};
 if(mode==='corroboration'||mode==='biomes')view.mode=mode;
 const labels=source?.methods??record.algorithmsConfigured;
 if(Array.isArray(labels)){
  const known=new Set();
  for(const label of labels)if(methods.has(label))known.add(label);
  if(known.size)params.methods=[...known];
 }
 if(chosen){
  const opacity=record.opacity??source?.currentOpacity;
  if(validOpacity(opacity))view.opacity=opacity;
  const palette=mode==='corroboration'&&paletteOf(source?.scientificPalette);
  if(palette)view.palette=palette.map(({count,colorRGB})=>({count,colorRGB}));
 }else{
  const palette=paletteOf(record.palette);
  if(palette){
   view.palette=palette;
   // The zero bucket is the original. A custom palette can give the
   // nonzero buckets different opacities, so only label a uniform value.
   const opacity=palette[1].opacity;
   if(palette.slice(1).every(b=>b.opacity===opacity))view.opacity=opacity;
  }
 }
 return {operation:role,params,view};
}
