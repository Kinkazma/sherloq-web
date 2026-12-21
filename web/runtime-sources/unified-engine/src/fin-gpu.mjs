import "../../runtime-context.js?v=0.33.3";
// Ce chemin ne traite que les restitutions après destruction acquise.
// Une perte confirmée met fin au contexte. Elle ne prouve aucun calcul.
export function terminalDevice(owner, device, operation) {
  if (!owner.deviceDestroyed || !device || owner.device !== device)
    throw new Error('No matching destroyed device');
  const loss = device.lost;
  const pending = operation();
  if (typeof loss?.then !== 'function')
    return Promise.resolve(pending).then(value => ({kind:'queue', value}));
  const terminal = Promise.resolve(loss).then(info => ({
    kind:'lost', reason: info?.reason === 'destroyed' ? 'destroyed' : 'unknown'
  }));
  // Un refus de la file sans signal de perte ne suffit jamais à rendre le crédit.
  const queue = Promise.resolve(pending).then(value => ({kind:'queue', value}), () => terminal);
  return Promise.race([terminal, queue]);
}

// Ces fonctions s'appliquent à la restitution d'un propriétaire. Elles ne
// confirment ni une soumission active ni le contenu d'une lecture.
export async function finishOwnerQueue(owner,device,request){
  if(!owner.deviceDestroyed){await request();return false;}
  const receipt=await terminalDevice(owner,device,async()=>request());
  owner.lastDeviceRetirement=receipt.kind;
  owner.lastRetirementReason=receipt.reason;
  return receipt.kind==='lost';
}

export async function finishOwnedScopes(owner,record,EngineError){
  const device=record.device;
  if(!record.drained){
    const lost=await finishOwnerQueue(owner,device,()=>device.queue.onSubmittedWorkDone());
    record.drained=true;
    if(lost){record.scopes=0;return;}
  }
  while(record.scopes){
    const receipt=await terminalDevice(owner,device,async()=>device.popErrorScope());
    if(receipt.kind==='lost'){record.scopes=0;return;}
    record.scopes--;
    if(receipt.value)throw new EngineError('UNSUPPORTED_BACKEND',receipt.value.message);
  }
}
