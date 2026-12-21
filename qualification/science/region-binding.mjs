// Only spatial windows travel with the observer. The full annotations stay
// off device. Each control uses the standard translation's two rectangles.
// [source x,y, target x,y, standard side]. All upper bounds are exclusive.
const layouts=new Map([
  ['camera',   [76,81,322,317,113]],
  ['chelsea',  [67,48,284,186,66]],
  ['coffee',   [90,64,378,248,88]],
  ['rocket',   [96,68,403,264,94]],
  ['cells',    [150,160,630,620,222]],
  ['field',    [345,276,1451,1071,384]],
  ['blot',     [150,160,630,620,222]],
  ['lossless', [76,81,322,317,113]]
]);
const models=new Set(['mgcfdn-mpdn-16-d90097900a00','mgcfdn-mpdn-gpu-concat-179a4275466a']);
const eq=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);

// Read the projection's own convention. analyzed=1 describes coverage, not
// unrestricted eligibility when a separate scientific scope was supplied.
function originalMpdn(m,sha,model,width,height){
  if(!models.has(m?.modelId)||model!=null&&m.modelId!==model||
      !eq(m.channel_order,['union_probability'])||m.threshold!==.5||
      m.threshold_rule!=='probability>0.5'||m.raw_filter_applied!==false||
      m.probability_interpolation!=='bilinear'||m.mask_interpolation!=='nearest')
    return 'metadata';
  const full=[0,0,width,height],zone=m.zones?.[0];
  if(m.sourceProvenance?.originalSha256!==sha||
      !Array.isArray(m.boxes)||m.boxes.length!==1||!eq(m.boxes[0],full)||
      !Array.isArray(m.zones)||m.zones.length!==1||!eq(zone?.bounds,full)||
      !eq(zone.origin,[0,0])||!eq(zone.analysis_shape,[1,256,256])||zone.kind!=='whole-image'||
      m.scientificScope!=null||m.scientificProjection!=null||m.strictProjection!=null||
      m.candidateFingerprint!=null||m.nativePipelines!=null||m.exclusions?.length)
    return 'domain';
}

export async function mpdnRegions(row,run,image,sha){
  const params=run.effectiveParams??run.params;
  if(row.operation!=='ai.clones.segmentation'||run.operation!==row.operation||
      row.config!=='segmentation-mgcfdn-mpdn'||params?.variant!=='mgcfdn-mpdn')return;
  const match=/^lab35-([a-z]+)-(control|translate|mirror|quarter|small)$/.exec(row.sample);
  if(!match||!layouts.has(match[1]))return;
  // makeInputs already uses this same registry for panel photographs.
  const {panelEntries}=await import('../port/registry.mjs');
  const entry=panelEntries.find(([id])=>id===row.sample);
  if(!entry)return;
  const [expected,,width,height]=entry[1];
  const p=run.provenance;
  if(sha!==expected||image.sourceSha256!==sha||image.width!==width||image.height!==height||
      p?.originalSha256!=null&&p.originalSha256!==sha||p?.scientificScope!=null||
      p?.analysisWindowMode!=null&&p.analysisWindowMode!=='one-native-whole-image'||
      run.scientificWindows!=null||run.preparation!=null||run.evidencePreparation!=null||
      run.sourceRegionDomain!=null||run.sourceRegionInputOrigin!=null||run.pairSelection!=null||
      image.preparation!=null||image.originalSourceRegions!=null||Object.keys(params).length!==1)
    return {omitted:'domain'};
  const model=p?.model?.id;
  const [x,y,u,v,standard]=layouts.get(match[1]),side=match[2]==='small'?17:standard;
  return {width,height,source:[x,y,x+side,y+side],target:[u,v,u+side,v+side],
    validate:m=>originalMpdn(m,sha,model,width,height)};
}
