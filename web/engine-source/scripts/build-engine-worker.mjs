#!/usr/bin/env node
// Local, deterministic packaging only. No model/adapter work or runtime probes.
import {readFile,writeFile,mkdir,rename,rm,readdir} from 'node:fs/promises';
import path from 'node:path';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),slash=s=>s.split(path.sep).join('/');
export const sourceLibrarySelector="// Source checkout/default engine library. Packaging selects a verified bundle.\nexport const engineLibraryURL=base=>new URL('./index.js',base);\n";
export const sourceSelector="// Source checkout/default runtime. The packaging build may replace this small\n// selector only after validating its separately generated Worker artifact.\nexport const engineWorkerURL=base=>new URL('./worker.js',base);\n";
// The Worker installs the bridge and the engine library registers budgets on that same instance.
const canonicalSharedEntries=Object.freeze(['src/native-preview-peer-finance.js','src/captured-ownership-control.js','src/neural-window-engine-link.js']);
const nonliteral=new Map([['src/ai-detectors-worker.js',new Set(['job.ortModuleUrl'])],['src/ai-detectors-resident-worker.js',new Set(['job.config.contractModuleUrl','job.config.ortModuleUrl','job.config.gpuPolicyModuleUrl'])],['src/automatic-runtime.js',new Set(['config.preparationFactoryUrl','config.siftFactoryUrl'])],['src/extensions-adapter.js',new Set(['url'])],['src/ssg-edges.js',new Set(['url'])],['src/ssg-localization-module.js',new Set(['url.href'])]]);
const safeRelative=name=>{if(typeof name!=='string'||!name||name.startsWith('/')||name.includes('\\')||name.split('/').some(p=>p==='..'||p==='.'||!p))throw Error('Unsafe artifact path '+name);return name;};
const atomic=async(file,bytes)=>{await mkdir(path.dirname(file),{recursive:true});const temporary=file+'.worker-build-tmp';await writeFile(temporary,bytes);await rename(temporary,file);};
function walk(node,visit){if(!node||typeof node!=='object')return;if(Array.isArray(node)){for(const child of node)walk(child,visit);return;}if(typeof node.type==='string')visit(node);for(const [key,value]of Object.entries(node))if(!['comments','tokens','loc','extra'].includes(key))walk(value,visit);}
export function inspectImports(code,file,parse){const imports=[];walk(parse(code,file,true),node=>{let argument;if(node.type==='ImportExpression')argument=node.source;else if(node.type==='CallExpression'&&node.callee?.type==='Import')argument=node.arguments[0];if(!argument)return;const literal=argument.type==='StringLiteral'||argument.type==='Literal'&&typeof argument.value==='string';if(!literal){const expression=code.slice(argument.start,argument.end).trim();if(!nonliteral.get(file)?.has(expression))throw Error('Unreviewed nonliteral import '+file+': '+expression);imports.push({expression,line:node.loc?.start.line});}});return imports;}
// An extended decoder is a disposable worker. Package its same-directory
// imports together so each new photograph does not refetch a graph of small
// scripts. Nothing is retained from the previous decoder instance or heap.
// Dependencies outside src stay at the original, versioned resource URLs.
const mediaPeer='src/media-codec-peer.js';
const mediaEntry='src/media-codec-worker.js';
const mediaClient='src/media-codec-client.js';
export async function makeMediaPeer({engineRoot,dependenciesRoot=engineRoot,remember}){
 const esbuild=createRequire(path.join(path.resolve(dependenciesRoot),'package.json'))('esbuild');
 if(esbuild.version!=='0.28.2')throw Error('Pinned esbuild 0.28.2 required');
 const files=new Set();
 const result=await esbuild.build({
  entryPoints:[path.basename(mediaEntry)],write:false,bundle:true,metafile:true,
  format:'esm',target:'esnext',platform:'browser',keepNames:true,minifyWhitespace:true,
  banner:{js:'// Generated from src/media-codec-worker.js by scripts/build-engine-worker.mjs --prepare-media.'},
  plugins:[{name:'codec',setup(build){
   build.onResolve({filter:/.*/},({path:specifier})=>{
    if(specifier.startsWith('../vendor/')){
     safeRelative(specifier.slice(3));
     return {external:true,path:specifier};
    }
    // This also preserves import.meta.url relative lookups. A nested source
    // requires an explicit URL mapping before it may join this graph.
    if(!/^(?:\.\/)?[A-Za-z0-9][A-Za-z0-9._-]*\.js$/.test(specifier))throw Error('Review media import '+specifier);
    return {path:path.basename(specifier),namespace:'peer'};
   });
   build.onLoad({filter:/.*/,namespace:'peer'},async({path:name})=>{
    const rel='src/'+name;
    if(rel===mediaPeer||rel===mediaClient||rel==='src/useful-work-code-identity.js')throw Error('Circular media dependency '+rel);
    files.add(rel);
    const file=path.join(engineRoot,rel);
    return {contents:remember?await remember(file,'engine'):await readFile(file),loader:'js'};
   });
  }}]
 });
 if(result.outputFiles.length!==1||result.warnings.length||!files.has(mediaEntry))throw Error('Review media bundle outputs');
 const bytes=result.outputFiles[0].contents;
 return {bytes,record:{entry:mediaEntry,path:mediaPeer,sha256:sha(bytes),bytes:bytes.length,inputs:[...files].sort()}};
}
// Only the packaged main Worker selects the generated decode program.
// Its client is shared with the engine library. The source-only path keeps
// loading the editable module and exports retain their normal endpoint.
function withMediaPeer(source){
 return "import {usePackagedMediaDecoder} from './media-codec-client.js';\nusePackagedMediaDecoder();\n"+source;
}
export async function verifyWorkerBuild({engineRoot,uiRoot,outputRoot}){
 const manifest=JSON.parse(await readFile(path.join(outputRoot,'worker-bundle-build.json'),'utf8'));if(manifest.schema!=='sherloq.worker-build/1')throw Error('Unknown Worker build record');
 if(manifest.builderSha256!==sha(await readFile(fileURLToPath(import.meta.url))))throw Error('Stale Worker builder');
 if(JSON.stringify(manifest.canonicalSharedEntries)!==JSON.stringify(canonicalSharedEntries))throw Error('Stale canonical shared module inventory');
 for(const file of canonicalSharedEntries)if(!manifest.sharedClosure.includes(file)||!manifest.inputs.some(row=>row.root==='engine'&&row.path===file)||manifest.embedded.includes(file)||manifest.engineLibrary?.embedded?.includes(file))throw Error('Canonical singleton is not external '+file);
 const peer=manifest.mediaPeer;
 if(!manifest.sharedClosure.includes(mediaClient)||peer?.entry!==mediaEntry||peer.path!==mediaPeer||!peer.inputs?.includes(mediaEntry)||
    !peer.inputs.every(key=>manifest.inputs.some(row=>row.root==='engine'&&row.path===key))||
    !manifest.inputs.some(row=>row.root==='engine'&&row.path===mediaPeer&&row.sha256===peer.sha256&&row.bytes===peer.bytes))
  throw Error('Missing media worker evidence');
 const library=manifest.engineLibrary,librarySelector=await readFile(path.join(outputRoot,'src/engine-library-entry.js'),'utf8');
 if(library?.entry!=='src/index.js'||!/^src\/engine-library-bundle-[a-f0-9]{20}\.mjs$/.test(library.bundle)||!Array.isArray(library.embedded))throw Error('Missing engine library build proof');
 const selectedLibrary=librarySelector.match(/['"]\.\/(engine-library-bundle-[a-f0-9]+\.mjs)['"]/g)??[];
 if(selectedLibrary.length!==1||!selectedLibrary[0].includes(path.basename(library.bundle)))throw Error('Stale engine library selector');
 if(library.embedded.some(file=>manifest.sharedClosure.includes(file)))throw Error('Shared singleton entered engine library');
 if(manifest.artifacts.filter(row=>row.path===library.bundle).length!==1)throw Error('Engine library artifact absent from its proof');
 const entries=(await readdir(path.join(uiRoot,'extension-engine'))).filter(n=>/\.[cm]?js$/.test(n)).sort();if(JSON.stringify(entries)!==JSON.stringify(manifest.extensionEntries))throw Error('Stale extension module inventory');
 for(const row of manifest.inputs){const root=row.root==='engine'?engineRoot:uiRoot,p=path.join(root,safeRelative(row.path));if(sha(await readFile(p))!==row.sha256)throw Error('Stale Worker input '+row.root+'/'+row.path);}
 for(const row of manifest.artifacts){const p=path.join(outputRoot,safeRelative(row.path));if(sha(await readFile(p))!==row.sha256)throw Error('Worker artifact changed '+row.path);}
 return manifest;
}
export async function buildWorker({engineRoot,uiRoot,outputRoot,dependenciesRoot=engineRoot}){
 engineRoot=path.resolve(engineRoot);uiRoot=path.resolve(uiRoot);outputRoot=path.resolve(outputRoot);
 if(outputRoot===engineRoot)throw Error('Worker packaging output must be separate from complete source inputs');
 await atomic(path.join(outputRoot,'src/engine-worker-entry.js'),sourceSelector);
 await atomic(path.join(outputRoot,'src/engine-library-entry.js'),sourceLibrarySelector);
 const require=createRequire(path.join(path.resolve(dependenciesRoot),'package.json')),esbuild=require('esbuild'),playwrightPackage=require.resolve('playwright/package.json'),playwright=JSON.parse(await readFile(playwrightPackage,'utf8'));
 if(esbuild.version!=='0.28.2'||playwright.version!=='1.63.0')throw Error('Pinned esbuild0.28.2/Playwright1.63.0 required');
 const {babelParse}=require(path.join(path.dirname(playwrightPackage),'lib/transform/babelBundle.js')),src=path.join(engineRoot,'src'),inputRows=new Map(),dynamic=[];
 const nativeWrappers=new Set(['target-kernel.mjs','wasm/osqp.mjs','splicebuster/cpu/statistics.mjs','splicebuster/cpu/stream-statistics.mjs'].map(name=>path.join(src,name)));
 const remember=async(file,root)=>{const bytes=await readFile(file),relative=slash(path.relative(root==='engine'?engineRoot:uiRoot,file));const key=root+'/'+relative;const record={root,path:relative,sha256:sha(bytes),bytes:bytes.length},old=inputRows.get(key);if(old&&old.sha256!==record.sha256)throw Error('Input changed during parsing '+key);inputRows.set(key,record);return bytes.toString('utf8');};
 // Invalidate an old selector BEFORE any rebuild that might fail. Old bundles
 // may remain for already-loaded documents, but a new Worker uses source.
 await atomic(path.join(outputRoot,'src/engine-worker-entry.js'),sourceSelector);
 await atomic(path.join(outputRoot,'src/engine-library-entry.js'),sourceLibrarySelector);
 const classify=file=>file.startsWith(engineRoot+path.sep)?'engine':file.startsWith(uiRoot+path.sep)?'ui':null;
 const resolveModule=(request,from)=>{let result=path.resolve(from,request.split('?')[0]);const marker=path.join(uiRoot,'unified-engine')+path.sep;if(result.startsWith(marker))result=path.join(engineRoot,result.slice(marker.length));return result;};
 // Derive the shared closure anew, rather than trust a stale58-file allowlist.
 const extensionEntries=(await readdir(path.join(uiRoot,'extension-engine'))).filter(n=>/\.[cm]?js$/.test(n)).sort();if(!extensionEntries.includes('engine.js'))throw Error('Extension source entry missing');
 const media=await makeMediaPeer({engineRoot,dependenciesRoot,remember});
 if(sha(await remember(path.join(engineRoot,mediaPeer),'engine'))!==media.record.sha256)
  throw Error('Stale media worker. Run build-engine-worker.mjs --prepare-media --engine-root=... before packaging.');
 const closureResult=await esbuild.build({absWorkingDir:uiRoot,entryPoints:[...extensionEntries.map(n=>path.join(uiRoot,'extension-engine',n)),...canonicalSharedEntries.map(n=>path.join(engineRoot,n))],outdir:path.join(outputRoot,'.closure-analysis'),bundle:true,write:false,metafile:true,format:'esm',platform:'browser',target:'esnext',treeShaking:false,logLevel:'silent',plugins:[{name:'shared-closure',setup(build){build.onResolve({filter:/.*/},args=>{if(!args.importer)return;if(!args.path.startsWith('.'))return{path:args.path,external:true};const resolved=resolveModule(args.path,args.resolveDir),root=classify(resolved);if(resolved===path.join(src,'sherloq7c.js'))return{path:resolved,external:true};if(!root)return{path:args.path,external:true};if(root==='engine'&&!resolved.startsWith(src+path.sep)&&!resolved.startsWith(path.join(engineRoot,'experiments')+path.sep))return{path:resolved,external:true};return{path:resolved};});build.onLoad({filter:/\.(?:[cm]?js|json)$/},async args=>({contents:await remember(args.path,classify(args.path)),loader:args.path.endsWith('.json')?'json':'js',resolveDir:path.dirname(args.path)}));}}]});
 const shared=new Set(Object.keys(closureResult.metafile.inputs).map(p=>path.resolve(uiRoot,p)).filter(p=>p.startsWith(src+path.sep)||p.startsWith(path.join(engineRoot,'experiments')+path.sep)));
 const relative=file=>{const p=slash(path.relative(src,file));return p.startsWith('.')?p:'./'+p;};
 let packagedLibrary;
 const packageEntry=entry=>esbuild.build({absWorkingDir:engineRoot,entryPoints:[path.join(src,entry)],outfile:path.join(outputRoot,'src/worker-bundle.mjs'),bundle:true,write:false,metafile:true,format:'esm',platform:'browser',target:'esnext',minify:false,keepNames:true,treeShaking:true,logLevel:'silent',plugins:[{name:'original-source-identity',setup(build){
  build.onResolve({filter:/.*/},async args=>{if(!args.importer||!args.path.startsWith('.'))return;const resolved=resolveModule(args.path,args.resolveDir);if(entry==='worker.js'&&resolved===path.join(src,'index.js'))return{path:packagedLibrary,external:true};if(resolved===path.join(src,'sherloq7c.js')){await remember(resolved,'engine');return{path:relative(resolved),external:true};}if(nativeWrappers.has(resolved)){await remember(resolved,'engine');await remember(resolved.replace(/\.mjs$/,'.wasm'),'engine');return{path:relative(resolved),external:true};}if(shared.has(resolved)||resolved===path.join(src,'useful-work-code-identity.js')||!resolved.startsWith(src+path.sep)&&!resolved.startsWith(path.join(engineRoot,'experiments')+path.sep))return{path:relative(resolved),external:true};});
  build.onLoad({filter:/\.(?:[cm]?js|json)$/},async args=>{const raw=await remember(args.path,'engine'),file=slash(path.relative(engineRoot,args.path)),code=file==='src/worker.js'?withMediaPeer(raw):raw;if(args.path.endsWith('.json'))return{contents:code,loader:'json',resolveDir:path.dirname(args.path)};dynamic.push(...inspectImports(code,file,babelParse).map(row=>({file,...row})));const transformed=code.includes('import.meta.url')?await esbuild.transform(code,{format:'esm',target:'esnext',define:{'import.meta.url':'__sherloqOriginalModuleURL'},minify:false,treeShaking:false}):null;return{contents:transformed?'const __sherloqOriginalModuleURL = new URL('+JSON.stringify(relative(args.path))+', import.meta.url).href;\n'+transformed.code:code,loader:'js',resolveDir:path.dirname(args.path)};});
 }}]});
 const libraryBuilt=await packageEntry('index.js');
 const libraryCode=libraryBuilt.outputFiles[0].contents,libraryDigest=sha(libraryCode),libraryBundle='src/engine-library-bundle-'+libraryDigest.slice(0,20)+'.mjs',librarySelector="// Generated only after build-time input/closure checks. Pure engine exports; no Worker endpoint.\nexport const engineLibraryURL=base=>new URL("+JSON.stringify('./'+path.basename(libraryBundle))+",base);\n";
 packagedLibrary='./'+path.basename(libraryBundle);
 const built=await packageEntry('worker.js');
 if(!shared.has(path.join(engineRoot,mediaClient))||!built.outputFiles[0].text.includes('./media-codec-client.js'))
  throw Error('Media worker selection must use the shared client');
 // The browser-facing client/selector are packaging inputs even if absent from the Worker dependency graph.
 for(const name of ['worker-client.js','ai-detectors-worker.js','ai-detectors-resident-worker.js'])await remember(path.join(src,name),'engine');
 // No input may change between the parser/closure pass and publication.
 for(const row of inputRows.values()){if(row.path==='src/useful-work-code-identity.js')continue;const root=row.root==='engine'?engineRoot:uiRoot;if(sha(await readFile(path.join(root,row.path)))!==row.sha256)throw Error('Input changed during Worker build '+row.path);}
 // Child detector Workers retain their exact module/runtime imports; validate
 // those reviewed D expressions even though URL-created Workers are not bundled.
 for(const name of ['ai-detectors-worker.js','ai-detectors-resident-worker.js'])dynamic.push(...inspectImports(await readFile(path.join(src,name),'utf8'),'src/'+name,babelParse).map(row=>({file:'src/'+name,...row})));
 const code=built.outputFiles[0].contents,digest=sha(code),bundle='src/worker-bundle-'+digest.slice(0,20)+'.mjs',selector="// Generated only after build-time input/closure checks. No runtime hash/probe.\nexport const engineWorkerURL=base=>new URL("+JSON.stringify('./'+path.basename(bundle))+",base);\n";
 const embedded=Object.keys(built.metafile.inputs).map(p=>slash(path.relative(engineRoot,path.resolve(engineRoot,p))));if(embedded.some(p=>shared.has(path.join(engineRoot,p))))throw Error('Shared singleton entered embedded Worker');
 const libraryEmbedded=Object.keys(libraryBuilt.metafile.inputs).map(p=>slash(path.relative(engineRoot,path.resolve(engineRoot,p))));if(libraryEmbedded.some(p=>shared.has(path.join(engineRoot,p))))throw Error('Shared singleton entered embedded engine library');
 await atomic(path.join(outputRoot,bundle),code);await atomic(path.join(outputRoot,libraryBundle),libraryCode);
 const artifacts=[{path:bundle,sha256:digest,bytes:code.length},{path:'src/engine-worker-entry.js',sha256:sha(selector),bytes:Buffer.byteLength(selector)},{path:libraryBundle,sha256:libraryDigest,bytes:libraryCode.length},{path:'src/engine-library-entry.js',sha256:sha(librarySelector),bytes:Buffer.byteLength(librarySelector)}],manifest={schema:'sherloq.worker-build/1',mediaPeer:media.record,builderSha256:sha(await readFile(fileURLToPath(import.meta.url))),tools:{esbuild:esbuild.version,playwright:playwright.version},entry:'src/worker.js',engineLibrary:{entry:'src/index.js',bundle:libraryBundle,embedded:libraryEmbedded},inputs:[...inputRows.values()].filter(row=>row.path!=='src/useful-work-code-identity.js').sort((a,b)=>(a.root+'/'+a.path).localeCompare(b.root+'/'+b.path)),artifacts,embedded,extensionEntries,canonicalSharedEntries,sharedClosure:[...shared].map(p=>slash(path.relative(engineRoot,p))).sort(),nonliteralImports:dynamic,sourcePreserved:true,scope:'Pure packaging; compact whitespace in the isolated media peer only. No shader/numeric rewrite, adapter/model work, or runtime identity benchmark.'};
 await atomic(path.join(outputRoot,'worker-bundle-build.json'),JSON.stringify(manifest,null,2)+'\n');try{await atomic(path.join(outputRoot,'src/engine-worker-entry.js'),selector);await atomic(path.join(outputRoot,'src/engine-library-entry.js'),librarySelector);await verifyWorkerBuild({engineRoot,uiRoot,outputRoot});return manifest;}catch(error){await atomic(path.join(outputRoot,'src/engine-worker-entry.js'),sourceSelector);
 await atomic(path.join(outputRoot,'src/engine-library-entry.js'),sourceLibrarySelector);throw error;}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=Object.fromEntries(process.argv.slice(2).filter(v=>v.startsWith('--')&&v.includes('=')).map(v=>{const i=v.indexOf('=');return[v.slice(2,i),v.slice(i+1)];})),engineRoot=args['engine-root'],uiRoot=args['ui-root'],outputRoot=args['output-root'];
 if(process.argv.includes('--prepare-media')){
  if(!engineRoot||process.argv.includes('--check')||args['source-only'])throw Error('Specify --engine-root for media preparation');
  const media=await makeMediaPeer({engineRoot,dependenciesRoot:args['dependencies-root']??engineRoot});
  await atomic(path.join(outputRoot??engineRoot,mediaPeer),media.bytes);
  console.log(JSON.stringify(media.record));process.exit(0);
 }
 if(args['source-only']){await atomic(path.join(path.resolve(args['source-only']),'src/engine-worker-entry.js'),sourceSelector);await atomic(path.join(path.resolve(args['source-only']),'src/engine-library-entry.js'),sourceLibrarySelector);console.log(JSON.stringify({status:'source-worker-selected'}));process.exit(0);}
 if(!engineRoot||!uiRoot||!outputRoot)throw Error('Required --engine-root=... --ui-root=... --output-root=...');
 const result=process.argv.includes('--check')?await verifyWorkerBuild({engineRoot,uiRoot,outputRoot}):await buildWorker({engineRoot,uiRoot,outputRoot,dependenciesRoot:args['dependencies-root']??engineRoot});console.log(JSON.stringify({status:process.argv.includes('--check')?'fresh':'built',sourceInputs:result.inputs.length,sharedModules:result.sharedClosure.length,embeddedModules:result.embedded.length,bundleBytes:result.artifacts[0].bytes}));
}
