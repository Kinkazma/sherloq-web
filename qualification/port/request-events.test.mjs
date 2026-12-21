import assert from 'node:assert/strict';
import test from 'node:test';
import {prefix} from '../browser/server.mjs';
import {compactEvents,requestEvents} from './request-events.mjs';

const origin='http://127.0.0.1:23456';
const url=origin+prefix+'extension-engine/comprint.onnx';
const count=events=>events.reduce((sum,e)=>sum+(e.count??1),0);

function laboratory(){
  const failures=compactEvents(12,'omitted-errors'),warnings=compactEvents(8,'omitted-requests');
  const log=requestEvents(origin,{record:failures.add,warn:warnings.add});
  function request(raw=url,{errorText='net::ERR_ABORTED',type='fetch',method='GET',range=false}={}){
    return {url:()=>raw,method:()=>method,resourceType:()=>type,failure:()=>({errorText}),
      headers:()=>range?{range:'bytes=0-8'}:{}};
  }
  function headers(r,status){
    log.response({url:r.url,request:()=>r,status:()=>status});
  }
  function abort(raw,status=200,options){
    const r=request(raw,options);
    if(status!==null)headers(r,status);
    log.failed(r);
    return r;
  }
  return {failures,warnings,request,headers,abort,failed:log.failed};
}

test('Two receipts and 42 synthetic signals, immutable prefixes and exact deltas',()=>{
  const {warnings,abort,failures}=laboratory();
  for(let n=0;n<21;n++){
    abort();
    assert.equal(warnings.snapshot('pulse').length,Math.min(n+1,8));
  }
  const first=warnings.snapshot('checkpoint');
  assert.equal(first.length,9);
  assert.equal(count(first),21);
  assert.equal(first.at(-1).count,13);
  assert.equal(first.at(-1).status,200);
  assert.equal(first.at(-1).assetKind,'onnx');
  assert.equal(first.at(-1).code,'ERR_ABORTED');
  assert.deepEqual(warnings.snapshot('checkpoint'),first);
  for(let n=0;n<21;n++){
    abort();
    assert.deepEqual(warnings.snapshot('pulse'),first);
  }
  const second=warnings.snapshot('checkpoint');
  assert.equal(second.length,10);
  assert.equal(count(second),42);
  assert.equal(second.at(-1).count,21);
  assert.deepEqual(second.slice(0,first.length),first);
  assert.deepEqual(warnings.snapshot(),second);
  assert.equal(count(first),21);
  assert.deepEqual(failures.snapshot(),[]);
  warnings.clear();
  assert.deepEqual(warnings.snapshot(),[]);
  assert.equal(count(second),42);
});

test('Status belongs to the same request only, never its URL or a later response',()=>{
  const {warnings,request,headers,failed}=laboratory();
  const a=request(),b=request(),c=request();
  headers(a,200);headers(b,206);
  failed(b);failed(c);failed(a);failed(b);
  headers(c,200);
  assert.deepEqual(warnings.snapshot().map(e=>e.status),[206,null,200]);
});

test('A mixed group loses the basename, while status, transport and kind remain separate',()=>{
  const {abort,warnings}=laboratory();
  for(let n=0;n<8;n++)abort();
  abort(url+'?token=hidden',200);
  abort(origin+prefix+'other.onnx',200);
  abort(url,null);abort(url,206,{range:true});
  abort(origin+prefix+'weights.bin',200);
  abort(url,200,{type:'xhr',errorText:'NS_BINDING_ABORTED'});
  abort(url,200,{method:'HEAD',errorText:'cancelled'});
  const data=warnings.snapshot().slice(8);
  assert.equal('file' in data[0],false);
  assert.deepEqual(data.map(x=>[x.count,x.assetKind,x.status,x.range,x.code]),[
    [2,'onnx',200,false,'ERR_ABORTED'],[1,'onnx',null,false,'ERR_ABORTED'],
    [1,'onnx',206,true,'ERR_ABORTED'],[1,'bin',200,false,'ERR_ABORTED'],
    [1,'onnx',200,false,'NS_BINDING_ABORTED'],[1,'onnx',200,false,'CANCELLED']]);
  assert.equal(data.at(-2).type,'xhr');
  assert.equal(data.at(-1).method,'HEAD');
});

test('No location, body, parameters or private names. Transport requests are excluded',()=>{
  const {abort,failures,warnings}=laboratory();
  abort(origin+'/start/hidden',401);
  abort(origin+'/port/hidden',403);
  abort(origin+prefix+'hidden/ort.wasm?secret=hidden#hidden');
  abort(origin+prefix+'private/hidden.bin');
  abort(origin+'/lab/hidden.css');
  abort('https://hidden.invalid/hidden.js');
  abort(origin+prefix+'bad%20hidden.onnx',null,{method:'hidden',type:'hidden'});
  abort(origin+prefix+'ok.json',null,{errorText:'https://hidden.invalid/?secret=ERR_HIDDEN'});
  const events=warnings.snapshot(),errors=failures.snapshot();
  assert.equal(events.length,5);
  assert.deepEqual(events.map(x=>x.file),['ort.wasm',...Array(4).fill('[resource]')]);
  assert.equal(errors.length,1);
  assert.equal(errors[0].cause,'not-reported');
  assert.doesNotMatch(JSON.stringify([events,errors]),/hidden|secret|[:][/]|127\.0\.0\.1|wp-content/i);
});

test('A response error and a failed body keep their original, separate severity',()=>{
  const {abort,failures,warnings}=laboratory();
  abort(url,404);
  abort(url,200,{errorText:'net::ERR_CONNECTION_RESET'});
  assert.deepEqual(failures.snapshot().map(x=>[x.kind,x.status,x.cause]),
    [['response',404,undefined],['request',200,'ERR_CONNECTION_RESET']]);
  assert.equal(warnings.snapshot()[0].status,404);
  for(let n=0;n<35;n++)abort(url,200,{errorText:'net::ERR_FAILED'});
  const f=failures.snapshot();
  assert.equal(count(f),37);
  assert.equal(f.at(-1).kind,'omitted-errors');
  assert.equal(f.at(-1).count,25);
  assert.equal(f.at(-1).status,200);
  assert.equal(f.at(-1).source,'request');
});

test('A page loss flushes pending signals and a saturated attempt respects the 64 event limit',()=>{
  const {warnings,abort}=laboratory();
  for(let i=0;i<14;i++)abort();
  assert.equal(count(warnings.snapshot('pulse')),8);
  assert.equal(count(warnings.snapshot()),14);
  warnings.clear();
  let total=0,previous=[];
  for(let mode=0;mode<6;mode++){
    for(let i=0;i<150;i++){abort(url,100+i);total++;}
    const now=warnings.snapshot(mode===5?'terminal':'checkpoint');
    assert.ok(now.length<=64);
    assert.deepEqual(now.slice(0,previous.length),previous);
    assert.equal(count(now),total);
    assert.equal(now.at(-1).detail,'limit');
    assert.equal('status' in now.at(-1),false);
    previous=now;
  }
  assert.equal(warnings.snapshot().length,64);
});
