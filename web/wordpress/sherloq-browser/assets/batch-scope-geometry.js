import {sourceRegionPixelEnvelope} from './unified-engine/src/source-region-geometry.js';

// Geometry only: source pixels and PDF streams are never painted or replaced.
export const rectanglePolygon=({x0,y0,x1,y1})=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
export function inversePlacement(matrix){
 if(!Array.isArray(matrix)||matrix.length!==6||!matrix.every(Number.isFinite))throw Error('Invalid PDF image placement');
 const [a,b,c,d,e,f]=matrix,det=a*d-b*c;if(Math.abs(det)<1e-12)throw Error('Singular PDF image placement');
 return [d/det,-b/det,-c/det,a/det,(c*f-d*e)/det,(b*e-a*f)/det];
}
const transform=(m,[x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
export function clipPolygon(polygon,width,height){
 if(!Array.isArray(polygon)||polygon.length<3||!polygon.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))throw Error('Invalid scope polygon');
 let out=polygon.map(p=>p.slice());
 for(const [axis,bound,less]of [[0,0,false],[0,width,true],[1,0,false],[1,height,true]]){
  const inside=p=>less?p[axis]<=bound:p[axis]>=bound,next=[];
  for(let i=0;i<out.length;i++){const a=out[i],b=out[(i+1)%out.length],ai=inside(a),bi=inside(b);if(ai)next.push(a);if(ai!==bi){const t=(bound-a[axis])/(b[axis]-a[axis]);next.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}}
  out=next;if(!out.length)break;
 }
 const area=Math.abs(out.reduce((n,p,i)=>{const q=out[(i+1)%out.length];return n+p[0]*q[1]-q[0]*p[1];},0))/2;
 return out.length>=3&&area>1e-8?out:[];
}
export function pdfTextPolygons(content){
 const polygons=[];
 for(const item of content?.items??[]){
  if(!item.str?.trim()||!item.transform||!(item.width>0))continue;
  const [a,b,c,d,x,y]=item.transform,advance=Math.hypot(a,b),fontHeight=Math.hypot(c,d);if(!advance||!fontHeight)continue;
  const style=content.styles?.[item.fontName]??{},ascent=Number.isFinite(style.ascent)?style.ascent:.8,descent=Number.isFinite(style.descent)?style.descent:ascent-1;
  const dx=a/advance*item.width,dy=b/advance*item.width,up=[c/fontHeight,d/fontHeight],low=descent*fontHeight,high=ascent*fontHeight;
  polygons.push([[x+up[0]*low,y+up[1]*low],[x+dx+up[0]*low,y+dy+up[1]*low],[x+dx+up[0]*high,y+dy+up[1]*high],[x+up[0]*high,y+up[1]*high]]);
 }
 return polygons;
}
export function projectPdfExclusions(polygons,matrix,width,height){
 const inverse=inversePlacement(matrix);
 return polygons.map(poly=>clipPolygon(poly.map(p=>{const [u,v]=transform(inverse,p);return [u*width,(1-v)*height];}),width,height)).filter(p=>p.length);
}
export const offsetPolygons=(polygons,x,y)=>polygons.map(p=>p.map(([a,b])=>[a+x,b+y]));
// The complement of acquisition rectangles is represented as disjoint strips,
// rather than allocating a width*height bitmap or enclosing mixed panels.
export function rectangleComplement(regions,width,height){
 const rectangles=regions.map(r=>({x0:Math.max(0,r.x0),y0:Math.max(0,r.y0),x1:Math.min(width,r.x1),y1:Math.min(height,r.y1)})).filter(r=>r.x1>r.x0&&r.y1>r.y0);
 const ys=[...new Set([0,height,...rectangles.flatMap(r=>[r.y0,r.y1])])].sort((a,b)=>a-b),out=[];
 for(let i=0;i<ys.length-1;i++){
  const y0=ys[i],y1=ys[i+1],intervals=rectangles.filter(r=>r.y0<=y0&&r.y1>=y1).map(r=>[r.x0,r.x1]).sort((a,b)=>a[0]-b[0]);let edge=0;
  for(const [x0,x1]of intervals){if(x0>edge)out.push(rectanglePolygon({x0:edge,y0,x1:x0,y1}));edge=Math.max(edge,x1);}
  if(edge<width)out.push(rectanglePolygon({x0:edge,y0,x1:width,y1}));
 }
 return out;
}

function scopeEnvelopeCeilings(scope,width,height){
 const snapshots=[],seen=new Set(),domains=new Set();if(scope?.originalSourceRegions)snapshots.push(scope.originalSourceRegions);
 let domain=scope?.sourceRegionCeiling??scope?.sourceRegionDomain?.ceiling;
 while(domain){if(domains.has(domain)||domains.size>=256)throw new TypeError('Invalid source-region envelope ceiling chain.');domains.add(domain);snapshots.push(domain.snapshot??domain);domain=domain.ceiling;}
 return snapshots.flatMap(snapshot=>{
  if(snapshot.width!==width||snapshot.height!==height||typeof snapshot.enabled!=='boolean'||!['whole','selected'].includes(snapshot.positiveMode)||!Array.isArray(snapshot.zones)||scope.sourceSha256&&snapshot.sourceSha256!==scope.sourceSha256)throw new TypeError('The envelope ceiling belongs to another source.');
  const signature=JSON.stringify(snapshot);if(seen.has(signature))return[];seen.add(signature);
  return[{polygons:!snapshot.enabled||snapshot.positiveMode==='whole'?[rectanglePolygon({x0:0,y0:0,x1:width,y1:height})]:snapshot.zones.filter(zone=>zone.enabled&&zone.kind==='acquisition').map(zone=>zone.polygon??rectanglePolygon(zone)),exclusions:snapshot.enabled?snapshot.zones.filter(zone=>zone.enabled&&zone.kind==='exclusion').map(zone=>zone.polygon??rectanglePolygon(zone)):[]}];
 });
}

/** Derived crop frame of admitted native pixels. It is never an acquisition,
 * a selectable zone, or a replacement for the exact exclusion polygons. */
export function scientificScopeEnvelope(scope,{width=scope?.width,height=scope?.height}={}){
 const regions=(scope?.regions??[]).filter(region=>!region.envelope&&region.enabled!==false),polygons=regions.map(region=>region.polygon??rectanglePolygon(region));
 const exclusions=(scope?.excluded??[]).filter(region=>region?.enabled!==false).map(region=>Array.isArray(region)?region:region.polygon??rectanglePolygon(region));
 const {rect,countIncluded}=sourceRegionPixelEnvelope({width,height,polygons,exclusions,ceilings:scopeEnvelopeCeilings(scope,width,height)});
 return rect?{...rect,polygon:rectanglePolygon(rect),envelope:true,derived:true,role:'source-envelope',countIncluded}:null;
}

export function batchPairRegions(regions,{width,height,scientificScope}={}){
 const invalid=message=>{throw Object.assign(Error(message),{code:'BATCH_PAIR_REQUIRED',details:{requiredRegions:2,width,height}});};
 if(!Array.isArray(regions)||regions.length!==2)invalid('EfficientLoFTR nécessite exactement deux rectangles distincts. Préparez la paire dans Images.');
 const pair=regions.map(r=>{
  if(!r||r.envelope||![r.x0,r.y0,r.x1,r.y1].every(Number.isSafeInteger)||r.x0<0||r.y0<0||r.x1-r.x0<8||r.y1-r.y0<8||width!==undefined&&r.x1>width||height!==undefined&&r.y1>height)invalid('Paire EfficientLoFTR invalide : deux rectangles réels de 8 pixels minimum, à l’intérieur de l’image, sans enveloppe.');
  return {x0:r.x0,y0:r.y0,x1:r.x1,y1:r.y1};
 });
 if(JSON.stringify(pair[0])===JSON.stringify(pair[1]))invalid('Les deux rectangles EfficientLoFTR doivent être distincts.');
 if(scientificScope){
  const intersection=(poly,r)=>{const clipped=clipPolygon(poly.map(([x,y])=>[x-r.x0,y-r.y0]),r.x1-r.x0,r.y1-r.y0);return clipped.length>0;};
  const polygon=r=>r.polygon??[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]];
  const graphs=(scientificScope.panels?.panels??[]).filter(p=>p.policyHint==='non-acquisition'||['Graphs','Flow Cytometry'].includes(p.label)).map(p=>polygon({x0:p.rectangle[0],y0:p.rectangle[1],x1:p.rectangle[2],y1:p.rectangle[3]}));
  for(const r of pair){if(!scientificScope.regions.some(acquisition=>intersection(polygon(acquisition),r)))invalid('Chaque rectangle EfficientLoFTR doit couvrir une acquisition réelle préparée.');if(graphs.some(graph=>intersection(graph,r)))invalid('Une paire EfficientLoFTR ne peut pas inclure un panneau de graphique ou de schéma.');}
 }
 return pair;
}
export function batchPairSelection(image,regions,source='manual'){
 if(!['manual','detected','selected-panels'].includes(source)||typeof image.hash!=='string')throw Object.assign(Error('Identité de paire invalide.'),{code:'BATCH_PAIR_REQUIRED'});
 return {pixelHash:image.hash,width:image.width,height:image.height,source,regions:batchPairRegions(regions,{width:image.width,height:image.height,scientificScope:image.preparation})};
}
