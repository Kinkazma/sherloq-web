import "../../runtime-context.js?v=0.33.3";
let memory,kernel;
self.onmessage=async({data:job})=>{
 try{
  const {module,pages,buffer,params,offset}=job;
  if(module){
   memory=new WebAssembly.Memory({initial:pages,maximum:pages});
   kernel=(await WebAssembly.instantiate(module,{env:{memory}})).exports.solve;
  }
  new Uint8Array(memory.buffer,65536,offset).set(new Uint8Array(buffer,0,offset));
  const [w,h,,,,,first,end]=params;
  const levels=new Uint32Array(buffer,offset,w*h);
  new Uint32Array(memory.buffer,65536+1048576,levels.length).set(levels);
  kernel(...params);
  levels.set(new Uint32Array(memory.buffer,65536+1048576+4*w*first,w*(end-first)),w*first);
  self.postMessage({buffer},[buffer]);
 }catch(e){self.postMessage({error:String(e)});}
};
