import "../../runtime-context.js?v=0.33.3";
import {EngineError} from './errors.js';
import {withRetirementOwner} from './owner-retirement-error.js';

function accepted(ack){
 if(ack===false||ack===0)throw new EngineError('STORAGE_IO','Output retirement was refused.');
}

// A temporary session must stay alive until the store has acknowledged
// removal. Release requests may race a retry or the shutdown of the client.
export function exportRetirement(store,session){
 let retiredStore=false,pending;
 return function dispose(){
  return pending??=(async()=>{
   if(!retiredStore){
    accepted(await store?.dispose());
    retiredStore=true;
   }
   if(session)accepted(await session.dispose());
  })().catch(error=>{pending=null;throw error;});
 };
}

// A failed construction has no public descriptor to release. Only retain a
// retry when cleanup itself fails. No global list, data or timer is needed.
const owed=new WeakMap();
export function pendingExports(budget){return owed.has(budget);}
export async function discardExport(budget,store,session,primary){
 if(!store&&!session)return;
 const dispose=exportRetirement(store,session);
 try{await dispose();}
 catch(error){
  const set=owed.get(budget)??new Set();
  async function retry(){
   await dispose();
   set.delete(retry);
   if(!set.size&&owed.get(budget)===set)owed.delete(budget);
  }
  set.add(retry);
  owed.set(budget,set);
  throw withRetirementOwner(primary,{dispose:retry},error);
 }
}

export async function retryExports(budget){
 const set=owed.get(budget);
 if(!set)return;
 const results=await Promise.allSettled(Array.from(set,retry=>retry()));
 const failure=results.find(item=>item.status==='rejected');
 if(failure)throw failure.reason;
}
