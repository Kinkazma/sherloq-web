// A ZIP may need to restart from its original inputs if disk storage
// becomes unavailable. Protect just these live owners until delivery.
// An abandoned close request is never executed later.
export function createArchiveTicket({language,notify,diagnose}){
 const controller=new AbortController();
 const protectedOwners=new Map();
 let refused=false;
 function capture(records){
  for(const record of records)protectedOwners.set(record,record.controller);
 }
 function status(){
  if(!refused)return '';
  return language()==='fr'
   ?'Export en cours. Attendez la fin du ZIP pour fermer ou remplacer ces résultats.'
   :'Export in progress. Wait for the ZIP to finish before closing or replacing these results.';
 }
 function refuse(records){
  let count=0;
  for(const record of records){
   if(!record.closed&&record.controller&&protectedOwners.get(record)===record.controller)count++;
  }
  if(!count)return;
  refused=true;
  const receipt={attempted:0,refused:count,pending:0,code:'TAB_EXPORT_IN_PROGRESS'};
  try{diagnose({level:'warn',kind:'tool.close.refused',...receipt});}catch{}
  notify(status());
  return receipt;
 }
 return {signal:controller.signal,abort:()=>controller.abort(),capture,status,refuse};
}
