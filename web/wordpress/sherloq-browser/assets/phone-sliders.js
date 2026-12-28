import {installHoverSliders as nativeControls,numericSliderWindow} from './hover-sliders.js?v=0.38.0'

// Keep established range editors. Only the mouse popup is replaced.
export function installHoverSliders(options){
 const native=nativeControls({...options,enabled:false})
 const roots=new Map()
 let enabled=false
 function registerRoot(root){
   const unregister=root===document?()=>{}:native.registerRoot(root)
   const records=new Map()
   let queued=false,closed=false
   function remove(input,record){
     record.host.remove()
     records.delete(input)
   }
   function refresh(){
     queued=false
     if(closed)return
     for(const [input,record] of records){
       // A panel can be detached while its asynchronous resources retire.
       // Its controls still belong to this root, even if none are connected.
       if(!enabled||!root.contains(input)||input.type!=='number'||input.hidden||input.readOnly||
          input.hasAttribute('data-no-hover-slider')||record.host.parentNode!==input.parentNode)remove(input,record)
     }
     if(!enabled)return
     for(const input of root.querySelectorAll('input[type=number]:not([hidden],[readonly],[data-no-hover-slider])')){
       if(input.closest('[data-hover-slider-popup]')||input.closest('label')?.querySelector('input[type=range]'))continue
       const limits=numericSliderWindow(input)
       let record=records.get(input)
       if(!limits){
         if(record)remove(input,record)
         continue
       }
       if(!record){
         record=makeSlider(input)
         records.set(input,record)
       }
       record.sync(limits)
     }
   }
   function schedule(){
     if(!queued&&!closed&&enabled){queued=true;queueMicrotask(refresh)}
   }
   const observer=new MutationObserver(schedule)
   observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['min','max','step','hidden','disabled','readonly','type','value','data-hover-slider-automatic','data-no-hover-slider']})
   root.addEventListener('input',schedule,true)
   root.addEventListener('change',schedule,true)
   function dispose(){
     closed=true;observer.disconnect()
     root.removeEventListener('input',schedule,true)
     root.removeEventListener('change',schedule,true)
     for(const [input,record] of records)remove(input,record)
     roots.delete(root);unregister()
   }
   roots.set(root,{refresh,dispose,records})
   schedule()
   return dispose
 }
 registerRoot(options.root)
 // Some SHERLOQ presets write .value directly, without dispatching input.
 const clock=setInterval(()=>{
   if(!enabled||document.hidden)return
   for(const {records} of roots.values())for(const [input,record] of records){
     if(record.value!==input.value)record.sync(numericSliderWindow(input))
   }
 },200)
 return {registerRoot,setEnabled(value){
   enabled=!!value
   for(const r of roots.values())r.refresh()
 },dispose(){clearInterval(clock);for(const r of roots.values())r.dispose();native.dispose()}}
}

function makeSlider(input){
 const host=document.createElement('span')
 host.className='ph-slider'
 const shadow=host.attachShadow({mode:'open'})
 const css=document.createElement('link')
 css.rel='stylesheet';css.href=new URL('./phone-range.css?v=0.38.0',import.meta.url).href
 const range=document.createElement('input'),auto=document.createElement('button')
 range.type='range';auto.type='button';auto.textContent='Auto'
 shadow.append(css,range,auto)
 input.before(host)
 let held=false,limits
 function forward(type,event){
   const pointer=type.startsWith('pointer')
   const C=pointer?PointerEvent:Event
   const e=new C(type,{bubbles:true,composed:true,cancelable:true,...(pointer?{pointerType:event.pointerType,pointerId:event.pointerId,clientX:event.clientX,clientY:event.clientY,buttons:event.buttons,isPrimary:true}:{})})
   input.dispatchEvent(Object.assign(e,{hoverSlider:true}))
 }
 function write(value){
   if(input.disabled||input.readOnly)return
   input.value=value
   forward('input')
 }
 range.onpointerdown=e=>{
   if(range.disabled||e.button!==0||!e.isPrimary)return
   held=true;forward('pointerdown',e)
 }
 function end(e){
   if(!held)return
   held=false
   forward(e.type==='pointercancel'?'pointercancel':'pointerup',e)
   record.sync(numericSliderWindow(input))
 }
 for(const type of ['pointerup','pointercancel','lostpointercapture'])range.addEventListener(type,end)
 range.oninput=e=>{e.stopPropagation();write(range.value)}
 range.onchange=e=>{e.stopPropagation();forward('change')}
 auto.onclick=e=>{
   e.preventDefault()
   if(!limits?.automatic)return
   write(limits.automatic.value??'');forward('change')
 }
 host.addEventListener('click',e=>e.preventDefault())
 const record={host,sync(next){
   if(!next)return
   const name=input.getAttribute('aria-label')||input.labels?.[0]?.textContent.trim()||input.title||input.id||input.name
   range.setAttribute('aria-label',name)
   range.disabled=auto.disabled=input.matches(':disabled')||input.readOnly
   if(!held){
     limits=next
     range.min=next.low;range.max=next.high;range.step=next.step
     range.value=next.value
     auto.hidden=!next.automatic
     auto.setAttribute('aria-pressed',String(next.automaticActive))
     if(next.automaticActive)range.setAttribute('aria-valuetext','Auto')
     else range.removeAttribute('aria-valuetext')
   }
   record.value=input.value
   const fraction=(range.valueAsNumber-Number(range.min))/(Number(range.max)-Number(range.min))
   range.style.setProperty('--position',(Number.isFinite(fraction)?fraction*100:0)+'%')
 }}
 return record
}
