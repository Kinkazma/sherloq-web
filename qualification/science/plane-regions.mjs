// Fixed working set. Read the actual binary projection independently from
// the interpolated probabilities. No threshold, prediction or reference.
export const regionOmitted=omitted=>({schema:'sherloq.plane-regions/1',omitted});

export function regionReader(request,planes,selected,metadata){
  const skip=reason=>({finish:()=>regionOmitted(reason)});
  if(request.omitted)return skip('domain');
  const {width,height,source,target,validate}=request;
  const size=v=>Number.isSafeInteger(v)&&v>0&&v<=65535;
  const rect=r=>Array.isArray(r)&&r.length===4&&r.every(Number.isSafeInteger)&&
    r[0]>=0&&r[0]<r[2]&&r[2]<=width&&r[1]>=0&&r[1]<r[3]&&r[3]<=height;
  if(!size(width)||!size(height)||!rect(source)||!rect(target))return skip('domain');
  for(const name of ['map','mask','analyzed']){
    const f=planes.get(name);
    if(!f||f.dtype!==(name==='map'?'<f4':'|u1'))return skip('layout');
    if(f.width!==width||f.height!==height)return skip('domain');
    if(!selected.includes(f))return skip('mode-limit');
  }
  if(!metadata||typeof validate!=='function')return skip('metadata');
  const [a,b,c,d]=source,[u,v,w,h]=target;
  const cell=(x,y)=>(a<=x&&x<c&&b<=y&&y<d?1:0)+(u<=x&&x<w&&v<=y&&y<h?2:0);
  const bins=new Uint32Array(257*4),maskOnes=[0,0,0,0];
  let analyzedOnes=0,invalid=false,binary=true;
  const visitors={
    map(x,y,p){
      if(!(p>=0&&p<=1)){invalid=true;return;}
      bins[4*Math.floor(256*p)+cell(x,y)]++;
    },
    mask(x,y,n){
      if(n===1)maskOnes[cell(x,y)]++;
      else if(n!==0)binary=false;
    },
    analyzed(x,y,n){
      if(n===1)analyzedOnes++;
      else if(n!==0)binary=false;
    }
  };
  function finish(data){
    if(!binary)return regionOmitted('non-binary');
    if(invalid)return regionOmitted('non-probability');
    if(analyzedOnes!==width*height)return regionOmitted('partial');
    const reason=validate(data);
    if(reason)return regionOmitted(reason==='domain'?'domain':'metadata');
    const counts=[];
    for(let i=0;i<bins.length;i+=4){
      if(bins[i]||bins[i+1]||bins[i+2]||bins[i+3])
        counts.push([i/4,bins[i],bins[i+1],bins[i+2],bins[i+3]]);
    }
    return {schema:'sherloq.plane-regions/1',unit:'original-pixel',width,height,source,target,field:'map',
      binning:'floor-256-probability',counts,maskOnes,analyzedOnes};
  }
  return {visitors,finish};
}
