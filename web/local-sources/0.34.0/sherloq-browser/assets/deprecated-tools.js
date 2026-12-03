export const DEPRECATED_TOOLS=Object.freeze({
 'm2.trufor':'TruFor (Original)',
 'm2.trufor-mini':'TruFor Mini (V1)',
});

export function deprecatedToolPreferences(value,fallback=false){
 return Object.fromEntries(Object.keys(DEPRECATED_TOOLS).map(id=>[
  id,typeof value?.[id]==='boolean'?value[id]:fallback,
 ]));
}

export function deprecatedToolAvailable(id,preferences){
 return !Object.hasOwn(DEPRECATED_TOOLS,id)||preferences[id]===true;
}

export function deprecatedToolDisabledMessage(language){
 return language==='fr'
  ?'Activez cette version dans Réglages › Outils dépréciés.'
  :'Enable this version in Settings › Deprecated tools.';
}

export function mountDeprecatedTools(document,{anchor,closeMenus,language,isSelected,canLoad,isOffline,onChange}){
 const t=(fr,en)=>language()==='fr'?fr:en;
 const node=(tag,text)=>{
  const element=document.createElement(tag);
  if(text)element.textContent=text;
  return element;
 };
 const entry=node('button'),dialog=node('dialog'),title=node('h2'),list=node('ul'),status=node('p'),help=node('p');
 const actions=node('div'),close=node('button'),rows=new Map(),pending=new Set();
 entry.type=close.type='button';
 entry.id='deprecated-tools-settings';
 entry.setAttribute('aria-haspopup','dialog');
 entry.setAttribute('aria-controls','deprecated-tools-dialog');
 dialog.id='deprecated-tools-dialog';
 title.id='deprecated-tools-title';
 dialog.setAttribute('aria-labelledby',title.id);
 help.id='deprecated-tools-local-help';
 status.setAttribute('role','status');
 actions.className='dialog-actions';
 actions.append(close);
 dialog.append(title,list,help,status,actions);

 async function change(id,enabled,remove=false){
  if(pending.has(id)||!canLoad(id)||remove&&(isOffline()||!isSelected(id)))return;
  status.textContent='';
  pending.add(id);
  sync();
  try{
   await onChange(id,enabled,{remove});
   if(remove)status.textContent=t('Outil retiré. Vous pouvez le charger à nouveau.','Tool removed. You can load it again.');
  }catch(error){
   status.textContent=error.message;
  }finally{
   pending.delete(id);
   sync();
  }
 }

 for(const [id,name]of Object.entries(DEPRECATED_TOOLS)){
  const row=node('li'),label=node('label'),checkbox=node('input'),remove=node('button'),availability=node('small');
  row.dataset.operation=id;
  checkbox.type='checkbox';
  remove.type='button';
  checkbox.onchange=()=>void change(id,checkbox.checked);
  remove.onclick=()=>void change(id,false,true);
  label.append(checkbox,node('span',name));
  row.append(label,remove,availability);
  list.append(row);
  rows.set(id,{checkbox,remove,availability,name});
 }

 function sync(){
  const offline=isOffline();
  entry.textContent=title.textContent=t('Outils dépréciés','Deprecated tools');
  close.textContent=t('Fermer','Close');
  help.hidden=!offline;
  help.textContent=t(
   'Pour installer ou supprimer les fichiers d’un outil, ouvrez « Gérer les fonctions… » dans les réglages.',
   'To install or remove a tool’s files, open “Manage features…” in Settings.',
  );
  for(const [id,{checkbox,remove,availability,name}]of rows){
   const available=canLoad(id);
   checkbox.checked=available&&isSelected(id);
   checkbox.disabled=!available||pending.has(id);
   if(available)checkbox.removeAttribute('aria-describedby');
   else checkbox.setAttribute('aria-describedby',help.id);
   availability.hidden=available;
   availability.textContent=t('Non installé','Not installed');
   remove.hidden=offline;
   remove.disabled=!checkbox.checked||checkbox.disabled;
   remove.textContent=t('Supprimer','Remove');
   remove.setAttribute('aria-label',remove.textContent+' '+name);
  }
 }

 entry.onclick=()=>{
  closeMenus();
  status.textContent='';
  sync();
  if(!dialog.open)dialog.showModal();
 };
 close.onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{
  const menu=entry.closest('details');
  (menu?.open?entry:menu?.querySelector('summary'))?.focus();
 });
 anchor.after(entry);
 document.body.append(dialog);
 sync();
 return {sync};
}
