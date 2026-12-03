import {readBootstrapBytes} from './bootstrap-metadata.js?v=0.34.0';
import {readDependencyManifest} from './dependency-library.js?v=0.34.0';
import {validateFeatureCatalog} from './feature-catalog.js?v=0.34.0';
import {DEPRECATED_TOOLS} from './deprecated-tools.js?v=0.34.0';

const scope=new URL('./',import.meta.url),cacheName='sherloq-dependency-chunks-v1';

export function deprecatedToolWeightChunks(id,manifest,catalog){
 if(!Object.hasOwn(DEPRECATED_TOOLS,id))return [];
 const feature=validateFeatureCatalog(catalog).features.find(item=>item.id===id&&!item.protected);
 if(!feature)return [];
 const weightPaths=new Set(feature.resources.filter(path=>path.endsWith('.onnx')));
 for(const item of catalog.features)if(item!==feature)for(const path of item.resources)weightPaths.delete(path);
 // Keep shared chunks even when the shared file has a different name.
 const exclusive=new Set(),retained=new Set();
 for(const [path,file]of Object.entries(manifest.files)){
  const chunks=weightPaths.has(path)&&!file.localOnly?exclusive:retained;
  for(const hash of file.chunks)chunks.add(hash);
 }
 return [...exclusive].filter(hash=>!retained.has(hash));
}

export async function removeDeprecatedToolCache(id,storage=globalThis.caches){
 if(!Object.hasOwn(DEPRECATED_TOOLS,id)||!await storage?.has(cacheName))return;
 const read=async file=>JSON.parse(new TextDecoder().decode(await readBootstrapBytes(new URL(file,scope))));
 const config=await read('dependency-config.json?v=0.33.2');
 // Local kits own a separate installation and retention policy.
 if(!config.enabled||config.offline)return;
 const [manifest,catalog]=await Promise.all([
  readDependencyManifest(config,{storage,scopeURL:scope}),
  read('feature-catalog.json?v=0.33.2'),
 ]);
 const cache=await storage.open(cacheName);
 for(const hash of deprecatedToolWeightChunks(id,manifest,catalog)){
  await cache.delete(new URL('./__dependency_chunks__/'+hash,scope).href);
 }
}
