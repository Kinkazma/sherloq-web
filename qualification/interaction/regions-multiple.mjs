import {isDeepStrictEqual as same} from 'node:util';
import {begin,runRegions,readZones,validGesture,validDocument} from './regions-handles.mjs';

const probes=[[99,120],[100,120],[199,220],[200,220],[325,315],
  [399,379],[400,380],[479,429],[480,430],[799,799],[800,799]];
async function traverse(runtime){
  const {open,editor,drag,coordinates,history}=await begin(runtime,probes);
  await open('acquisition','positive');
  await drag('main-draw',[100,120],[800,800]);
  await coordinates('main',[100,120,700,680]);
  await editor('exclusion','exclude');
  await drag('first-draw',[200,220],[400,380]);
  await coordinates('first',[200,220,200,160]);
  await drag('second-draw',[320,310],[480,430]);
  await coordinates('second',[320,310,160,120]);
  await editor('delete','deleted');
  await editor('undo','undo-delete');
  await editor('redo','redo-delete');
  await editor('undo','restore-second');
  await editor('save','committed');
  await history('undo','parent-undone');
  await history('redo','parent-redone');
}

export const regionsMultiple=(page,note)=>runRegions(page,note,'regions-multiple',traverse);

// Receiver only. Check the overlap once, including exclusive right/bottom
// edges. Do not compare region fingerprints made in different sessions.
export function verifyRegionsMultiple(doc){
  try{
    const f=readZones(doc,'regions-multiple',probes,
      'positive-draft main-draw-gesture main-draw-events main-draw main-request main exclude '+
      'first-draw-gesture first-draw-events first-draw first-request first '+
      'second-draw-gesture second-draw-events second-draw second-request second '+
      'deleted undo-delete redo-delete restore-second committed parent-undone parent-redone');
    if(!f||!validDocument(f.original,probes)||f['positive-draft'].tool!=='acquisition'||
       f['positive-draft'].count!==0||f.exclude.tool!=='exclusion')return false;
    const zones=[];
    for(const [label,x,y,w,h] of [['main',100,120,700,680],['first',200,220,200,160],['second',320,310,160,120]]){
      const box=[x,y,x+w,y+h],kind=label==='main'?'acquisition':'exclusion';
      zones.push({kind,enabled:true,box});
      if(!validGesture(f,label+'-draw',[x,y],[x+w,y+h])||
        !same(f[label+'-request'].coordinates,[x,y,w,h])||!same(f[label].coordinates,[x,y,w,h]))return false;
      for(const row of [f[label+'-draw'],f[label]])
        if(row.tool!==kind||row.acquired!==1||row.count!==zones.length||row.excluded!==zones.length-1)return false;
    }
    for(const [k,count] of [['deleted',2],['undo-delete',3],['redo-delete',2],['restore-second',3]]){
      const step=f[k];
      if(step.count!==count||step.excluded!==count-1||step.acquired!==1||
         step.undo!==true||step.redo!==(count===3))return false;
    }
    const pixels=700*680-200*160-160*120+80*70;
    const a=f.committed,b=f['parent-undone'],c=f['parent-redone'];
    return validDocument(a,probes,zones,pixels)&&validDocument(b,probes)&&validDocument(c,probes,zones,pixels)&&
      a.sourceFingerprint===c.sourceFingerprint&&b.sourceFingerprint===f.original.sourceFingerprint&&
      a.sourceFingerprint!==b.sourceFingerprint&&f.original.revision<a.revision&&a.revision<b.revision&&
      b.revision<c.revision&&a.undo===true&&b.redo===true&&c.undo===true&&c.redo===false;
  }catch{return false;}
}
