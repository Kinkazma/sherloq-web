import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowed} from '../probes/observed/worker.mjs';
import {interactionWait} from './open-ui.mjs';
import {flow} from './flow.mjs';

test('Une image de l’éditeur reste liée à son opération, son origine et son handle',()=>{
  const origin='http://127.0.0.1:48232',scope='regions-session';
  const blob='blob:'+origin+'/12345678-1000-4321-a000-123456789abc';
  const image=(url=blob,type='image',method='GET')=>({url:()=>url,method:()=>method,resourceType:()=>type});
  assert.equal(allowed(image(),origin,scope),true);
  assert.equal(allowed(image(blob,'xhr'),origin),true);
  for(const extra of ['regions-handles','regions-multiple']){
    assert.equal(allowed(image(),origin,extra),true);
    assert.equal(allowed(image(blob,'script'),origin,extra),false);
    assert.equal(allowed(image(blob+'?x=true'),origin,extra),false);
    assert.equal(allowed(image(blob.replace('48232','48231')),origin,extra),false);
  }
  for (const other of [undefined,'wp-frame','lesson-resume','regions-session-extra'])
    assert.equal(allowed(image(),origin,other),false);
  for (const req of [image(blob+'?x=true'),image(blob+'#hash'),image(blob.slice(0,-1)),
    image(blob.replace('48232','48231')),image('https://outside.invalid/'),
    image('file:///lab/'),image(blob,'document'),image(blob,'image','POST'),
    image(blob,'image','HEAD'),image(blob,'fetch'),image(blob,'script')])
    assert.equal(allowed(req,origin,scope),false);
});

test('Le temps virtuel dépasse une heure pendant un traitement déclaré actif',async()=>{
  let t=0,n=0;
  const wait=interactionWait(async()=>{}, {clock:()=>t,sleep:async()=>{t+=905000;}});
  const result=await wait('progress',()=>++n<=4?{waitingFor:'busy'}:{observed:n});
  assert.equal(t,3620000);
  assert.equal(result.observed,5);
});

test('Une fermeture dans finally conserve la phase du problème',async()=>{
  const answer=await flow({evaluate:()=>null},async()=>{},'diagnostic',async({point,at,cleanup})=>{
    try {
      await point('start',{count:1});
      await at('original',()=>{throw Object.assign(Error('no paths allowed'),{code:'binding'});});
    } finally {await cleanup('released',{remaining:0});}
  });
  assert.equal(answer.step,'original');
  assert.equal(answer.release,'idle');
  assert.equal(answer.reason,'binding');
  assert.equal(answer.rows.at(-1).step,'released');
  assert.ok(!JSON.stringify(answer).includes('no paths allowed'));
});
