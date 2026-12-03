/** Product entry. Each call creates its own ToolClient/worker; never switches a shared TruFor session. */
export const TRUFOR_OPERATIONS=Object.freeze([
  'm2.trufor','m2.trufor-v3','m2.trufor-mini2p',
]);
export async function createTruforProductClient({operation,...options}={}){
  if(!TRUFOR_OPERATIONS.includes(operation))throw Error('Choose an explicit TruFor operation');
  if(operation==='m2.trufor'){
    const {createToolClient}=await import('../tool-client.js?v=0.34.0');
    return createToolClient(options);
  }
  if('modelURL' in options)throw Error('This operation requires its pinned TruFor model');
  const response=await fetch(new URL('./integration.json',import.meta.url),{cache:'no-store'});
  if(!response.ok)throw Error('TruFor product integration identity unavailable');
  const integration=await response.json();
  const identity=integration.models?.[operation];
  if(integration.schema!=='sherloq.trufor-product/1'||!identity?.transportSha256)throw Error('Missing product model identity');
  const client=operation==='m2.trufor-v3'
    ?await(await import('../trufor-v3/tool-client.mjs')).createTruforV3ToolClient(options)
    :await(await import('../trufor-mini2p/tool-client.mjs')).createTruforMini2PToolClient(options);
  return Object.assign(Object.create(client),{productIntegration:identity,async run(task,extras,context){
    if(task?.operation!==operation)throw Error('This client belongs to a different TruFor operation');
    const result=await client.run(task,extras,context);
    return {...result,provenance:{...result.provenance,productIntegration:identity}};
  }});
}
