// One document owns one update probe. Resource dialogs and result rendering
// contribute activity here instead of racing independent probe responses.
let active=0,frozen=false;
export const localActivityBusy=()=>active>0;
export const localActivityFrozen=()=>frozen;
export const setLocalActivityFrozen=value=>{frozen=!!value;};
export async function withLocalActivity(fn,{allowFrozen=false}={}){
 if(frozen&&!allowFrozen)throw Object.assign(Error('A local change is being activated; retry after it finishes.'),{code:'LOCAL_FROZEN'});
 active++;
 try{return await fn();}finally{active--;}
}

export function updateWorkerMessage(worker,message,{timeout=12000}={}){return new Promise((resolve,reject)=>{if(!worker)return reject(Error('Local service worker unavailable'));const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error('Local windows did not confirm update readiness'));},timeout);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();e.data?.ok?resolve(e.data):reject(Error(e.data?.error||'Local update rejected'));};worker.postMessage(message,[channel.port2]);});}
