// Independently specified neutral calibration patches for the Web test driver.
// No engine or browser dependency, no image retained by the test.
import {createHash} from 'node:crypto';
import {deflateSync, crc32} from 'node:zlib';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
function u32(n){
  const b=Buffer.alloc(4);
  b.writeUInt32BE(n>>>0);
  return b;
}
function part(tag,bytes){
  const payload=Buffer.concat([Buffer.from(tag),bytes]);
  return Buffer.concat([u32(bytes.length),payload,u32(crc32(payload))]);
}
function raster(channels, fault) {
  const size=1000, stride=size*channels+1;
  const body=Buffer.alloc(stride*size);
  for (let y=0;y<size;y++) {
    for (let x=0;x<size;x++) {
      const o=y*stride+1+x*channels;
      body[o]=Math.floor(x/50)*13;
      body[o+1]=Math.floor(y/50)*13;
      body[o+2]=((x^y) >>> 5)*7;
      if (channels===4) body[o+3]=255;
    }
  }
  if (fault) body[32*stride+1+2*channels]++;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    part('IHDR',Buffer.concat([u32(size),u32(size),Buffer.from([8,channels===3?2:6,0,0,0])])),
    part('IDAT',deflateSync(body,{level:9})),part('IEND',Buffer.alloc(0))]);
}
const folder=process.argv[2];
const input=raster(3,false);
const sample={id:'neutral',fixture:'color-chart',sizeMP:1,
  files:[{path:'calibration.png',sha256:sha(input)}]};
const save=(name,bytes)=>writeFile(join(folder,name),bytes,{flag:'wx'});
await save('calibration.png',input);
const params={brightness:0,saturation:0,hue:0,gamma:10,shadows:0,highlights:0,sweep:127,width:255,
  sharpen:0,threshold:255,equalize:0,invert:false};
// The mathematical identity is specified before running the browser. At
// neutral settings every output sample must retain its original RGB value.
const domain=sha(JSON.stringify([1000,1000,null,null,null,null,null]))+':0-1-result';
for (const fault of [false,true]) {
  const name=fault?'counterexample':'identity';
  const png=raster(3,fault);
  const spec={rule:'identity-rgb8',params,inputSha256:sha(input),domain,
    testIntervention:fault?{x:2,y:32,channel:'r',delta:1}:null};
  const proof=JSON.stringify(spec);
  const contract={type:'png-exact',version:'sherloq.png-exact/1',
    referenceId:'neutral-'+name,referenceRole:'native',referenceSha256:sha(png),
    operation:'inspection.adjust',variant:'inspection.adjust',params,domain,model:null,
    inputSha256:sha(input),auxiliarySha256:null,width:1000,height:1000,bitDepth:8,colorType:2,
    provenance:{producer:'neutral-rgb8-fixture',revision:'1',backend:'node-cpu',
      independent:true,evidenceSha256:sha(proof)}};
  const path=fault?'modified.png':'calibration.png';
  if (fault) await save(path,png);
  const binding={case:'inspection.adjust-default-1mp',sample:'neutral',inputIndex:0,exportIndex:1,
    path,contract};
  await save(name+'.proof.json',proof);
  await save(name+'.json',JSON.stringify({schema:'sherloq.inputs/1',samples:[sample],references:[binding]}));
}
