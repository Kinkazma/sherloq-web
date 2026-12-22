function replaceExactly(code,from,to){
  if(code.split(from).length!==2)throw Error('Unexpected FP8 shader '+from);
  return code.replace(from,()=>to);
}

// Load several adjacent panels into workgroup memory before synchronizing.
// The mixed shader hook wraps the 'start' loop in a separate FP16 partial sum
// on every iteration. Keep its original arithmetic width even when b is larger.
function grouped(code,k,physical,logical,unroll){
  const inner=logical/4, outer=physical/4;
  if(!globalThis.studyPack||physical%logical||physical<=logical||inner%unroll)throw Error('Invalid FP8 panel widths');
  code=replaceExactly(code,`for(var start=0u;start<${k}u;start+=${physical}u){`,
                           `for(var panel=0u;panel<${k}u;panel+=${physical}u){`);
  code=replaceExactly(code,'let tile=start+0u;','let tile=panel+0u;');
  const p=`for(var p=0u;p<${outer}u;p+=${unroll}u){`;
  const begin=code.indexOf(p);
  if(begin<0)throw Error('Missing K subloop');
  let end=begin+p.length,depth=1;
  while(end<code.length&&depth){depth+=Number(code[end]==='{')-Number(code[end]==='}');end++;}
  if(depth)throw Error('Unclosed K subloop');
  const work=code.slice(begin+p.length,end-1);
  const step=inner===unroll?`let p=start;\n${work}`:
    `for(var p=start;p<start+${inner}u;p+=${unroll}u){${work}}`;
  return code.slice(0,begin)+`for(var start=0u;start<${outer}u;start+=${inner}u){${step}}`+code.slice(end);
}

// One barrier publishes the current panel and retires all reads on the
// previous one. Only the next iteration can overwrite that retired panel.
function alternate(code,b){
  let bytes=0;
  for(const name of ['sa','sb']){
    const declaration=new RegExp('var<workgroup> '+name+':array<V,(\\d+)>;');
    const count=Number(code.match(declaration)?.[1]);
    if(!count)throw Error('Missing workgroup panel');
    bytes+=count*2*(globalThis.studyPack?8:16);
    code=code.replace(declaration,'var<workgroup> '+name+':array<V,'+count*2+'>;')
      .replaceAll(name+'[0u+',name+'[parity*'+count+'u+');
  }
  if(bytes>16384||code.split('workgroupBarrier();').length!==3)throw Error('Double buffer not eligible');
  code=code.replace('workgroupBarrier();','');
  return replaceExactly(code,'let tile=start+0u;','let tile=start+0u; let parity=(start/'+b+'u)&1u;');
}

export function product(linear,S,id,shape,options,paired,batch){
  const out=linear(S,id,shape,options,paired,batch);
  if(options.twin)out.code=alternate(out.code,options.b??16);
  if(options.segment){
    out.code=grouped(out.code,shape.k,options.b,options.segment,options.unroll??1);
  }
  if(options.halfScores){
    if(id!=='values'||!globalThis.studyPack||options.direct)throw Error('Unsupported score consumer');
    let s=out.code.replace(/a:array<V,(\d+)>/,(_,n)=>`a:array<H,${2*Number(n)}>`);
    s=replaceExactly(s,'let baseA=group.z*451584u;','let baseA=group.z*903168u;');
    s=s.replace(/var pA(\d+)=V\(0.0\)/g,'var pA$1=H(0.0)').replaceAll(')*336u+tile/',')*672u+tile/');
    if(!s.includes('a:array<H,')||!s.includes(')*672u+tile/'))throw Error('Missing score pitch');
    out.code=s;
  }
  return out;
}

// A workgroup owns a whole row. Read every FP32 score before placing half
// probabilities at the beginning of that same row. The next matmul performed
// exactly this cast for every load. No concurrent workgroup addresses this row.
export function halfScores(softmax){
  if(!globalThis.studyPack)throw Error('Only the mixed consumer reads half scores');
  let code='enable f16;\n'+softmax.code;
  code=replaceExactly(code,'score:array<V>','score:array<vec2u>');
  code=replaceExactly(code,'x=score[base+j]*0.125;',
    'let ix=2u*(base+j);x=bitcast<vec4f>(vec4u(score[ix],score[ix+1u]))*0.125;');
  code=replaceExactly(code,'let inv=1.0/buf[0];','let inv=1.0/buf[0];storageBarrier();');
  code=replaceExactly(code,'score[base+j]=val[i]*inv;',
    'score[base*2u+j]=bitcast<vec2u>(vec4h(val[i]*inv));');
  return {...softmax,code};
}
