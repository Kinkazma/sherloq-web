// An archive can contain several placements of one image. Its evidence is
// shared only inside that import, never by ordinal across independent ZIPs.
export async function withImportedFiles(artifacts,signal,operation){
 const fresh=new Map();
 async function write(source,target,produce){
  signal?.throwIfAborted();
  if(fresh.has(target)){
   if(fresh.get(target)===source)return;
   throw Error('Deux fichiers revendiquent le même résultat de lot.');
  }
  if(artifacts.has(target))throw Error('Un autre résultat de lot occupe déjà cet emplacement.');
  fresh.set(target,source);
  await produce();
  signal?.throwIfAborted();
 }
 try{
  signal?.throwIfAborted();
  return await operation(write);
 }catch(error){
  for(const path of fresh.keys()){
   try{await artifacts.delete(path);}
   catch(cleanup){if(Object.isExtensible(error))error.cleanupError??=cleanup;}
  }
  throw error;
 }
}

const holdsResults=record=>!!(record.runs?.length||record.finalDisplay||record.resultDisplay||record.resumeState);

// Keep the user's active selection, resumable work and controls when another
// archive refers to the same image. Never read or duplicate an existing NPZ.
export async function mergeImageAttempt(image,contextId,signal,load){
 const preserve=holdsResults(image);
 const draft={id:image.id,hash:image.hash,width:image.width,height:image.height};
 const branches=new Map();
 function destination(path){
  const nested=path.match(/^historique\/[^/]+\//)?.[0]??'';
  if(nested?!image.history?.length:!preserve)return path;
  if(!branches.has(nested))branches.set(nested,'historique/'+crypto.randomUUID()+'/');
  return branches.get(nested)+path.slice(nested.length);
 }
 await load(draft,destination);
 signal?.throwIfAborted();
 const {history=[],id,hash,width,height,...record}=draft;
 if(!preserve)Object.assign(image,record);
 else if(holdsResults(record)){
  const {restored,...attempt}=record;
  history.push({...attempt,engine:restored?.engine,configuration:restored?.configuration,
   archiveContextId:contextId,scientificallyReusable:false,restoredDiagnostics:true,
   archiveReason:'additional-imported-attempt'});
 }
 if(history.length)(image.history??=[]).push(...history);
}
// A SHERLOQ ZIP describes one linked set of placements, results and settings.
// Keep just references to replaced fields and the previous ends of lists.
// File bodies and existing scientific arrays are never copied for rollback.
function remember(target,fields){
 const all=fields==null,keys=fields??Object.keys(target);
 const values=new Map(),lengths=new Map();
 for(const key of keys){
  if(!Object.hasOwn(target,key))continue;
  const value=target[key];
  values.set(key,value);
  if(Array.isArray(value))lengths.set(value,value.length);
 }
 return ()=>{
  for(const key of all?Object.keys(target):keys)if(!values.has(key))delete target[key];
  for(const [key,value]of values)if(target[key]!==value)target[key]=value;
  for(const [list,length]of lengths)if(list.length>length)list.length=length;
 };
}

export async function withImportedArchive(model,contextFields,byHash,signal,load){
 const restore=remember(model,[...contextFields,'mixedImportedContexts','comparisons',
  'studies','images','archivedComparisons','importedBatchContexts','errors']);
 const touched=new Map();
 function watch(key,image){
  if(!touched.has(key))touched.set(key,image?remember(image):()=>byHash.delete(key));
 }
 try{
  return await withImportedFiles(model.artifacts,signal,async write=>{
   await load(write,watch);
   signal?.throwIfAborted();
  });
 }catch(error){
  for(const revert of touched.values())revert();
  restore();
  throw error;
 }
}
