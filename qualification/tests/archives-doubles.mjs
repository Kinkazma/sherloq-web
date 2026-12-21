// No product import or graphical document. The mocks emit text tokens for
// RGB and PDF. ZIP structures, raw DEFLATE, CRC32 and SHA-256 are real.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crc32,deflateRawSync} from 'node:zlib';
import {exerciseArchives} from '../browser/archives.mjs';

const ids=['colors.pca','inspection.histogram','ela.classic','detail.gradient','ela.bitrate'];
const labels=['PCA en composantes principales','Histogramme des canaux','ELA classique',
  'Gradient de luminance','Analyse du dernier bit'];
const sha=x=>createHash('sha256').update(x).digest('hex');
const data=record=>new Blob([JSON.stringify(record)]);
const dimensions=new Map([[1,[1000,1000]],[10,[4000,2500]],[30,[6000,5000]]]);
function request(scenario='both',gradient='sobel',sizeMP=1){
  const params={scenario,gradient};
  if(scenario==='combined')params.sizes=[1,10,30];
  return {row:{kind:'archive',config:'batch.archive',operation:'batch.archive',runnable:true,
    id:'batch.archive-'+scenario+'-'+sizeMP+'mp',fixture:'color-chart',sizeMP,params},
    modes:['cpu'],timeout:30000};
}

function zip(files,fault){
  const payload=[],index=[];
  let offset=0;
  for(const [path,content] of files){
    const first=!offset,name=Buffer.from(path),raw=Buffer.from(content),compress=!path.endsWith('.png');
    const body=compress?deflateRawSync(raw):raw;
    const local=Buffer.alloc(30),central=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(0x800,6);
    local.writeUInt16LE(compress?8:0,8);
    local.writeUInt32LE(first&&fault==='crc'?0:crc32(raw),14);
    local.writeUInt32LE(body.length,18);
    local.writeUInt32LE(raw.length+Number(first&&fault==='size'),22);
    local.writeUInt16LE(name.length,26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20,4);
    local.copy(central,6,4,30);
    central.writeUInt32LE(offset,42);
    if(first&&fault==='local')local.writeUInt32LE(0,14);
    payload.push(local,name,body);
    index.push(central,name);
    offset+=local.length+name.length+body.length;
  }
  const directory=Buffer.concat(index),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.size,8);
  end.writeUInt16LE(files.size,10);
  end.writeUInt32LE(directory.length,12);
  end.writeUInt32LE(offset,16);
  return new Blob([...payload,directory,end]);
}

function fake(r,{fault,at=0}={}){
  const sizes=r.row.params.sizes??[r.row.sizeMP];
  const stats={batches:0,calls:[],steps:[],reads:0,releases:0,working:0,peak:0,params:[]};
  const store=new Map(),score={incomplete:false};
  const studies=sizes.map(size=>{
    const name='color-chart-'+size+'mp-112.png';
    const blob=new File(['original-token-'+size],name,{type:'image/png'});
    return {id:'s'+size,kind:'image',blob,name,status:'no-signal',completed:1,selected:1};
  });
  const images=sizes.map((size,index)=>{
    const [width,height]=dimensions.get(size);
    return {id:'i'+size,occurrences:[{studyId:studies[index].id}],selected:true,width,height,
      sourceSha256:sha('original-token-'+size),hash:sha('opaque-source-'+size),
      blob:studies[index].blob,state:'done',score,runs:[],resumeState:{id:1}};
  });
  const model={images,studies,results:studies,errors:[],startedAt:'start',finishedAt:'finish',
    resumePlan:{units:[]},artifacts:{keys:()=>store.keys(),get:path=>store.get(path),has:path=>store.has(path),
      snapshot:()=>({files:store.size,bytes:[...store.values()].reduce((s,b)=>s+b.size,0)}),
      dispose(){stats.steps.push('dispose');}},
    import:()=>({errors:[]}),clear(){stats.steps.push('clear');store.clear();model.images=[];model.studies=[];}};
  function analyze(recipe,slot,image){
    const {width,height,sourceSha256}=image;
    const {id,operation,kind,backend,params,signal}=recipe,stem='work/'+image.id+'-'+slot;
    const json=stem+'.json',png=stem+'.png',meta=stem+'-reprise.json';
    const signature=JSON.stringify({operation,params,signal,backend,view:null});
    const resumeEvidence={schema:'sherloq.batch-resume-evidence/1',version:1,width,height,
      pixelHash:image.hash,sourceSha256,recipeSignature:signature,files:{metadata:meta}};
    const provenance={originalSha256:sourceSha256};
    const run={operation,toolId:id,kind,signal,backend,params,effectiveParams:structuredClone(params),
      files:[json,meta],resumeEvidence,status:'done',provenance};
    const result={operation,status:'ok',provenance};
    if(id!=='inspection.histogram'){
      const owner=fault==='domain'?images[0]:image;
      store.set(png,new Blob(['method-'+owner.id+'-'+slot]));
      run.files.push(png);
    }else{
      const n=width*height;
      result.data={bins:Array.from({length:1024},(_,i)=>i%256?0:n),cumulative:Array(1024).fill(n)};
      if(fault==='histogram')result.data.bins[0]=0;
    }
    if(fault==='params'&&id==='ela.bitrate')run.effectiveParams.removed=2;
    store.set(json,data(result));
    store.set(meta,data({...resumeEvidence,files:undefined,entries:[]}));
    image.runs.push(run);
  }
  const api={
    catalogRecipe(id){return {id,operation:id,fr:labels[ids.indexOf(id)],kind:'view',
      params:id==='ela.bitrate'?{removed:1}:{},signal:{}};},
    createBatchImporter:()=>model,
    createBatchRunner({onProgress}){
      return {running:false,clear:()=>{stats.steps.push('unload');return fault!=='unload';},cancel(){},
        run(m,recipes){
          this.running=true;
          stats.batches++;
          m.configuration={recipes,options:{scientificFiltering:false}};
          let completed=0;
          for(const [index,recipe] of recipes.entries())for(const image of m.images){
            onProgress({phase:fault==='reuse'?'tool-reused':'tool',recipe,image:fault==='order'?images[0]:image});
            analyze(recipe,index,image);
            onProgress({phase:'pass-progress',completed:++completed,total:recipes.length*sizes.length});
          }
          stats.params=recipes.map(recipe=>recipe.params);
          this.running=false;
        }};
    },
    imageScore:()=>score,studyScores:()=>studies
  };
  const ports={
    inputs:row=>{
      const {blob,sourceSha256,width,height}=images[sizes.indexOf(row.sizeMP)];
      return {files:[blob],hashes:[sourceSha256],truths:[{fixture:'color-chart',width,height,
        seed:112,synthetic:true}]};
    },
    async raster(blob,expected,w,h){
      const token=await blob.text();
      assert.equal(sha(token),expected);
      assert.deepEqual([w,h],dimensions.get(w*h/1e6));
      stats.reads++;
      return sha(token.replace(/^encoded:/,''));
    },
    pdf:async(api,blob)=>[await blob.text()],
    async batchArchive(view,options){
      assert.deepEqual(options.imageExport,{format:'png',resize:false});
      const selected=view.configuration.recipes.map(recipe=>ids.indexOf(recipe.id));
      const fail=stats.calls.length===at?fault:null;
      stats.calls.push(selected);
      stats.peak=Math.max(stats.peak,++stats.working);
      const files=new Map(),conversions=[],photos=structuredClone(view.images);
      const documents=view.results.map(({blob,...fields})=>({...fields}));
      function add(role,path,raw,{width,height},owner){
        const encoded=role==='source'?raw:'encoded:'+raw+(fail==='pixels'&&role==='result'?'-changed':'');
        const c={schema:'sherloq.batch-image-conversion/1',files:{visual:path},role,bytes:encoded.length,
          originalSha256:sha(raw),encodedSha256:sha(encoded),sourceDimensions:[width,height],dimensions:[width,height],
          mime:'image/png',format:'png',lossless:true,pixelsPreserved:true,
          ...(role==='source'?{encodedSourcePreserved:true,scientificSourceCompatible:true}:{})};
        files.set(path,encoded);
        conversions.push(c);
        if(owner){owner.archivePath=path;owner.archiveSourceConversion=c;}
      }
      const selectedMethods=selected.map(i=>labels[i]+(i===3?' '+r.row.params.gradient:''));
      if(fail==='pdf')selectedMethods.pop();
      const lines=documents.map(doc=>doc.name+' images terminées 1/1');
      if(fail==='studies')lines.pop();
      files.set('rapport-SHERLOQ.pdf','SHERLOQ / TRAITEMENT PAR LOT. Rapport du lot. '+
        selectedMethods.join(' ')+' '+lines.join(' '));
      const keys=new Set(view.artifacts.keys());
      for(const [index,img] of photos.entries()){
        const token=await img.blob.text();
        add('document-image','documents/'+index+'.png',token,img,documents[index]);
        add('source','images/photo-'+index+'.png',token,img,img);
        for(const run of img.runs){
          for(const [i,path] of run.files.entries()){
            assert.ok(keys.delete(path));
            const png=path.endsWith('.png');
            const dest='resultats/'+(png?'images/':'donnees/')+'méthode-'+path.slice(5);
            const raw=await (await view.artifacts.get(path)).text();
            if(png)add('result',dest,raw,img);
            else files.set(dest,fail==='method'?'{}':raw);
            if(path===run.resumeEvidence.files.metadata)run.resumeEvidence.files.metadata=dest;
            run.files[i]=dest;
          }
        }
      }
      assert.equal(keys.size,0);
      const inventory={schema:'sherloq.batch/1',archiveLayout:'flat/1',errors:[],comparisons:[],archivedComparisons:[],
        startedAt:view.startedAt,finishedAt:view.finishedAt,configuration:view.configuration,
        imageExportSettings:options.imageExport,images:photos,studies:documents,archiveRasterConversions:conversions,
        resumePlan:fail==='context'?model.resumePlan:view.resumePlan};
      if(fail==='manifest')photos[0].runs[0].toolId='missing';
      if(fail==='swap')photos.reverse();
      if(fail==='foreign')photos[1].occurrences[0].studyId=documents[0].id;
      if(fail==='missing')documents.pop();
      if(fail==='cross')photos[2].runs[0].files[0]=photos[0].runs[0].files[0];
      if(fail==='rename')documents[1].name=documents[2].name;
      if(fail==='partial')documents[2].completed=0;
      if(fail==='conversion')conversions.at(-1).originalSha256=sha('incorrect');
      if(fail==='orphan')files.set('unused.json','{}');
      files.set('sherloq-batch.json',JSON.stringify(inventory));
      return {blob:zip(files,fail),cleanup(){
        stats.releases++;
        stats.working--;
        return fail!=='cleanup';
      }};
    }
  };
  return {api,ports,stats};
}
async function run(r,options){
  const {api,ports,stats}=fake(r,options);
  const base=await exerciseArchives(r,api,ports);
  const [mode]=base.results;
  assert.equal(base.elapsedMs-base.inputMs,mode.elapsedMs);
  assert.deepEqual(stats.steps,['unload','clear','dispose']);
  assert.equal(stats.batches,1);
  assert.equal(stats.working,0);
  assert.equal(stats.releases,stats.calls.length);
  assert.ok(stats.peak<=1);
  return {mode,a:mode.archive,stats,base};
}

export {ids,sha,dimensions,request,run,fake};
