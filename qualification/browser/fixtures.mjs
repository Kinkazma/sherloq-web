// Synthetic workload fixtures only. Native pixel coordinates, right/bottom exclusive.
// Record each actual file hash: browser JPEG, canvas and font rasterizers can vary.
const sizes = new Map([[1,[1000,1000]],[10,[4000,2500]],[30,[6000,5000]]]);
const supported = new Set(('color-chart noise-chart bit-ramp edges frequency-chart lighting-chart '+
  'isolated-pixels stereogram cfa-chart contrast-edit resampled aligned-edit median-series '+
  'copy-move repeated-pattern splice text-edit jpeg-edit jpeg-single jpeg-double jpeg-offset exif-jpeg').split(' '));
const PAIR = [[80,80,280,280],[470,470,670,670]];
const regions = () => PAIR.map(([x0,y0,x1,y1])=>({x0,y0,x1,y1}));
const file = (blob,name) => new File([blob],name+(blob.type==='image/jpeg'?'.jpg':'.png'),
                                      {type:blob.type,lastModified:0});
function surface(w,h){
  const c = typeof document==='undefined'?new OffscreenCanvas(w,h):document.createElement('canvas');
  c.width=w;c.height=h;
  const g=c.getContext('2d',{alpha:false,willReadFrequently:true});
  if(!g)throw Error('Canvas unavailable for '+w+'x'+h);
  return g;
}
function release(g){g.canvas.width=g.canvas.height=1;}
async function encode(g,quality){
  const type=quality?'image/jpeg':'image/png',c=g.canvas;
  const b=c.convertToBlob?await c.convertToBlob({type,quality}):await new Promise(r=>c.toBlob(r,type,quality));
  if(!b?.size||b.type!==type)throw Error('Cannot encode '+type+' at '+c.width+'x'+c.height);
  return b;
}

// Some canvas JPEG encoders include a default EXIF APP1. Replace it only
// in generated controls, preserving all other segments and compressed bytes.
export async function insertExif(jpeg,segment) {
  const magic=new Uint8Array(await jpeg.slice(0,2).arrayBuffer());
  if (magic[0]!==255 || magic[1]!==216) throw Error('Missing JPEG SOI');
  const parts=[jpeg.slice(0,2)];
  if (segment) parts.push(segment);
  let at=2;
  for (let count=0;count<128;count++) {
    const bytes=new Uint8Array(await jpeg.slice(at,at+10).arrayBuffer());
    if (bytes[0]!==255 || bytes.length<4) throw Error('Invalid generated JPEG header');
    if (bytes[1]===218) return new Blob([...parts,jpeg.slice(at)],{type:'image/jpeg'});
    const length=(bytes[2]<<8)|bytes[3],end=at+2+length;
    if (length<2||end>jpeg.size) throw Error('Invalid generated JPEG marker');
    if (bytes[1]!==225 || length<8 || bytes.slice(4,10).join(',')!=='69,120,105,102,0,0')
      parts.push(jpeg.slice(at,end));
    at=end;
  }
  throw Error('Too many generated JPEG segments');
}

// EXIF IFD0 + GPS + IFD1. Coordinates are fictitious test data.
async function exif(g,jpeg){
  const tiny=surface(128,Math.round(128*g.canvas.height/g.canvas.width));
  let thumb;
  try{
    tiny.drawImage(g.canvas,0,0,tiny.canvas.width,tiny.canvas.height);
    thumb=await encode(tiny,.76);
  }finally{release(tiny);}
  return attachExif(jpeg,thumb);
}
function attachExif(jpeg,thumb){
  const raw=new Uint8Array(8+30+54+42+48), v=new DataView(raw.buffer);
  const u16=(at,n)=>v.setUint16(at,n,true), u32=(at,n)=>v.setUint32(at,n,true);
  function tag(at,id,type,count,value){u16(at,id);u16(at+2,type);u32(at+4,count);u32(at+8,value);}
  u16(0,0x4949);u16(2,42);u32(4,8);
  u16(8,2);tag(10,0x112,3,1,1);tag(22,0x8825,4,1,38);u32(34,92);
  u16(38,4);tag(40,1,2,2,78);tag(52,2,5,3,134);tag(64,3,2,2,69);tag(76,4,5,3,158);
  u16(92,3);tag(94,0x103,3,1,6);tag(106,0x201,4,1,raw.length);tag(118,0x202,4,1,thumb.size);
  [12,30,0,34,15,0].forEach((n,j)=>{u32(134+8*j,n);u32(138+8*j,1);});
  const len=2+6+raw.length+thumb.size;
  if(len>65535)throw Error('APP1 overflow');
  const segment=new Blob([new Uint8Array([255,225,len>>8,len&255,69,120,105,102,0,0]),raw,thumb]);
  return insertExif(jpeg,segment);
}

// Portable control only. Encode a baseline grayscale or neutral YCbCr scan of constant
// 8x8 blocks. DC = 8 * (gray - 128), so the quantizer 8 leaves an exact
// integer level and all 63 AC coefficients vanish. No browser encoder.
function blockJpeg(side,levels,components=1) {
  const word=n=>[n>>8,n&255], bytes=[255,0xd8];
  const marker=(tag,...payload)=>bytes.push(255,tag,...word(payload.length+2),...payload);
  marker(0xdb,0,...Array(64).fill(8)); // DQT
  const ids = components === 3 ? [1,2,3] : [1];
  marker(0xc0,8,...word(side),...word(side),components,...ids.flatMap(id=>[id,0x11,0])); // SOF0
  // Canonical codes 0000..1000 for DC categories 0..8. AC has only EOB (0).
  function table(id,width,count) {
    const lengths=Array(16).fill(0);
    lengths[width-1]=count;
    return [id,...lengths,...Array.from({length:count},(_,i)=>i)];
  }
  marker(0xc4,...table(0,4,9),...table(0x10,1,1)); // DHT
  marker(0xda,components,...ids.flatMap(id=>[id,0]),0,63,0); // SOS
  let bits=0,held=0,previous=128;
  function write(value,width) {
    bits=(bits<<width)|value;
    held+=width;
    while(held>=8) {
      held-=8;
      const byte=bits>>>held;
      bytes.push(byte);
      if(byte===255) bytes.push(0);
      bits&=(1<<held)-1;
    }
  }
  for(const level of levels) {
    const delta=level-previous, size=32-Math.clz32(Math.abs(delta));
    write(size,4);
    write(delta<0?delta+(1<<size)-1:delta,size);
    write(0,1);
    // Both neutral chroma planes stay at 128. Each has DC category 0 + EOB.
    if(components===3) write(0,10);
    previous=level;
  }
  if(held)write((1<<(8-held))-1,8-held);
  bytes.push(255,0xd9);
  return new Blob([new Uint8Array(bytes)],{type:'image/jpeg'});
}

async function portableJpeg(row) {
  const code=row.fixture, components=row.jpegComponents??1;
  if(row.sizeMP!==1 || !['exif-jpeg','jpeg-edit'].includes(code) ||
      row.seed!==undefined || row.series!==undefined || ![1,3].includes(components))
    throw RangeError('Unsupported portable JPEG control');
  const truth={fixture:code,width:1000,height:1000,synthetic:true,coordinates:'xyxy-exclusive',
    portableControl:'sherloq.portable-jpeg/1',blockSize:8,jpegPasses:1,jpegComponents:components};
  const stride=125, levels=new Uint8Array(stride*stride);
  for(let y=0;y<stride;y++)for(let x=0;x<stride;x++)
    levels[y*stride+x]=16+(3*x+5*y+x*y%17)%224;
  if(code==='jpeg-edit') {
    const source=[80,80,280,280],target=[472,472,672,672];
    for(let i=0;i<(source[3]-source[1])/8;i++) {
      const src=(source[1]/8+i)*stride+source[0]/8;
      const dst=(target[1]/8+i)*stride+target[0]/8;
      levels.copyWithin(dst,src,src+(source[2]-source[0])/8);
    }
    Object.assign(truth,{source,target,transform:'translate',annotationStage:'before final encoding'});
  }
  let jpeg=blockJpeg(1000,levels,components);
  if(code==='exif-jpeg') {
    // Sample the central block of each thumbnail cell on the original grid.
    const center=i=>Math.floor((2*i+1)*stride/32);
    const small=new Uint8Array(16*16);
    for(let y=0;y<16;y++)for(let x=0;x<16;x++)
      small[16*y+x]=levels[center(y)*stride+center(x)];
    jpeg=await attachExif(jpeg,blockJpeg(128,small,components));
    Object.assign(truth,{gps:[12.5,34.25],thumbnail:[128,128],orientation:1});
  }
  return {files:[file(jpeg,code+'-1mp-portable-v1')],truth};
}

// Paint in bands. Each seed is held fixed across sizes.
function paint(g,code,t){
  const {width:w,height:h}=g.canvas;
  let seed=t.seed??112;
  const band=g.createImageData(w,32),a=band.data;
  const palette=[[237,53,55],[44,194,88],[20,103,214],[251,224,43],[39,204,217],
                 [217,57,195],[0,0,0],[255,255,255]];
  const ramp=Math.floor(h/2);
  if(code==='color-chart')Object.assign(t,{palette,swatches:[0,0,w,ramp],ramp:'R=x G=y B=255-R'});
  if(code==='noise-chart')t.noise={bounds:[w/2,0,w,h],darkBase:128,leftAmplitude:4,rightAmplitude:32};
  if(code==='cfa-chart')t.cfa={pattern:'RGGB',reconstruction:'nearest within each 2x2 cell'};
  if(code==='frequency-chart')t.periods=[4,8,16,32];
  if(code==='lighting-chart')t.channelOffsets=[[40,0,-40],[-40,0,40]];
  if(code==='repeated-pattern')t.period=[64,64];
  if(code==='bit-ramp')t.period=256;
  if(code==='stereogram')Object.assign(t,{period:80,disparity:8,depthBox:[w/4,h/4,3*w/4,3*h/4]});
  for(let y0=0;y0<h;y0+=32){
    let i=0;
    for(let y=y0;y<Math.min(h,y0+32);y++)for(let x=0;x<w;x++,i+=4){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const n=(seed>>>27)-16;
      let r,b,green;
      switch(code){
        case 'color-chart':
          if(y<ramp)[r,green,b]=palette[Math.floor(8*x/w)];
          else{r=Math.round(255*x/(w-1));green=Math.round(255*(y-ramp)/(h-ramp-1));b=255-r;}
          break;
        case 'edges': r=green=b=(x<w/2)!==(y<h/2)?230:25;break;
        case 'bit-ramp':r=x&255;green=y&255;b=(x+y)&255;break;
        case 'noise-chart':r=green=b=128+(x<w/2?(n>>2):n*2);break;
        case 'lighting-chart':green=55+(y%150);r=green+(x<w/2?40:-40);b=2*green-r;break;
        case 'frequency-chart':{
          const p=t.periods[Math.floor(4*y/h)];
          r=green=b=x%p<p/2?225:30;break;
        }
        case 'stereogram':{
          const step=x>=w/4&&x<3*w/4&&y>=h/4&&y<3*h/4?72:80;
          r=green=b=x<80?(n<0?14:240):a[i-step*4];break;
        }
        case 'cfa-chart':{
          const sx=x&~1, sy=y&~1;
          r=(sx+sy)&255;
          green=(2*sx+sy+((x&1)?2:1))&255;
          b=(sx+1+3*(sy+1))&255;break;
        }
        case 'repeated-pattern':
          r=green=b=(x%64<3||y%64<3?40:183)+n;break;
        case 'text-edit':r=green=b=248;break;
        case 'isolated-pixels':r=green=b=128;break;
        default:{
          const f=((x*7+y*13)^((x>>3)*(y>>3)))&63;
          r=70+f+n+(x>>6)%72; green=90+f+n+((x+y)>>5)%55; b=45+f+n+(y>>4)%80;
        }
      }
      a[i]=r;a[i+1]=green;a[i+2]=b;a[i+3]=255;
    }
    g.putImageData(band,0,y0);
  }
}

function medianPatch(g,src,k){
  const patch=g.createImageData(200,200), values=new Uint8Array(k*k);
  for(let y=0;y<200;y++)for(let x=0;x<200;x++){
    const j=(y*200+x)*4;
    for(let c=0;c<3;c++){
      let m=0;
      for(let v=0;v<k;v++)for(let u=0;u<k;u++)
        values[m++]=src.data[((y+v+2-(k>>1))*204+x+u+2-(k>>1))*4+c];
      values.sort();patch.data[j+c]=values[m>>1];
    }
    patch.data[j+3]=255;
  }
  g.putImageData(patch,470,470);
}

// Source and destination use integer pixel centres. For the 5:4 enlargement,
// inverse coordinates are tenths, so .5 ties round up on all JS engines.
const AFFINE={
  shift:[[1,0,280],[0,1,0]],
  'mirror-x':[[-1,0,639],[0,1,0]],
  'rotate-90':[[0,-1,639],[1,0,0]],
  'scale-125':[[1.25,0,235.125],[0,1.25,-44.875]]
};
export function copyProbe(g,variant){
  if(!Object.hasOwn(AFFINE,variant))throw Error('Unknown controlled transform');
  const src=g.getImageData(80,80,200,200).data;
  const enlarged=variant==='scale-125',n=enlarged?250:200;
  const x0=460-n/2,y0=180-n/2;
  const dest=g.createImageData(n,n),d=dest.data;
  const at=(x,y,c)=>src[4*(y*200+x)+c];
  const inverse=i=>Math.max(0,Math.min(1990,8*i-1));
  for(let y=0,k=0;y<n;y++)for(let x=0;x<n;x++){
    if(enlarged){
      const u=inverse(x),v=inverse(y),a=Math.floor(u/10),b=Math.floor(v/10);
      const f=u%10,j=v%10,r=Math.min(a+1,199),s=Math.min(b+1,199);
      for(let c=0;c<3;c++){
        const top=(10-f)*at(a,b,c)+f*at(r,b,c);
        const bottom=(10-f)*at(a,s,c)+f*at(r,s,c);
        d[k++]=Math.floor(((10-j)*top+j*bottom+50)/100);
      }
    }else{
      const a=variant==='rotate-90'?y:variant==='mirror-x'?199-x:x;
      const b=variant==='rotate-90'?199-x:y;
      for(let c=0;c<3;c++)d[k++]=at(a,b,c);
    }
    d[k++]=255;
  }
  g.putImageData(dest,x0,y0);
  return {source:PAIR[0].slice(),target:[x0,y0,x0+n,y0+n],
    transform:variant==='shift'?'translate':variant,affine:AFFINE[variant].map(v=>v.slice()),
    sampling:enlarged?'bilinear-clamp-u8':'exact',annotationStage:'before final encoding'};
}

export async function fixture(row){
  const code=row.fixture;
  if(!supported.has(code)||row.runnable===false)return null;
  if(!sizes.has(row.sizeMP))throw RangeError('Unexpected sizeMP');
  if(row.portableControl===true)return portableJpeg(row);
  const controlled=code==='copy-move'&&row.config==='clone-19'&&Object.hasOwn(AFFINE,row.variant);
  if(controlled&&(row.sizeMP!==1||(row.seed??112)!==112))throw Error('Unexpected clone control geometry');
  const [w,h]=sizes.get(row.sizeMP), name=code+'-'+row.sizeMP+'mp-'+(row.seed??112)+
    (controlled?'-'+row.variant:'');
  const t={fixture:code,width:w,height:h,synthetic:true,seed:row.seed??112,coordinates:'xyxy-exclusive'};
  const result={files:[],truth:t};
  const shifted=code==='jpeg-offset',g=surface(w+(shifted?3:0),h+(shifted?5:0));
  try{
    paint(g,code,t);
    if(row.config==='clone-20')result.regions=regions();
    if(code==='median-series'){
      const src=g.getImageData(468,468,204,204);
      t.kernels=[1,3,5];t.box=PAIR[1].slice();t.requiresModel='median';
      for(const k of t.kernels){
        if(k>1)medianPatch(g,src,k);
        result.files.push(file(await encode(g),name+'-k'+k));
      }
      return result;
    }
    if(code==='aligned-edit')result.reference=file(await encode(g),name+'-ref');
    const jpeg=code.startsWith('jpeg-')||code==='exif-jpeg';
    if(jpeg){
      t.requestedQualities=[.95];
      if(code==='jpeg-edit'||code==='jpeg-double'||shifted){
        const first=await encode(g,.87), img=await createImageBitmap(first);
        try{
          if(shifted){g.canvas.width=w;g.canvas.height=h;t.cropOrigin=[3,5];}
          g.drawImage(img,shifted?-3:0,shifted?-5:0);
        }finally{img.close();}
        t.requestedQualities.unshift(.87);
      }
    }
    if(controlled){
      Object.assign(t,copyProbe(g,row.variant));
    }else if(code==='copy-move'||code==='jpeg-edit'||code==='aligned-edit'){
      const patch=g.getImageData(80,80,200,200);
      g.putImageData(patch,470,470);
      Object.assign(t,{source:PAIR[0].slice(),target:PAIR[1].slice(),transform:'translate',
                       annotationStage:'before final encoding'});
    }else if(code==='text-edit'){
      g.font='32px sans-serif';g.fillStyle='#192e44';
      t.lines=['Facture / Invoice 2026','Date 2026-10-12','Total EUR 180.00'];
      t.lines.forEach((s,i)=>g.fillText(s,80,120+80*i));
      t.box=[80,240,500,296];t.replacement='Total EUR 780.00';
      g.fillStyle='#fafafa';g.fillRect(80,240,420,56);
      g.font='bold 32px sans-serif';g.fillStyle='#182a42';g.fillText(t.replacement,80,280);
    }else if(code==='splice'){
      t.box=PAIR[1].slice();t.insertion='independent synthetic patch';
      const p=surface(200,200);
      try{paint(p,'frequency-chart',{});g.drawImage(p.canvas,470,470);}finally{release(p);}
    }else if(code==='isolated-pixels'){
      t.defects=[[0,0,255],[w/2,h/2,0],[w-1,h-1,255]];
      for(const [x,y,z] of t.defects){g.fillStyle=z?'white':'black';g.fillRect(x,y,1,1);}
    }else if(code==='contrast-edit'){
      t.box=PAIR[1].slice();t.factor=1.5;
      const p=g.getImageData(470,470,200,200);
      for(let i=0;i<p.data.length;i++)if(i%4!==3)p.data[i]=(p.data[i]-128)*t.factor+128;
      g.putImageData(p,470,470);
    }else if(code==='resampled'){
      const src=surface(160,160);
      try{
        src.putImageData(g.getImageData(470,470,160,160),0,0);
        g.imageSmoothingEnabled=true;g.drawImage(src.canvas,470,470,200,200);
      }finally{release(src);}
      t.box=PAIR[1].slice();t.scale=1.25;
    }
    let data=await encode(g,jpeg ? .95 : undefined);
    if(code==='exif-jpeg'){
      data=await exif(g,data);
      t.gps=[12.5,34.25];t.thumbnail=[128,Math.round(128*h/w)];t.orientation=1;
    }else if(code==='jpeg-single')data=await insertExif(data,null);
    result.files.push(file(data,name));
    return result;
  }finally{release(g);}
}

export const fixtureCodes = Object.freeze([...supported]);
export const fixtureShapes = Object.fromEntries([...sizes].map(([mp,shape])=>[mp,[...shape]]));
