// The page path accepts only registered manifests. No path or
// ability to browse a directory ever goes to the page.
import {panelEntries} from './registry.mjs';
import {pairedEntries} from './paired.mjs';
export {panelManifest} from './registry.mjs';
export const photoManifest='12d817136e67df6d7b57e6d3e013dd65359e8cb07b21017c4cf1fb1478d76589';
const registered=new Map([
  ...panelEntries,
  ...pairedEntries,
  ['native-01',['b0793d2adda0fa6ae899c03989482bff9a42d3d5690fc7e3648f2795d730c23a','.png',512,512]],
  ['native-02',['596aa1e7cb875eb79f437e310381d26b338a81c2da23439704a73c4651e8c4bb','.png',451,300]],
  ['native-03',['cc02f8ca188b167c775a7101b5d767d1e71792cf762c33d6fa15a4599b5a8de7','.png',600,400]],
  ['native-04',['c2dd0de7c538df8d111e479619b129464d0269d0ae5fd18ca91d33a7fdfea95c','.jpg',640,427]]
]);
export const temporaryPath=p=>typeof p==='string'&&/^\/samples\/[0-9a-f]{36}$/.test(p);
export function attachment(row){
  const hashes=row.auxiliaryHashes;
  const key=row.operation==='noise.prnu'?'database':row.operation==='various.median'?'median':null;
  if(!key||row.config!==row.operation||!row.sample?.startsWith('lab35-')||row.sample.startsWith('lab35-mr-')||
     !registered.has(row.sample)||
     !hashes||Object.keys(hashes).length!==1||typeof hashes[key]!=='string'||!/^[a-f0-9]{64}$/.test(hashes[key]))
    return null;
  return {key,sha256:hashes[key],extensions:key==='database'?['.h5','.hdf5']:['.json','.model']};
}
export function admitted({row,sample},registry=registered){
  if(!row||row.expectedReferences?.length)return false;
  if(row.fixtureSource==='provided'){
    const values=registry.get(row.sample);
    const aux=attachment(row);
    if(aux){
      const {key,extensions,sha256}=aux,f=sample?.[key];
      if(!temporaryPath(f?.path)||!extensions.includes(f.ext)||f.sha256!==sha256||Object.keys(f).length!==3)
        return false;
    }else if(Object.keys(row.auxiliaryHashes??{}).length)return false;
    if(!values||row.kind!=='analysis'||row.fixture!=='photograph'||row.series!==undefined||
      !Array.isArray(row.inputHashes)||row.inputHashes.length!==1||
      !Array.isArray(row.native)||row.native.length!==2||
      !sample||Object.keys(sample).length!==(aux?2:1)||!Array.isArray(sample.files)||sample.files.length!==1)return false;
    const [sha,ext,width,height]=values,f=sample.files[0];
    return row.native[0]===width&&row.native[1]===height&&row.sizeMP===width*height/1e6&&
      row.inputHashes[0]===sha&&temporaryPath(f?.path)&&f.ext===ext&&f.sha256===sha&&Object.keys(f).length===3;
  }
  return sample==null&&row.sample===undefined&&row.auxiliaryHashes===undefined&&
    (row.fixtureSource==='synthetic'||row.kind==='studio'&&row.fixtureSource==='lesson'&&
     row.params?.scenario==='tutorial-ela');
}
