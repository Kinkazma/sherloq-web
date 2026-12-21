import "../../runtime-context.js?v=0.33.3";
import {denseDescriptorShape} from './dense-math.js';
import {preparePagedSift} from './dense-paged-sift.js';
import {preparePagedEligibility} from './dense-paged-regions.js';
import {checkAbort,requireValue} from './errors.js';
import {cleanupDenseOwners,denseConstructionOwner,retireDenseOwners} from './dense-owner-retirement.js';

// Keep the strict view as the sole authority on readable RGB windows.
// A kernel can ask for more pixels than the original decoder admits at once.
function strictSurface(view,metrics){
  const {width,height}=view.domain;
  const limit=Math.min(view.maxReadPixels??8192,65536);
  requireValue(Number.isSafeInteger(limit)&&limit>0,'Invalid strict source window');
  return {
    descriptor:{format:'rgb8',width,height},
    async readWindowInto(rect,data,{signal,reserve}){
      const step=Math.max(1,Math.floor(limit/rect.width));
      for(let y=0;y<rect.height;y+=step){
        const rows=Math.min(step,rect.height-y);
        for(let x=0;x<rect.width;x+=limit){
          checkAbort(signal);
          const cols=Math.min(limit,rect.width-x);
          const part=await view.readWindow({x:rect.x+x,y:rect.y+y,width:cols,height:rows},
            {signal,reserve});
          try{
            const p=part.pixels;
            requireValue(p.width===cols&&p.height===rows&&p.data.length===cols*rows*3,
              'Native RGB grid changed while preparing SIFT');
            data.set(p.data,3*(y*rect.width+x));
            metrics.readPixels+=cols*rows;
          }finally{await part.release();}
        }
      }
      checkAbort(signal);
      return {pixels:{data:data.subarray(0,rect.width*rect.height*3),
        width:rect.width,height:rect.height},release(){}};
    }
  };
}

// A single full context has exactly the same histogram and texture support
// as the paged kernel. Never bridge two windows, an exclusion or a hole.
export async function compactStrictSift({view,domain,pass,texture,regions},options){
  if(pass.method!==1||!options.streamDenseDescriptors||options.workerFactory||
      regions?.length||view?.domain?.fingerprint!==domain?.fingerprint)return null;
  const {budget,signal,onRetirementOwner}=options;
  const {width,height,origin}=view.domain;
  const {patch,targetPatch,reflection,quarterTurn}=pass;
  const support=Math.max(patch,targetPatch),dual=reflection||patch!==targetPatch;
  if(Math.min(width,height)<=3*support||(patch-targetPatch)%2)return null;
  const shape=denseDescriptorShape(width,height,1,support);
  const n=shape.width*shape.height;
  if(!Number.isSafeInteger(n)||n>0x7fffffff||
      n*512*(dual?2:1)<=budget.limit-budget.active-budget.retained)return null;
  let rect;
  for(const window of view.admittedRectangles()){
    if(rect||window.x!==0||window.y!==0||window.width!==width||window.height!==height)
      return null;
    rect=window;
  }
  if(!rect)return null;
  checkAbort(signal);
  const owners=[],owner=denseConstructionOwner(owners,{onRetirementOwner},
    ()=>retireDenseOwners(owners));
  // Both preparers can publish their owner before the final result. A
  // checkpoint and its completed view share a single retirement function.
  const retain=state=>{
    if(!owners.some(p=>p===state||p.dispose===state.dispose))owners.push(state);
  };
  let published=false,primary;
  try{
    const metrics={readPixels:0,preparedCentres:n,contextCount:1,unavailableContexts:0,
      descriptorStorage:'paged-sift-histograms'};
    const image={surface:strictSurface(view,metrics)};
    const eligibility=await preparePagedEligibility(image,{...options,method:1,
      patch,targetPatch,texture,onCheckpoint:retain});
    retain(eligibility);
    const make=async(patch,mirror)=>{
      const bank=await preparePagedSift(image,{...options,patch,support,mirror:!!mirror,
        quarter:!!quarterTurn,fullBounds:false,onCheckpoint:retain,ownedCheckpoint:true});
      retain(bank);
      requireValue(bank.viewWidth===shape.width&&bank.viewHeight===shape.height,
        'Compact SIFT grid differs from strict context');
      return bank;
    };
    const first=await make(patch,false),second=dual?await make(targetPatch,reflection):first;
    checkAbort(signal);
    const fragments=[{...rect,bounds:[0,0,width,height],
      originalBounds:[...origin,origin[0]+width,origin[1]+height],status:'prepared',reason:null,
      requestedPatch:patch,targetPatch,support,descriptorStorage:metrics.descriptorStorage,
      descriptorBounds:[0,0,shape.width,shape.height],nativeShape:{...shape},
      sourceCentreOrigin:[shape.shift,shape.shift]}];
    metrics.storedBytes=first.metrics.storedBytes+(dual?second.metrics.storedBytes:0);
    metrics.workers=Math.max(first.metrics.workers,second.metrics.workers);
    // Candidate and diversity masks are intersected when the context is
    // matched, just as on the paged route. No additional n-byte coverage.
    const result={...shape,first,second,mask:eligibility.mask,metrics,fragments,dispose:owner.dispose};
    owner.publish();published=true;
    return result;
  }catch(error){primary=error;throw error;}
  finally{if(!published)await cleanupDenseOwners(()=>owner.dispose(),{failed:true,primary});}
}
