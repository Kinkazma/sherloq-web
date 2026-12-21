// Serialized into the isolated page. A remote surface can still be fetching
// its visible tiles after the panel has published a report and gone idle.
// Count only the page's run messages. Never retain their payload or any reply.
export function trackRequests(probe){
  const visual=probe.visual;
  if(!visual||typeof Worker==='undefined')return;
  const proto=Worker.prototype;
  const saved=Object.getOwnPropertyDescriptor(proto,'postMessage');
  const end=Object.getOwnPropertyDescriptor(proto,'terminate');
  if(!saved?.configurable||!end?.configurable)return;
  const active=new Map();
  let runs=0,reads=0,pending=0,failed=0,baseline;
  const facts=()=>({runs,reads,failed});
  const observe=(worker,id,field)=>{
    let row=active.get(worker);
    if(!row){
      const ids=new Map();
      function finish(){
        worker.removeEventListener('message',answer,true);
        worker.removeEventListener('error',loss);
        worker.removeEventListener('messageerror',loss);
        active.delete(worker);
        if(!pending)visual.wake?.();
      }
      function loss(){
        failed+=ids.size;pending-=ids.size;ids.clear();finish();
      }
      function answer(ev){
        try{
          const data=ev.data;
          if(!data||data.fatal)return loss();
          if(!Object.hasOwn(data,'result')&&!Object.hasOwn(data,'value')&&!Object.hasOwn(data,'error'))return;
          for(const [key,which] of ids){
            if(data[which]!==key)continue;
            ids.delete(key);pending--;if(data.error)failed++;
            if(!ids.size)finish();
            return;
          }
        }catch{loss();}
      }
      worker.addEventListener('message',answer,true);
      worker.addEventListener('error',loss);
      worker.addEventListener('messageerror',loss);
      row={ids,loss};active.set(worker,row);
    }
    if(!row.ids.has(id)){row.ids.set(id,field);pending++;reads++;}
  };
  function post(message){
    const value=Reflect.apply(saved.value,this,arguments);
    try{
      if(['run','runExtensions'].includes(message?.method)||message?.action==='run'||
         ['analyze','analyzeBlob','analyzeNativeSource'].includes(message?.operation))runs++;
      const key=message?.method==='readDisplay'?'sequence':
        message?.action==='read-display'||message?.operation==='readDisplay'?'id':null;
      if(key&&(Number.isSafeInteger(message[key])||typeof message[key]==='string'&&message[key].length<=128))
        observe(this,message[key],key);
    }catch{} // Instrumentation must not turn a successfully sent command into a rejection.
    return value;
  }
  function terminate(){
    try{return Reflect.apply(end.value,this,arguments);}
    finally{active.get(this)?.loss();}
  }
  function stop(){
    if(proto.postMessage===post)Object.defineProperty(proto,'postMessage',saved);
    if(proto.terminate===terminate)Object.defineProperty(proto,'terminate',end);
    for(const row of active.values())row.loss();
  }
  try{
    Object.defineProperty(proto,'postMessage',{...saved,value:post});
    Object.defineProperty(proto,'terminate',{...end,value:terminate});
    visual.requests={pending:()=>pending,begin:()=>{baseline=facts();},stop,
      facts:()=>({runs:runs-(baseline?.runs??0),reads:reads-(baseline?.reads??0),
        failed:failed-(baseline?.failed??0),pending})};
  }catch{stop();}
}
