import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {readFile} from 'node:fs/promises';
import {createToolWorkspace} from '../sherloq-browser/assets/tool-workspace.js';
import {localFeaturePolicy} from '../sherloq-browser/assets/feature-policy.js';
import {toolCatalog,toolFields} from '../sherloq-browser/assets/tool-catalog.js';
import {CLONE_ALGORITHMS,SSG_DEFAULTS} from '../sherloq-browser/assets/clone-methods.js';
import {ssgFullParams} from '../../engine-source/src/ssg-full-input.js';

// Each module URL owns a distinct WeakMap. Load the live editor and slider
// instances, and fail if either consumer starts using a different registry.
const assets=new URL('../sherloq-browser/assets/',import.meta.url);
async function dependency(parent,name){
 const code=await readFile(new URL(parent,assets),'utf8');
 const references=[...code.matchAll(/\bfrom\s*['"](\.\/[^'"]+)['"]/g)]
  .map(match=>new URL(match[1],assets)).filter(url=>url.pathname===new URL(name,assets).pathname);
 assert.equal(references.length,1,parent+' imports '+name);
 return references[0].href;
}
const registry=await dependency('tool-workspace.js','numeric-increment.js');
assert.equal(await dependency('hover-sliders.js','numeric-increment.js'),registry);
const {numericEditingIncrement}=await import(registry);
const {numericSliderWindow}=await import(await dependency('workspace.js','hover-sliders.js'));

// Linkedom has no constraint-validation implementation. Model the native number
// input rules independently of the generator, including HTML's min-based lattice.
function validity(input){
 const state={valid:true,valueMissing:false,badInput:false,rangeUnderflow:false,rangeOverflow:false,stepMismatch:false};
 if(input.disabled||input.type!=='number')return state;
 if(input.value===''){state.valueMissing=!!input.required;state.valid=!state.valueMissing;return state;}
 const value=Number(input.value);state.badInput=!Number.isFinite(value);
 if(input.min!==undefined&&input.min!=='')state.rangeUnderflow=value<Number(input.min);
 if(input.max!==undefined&&input.max!=='')state.rangeOverflow=value>Number(input.max);
 if(input.step!=='any'){
  const step=Number(input.step||1),base=Number(input.min||0),quotient=(value-base)/step;
  state.stepMismatch=Number.isFinite(quotient)&&Math.abs(quotient-Math.round(quotient))>1e-7;
 }
 state.valid=![state.valueMissing,state.badInput,state.rangeUnderflow,state.rangeOverflow,state.stepMismatch].some(Boolean);return state;
}
function environment(){
 const {document,window}=parseHTML('<html><body><section id="analysis-controls"></section><div id="viewport"></div></body></html>'),messages=[],changes=[];let language='fr';
 // Linkedom omits table methods used by the DinoLizer and TruFor panels.
 // Supply them locally so the test still traverses the complete catalog.
 const create=document.createElement.bind(document);
 document.createElement=(name,...args)=>{
  const element=create(name,...args);
  if(name==='table')element.createCaption??=()=>{const caption=create('caption');element.prepend(caption);return caption;};
  if(name==='table')for(const [method,tag] of [['createTHead','thead'],['createTBody','tbody']]){
   element[method]??=()=>{
    const section=create(tag);element.append(section);
    section.insertRow=()=>{const row=create('tr');section.append(row);return row;};
    return section;
   };
  }
  return element;
 };
 Object.defineProperty(globalThis,'document',{value:document,configurable:true,writable:true});
 Object.defineProperty(globalThis,'Option',{value:class{constructor(text,value){const option=document.createElement('option');option.textContent=text;option.value=value;return option;}},configurable:true,writable:true});
 Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return [...this.options].find(option=>option.hasAttribute('selected'))?.value||this.options[0]?.value||'';},set(value){for(const option of this.options)option.toggleAttribute('selected',option.value===String(value));}});
 window.HTMLInputElement.prototype.checkValidity=function(){return validity(this).valid;};
 window.HTMLInputElement.prototype.reportValidity=function(){this.validity=validity(this);if(!this.validity.valid)this.oninvalid?.();return this.validity.valid;};
 const workspace=createToolWorkspace({document,language:()=>language,getClient:async()=>{throw Error('No engine in control tests');},run(){},cancel(){},showSurface(){},download(){},notify:value=>messages.push(value),onSettings:value=>changes.push(value)});
 return {workspace,document,window,messages,changes,setLanguage:value=>language=value,parameter:key=>document.getElementById('tool-param-'+key.replaceAll('.','-'))};
}
test('Every generated continuous number retains an actionable editing increment',()=>{
 const h=environment();let count=0;try{for(const id of Object.keys(toolCatalog)){h.workspace.select(id);for(const field of toolFields(id).filter(f=>f.type==='number'&&!f.choices)){
  const input=h.parameter(field.key);if(input.step==='any'){count++;assert.ok(Number.isFinite(numericEditingIncrement(input))&&numericEditingIncrement(input)>0,id+'.'+field.key);}
 }}assert.ok(count>20);}finally{h.workspace.dispose();}
});
test('SHERLOQ arrows align to integers while the slider and typed values stay continuous',()=>{
 const h=environment();try{h.workspace.select('inspection.sherloq7c');
 for(const C of ['PointerEvent','KeyboardEvent'])if(!h.window[C])h.window[C]=class extends h.window.Event{constructor(type,init={}){super(type,init);for(const [key,value]of Object.entries(init))if(!(key in this))Object.defineProperty(this,key,{value});}};
 const click=(button,detail=1)=>{if(detail){button.dispatchEvent(new h.window.PointerEvent('pointerdown',{bubbles:true,cancelable:true,button:0,pointerId:1,isPrimary:true}));h.document.dispatchEvent(new h.window.PointerEvent('pointerup',{bubbles:true,pointerId:1}));}else button.dispatchEvent(Object.assign(new h.window.Event('click',{bubbles:true,cancelable:true}),{detail:0}));};
 for(const field of ['revelation','micro']){
  const input=h.parameter(field);assert.equal(input.step,'any');assert.equal(numericEditingIncrement(input),1);input.setAttribute('step',input.step);assert.equal(numericSliderWindow(input).step,'any');
  const up=input.parentNode.querySelector('[data-numeric-direction="1"]'),down=input.parentNode.querySelector('[data-numeric-direction="-1"]');assert.ok(up&&down);
  h.workspace.lock(true,true,{dynamic:true});assert.equal(up.disabled,false);assert.equal(down.disabled,false);h.workspace.lock(true,true);assert.equal(up.disabled,true);assert.equal(down.disabled,true);h.workspace.lock(false,true);assert.equal(up.disabled,false);
  input.value='0.375';input.onchange();assert.equal(h.workspace.params()[field],.375);
  click(up);assert.equal(Number(input.value),1);assert.equal(h.workspace.params()[field],1);
  click(down,0);assert.equal(Number(input.value),0);assert.equal(h.workspace.params()[field],0);input.value='0.375';input.onchange();click(down);assert.equal(Number(input.value),0);
  input.value='99.75';input.onchange();click(up);assert.equal(Number(input.value),100);click(up);assert.equal(Number(input.value),100);
  input.value='0.25';input.onchange();click(down);assert.equal(Number(input.value),0);input.disabled=true;click(up);assert.equal(Number(input.value),0);input.disabled=false;
 }
 }finally{h.workspace.dispose();}
});

test('standalone mode changes remember each size without rounding continuous settings',()=>{
 const h=environment();try{
  h.workspace.select('inspection.sherloq7c');
  const select=(key,value)=>{const input=h.parameter(key);input.value=JSON.stringify(value);input.onchange();};
  const verify=(mode,size)=>{
   const params=h.workspace.params();
   assert.equal(params.computationMode,mode);assert.equal(params.maxSide,size);
   assert.equal(JSON.parse(h.parameter('computationMode').value),mode);
   assert.equal(JSON.parse(h.parameter('maxSide').value),size);
   assert.equal(params.revelation,0);assert.equal(params.micro,12.375);
  };
  for(const [key,value] of [['revelation',0],['micro',12.375]]){
   const input=h.parameter(key);input.value=String(value);input.onchange();
  }
  verify('mini','native');select('maxSide',2048);
  select('computationMode','precision');verify('precision',512);select('maxSide','native');
  select('computationMode','fast');verify('fast',1024);select('maxSide',256);
  for(const [mode,size] of [['mini',2048],['precision','native'],['fast',256]]){
   select('computationMode',mode);verify(mode,size);
  }
 }finally{h.workspace.dispose();}
});


test('Other decimal editors keep their original fine increments and continuous sliders',()=>{
 const h=environment();try{for(const [operation,key,increment]of [['tampering.resampling','fourier.gamma',.1],['noise.noisesniffer','lowFrequencyFraction',.01]]){
  h.workspace.select(operation);const input=h.parameter(key);assert.equal(input.step,'any');assert.equal(numericEditingIncrement(input),increment);input.setAttribute('step',input.step);assert.equal(numericSliderWindow(input).step,'any');
 }}finally{h.workspace.dispose();}
});
