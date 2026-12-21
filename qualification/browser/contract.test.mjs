import {test} from 'node:test';
import assert from 'node:assert/strict';
import {effectiveMatch} from './engine.mjs';

test('Automatic recipes bind the effective selection to the imported image, including a non-square source',()=>{
  const image={width:1250,height:800};
  const recipe={kind:'automatic'};
  const polygon=[[0,0],[1249,0],[1249,799],[0,799]];
  const params={d2Minimum:123,maxConcurrent:2};
  for (const operation of ['analysis.clones','analysis.complete']) {
    const row={operation,params};
    const observed={...params,selection:{regions:[polygon],envelope:polygon,disabled:[]}};
    assert(effectiveMatch(row,recipe,image,observed));
    assert(!effectiveMatch(row,recipe,{width:1000,height:1000},observed));
    assert(!effectiveMatch(row,recipe,image,params));
    assert(!effectiveMatch(row,recipe,image,{...observed,maxConcurrent:1}));
    assert(!effectiveMatch(row,recipe,image,{...observed,selection:{...observed.selection,disabled:[1]}}));
    assert(!effectiveMatch(row,recipe,image,{...observed,unexpected:true}));
    assert(!effectiveMatch(row,{kind:'other'},image,observed));
    assert(!Object.hasOwn(params,'selection'));
  }
});
