import {test} from 'node:test';
import assert from 'node:assert/strict';
import {withinFlatBlocks,grayAt} from './engine.mjs';

test('Unencoded control uses whole 8 by 8 levels and an exact 392 pixel translation',()=>{
  assert.equal(grayAt('jpeg-edit',472,472),grayAt('jpeg-edit',80,80));
  assert.equal(grayAt('jpeg-edit',671,671),grayAt('jpeg-edit',279,279));
  for(const [x,y] of [[471,472],[472,471],[672,671],[671,672]])
    assert.equal(grayAt('jpeg-edit',x,y),grayAt('exif-jpeg',x,y));
  assert.equal(grayAt('exif-jpeg',0,0),16);
  assert.notEqual(grayAt('jpeg-edit',472,472),grayAt('exif-jpeg',472,472));
});

test('Contrast within flat DC blocks ignores transitions at the block boundary',()=>{
  const data=new Uint8Array(16*8*4);
  for(let i=0;i<16*8;i++){
    const level=i%16<8?42:99;
    data.set([level,level,level,255],4*i);
  }
  const clean={blocks:2,pairs:224,nonuniformBlocks:0,unequalPairs:0,nonNeutralPixels:0,maxNeighborChange:0};
  assert.deepEqual(withinFlatBlocks(data,16,8),clean);
  data[0]++;
  assert.deepEqual(withinFlatBlocks(data,16,8),{...clean,nonuniformBlocks:1,unequalPairs:2,
    nonNeutralPixels:1,maxNeighborChange:1});
  data.fill(96,(16+10)*4,(16+10)*4+3);
  assert.deepEqual(withinFlatBlocks(data,16,8),{...clean,nonuniformBlocks:2,unequalPairs:6,
    nonNeutralPixels:1,maxNeighborChange:3});
  assert.throws(()=>withinFlatBlocks(data,4,32));
  assert.throws(()=>withinFlatBlocks(data.subarray(1),16,8));
});
