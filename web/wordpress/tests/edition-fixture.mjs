import {readFileSync} from 'node:fs';
const config=readFileSync(new URL('../sherloq-browser/assets/dependency-config.json',import.meta.url));
export const {manifest}=JSON.parse(config);
export function withManifest(fetcher) {
 return (url,...args)=>String(url).split('?')[0].endsWith('/dependency-config.json')
   ? Promise.resolve(new Response(config)) : fetcher(url,...args);
}
