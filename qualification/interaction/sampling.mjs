// Host only. A sampling interval is never a completion criterion. Keep a
// constant-size history even when the renderer takes hours to finish.
const finite=x=>Number.isFinite(x)&&x>=0&&x<=Number.MAX_SAFE_INTEGER;
const fraction=x=>finite(x)&&x<=1?x:null;
const boundary=s=>({
  ms:finite(s.ms)?s.ms:null,
  busy:s.busy===true||s.running===true||s.seenBusy===true,
  pending:s.pending===true||s.preparing===true||s.preview===true,
  progress:fraction(s.progress)
});
export function sampleHistory(){
  let first,last,count=0,busy=0,pending=0,min=null,max=null;
  return {
    add(sample){
      last=boundary(sample);
      first??=last;
      busy+=Number(last.busy);pending+=Number(last.pending);
      for(const value of [last.progress,fraction(sample.low),fraction(sample.peak)])if(value!==null){
        min=Math.min(min??1,value);max=Math.max(max??0,value);
      }
      return ++count;
    },
    get count(){return count;},
    attach(values){
      return count?{...values,samples:{count,busy,pending,min,max,first,last}}:values;
    }
  };
}

// The optional first milestones survive a loss of contact. The final reading
// carries the full sample count, including those same milestones.
export async function untilSignal(read,emit,limit=1){
  const history=sampleHistory();
  for(;;){
    const observation=await read(history.count);
    if(observation.signal!=='sample')return history.attach(observation);
    if(history.add(observation)<=limit&&emit)await emit(observation);
  }
}

// Serialized by Playwright, with no imported binding in the page. A changed
// DOM wakes the reader immediately. The timer only polls controller flags
// that can change without painting (also in a throttled, background page).
function readInterval(reader,{args,interval}){
  return new Promise((resolve,reject)=>{
    const start=performance.now();
    let timer,frame,observer,armed=false,peak=null,low=null;
    function clear(){
      clearTimeout(timer);
      if(frame!=null)cancelAnimationFrame(frame);
    }
    // A Playwright action can reject after its DOM event has fired. Observe
    // the same owned controller before handing the page back for teardown.
    function release(){
      const record=reader.ownedPanel?.(),ctrl=record?.controller,s=ctrl?.snapshot?.();
      const busy=!!(ctrl?.busy||s?.busy||record?.originalRegions?.busy||s?.sherloqScheduling?.active||
        s?.sherloqScheduling?.pending);
      const preparing=!!(ctrl?.importing||ctrl?.previewPreparationBusy||!record?.error&&
        !/^(erreur\b|annul|échec|analyse suspendue)|cliquez sur calculer/i.test(s?.status??'')&&
        (record?.loading||s?.previewPending));
      return !record?.closed&&(busy||preparing)?{pending:true,busy,preparing,progress:s?.progress}:{values:{}};
    }
    function tick(){
      try{
        clear();
        const answer=args.release?release():reader.read(args);
        if(!answer?.pending){observer?.disconnect();resolve(answer);return;}
        const p=answer.progress;
        if(Number.isFinite(p)&&p>=0&&p<=1){peak=Math.max(peak??0,p);low=Math.min(low??1,p);}
        if(performance.now()-start>=interval){
          observer?.disconnect();
          resolve({signal:'sample',busy:answer.busy,preparing:answer.preparing,progress:p,low,peak});
          return;
        }
        if(!armed){
          armed=true;
          if(typeof requestAnimationFrame==='function')frame=requestAnimationFrame(tick);
          const root=globalThis.labWorkspace?.state?.documents?.get(args.id)?.panel?.shadowRoot;
          if(root?.nodeType&&typeof MutationObserver==='function'){
            observer=new MutationObserver(tick);
            for(const id of ['status','progress','provenance']){
              const el=root.getElementById(id);
              if(el)observer.observe(el,{subtree:true,attributes:true,childList:true,characterData:true});
            }
          }
        }
        timer=setTimeout(tick,150);
      }catch(error){clear();observer?.disconnect();reject(error);}
    }
    tick();
  });
}

export async function finishPending(handle,doc){
  if(!handle||doc?.status!=='failed')return;
  try{
    const tail=await settledReading(handle,{release:true});
    if(tail?.samples)doc.releaseSamples=tail.samples;
  }catch{doc.releaseUnconfirmed=true;}
}

export async function settledReading(handle,args){
  const start=performance.now(),history=sampleHistory();
  for(;;){
    const result=await handle.evaluate(readInterval,{args,interval:10000});
    if(result?.signal!=='sample')return result?history.attach(result.values):null;
    history.add({...result,ms:performance.now()-start});
  }
}

// Receiver only. A strict historical schema may omit this extension. Strip
// only a validated history, never an arbitrary object or another field.
export function reading(item){
  if(!Object.hasOwn(item,'samples'))return item;
  const {samples:s,...result}=item;
  const integer=x=>Number.isSafeInteger(x)&&x>=0&&x<=s.count;
  const validPoint=p=>p&&Object.keys(p).length===4&&(p.ms===null||finite(p.ms))&&
    typeof p.busy==='boolean'&&typeof p.pending==='boolean'&&
    (p.progress===null||s.min!==null&&fraction(p.progress)!==null&&s.min<=p.progress&&p.progress<=s.max);
  if(!s||Object.keys(s).length!==7||!integer(s.count)||s.count<1||!integer(s.busy)||!integer(s.pending)||
     !(s.min===null&&s.max===null||fraction(s.min)!==null&&fraction(s.max)!==null&&s.min<=s.max)||
     !validPoint(s.first)||!validPoint(s.last)||
     (s.first.ms!==null&&s.last.ms!==null&&s.first.ms>s.last.ms))throw Error('Invalid sampling counters');
  for(const key of ['busy','pending']){
    const n=Number(s.first[key])+Number(s.last[key]);
    if(s.count===1?s[key]*2!==n:s[key]<n||s[key]>s.count-2+n)throw Error('Invalid sampling endpoints');
  }
  if(s.count===1&&(s.first.ms!==s.last.ms||s.first.progress!==s.last.progress))
    throw Error('Inconsistent singleton');
  return result;
}
