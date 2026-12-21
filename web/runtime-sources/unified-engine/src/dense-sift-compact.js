import "../../runtime-context.js?v=0.33.3";
import {checkAbort,createCooperator,requireValue} from './errors.js';

// Exact compact SIFT readout, native/dense-paged.cpp read_descriptor().
// One private window per view, with four disjoint or overlapping histogram
// strips, the three norms and (only for quarter turns) one rotation byte.
const round=Math.fround,clip=round(.2),capacity=960*1024;
const plane=(store,size)=>store?.byteLength===size&&typeof store.readInto==='function';

export function compactView(first,width,height,signal){
  checkAbort(signal);
  const {width:sw,height:sh,patch,offset,quarter,mirror,hist,norms,turns,diverse,weights}=first;
  const halo=3*patch,dw=sw-halo,dh=sh-halo,n=width*height,size=n*512;
  requireValue(first.kind==='compact-sift'&&[width,height,sw,sh,patch,offset].every(Number.isSafeInteger)&&
    width>0&&height>0&&n<=0x7fffffff&&Number.isSafeInteger(sw*sh*32)&&patch>=3&&patch<=32&&offset>=0&&
    first.viewWidth===width&&first.viewHeight===height&&dw-2*offset===width&&dh-2*offset===height&&
    typeof quarter==='boolean'&&typeof mirror==='boolean'&&weights instanceof Float32Array&&
    weights.length===4&&weights.every(Number.isFinite)&&plane(hist,sw*sh*32)&&
    plane(norms,dw*dh*12)&&plane(turns,dw*dh)&&plane(diverse,dw*dh),'Invalid compact SIFT view');
  const buffer=new Uint8Array(capacity),cooperate=createCooperator(signal);
  const maxPixels=Math.floor((capacity-128*halo)/141);
  let busy=false,readBytes=0,readCalls=0;
  async function load(store,at,begin,length){
    checkAbort(signal);
    await store.readInto(buffer.subarray(begin,begin+length),at);
    readBytes+=length;readCalls++;
    checkAbort(signal);
  }
  async function process(start,end,out,mask){
    requireValue(!busy,'Concurrent compact SIFT view access');
    busy=true;
    try{
      checkAbort(signal);
      if(mask&&!quarter)return mask;
      const limit=mask?capacity:maxPixels;
      for(let at=start;at<end;){
        await cooperate();
        const x=at%width,y=Math.floor(at/width),cols=Math.min(width-x,end-at,limit);
        const rows=cols===width?Math.min(Math.floor((end-at)/width),1+Math.floor((limit-cols)/sw)):1;
        const left=offset+(mirror?width-x-cols:x),top=offset+y;
        const base=top*dw+left,span=(rows-1)*dw+cols;
        if(mask){
          await load(diverse,base,0,span);
          for(let r=0;r<rows;r++)for(let j=0;j<cols;j++){
            if(!buffer[r*dw+(mirror?cols-1-j:j)])mask[at+r*cols+j]=0;
          }
        }else{
          const strip=(rows-1)*sw+cols+halo,step=Math.min(strip,patch*sw);
          const histBytes=(3*step+strip)*32,origin=(top*sw+left)*32;
          if(step===patch*sw)await load(hist,origin,0,histBytes);
          else for(let i=0;i<4;i++)await load(hist,origin+i*patch*sw*32,i*strip*32,strip*32);
          await load(norms,base*12,histBytes,span*12);
          const turnStart=histBytes+span*12;
          if(quarter)await load(turns,base,turnStart,span);
          const values=new Float32Array(buffer.buffer,0,histBytes/4);
          const factors=new Float32Array(buffer.buffer,histBytes,span*3);
          for(let r=0;r<rows;r++)for(let j=0;j<cols;j++){
            const col=mirror?cols-1-j:j,p=r*dw+col;
            const turn=quarter?buffer[turnStart+p]:0;
            const a=factors[p*3],b=factors[p*3+1],c=factors[p*3+2];
            requireValue(turn<4&&a>0&&b>0&&c>0&&Number.isFinite(a+b+c),'Invalid compact SIFT normalization');
            let dst=(at-start+r*cols+j)*128;
            for(let by=0;by<4;by++)for(let bx=0;bx<4;bx++){
              let xx=bx,yy=by;
              if(turn===1){xx=3-by;yy=bx;}
              else if(turn===2){xx=3-bx;yy=3-by;}
              else if(turn===3){xx=by;yy=3-bx;}
              const src=(r*sw+col+yy*step+xx*patch)*8,w=round(weights[xx]*weights[yy]);
              for(let k=0;k<8;k++){
                const h=values[src+((k+2*turn)&7)];
                if(!Number.isFinite(h))requireValue(false,'Nonfinite SIFT histogram');
                const v=round(round(w*h)/a);
                out[dst++]=round(round((v>clip?clip:v)/b)/c);
              }
            }
          }
        }
        at+=cols*rows;
      }
      checkAbort(signal);
      return mask;
    }finally{busy=false;}
  }
  return {
    byteLength:size,
    get readBytes(){return readBytes;},
    get readCalls(){return readCalls;},
    async readInto(bytes,at=0){
      requireValue(bytes instanceof Uint8Array&&bytes.byteOffset%4===0&&bytes.length%512===0&&
        Number.isSafeInteger(at)&&at>=0&&at%512===0&&at<=size-bytes.length,'Invalid SIFT read range');
      await process(at/512,(at+bytes.length)/512,new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4));
      return bytes;
    },
    async filter(mask){
      requireValue(mask instanceof Uint8Array&&mask.length===n,'Invalid SIFT mask');
      return process(0,n,null,mask);
    }
  };
}
