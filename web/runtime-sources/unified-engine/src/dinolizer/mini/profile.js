// Only imported inside this model's isolated module worker.
export const identity={"name":"DinoLizer Mini","stride":256,"weights":"6cca13e40a5fb45c97d0422f817e761e4a75a0e88c7552c1a41433e0aff09735","checkpoint":"96cb26f2536919d67b75a5aff195b683a1d8590fe596e6f1260ab7950883e2a2","bytes":100758784,"precision":"FP8 E4M3 / FP16 / FP32"};
Object.assign(globalThis,{"studyPack":true,"studyPackedFile":true,"studyPackedQKV":true,"studyActivations":true,"atlasQuant":"fp8","atlasWeights":{"fp8":{"sha":"6cca13e40a5fb45c97d0422f817e761e4a75a0e88c7552c1a41433e0aff09735","bytes":100758784}},"panelStride":256});
const req=GPUAdapter.prototype.requestDevice,compile=GPUDevice.prototype.createShaderModule,proof=[];
  let half=true;
  let mixed='segmented';
  GPUAdapter.prototype.requestDevice=function(o){
    if(half&&!this.features.has('shader-f16'))throw Error('Native shader-f16 unavailable');
    return req.call(this,half?{...o,requiredFeatures:[...new Set([...(o?.requiredFeatures||[]),'shader-f16'])]}:o);
  };
  GPUDevice.prototype.createShaderModule=function(d){
    let s=d.code;
    if(half&&!d.label?.startsWith('Precise ')&&s.includes('var acc0_0=V(0.0);')&&s.includes('for(var start=0u;')){
      const keys=[...s.matchAll(/var (acc\d+_\d+)=V\(0\.0\);/g)].map(m=>m[1]);
      if(!keys.length)throw Error('Accumulator geometry');
      s=s.replace('alias V=vec4<f32>;','enable f16;\nalias H=vec4<f16>;\nalias V=vec4<f32>;');
      s=s.replace(/var<workgroup> (s[ab]):array<V,/g,'var<workgroup> $1:array<H,')
         .replace(/(s[ab]\[[^\n;]+?\])=([^;]+);/g,'$1=H($2);');
      const start=s.indexOf('for(var start=0u;'),open=s.indexOf('{',start);
      if(start<0||open<0)throw Error('K loop');
      let end=open+1,depth=1;
      while(depth&&end<s.length){depth+=s[end]==='{'?1:s[end]==='}'?-1:0;end++}
      if(depth)throw Error('Unmatched K loop');
      let body=s.slice(open+1,end-1);
      body=body.replace(/let (v[ab]\d+(?:_\d+)?)=([^;]+);/g,'let $1=H($2);')
        .replace(/\bacc(\d+_\d+)\b/g,'hacc$1').replace(/fma\(V\(va/g,'fma(H(va');
      const init=keys.map(k=>'var h'+k+'=H(0.0);').join('\n'),add=keys.map(k=>k+'+=V(h'+k+');').join('\n');
      if(mixed==='long'){
        s=s.slice(0,start)+init+'\n'+s.slice(start,open+1)+body+s.slice(end-1,end)+'\n'+add+s.slice(end);
      }else if(mixed==='block64'){
        const loop=s.slice(start,open+1);
        const spec=loop.match(/start<(\d+)u;start\+=(\d+)u/);
        if(!spec)throw Error('Missing K bounds');
        const period=Math.max(1,Math.floor(64/Number(spec[2])))*Number(spec[2]);
        const flush=keys.map(k=>k+'+=V(h'+k+');h'+k+'=H(0.0);').join('\n');
        body+='\nif((start+'+spec[2]+'u)%'+period+'u==0u || start+'+spec[2]+'u>='+spec[1]+'u){'+flush+'}';
        s=s.slice(0,start)+init+'\n'+loop+body+s.slice(end-1);
      }else{
        s=s.slice(0,open+1)+init+'\n'+body+'\n'+add+s.slice(end-1);
      }
      if(globalThis.studyPack&&/^DinoLizer (down|up|qkv|project|expand|reduce)$/.test(d.label)){
        const before=s;
        s=s.replace(/(\b(?:b|bv):array<)V,/g,'$1H,')
          .replace(/(fn choose\([^)]*\)->)V/g,'$1H')
          .replace(/(var pB\d+=)V\(0.0\)/g,'$1H(0.0)');
        if(before===s)throw Error('Missing packed weights '+d.label);
      }
      if(globalThis.studyActivations){
        const name=d.label?.replace('DinoLizer ','');
        if(['expand','values'].includes(name)){
          const before=s;s=s.replace(/(\bc:array<)V,/g,'$1H,').replace(/(\bc\[[^\]]+\])=([^;]+);/g,'$1=H($2);');
          if(before===s)throw Error('Missing packed output '+name);
        }
        if(['expand','down','qkv','project','reduce'].includes(name)){
          const before=s;s=s.replace(/(\ba:array<)V,/g,'$1H,').replace(/(var pA\d+=)V\(0.0\)/g,'$1H(0.0)');
          if(before===s)throw Error('Missing packed input '+name);
        }
      }
      if(globalThis.studyPackedQKV){
        const name=d.label?.replace('DinoLizer ','');
        if(['qkv','down'].includes(name)){
          const before=s;s=s.replace(/(\bc:array<)V,/g,'$1H,').replace(/(\bc\[[^\]]+\])=([^;]+);/g,'$1=H($2);');
          if(before===s)throw Error('Missing packed output '+name);
        }
        if(['attention','up'].includes(name)){
          s=s.replace(/(\ba:array<)V,/g,'$1H,').replace(/(var pA\d+=)V\(0.0\)/g,'$1H(0.0)');
        }
        if(['attention','values'].includes(name)){
          s=s.replace(/(\bb:array<)V,/g,'$1H,').replace(/(var pB\d+=)V\(0.0\)/g,'$1H(0.0)');
        }
      }
      proof.push(d.label??'linear');
    }
    return compile.call(this,{...d,code:s});
  };

