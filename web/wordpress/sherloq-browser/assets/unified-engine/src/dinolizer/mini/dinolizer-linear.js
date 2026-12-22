// FP32 specialisations measured on macOS. Some browsers expose no
// architecture on Mac. Keep the compact path for other platforms and for
// explicit rollback. This selector has no impact on the model manifest.
export function platform(adapter,agent){
  if(!/Macintosh/.test(agent))return 'compact';
  if(/Firefox\//.test(agent)&&(!adapter.vendor||adapter.vendor==='apple'))return 'firefox';
  if(adapter.vendor!=='apple')return 'compact';
  if(/(?:Chrome|Chromium)\//.test(agent))return 'chromium';
  if(/AppleWebKit\//.test(agent))return 'webkit';
  return 'compact';
}
// Input rows are independent except for attention inside each window.
// The two rank-64 LoRA products share their dispatch along Z, not weights.
// Each profile uses ordinary WebGPU limits and FP32 storage and accumulation.
const wideRows={R:96,r:12,prefetch:1};
const schedules={
  chromium:{
    main:{r:8,b:8,prefetch:1,plain:1},qkv:wideRows,expand:wideRows,paired:true
  },
  firefox:{
    main:{R:32,r:8,b:8,unroll:2,transpose:1,prefetch:1},paired:true
  },
  webkit:{
    main:{direct:1,r:8,b:4,cut:1,plain:1},paired:true
  }
};
export function schedule(profile){
  const native=schedules[profile];
  // Mini stores QKV and expand weights in 64-column panels. The direct
  // reader has no panel staging. Reuse the existing packed pair for these
  // two products whenever the native schedule lacks a compatible reader.
  if((profile==='compact'&&!native)||native?.main?.direct)
    return {...native,paired:true,qkv:wideRows,expand:wideRows};
  return native??null;
}

// Specialised FP32 products. The shape and the dispatch are constructed
// together so that all row, column and K tails are accounted for in storage.
// R,C are the output block dimensions, r,c are results per invocation.
// b is the K step in scalar elements. All products keep increasing K order.
const lines=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('\n');
export function linear(S,id,{k,n,kind},options,pair=false,batch=1){
 const P=S.PAD;
 if(globalThis.studyTile&&['qkv','project','expand','reduce'].includes(id)){
   const tile=globalThis.studyTile;
   if(tile==='wide')options={...options,C:128,c:8};
   else if(tile==='square')options={...options,R:64,r:8,C:128,c:8};
   else if(tile==='narrow')options={...options,C:96,c:8};
   else throw Error('Unknown mixed geometry');
 }
 const {r=4,c=4,R=64,C=64,b=16,unroll=1,transpose=0,
        plain=0,direct=0,prefetch=0,cut=0}=options;
 const J=c/4,w=C/c,h=R/r,L=w*h,na=R*b/4,nb=b*C/4;
 const heads=['values','attn'].includes(kind),paired=pair&&['up','down'].includes(id);
 const z=heads?12:paired?2:1;
 const M=heads?P:P*batch;
 const A=batch*P*k/4*(paired&&id==='down'?1:z),B=k*n/4*(heads?12*batch:1),D=batch*P*n/4*z;
 // The last real key is 1300. Compact zeroes the rest before PV.
 // Only barrier-free kernels may return early on storage padding.
 const finish=cut&&kind==='values'?1304:k;
 if(P%R||n%C||R%r||C%c||L>256||c%4||b%4||finish%(b)||
    (!direct&&(na+nb)>1024)||b%(4*unroll)||(kind==='qkv'&&r%4)||
    (cut&&!direct))throw Error('Invalid DinoLizer FP32 geometry '+id);
 // Optional paired LoRA uses two Z planes and retains the two original
 // matrices, with a workgroup-uniform selection of the coefficient range.
 const layout=paired?['a','b','bv','+c']:['a','b','+c'];
 if(['bias','residual','gelu','qkv'].includes(kind))layout.push('bias');
 if(kind==='residual')layout.push('scale','skip');
 if(kind==='qkv'&&!globalThis.studyFold)layout.push('lq','lv');
 let header='alias V=vec4<f32>;\n'+S.bindings(...layout)+(kind==='gelu'?S.activation:'')+'\n';
 {
  const length={a:A,b:B,bv:B,c:D,bias:n/4,scale:n/4,skip:D,lq:M*192,lv:M*192};
  header=header.replace(/(\w+):array<V>;/g,(_,name)=>name+':array<V,'+length[name]+'>;');
 }
 if(paired)header+=`fn choose(i:u32,other:bool)->V{
   if(other){return bv[i];}
   return b[i];
 }\n`;
 const weight=expr=>paired?`choose(${expr},group.z==1u)`:`b[baseB+${expr}]`;
 const rc=(row)=>`(row+${row}u)`;
 const cc=(j)=>`(col+${j}u)`;
 function store(i,j){
   const col=cc(j),row=rc(i);
   const idx=kind==='values'?`${row}*192u+(group.z/12u*258048u+group.z%12u*16u)+${col}`:`baseC+${row}*${n/4}u+${col}`;
   let v=`acc${i}_${j}`;
   if(['bias','residual','gelu'].includes(kind))v=`(${v}+bias[${col}])`;
   if(kind==='gelu')v=`gelu(${v})`;
   if(kind==='residual')v=`skip[${idx}]+${v}*scale[${col}]`;
   return `c[${idx}]=${v};`;
 }
 function qkv(i,j){
  const vs=lines(4,q=>`let v${q}=select(V(0.0),acc${i+q}_${j}+bias[co],pos+${q}u<1301u);`);
  const emit=src=>globalThis.studyFold?lines(4,q=>`if(pos+${q}u<1301u){c[dst+${16*q}u]=v${q};}`):lines(4,q=>`if(pos+${q}u<1301u){c[dst+${16*q}u]=v${q}+${src}[aux+${192*q}u];}`);
  return `{
   let co=${cc(j)};let ro=${rc(i)};let pos=ro%1344u;
   ${vs}
   let head=((co/192u)*${batch}u+ro/1344u)*12u+co%192u/16u;let lane=co%16u;
   let dst=(head*1344u+pos)*16u+lane;
   let aux=ro*192u+co%192u;
   if(co<192u){
    ${emit('lq')}
   }else if(co<384u){
    let t=transpose(mat4x4<f32>(v0,v1,v2,v3));
    let offset=(head*64u+lane*4u)*336u+pos/4u;
    c[offset]=t[0];c[offset+336u]=t[1];c[offset+672u]=t[2];c[offset+1008u]=t[3];
   }else{
    ${emit('lv')}
   }
  }`;
 }
 const outputs=kind==='qkv'?lines(r/4,i=>lines(J,j=>qkv(4*i,j))):lines(r,i=>lines(J,j=>store(i,j)));
 const ax=(y,t)=>transpose?`(${t})*${R}u+(${y})`:`(${y})*${b/4}u+(${t})`;
 // In one workgroup every lane follows the same sequence of barriers. A
 // lane may prefetch its own inputs while others still consume the previous
 // panel. All lanes finish reading before any overwrite of the shared banks.
 function panel(){
   if(direct)return '';
   const reads=[],writes=[];
   function move(count,letter,source,target){
     for(let i=0;i<Math.ceil(count/L);i++){
       const local=letter+i;
       const t=`(tid+${i*L}u)`;
       const guard=(i+1)*L>count?`if(${t}<${count}u)`:'';
       const src=source(t),dst=target(t);
       if(prefetch)reads.push(`var ${local}=V(0.0);${guard}{${local}=${src};}`);
       writes.push(`${guard}{${dst}=${prefetch?local:src};}`);
     }
   }
   move(na,'pA',t=>`a[baseA+(gy*${R}u+${t}/${b/4}u)*${k/4}u+tile/4u+${t}%${b/4}u]`,
     t=>`sa[0u+${ax(t+'/'+b/4+'u',t+'%'+b/4+'u')}]`);
   move(nb,'pB',t=>weight(`(tile+${t}/${C/4}u)*${n/4}u+gx*${C/4}u+${t}%${C/4}u`),
     t=>`sb[0u+${t}]`);
   return [...reads,...(prefetch?['workgroupBarrier();']:[]),...writes,'workgroupBarrier();'].join('\n');
 }
 function step(){
  const loads=panel();
  const loop=b>4*unroll;
  const inner=lines(unroll,u=>{
   const t=loop?`(p+${u}u)`:u+'u';
   const readA=i=>direct?`a[baseA+${rc(i)}*${k/4}u+tile/4u+${t}]`:`sa[0u+${ax('ly+'+i+'u',t)}]`;
   const readB=(l,j)=>direct?weight(`(tile+${t}*4u+${l}u)*${n/4}u+${cc(j)}`):`sb[0u+(${t}*4u+${l}u)*${C/4}u+lx+${j}u]`;
   return `{
    ${lines(r,i=>`let va${i}=${readA(i)};`)}
    ${lines(4,l=>lines(J,j=>`let vb${l}_${j}=${readB(l,j)};\n`+lines(r,i=>{
      const v=`acc${i}_${j}`,x=`va${i}.${'xyzw'[l]}`,y=`vb${l}_${j}`;
      return plain?`${v}+=${x}*${y};`:`${v}=fma(V(${x}),${y},${v});`;
    })))}
   }`
  });
  return `{
   let tile=start+0u;
   ${loads}
   ${loop?`for(var p=0u;p<${b/4}u;p+=${unroll}u){${inner}}`:inner}
   ${direct||prefetch?'':'workgroupBarrier();'}
  }`;
 }
 const code=header+`
${direct?'':`var<workgroup> sa:array<V,${na}>;
var<workgroup> sb:array<V,${nb}>;`}
@compute @workgroup_size(${w},${h},1)
fn main(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_id) local:vec3u,
        @builtin(local_invocation_index) tid:u32){
 let gx=group.x;let gy=group.y;
 let ly=local.y*${r}u;let lx=local.x*${J}u;
 let row=gy*${R}u+ly;let col=gx*${C/4}u+lx;
 ${cut?'if(row%1344u>=1301u){return;}':''}
 ${cut&&kind==='attn'?'if(col>=326u){return;}':''}
 let baseA=${paired&&id==='down'?'0u':'group.z'}*${M*k/4}u;let baseB=group.z*${k*n/4}u;let baseC=group.z*${M*n/4}u;
 ${lines(r,i=>lines(J,j=>`var acc${i}_${j}=V(0.0);`))}
 for(var start=0u;start<${finish}u;start+=${b}u){
 ${step()}
 }
 ${outputs}
}`;
 return {code,axis:heads?2:1,dispatch:[n/C,P/R,z]};
}
