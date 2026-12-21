import test from 'node:test';
import assert from 'node:assert/strict';
import {copyProbe} from './fixtures.mjs';

function exercise(variant) {
  function frame(width,height) {
    return {width,height,data:new Uint8ClampedArray(width*height*4)};
  }
  const input=frame(200,200);
  for(let y=0;y<200;y++)for(let x=0;x<200;x++)
    input.data.set([x,y,(x+3*y)%256,255],4*(y*200+x));
  let pasted;
  const truth=copyProbe({
    createImageData:frame,
    getImageData(...rect){assert.deepEqual(rect,[80,80,200,200]);return input;},
    putImageData(out,x,y){pasted={out,x,y};}
  },variant);
  const {out:{width,height,data},x,y}=pasted;
  assert.deepEqual(truth.source,[80,80,280,280]);
  assert.deepEqual(truth.target,[x,y,x+width,y+height]);
  assert.deepEqual([x+width/2,y+height/2],[460,180]);
  return {truth,width,height,x,y,data};
}

for(const variant of ['shift','rotate-90','mirror-x']){
  test('every transformed centre falls on its own source sample, '+variant,()=>{
    const p=exercise(variant);
    const [[a,b,c],[d,e,f]]=p.truth.affine;
    assert.equal(p.truth.sampling,'exact');
    for(let i=0;i<200;i++)for(let j=0;j<200;j++){
      const u=i+80,v=j+80;
      const x=a*u+b*v+c,y=d*u+e*v+f;
      const k=4*((y-p.y)*200+x-p.x);
      assert.equal(p.data[k],i);assert.equal(p.data[k+1],j);
      assert.equal(p.data[k+2],(i+3*j)%256);
      assert.ok(Math.hypot(u-x,v-y)<600);
    }
  });
}

test('scale is measured on inverse pixel centres, including edges and exact ties',()=>{
  const p=exercise('scale-125');
  assert.equal(p.truth.sampling,'bilinear-clamp-u8');
  assert.deepEqual(p.truth.target,[335,55,585,305]);
  assert.deepEqual(p.truth.affine,[[1.25,0,235.125],[0,1.25,-44.875]]);
  const sample=i=>Math.max(0,Math.min(199,Math.round((i+.5)/1.25-.5)));
  for(let y=0,k=0;y<250;y++)for(let x=0;x<250;x++,k+=4) {
    assert.equal(p.data[k],sample(x));
    assert.equal(p.data[k+1],sample(y));
    assert.equal(p.data[k+3],255);
  }
  // At (2,1) inverse coordinates (1.5,0.7), the third channel rounds to 4.
  assert.equal(p.data[4*252+2],4);
  assert.throws(()=>exercise('other'));
});
