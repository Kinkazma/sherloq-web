import {test} from 'node:test';
import assert from 'node:assert/strict';
import {jpeg,hash,context,status,OK,BAD,UNKNOWN} from './tests/vectors.mjs';

const truth={fixture:'jpeg-single',synthetic:true,width:8,height:8,requestedQualities:[.95]};
async function multiple(change,options={}) {
  const source=jpeg(options);
  const records=[[0,1],[1,0],[2,0],[1,1],[0,2],[0,3],[1,2],[2,1],[3,0]].map((frequency,i)=>{
    const histogram=Array(256).fill(0);
    histogram[i===0?1:i===2?2:0]=1;
    return {frequency,histogram,current_step:i+2,ignored_tail:0,eligible:false,score:0,samples:0};
  });
  const data={source_sha256:hash(new Uint8Array(await source.arrayBuffer())),dimensions:[8,8],progressive:false,
    complete_blocks:1,tested_frequencies:9,threshold:.8,required_frequencies:3,eligible_frequencies:0,
    supporting_frequencies:0,verdict:'inconclusive',records};
  change?.(data);
  return context('jpeg.multiple',{data,truth,source});
}
test('An independent JPEG entropy scan sees run lengths, negative AC magnitude and zero bins',async()=>{
  const r=await status(await multiple(),OK);
  assert.deepEqual(r.checks.find(c=>c.id==='dct-absolute-histograms').stats,{bins:2313,wrongBins:0,l1:0});
  assert.equal(r.checks.at(-1).stats.votes,0);
  const bad=await multiple(d=>{
    const h=d.records[2].histogram;
    h[2]=0;h[3]=1;
  });
  const m=await status(bad,BAD,'dct-absolute-histograms');
  assert.equal(m.checks.find(c=>c.id==='dct-absolute-histograms').stats.l1,2);
  await status(await multiple(d=>d.records[0].ignored_tail=1),BAD,'dct-absolute-histograms');
  await status(await multiple(d=>d.records[2].frequency=[0,1]),BAD,'missing-or-duplicate-dct-frequency');
  await status(await multiple(d=>d.records[5].current_step=1),BAD,'dct-steps');
});
test('A vote, score, threshold or source inconsistent with the JPEG report cannot pass',async()=>{
  await status(await multiple(d=>d.records[0].score=null),BAD,'invalid-dct-score');
  await status(await multiple(d=>d.records[0].score=.95),BAD,'inactive-dct-score');
  await status(await multiple(d=>d.verdict='compatible_traces'),BAD,'vote-accounting');
  await status(await multiple(d=>d.complete_blocks=2),BAD,'jpeg-source');
  await status(await multiple(d=>d.threshold=.7),BAD,'vote-accounting');
  await status(await multiple(d=>d.source_sha256=hash('stale')),BAD,'jpeg-source');
});
test('An AC magnitude of 256 belongs to the tail and may never wrap to zero',async()=>{
  // DC 0, AC category 9 with value 100000000, EOB, two zero chroma blocks.
  const options={firstSize:9,entropy:[0x50,0x00,0x7f]};
  const setup=({records})=>{
    records[0].histogram[1]=0;
    records[0].ignored_tail=1;
    records[2].histogram[2]=0;
    records[2].histogram[0]=1;
  };
  await status(await multiple(setup,options),OK);
  await status(await multiple(d=>{
    setup(d);
    d.records[0].ignored_tail=0;
    d.records[0].histogram[0]=1;
  },options),BAD,'dct-absolute-histograms');
});
test('Damaged or unsupported JPEG sources cannot certify a detector result',async()=>{
  await status(await multiple(null,{progressive:true}),UNKNOWN,'unsupported-jpeg-scan');
  await status(await multiple(null,{entropy:[255,0,0]}),UNKNOWN,'unsupported-jpeg-structure');
  await status(await multiple(null,{entropy:[0x5c,0x82]}),UNKNOWN,'unsupported-jpeg-structure');
  const input=await multiple();
  await status({...input,truth:{...truth,synthetic:false}},UNKNOWN,'synthetic-jpeg-required');
});
function quality(change){
  const table=[
    1,2,6,7,15,16,28,29, 3,5,8,14,17,27,30,43,
    4,9,13,18,26,31,42,44, 10,12,19,25,32,41,45,54,
    11,20,24,33,40,46,53,55, 21,23,34,39,47,52,56,61,
    22,35,38,48,51,57,60,62, 36,37,49,50,58,59,63,64
  ];
  const qualities=Array.from({length:100},(_,i)=>i+1),raw=qualities.map(k=>101-k);
  const data={metadataError:null,quantization:{tables:{0:table},components:[0,0,0]},qualities,raw,
    curve:raw.map(x=>(x-1)/99),minimum:100,estimate:{quality:95,deviation:0,
      distance:Array.from({length:101},(_,i)=>Math.abs(i-95))}};
  change?.(data);
  return context('jpeg.quality',{source:jpeg(),truth,params:{modelId:null},data});
}
test('JPEG tables are checked in natural order, with finite integer sums and curve normalization',async()=>{
  await status(await quality(),OK);
  await status(await quality(d=>d.quantization.tables[0].reverse()),BAD,'quantization-tables');
  await status(await quality(d=>d.qualities[4]=4),BAD,'invalid-quality-samples');
  await status(await quality(d=>d.raw[4]=null),BAD,'invalid-quality-samples');
  await status(await quality(d=>d.raw[4]+=.001),BAD,'integer-sum-of-gray-errors');
  await status(await quality(d=>d.curve[4]=.123),BAD,'curve-normalization');
  await status(await quality(d=>d.minimum=95),BAD,'minimum-convention');
  await status(await quality(d=>d.estimate.quality=94),BAD,'table-minimum');
  await status(await quality(d=>d.raw.fill(1)),UNKNOWN,'degenerate-quality-curve');
});
test('Negative EXIF controls reject invented coordinates or thumbnails and detect a mislabeled input',async()=>{
  const make=(tool,data,extra)=>context('metadata.'+tool,{data,truth,source:jpeg(extra),variant:'no-exif'});
  const data={metadata:{},rows:[],coordinates:null,mapUrl:null};
  await status(await make('location',data),OK);
  await status(await make('location',{...data,coordinates:[0,0]}),BAD,'no-gps');
  await status(await make('location',{...data,metadata:{'Composite:GPSPosition':'secret'}}),BAD,'no-gps');
  await status(await make('location',data,{exif:true}),UNKNOWN,'exif-present-in-negative-control');
  await status(await make('thumbnail',{available:false}),OK);
  await status(await make('thumbnail',{available:false,bytes:[1]}),BAD,'no-embedded-thumbnail');
  const metadata={'File:ImageWidth':8,'File:ImageHeight':8,'File:FileType':'JPEG',
    'File:ColorComponents':3,'File:BitsPerSample':8};
  await status(await make('exiftool',{...data,metadata}),OK);
  metadata['File:ImageHeight']=9;
  await status(await make('exiftool',{...data,metadata}),BAD,'file-headers');
});
