// A scatter scene is a projection of already-owned points. Keep the table,
// camera and presentation choices, never an old renderer or GPU buffer.
export function createSceneResidency({read,detach,drain,project,notify}){
 let saved=null,waking=null;
 const matches=(a,b)=>a&&b&&a.kind===b.kind&&a.revision===b.revision&&a.source===b.source;
 function snapshot(){
  const s=read();
  if(!s)return null;
  if(matches(saved,s))return {kind:s.kind,sleeping:true,bytes:0};
  if(!s.canvasHost||!s.bytes||!s.ready)return null;
  let bytes=s.bytes;
  for(const canvas of s.canvasHost.querySelectorAll('canvas'))bytes+=4*canvas.width*canvas.height;
  return {kind:s.kind,sleeping:false,bytes,camera:s.camera,rasterCamera:s.rasterCamera,count:s.count};
 }
 function park(){
  if(waking||saved)return;
  const s=read();
  if(!s?.ready||!s.canvasHost||!s.bytes)return;
  // Do not save s, even indirectly. It still points at the live scene.
  const ticket={kind:s.kind,source:s.source,revision:s.revision,rasterCamera:s.rasterCamera};
  const bytes=snapshot().bytes;
  saved=ticket;
  try{detach(ticket.kind);}catch(e){saved=null;throw e;}
  return drain().then(()=>bytes);
 }
 function resume(valid){
  if(waking)return waking;
  const ticket=saved;
  if(!ticket||!valid())return;
  const live=()=>ticket===saved&&matches(ticket,read());
  const task=Promise.resolve().then(async()=>{
   await drain();
   if(!live()||!valid())return;
   await project(ticket);
   if(live()&&read().ready)saved=null;
  }).catch(e=>{if(live())notify(e);}).finally(()=>{if(task===waking)waking=null;});
  waking=task;
  return task;
 }
 return {get sleeping(){return !!saved;},get waking(){return !!waking;},snapshot,park,resume,reset(){saved=null;waking=null;}};
}
