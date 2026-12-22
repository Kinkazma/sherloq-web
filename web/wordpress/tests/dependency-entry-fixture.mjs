import {readFile} from 'node:fs/promises';

// Both module and classic releases install this same entry point. The
// embedded classic helpers would shadow the fixture's injected stores.
export async function dependencyEntry(){
  const source=await readFile(new URL('../sherloq-browser/assets/dependency-sw.js',import.meta.url),'utf8');
  const start=source.indexOf("const scope=new URL('./',self.location.href);");
  if(start<0)throw Error('Missing dependency service worker entry point');
  return source.slice(start);
}
