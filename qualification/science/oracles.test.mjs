import {test} from 'node:test';
import assert from 'node:assert/strict';
import {availableOracles} from './oracles.mjs';
import {classification} from './metrics.mjs';
import {png,hash,context,status,OK,BAD,UNKNOWN} from './tests/vectors.mjs';

test('Four digest references use independently computed source bytes, not a shape check',async()=>{
  const data={bytes:3,physicalFile:{sizeBytes:3,name:'secret.jpg'},hashes:{
    'SHA-1':hash('abc','sha1'),'SHA2-256':hash('abc'),'SHA2-384':hash('abc','sha384'),'SHA2-512':hash('abc','sha512')
  }};
  const ctx=await context('file.digest',{data});
  delete ctx.inputSha256;
  const r=await status(ctx,OK);
  assert.equal(r.scope,'encoded-bytes/sha1-sha256-sha384-sha512');
  data.hashes['SHA2-256']=hash('abd');
  await status(await context('file.digest',{data}),BAD,'sha256');
  data.hashes['SHA2-256']=hash('abc');
  data.hashes['SHA2-512']=null;
  await status(await context('file.digest',{data}),BAD,'sha-512');
});

test('Hex window is checked on original bytes, including truncation at EOF and absolute position',async()=>{
  const run=bytes=>context('file.hex',{params:{offset:1,length:256},data:{bytes,totalBytes:3,offset:1}});
  await status(await run([98,99]),OK);
  const r=await status(await run([98,100]),BAD,'window-bytes');
  assert.deepEqual(r.checks.at(-1).stats,{count:2,changed:1,first:2});
  await status(await run([98]),BAD,'wrong-window-length');
  await status(await run([98,null]),BAD,'window-bytes');
  await status(await run(['98',99]),BAD,'window-bytes');
});

test('Malformed, stale, oversized and missing data can never grant a pass',async()=>{
  const ctx=await context('file.hex',{params:{offset:0,length:1},data:{offset:0,totalBytes:3,bytes:[97]}});
  await status({...ctx,inputSha256:hash('new')},BAD,'original-sha256');
  await status({...ctx,run:{...ctx.run,partial:true}},UNKNOWN,'unfinished-run');
  await status({...ctx,run:{...ctx.run,toolId:'other'}},BAD,'wrong-run-identity');
  await status({...ctx,run:{...ctx.run,files:[]}},BAD,'missing-export');
  await status({...ctx,run:{...ctx.run,files:['out.json','other.json']}},BAD,'ambiguous-export');
  ctx.artifacts.set('out.json',new Blob(['{ secret']));
  await status(ctx,BAD,'malformed-json');
  ctx.artifacts.set('out.json',new Blob([' '.repeat(2*1024**2+1)]));
  await status(ctx,UNKNOWN,'json-admission-limit');
  await status(await context('unsupported'),UNKNOWN,'no-independent-oracle');
  assert.equal(availableOracles.length,new Set(availableOracles).size);
});

const exifTruth={fixture:'exif-jpeg',synthetic:true,width:1000,height:1000,orientation:1,
  gps:[12.5,34.25],thumbnail:[128,128]};
const coordinates={latitude:12.5,longitude:34.25};
test('EXIF GPS sign, ordering, orientation and dimensions use synthetic truth only',async()=>{
  const base={coordinates,networkRequested:false};
  for (const operation of ['metadata.location','metadata.exiftool']) {
    const make=data=>context(operation,{data,truth:exifTruth});
    await status(await make(base),OK);
    await status(await make({coordinates:{...coordinates,latitude:-12.5}}),BAD,'latitude');
    await status(await make({coordinates:null}),BAD,'latitude');
    await status(await context(operation,{data:base,truth:{...exifTruth,synthetic:false}}),UNKNOWN);
  }
  const data={format:'jpeg',exif:{gps:coordinates},orientation:1,width:1000,height:1000};
  await status(await context('metadata.structure',{truth:exifTruth,data}),OK);
  await status(await context('metadata.structure',{truth:exifTruth,data:{...data,width:999}}),BAD,'image-size');
  await status(await context('metadata.structure',{truth:exifTruth,data:{...data,orientation:4}}),BAD,'orientation');
});
test('Unsigned control rejects a read error and cannot validate a signed specimen',async()=>{
  const data={manifest:'absent',report:null,integrity:'unknown',signature:'unknown',trust:'not_configured'};
  const make=(variant,extra={})=>context('metadata.c2pa',{truth:exifTruth,data:{...data,...extra},variant});
  await status(await make('unsigned'),OK);
  await status(await make('unsigned',{manifest:'read_error'}),BAD,'no-manifest');
  await status(await make('default'),UNKNOWN,'unsigned-control-only');
});
test('Thumbnail control compares the exact auxiliary JPEG in the synthetic APP1',async()=>{
  const bytes=[255,216,1,2,3,255,217];
  const source=new Blob([Uint8Array.of(255,216,255,225,0,15,69,120,105,102,0,0,...bytes,255,217)]);
  const make=arr=>context('metadata.thumbnail',{source,truth:exifTruth,
    data:{available:true,embedded:{width:128,height:128},bytes:arr}});
  await status(await make(bytes),OK);
  await status(await make([255,216,1,2,4,255,217]),BAD,'thumbnail-bytes');
});

const chart={width:3,height:1,fixture:'color-chart',synthetic:true};
const rgb=png(3,1,[255,0,0,0,255,0,255,0,0]);
test('Exact histograms detect a moved count even when the total mass is unchanged',async()=>{
  const bins=Array(1024).fill(0);
  for (const [k,v] of [[255,2],[0,1],[256,2],[511,1],[512,3],[768+76,2],[768+150,1]]) bins[k]=v;
  const cumulative=[];
  for (let i=0;i<bins.length;i++) cumulative[i]=bins[i]+(i%256?cumulative[i-1]:0);
  const data={bins,cumulative,uniqueColors:2,channels:['red','green','blue','value']};
  const make=()=>context('inspection.histogram',{source:rgb,truth:chart,data});
  await status(await make(),OK);
  bins[255]--;bins[254]++;
  const r=await status(await make(),BAD,'bins');
  const stats=r.checks.find(c=>c.id==='bins').stats;
  assert.equal(stats.left,stats.right);
  assert.equal(stats.l1,2);
  assert.equal(stats.totalVariation,1/12);
  bins[255]=null;
  await status(await make(),BAD,'invalid-histogram');
});
test('Pixel rank, ties, wrong dimensions, alpha and a localized error across band boundaries',async()=>{
  const source=png(3,1,[10,20,30,1,1,4,30,10,20]);
  const make=(output,params={mode:'min',inclusive:false})=>context('colors.stats',{source,truth:chart,output,params});
  await status(await make(png(3,1,[255,0,0,0,0,0,0,255,0])),OK);
  await status(await make(png(3,1,[255,0,0,255,0,0,0,255,0]),{mode:'min',inclusive:true}),OK);
  await status(await make(png(3,1,[0,255,0,0,0,0,0,0,255]),{mode:'avg',inclusive:false}),OK);
  await status(await make(png(1,3,[255,0,0,0,0,0,0,255,0])),BAD,'wrong-output-dimensions');
  const alpha=await status(await make(png(3,1,[255,0,0,255,0,0,0,255,0,255,0,0],4)),BAD);
  assert.equal(alpha.checks.at(-1).stats.alphaChanged,1);
  const target=Array(33*3).fill(0);
  target[32*3]=1;
  const r=await status(await context('colors.space',{source:png(1,33,Array(99).fill(0)),
    output:png(1,33,target),params:{space:'rgb',channel:0},truth:{...chart,width:1,height:33}}),BAD);
  assert.deepEqual(r.checks.at(-1).stats.bounds,[0,32,1,33]);
});
test('Plane extraction, residual and neutral transforms are checked on all decoded samples',async()=>{
  const ramps=Array.from({length:256},(_,i)=>[i,0,i]).flat();
  const source=png(256,1,ramps);
  const truth={...chart,width:256,fixture:'bit-ramp'};
  const make=(op,params,out)=>context(op,{params,truth,source,output:png(256,1,out)});
  const planes={filter:0,channel:1,bit:0};
  await status(await make('noise.planes',planes,Array.from({length:256},(_,i)=>Array(3).fill(i%2*255)).flat()),OK);
  await status(await make('noise.planes',{...planes,filter:2},ramps),UNKNOWN,'unsupported-bit-plane');
  await status(await make('ela.bitrate',{removed:1},ramps.map(v=>v%2*255)),OK);
  await status(await make('ela.bitrate',{removed:2},ramps.map(v=>v%4*85)),OK);
  await status(await make('ela.bitrate',{removed:1},ramps),BAD);
  const neutral={brightness:0,saturation:0,hue:0,gamma:10,shadows:0,highlights:0,sweep:127,width:255,
    sharpen:0,threshold:255,equalize:0,invert:false};
  await status(await make('inspection.adjust',neutral,ramps),OK);
  await status(await make('inspection.adjust',{...neutral,brightness:20},ramps),UNKNOWN);
});
test('Normal comparison checks the second source, not a repeated first image',async()=>{
  const params={view:'normal',metrics:false,grayscale:false,equalized:false};
  const reference=png(3,1,Array(9).fill(121));
  const make=output=>context('comparison.image',{params,source:rgb,truth:chart,reference,output});
  await status(await make(reference),OK);
  await status(await make(rgb),BAD);
  await status({...await make(rgb),reference:null},UNKNOWN);
});
test('Defect truth protects both excluded corners and the center-pixel marking',async()=>{
  const truth={synthetic:true,width:6,height:6,fixture:'isolated-pixels',defects:[[0,0,255],[3,3,0],[5,5,255]]};
  const data={count:1,candidateCount:3}, params={radius:1,kind:0,mode:0,threshold:32,spread:32};
  const raw=Array(6*6*3).fill(128);
  raw.fill(255,0,3);raw.fill(255,raw.length-3);raw.fill(0,63,66);
  const source=png(6,6,raw);
  raw[65]=255;
  const make=()=>context('pixels.defects',{truth,data,params,source,output:png(6,6,raw)});
  await status(await make(),OK);
  raw[1]=0;
  await status(await make(),BAD,'rgb8-and-alpha');
});
test('Clone masks preserve each missed region. Good aggregate accuracy is not a pass',async()=>{
  const truth={synthetic:true,width:100,height:1,fixture:'copy-move',coordinates:'xyxy-exclusive',
    source:[2,0,3,1],target:[8,0,9,1]};
  const raw=Array(100).fill(0);
  raw[2]=255;
  const make=(mask=png(100,1,raw,1),annotation=truth)=>
    context('ai.clones.d2prl',{mask,truth:annotation,output:rgb});
  const r=await status(await make(),UNKNOWN,'missed-annotated-region');
  const stats=r.checks.at(-1).stats;
  assert.deepEqual([stats.tp,stats.fp,stats.tn,stats.fn],[1,0,98,1]);
  assert.equal(stats.accuracy,.99);assert.equal(stats.recall,.5);
  assert.equal(stats.regions[1].missed,true);
  raw[8]=255;
  await status(await make(),UNKNOWN,'no-mask-acceptance-policy');
  await status(await make(png(1,100,raw,1)),UNKNOWN,'unqualified-mask-projection');
  raw[8]=1;
  await status(await make(),BAD,'non-binary-export-mask');
  const empty=await status(await make(png(100,1,Array(100).fill(0),1),
    {...truth,fixture:'repeated-pattern'}),UNKNOWN);
  const control=empty.checks.at(-1).stats;
  assert.equal(control.recall,null);assert.equal(control.iou,null);assert.equal(control.fpr,0);
  assert.ok(control.constant);
  assert.throws(()=>classification({tp:0,tn:0,fp:0,fn:0}));
});

test('Web client ExifTool header text and location are checked without evaluating HTML',async()=>{
  const data={coordinates,metadata:{'Composite:GPSLatitude':12.5,'Composite:GPSLongitude':34.25}};
  await status(await context('metadata.location',{truth:exifTruth,data}),OK);
  data.metadata['Composite:GPSLatitude']=0;
  await status(await context('metadata.location',{truth:exifTruth,data}),BAD,'gps-projection');
  const source=new Blob([Uint8Array.of(255,216,255,225,0,15)]);
  const rows=['JPEG header SOI Marker (2 bytes)','APP1 header Data size: 13 bytes (4 bytes)',
    'Exif header APP1 data type: Exif (6 bytes)','IFD0-00 Orientation Tag ID: 0x0112 Value: 1',
    'GPS-00 GPSLatitudeRef Tag ID: 0x0001 Value: N',
    'GPS-01 <span class=H>GPSLatitude</span> Tag ID: 0x0002 Value: 12 30 0 (12/1 30/1 0/1)',
    'GPS-02 GPSLongitudeRef Tag ID: 0x0003 Value: E',
    'GPS-03 GPSLongitude Tag ID: 0x0004 Value: 34 15 0 (34/1 15/1 0/1)'];
  const text='<script>throw Error("secret")</script>'+rows.map((r,i)=>'<div id=p'+i+' class=tt>'+r+'</div>').join('');
  const make=html=>context('metadata.structure',{source,truth:exifTruth,data:{html,untrustedHtml:true}});
  await status(await make(text),OK);
  await status(await make(text.replace('Value: N','Value: S')),BAD,'latitude');
  await status(await make(text.replace('12/1','13/1')),BAD,'invalid-gps-rationals');
  await status(await make('Unrecognized format'),UNKNOWN,'unsupported-header-grammar');
  await status(await make(text+text),BAD,'missing-or-duplicate-exif-tag');
});

test('Three-line neighborhoods retain the halo across a packet boundary',async()=>{
  const width=5, height=34, truth={synthetic:true,width,height};
  const cells=Array(width*height).fill(128);
  cells[0]=255; // A border maximum is deliberately excluded.
  cells[31*width+1]=255;
  cells[32*width+3]=0;
  const source=png(width,height,cells.flatMap(v=>[v,v,v]));
  const rgb=Array(width*height*3).fill(0);
  rgb[(31*width+1)*3]=255;
  rgb[(32*width+3)*3+1]=255;
  const params={channel:0,filter:0,minimum:1,maximum:0};
  const make=()=>context('noise.minmax',{source,truth,output:png(width,height,rgb),params});
  await status(await make(),OK);
  rgb[0]=255;
  await status(await make(),BAD);
  const stripes=Array.from({length:width*height},(_,i)=>i>=32*width?255:0);
  const plane=png(width,height,stripes.flatMap(v=>[0,0,v]));
  const filtered=png(width,height,stripes.flatMap(v=>[v,v,v]));
  await status(await context('noise.planes',{source:plane,truth,output:filtered,
    params:{channel:3,bit:0,filter:1}}),OK);
});

test('Magnifier clips by population and uses equalization on each channel',async()=>{
  const width=3,height=1;
  const make=(mode,values)=>context('inspection.magnifier',{
    source:png(width,height,[10,10,10,20,20,20,30,30,30]),
    output:png(width,height,values.flatMap(v=>[v,v,v])),
    truth:chart,params:{mode,bounds:null,channel:false,percent:20}});
  await status(await make('contrast',[0,127,255]),OK);
  await status(await make('equalize',[0,128,255]),OK);
  await status(await make('equalize',[0,127,255]),BAD);
});

test('The histogram summary must match the requested channel, even if the full histogram is correct',async()=>{
  const bins=Array(1024).fill(0);
  for (const [k,v] of [[255,2],[0,1],[256,2],[511,1],[512,3],[768+76,2],[768+150,1]]) bins[k]=v;
  const cumulative=[];
  for (let i=0;i<bins.length;i++) cumulative[i]=bins[i]+(i%256?cumulative[i-1]:0);
  const data={bins,cumulative,uniqueColors:2,channels:['red','green','blue','value'],
    summary:{count:3,mean:170,median:255}};
  const make=channel=>context('inspection.histogram',{truth:chart,source:rgb,data,
    params:{channel,start:0,end:255}});
  await status(await make(0),OK);
  await status(await make(1),BAD,'selected-channel-count');
});

test('JSON-only rasters are read through a chunk boundary with the whole envelope verified',async()=>{
  const width=512, height=45;
  const source=png(width,height,Array(width*height*3).fill(255));
  const truth={synthetic:true,width,height};
  const ctx=await context('inspection.magnifier',{source,truth,
    params:{mode:'contrast',bounds:null,channel:false,percent:20}});
  const doc={operation:ctx.row.operation,status:'ok',
    pixels:{width,height,format:'rgb8',data:Array(3*width*height).fill(255)},
    provenance:{originalSha256:ctx.inputSha256}};
  const encoded=JSON.stringify(doc);
  assert.ok(encoded.length>256*1024);
  const write=text=>{ctx.artifacts.set('out.json',new Blob([text]));return ctx;};
  const r=await status(write(encoded),OK);
  assert.equal(r.scope,'inspection.magnifier/rgb8-json-exact');
  await status(write(encoded.replace('[255','[0255')),BAD,'leading-zero');
  await status(write(encoded.replace('[255','[256')),BAD,'non-byte-sample');
  await status(write(encoded.replace('[255','[null')),BAD,'invalid-pixel-array');
  await status(write(encoded.replace('[255,','[')),BAD);
  await status(write(encoded.replace(ctx.inputSha256,hash('other'))),BAD,'wrong-export-identity');
  await status(write(encoded.slice(0,-1)),BAD,'malformed-json');
  await status(write(encoded.slice(0,-512)),BAD);
  await status(write(encoded.replace('rgb8','rgb16')),UNKNOWN,'unsupported-json-raster');
});
