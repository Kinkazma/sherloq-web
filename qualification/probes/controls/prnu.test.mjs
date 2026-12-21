// Byte counts and digests only. Never decode, display or save the supplied files.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {basename} from 'node:path';
import {files,digests} from './prnu.mjs';

const refused={message:'Packaged attachments unavailable'};

test('only two neutral Playwright names, matching the packaged source registry in order',async()=>{
  const registry=JSON.parse(await fs.readFile(new URL('../../photos/sources.json',import.meta.url),'utf8'));
  const png=['chelsea.png','coffee.png'].map(file=>registry.files.find(item=>item.path===file));
  assert.ok(Object.isFrozen(digests));
  assert.deepEqual(digests,png.map(item=>item.sha256));
  assert.equal(new Set(digests).size,2);
  const attachments=await files();
  assert.equal(attachments.length,2);
  for(const [index,item] of attachments.entries()){
    assert.deepEqual(Object.keys(item).sort(),['buffer','mimeType','name']);
    assert.equal(item.name,'fixture-'+(index+1)+'.png');
    assert.equal(item.mimeType,'image/png');
    assert.ok(Buffer.isBuffer(item.buffer));
    assert.equal(item.buffer.length,png[index].bytes);
    assert.equal(createHash('sha256').update(item.buffer).digest('hex'),digests[index]);
  }
});

test('no external path argument, linked directory or linked file is admitted',async t=>{
  const lstat=fs.lstat;
  let link;
  t.mock.method(fs,'lstat',async path=>basename(path)===link?
    {isFile:()=>false,isDirectory:()=>false,isSymbolicLink:()=>true}:lstat(path));
  const open=t.mock.method(fs,'open',async()=>{throw Error('private');});
  await assert.rejects(files('../private'),refused);
  for(link of ['photos','chelsea.png'])await assert.rejects(files(),refused);
  assert.equal(open.mock.callCount(),0);
});

test('wrong size and native errors are rejected before reading, without path details',async t=>{
  const lstat=fs.lstat;
  t.mock.method(fs,'lstat',async path=>basename(path)==='photos'?lstat(path):{isFile:()=>true,size:1});
  const open=t.mock.method(fs,'open',async()=>{throw Error('private');});
  await assert.rejects(files(),refused);
  assert.equal(open.mock.callCount(),0);
  t.mock.method(fs,'realpath',async()=>{throw Error('private path');});
  await assert.rejects(files(),refused);
});

test('same-sized substitute, changed inode and interrupted reads cannot supply attachments',async t=>{
  let mode,reads=0,closures=0;
  t.mock.method(fs,'open',async path=>{
    const stat=await fs.lstat(path);
    return {
      stat:async()=>mode==='swapped'?{...stat,ino:stat.ino+1,isFile:()=>true}:stat,
      read:async(_,offset,length)=>{
        reads++;
        if(mode==='error')throw Error('private path');
        return {bytesRead:mode==='short'&&offset?0:Math.min(length,120256)};
      },
      close:async()=>{closures++;}
    };
  });
  for(const [kind,count] of [['swapped',0],['error',1],['short',2],['wrong-digest',2]]){
    mode=kind;reads=0;
    await assert.rejects(files(),refused);
    assert.equal(reads,count);
  }
  assert.equal(closures,4);
});
