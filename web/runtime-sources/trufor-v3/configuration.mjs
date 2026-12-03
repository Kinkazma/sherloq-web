import {m2ToolConfiguration} from '../tool-models.js';
import {withNoiseprintCut} from './noiseprint-configuration.mjs';

export const OPERATION = 'm2.trufor-v3';
export const MODEL = 'trufor-v3-r48';
export function validateModel(model) {
  if (model?.schema !== 'sherloq.trufor-v3/1' || model.id !== MODEL || model.operation !== OPERATION
      || !['v1','v2'].includes(model.guardProfile) || !/^[a-f0-9]{64}$/.test(model.graph?.sha256)
      || !/^[a-f0-9]{64}$/.test(model.codeIdentity?.sha256)
      || model.noiseprint?.weights?.sha256 !== 'cd1bd5c4a6b759d539e85146577731e9eab4ac90098c7e7883cedb0200cddc56'
      || model.noiseprint?.program?.sha256 !== '685198cf31a40791940ee1603e68b0a23d7fe3fb98fb8dffc487d124958059ef') {
    throw Error('Invalid or unpinned TruFor V3 configuration');
  }
  return model;
}
export async function truforV3Configuration({modelURL=new URL('./model.json',import.meta.url)}={}) {
  const url=new URL(modelURL,import.meta.url);
  if(url.origin!==new URL(import.meta.url).origin)throw Error('TruFor V3 configuration must be same-origin');
  const response=await fetch(url,{cache:'no-store'});
  if(!response.ok)throw Error('TruFor V3 configuration unavailable');
  const model=validateModel(await response.json());
  const graphURL=new URL(model.graph.url,url).href;
  const noiseprintURL=new URL(model.noiseprint.url,url);
  if(new URL(graphURL).origin!==url.origin||noiseprintURL.origin!==url.origin)throw Error('TruFor V3 assets must be same-origin');
  const configuration=withNoiseprintCut(await m2ToolConfiguration('trufor'),model.noiseprint,noiseprintURL);
  return {...configuration,v3:{...model,graph:{...model.graph,url:graphURL}}};
}
