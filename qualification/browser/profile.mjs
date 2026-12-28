// Self contained for page.evaluate(profile) or a WebDriver script.
// Timings are host wall time. No engine context, page assets or remote requests.
export async function profile() {
  const nav = globalThis.navigator ?? {};
  const p = {
    secure: !!globalThis.isSecureContext, isolated: !!globalThis.crossOriginIsolated,
    threads: nav.hardwareConcurrency ?? null, shared: typeof SharedArrayBuffer === 'function',
    wasmSIMD: false, wasmThreads: false, webgl: null, webgpu: !!nav.gpu,
    adapter: false, software: null, fallback: null, vendor: null, architecture: null,
    backend: null, features: [], limits: {}, arithmetic: false, allocation: null,
    transfer: null, dispatch: null, recovery: null, errors: [],
    adapterRequest:nav.gpu?'pending':'api-missing'
  };
  const error = (stage,e) => p.errors.push({stage, type:e?.name || 'Failed'});
  const timeout = async (work, ms=3000) => {
    let timer;
    try {
      return await Promise.race([work, new Promise((_,reject) => {
        timer = setTimeout(() => reject(new DOMException('Probe timeout','TimeoutError')), ms);
      })]);
    } finally { clearTimeout(timer); }
  };
  // Tiny WASM function f() -> i32. Test results, not just module validation.
  const wasm = (body,imports=[]) => Uint8Array.of(
    0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,...imports,3,2,1,0,7,5,1,1,102,0,0,
    10,body.length+4,1,body.length+2,0,...body,11);
  try {
    // (i32x4.splat(19) + i32x4.splat(23)).extract_lane(3)
    const bytes = wasm([65,19,253,17,65,23,253,17,253,174,1,253,27,3]);
    const {instance} = await WebAssembly.instantiate(bytes);
    p.wasmSIMD = instance.exports.f() === 42;
  } catch(e) { error('wasm-simd',e); }
  if (p.shared && typeof Worker === 'function') {
    let worker,url;
    try {
      // i32.atomic.rmw.add(0,5) in a separate worker sharing env.m with this page.
      const bytes = wasm([65,0,65,5,254,30,2,0],[2,11,1,3,101,110,118,1,109,2,3,1,1]);
      const m = new WebAssembly.Memory({initial:1, maximum:1, shared:true});
      const view = new Int32Array(m.buffer);
      Atomics.store(view,0,37);
      const code = 'onmessage=async({data:{bytes,m}})=>{try{const {instance}=await WebAssembly.instantiate(bytes,{env:{m}});postMessage(instance.exports.f())}catch{postMessage(null)}}';
      url = URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
      worker = new Worker(url);
      const old = await timeout(new Promise((resolve,reject) => {
        worker.onmessage = e => resolve(e.data);
        worker.onerror = worker.onmessageerror = reject;
        worker.postMessage({bytes,m});
      }));
      p.wasmThreads = old === 37 && Atomics.load(view,0) === 42;
    } catch(e) { error('wasm-threads',e); }
    finally { worker?.terminate(); if (url) URL.revokeObjectURL(url); }
  }

  // The WebGL renderer is independent evidence, never a WebGPU identity.
  let gl;
  try {
    const canvas = document.createElement('canvas');
    gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      p.webgl = {unmasked:!!ext, version:gl.getParameter(gl.VERSION),
        vendor:gl.getParameter(ext?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR),
        renderer:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)};
    }
  } catch(e) { error('webgl',e); }
  finally { gl?.getExtension('WEBGL_lose_context')?.loseContext(); }
  if (!nav.gpu) return p;

  const now = () => performance.now();
  const rate = (units,ms) => ms > 0 ? Math.round(units*100000/ms)/100 : null;
  let stage = 'adapter';
  async function exercise(adapter, recovery) {
    stage = recovery ? 'recovery-device' : 'device';
    const pending = adapter.requestDevice();
    let device,storage,read;
    try { device = await timeout(pending); }
    catch(e) { pending.then(d=>d.destroy(),()=>{}); throw e; }
    const count = recovery ? 64 : 65536, size = 4*count, passes = recovery ? 1 : 8;
    const input = Float32Array.from({length:count},(_,i)=>(i%1024)-512);
    const queue = device.queue;
    async function readBack() {
      const enc = device.createCommandEncoder();
      enc.copyBufferToBuffer(storage,0,read,0,size);
      queue.submit([enc.finish()]);
      await timeout(read.mapAsync(GPUMapMode.READ));
      const result = new Float32Array(read.getMappedRange()).slice();
      read.unmap();
      return result;
    }
    try {
      stage = recovery ? 'recovery-dispatch' : 'allocation';
      for (const kind of ['validation','out-of-memory','internal']) device.pushErrorScope(kind);
      const usage = GPUBufferUsage;
      storage = device.createBuffer({size,usage:usage.STORAGE|usage.COPY_SRC|usage.COPY_DST});
      read = device.createBuffer({size,usage:usage.MAP_READ|usage.COPY_DST});
      if (!recovery) stage = 'transfer';
      const start = now();
      queue.writeBuffer(storage,0,input);
      const copy = await readBack();
      const roundTripMs = now()-start;
      if (!copy.every((v,i)=>v===input[i])) throw Error('Readback mismatch');
      if (!recovery) {
        p.allocation = {buffers:2, bytesEach:size, verified:true};
        p.transfer = {bytesEachWay:size, roundTripMs, roundTripMiBps:rate(2*size/1048576,roundTripMs)};
        stage = 'dispatch';
      }
      const module = device.createShaderModule({code:`
        @group(0) @binding(0) var<storage, read_write> data:array<f32>;
        @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3<u32>){
          data[id.x]=data[id.x]*2.0+3.0;
        }`});
      const pipeline = await timeout(device.createComputePipelineAsync({
        layout:'auto',compute:{module,entryPoint:'main'}}));
      const group = device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
        entries:[{binding:0,resource:{buffer:storage}}]});
      const enc = device.createCommandEncoder(), pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,group);
      for (let i=0;i<passes;i++) pass.dispatchWorkgroups(count/64);
      pass.end();
      const cmd = enc.finish(), submitted = now();
      queue.submit([cmd]);
      await timeout(queue.onSubmittedWorkDone());
      const ms = now()-submitted;
      const out = await readBack();
      for (let i=0;i<3;i++) {
        const issue = await timeout(device.popErrorScope());
        if (issue) throw issue;
      }
      // Integers stay exactly representable in FP32, even with fused operations.
      const valid = out.every((v,i)=>v===(input[i]+3)*2**passes-3);
      if (!recovery) {
        p.dispatch = {passes, elementsPerPass:count, submitToDoneMs:ms,
          millionElementsPerSec:rate(passes*count/1e6,ms)};
        p.arithmetic = valid;
      }
      if (!valid) throw Error('Arithmetic mismatch');
    } finally { read?.destroy(); storage?.destroy(); device.destroy(); }
    if (!recovery) {
      stage = 'destroy';
      const loss = await timeout(device.lost);
      p.recovery = {reason:loss.reason, deliberate:loss.reason==='destroyed', arithmetic:false};
    }
  }
  try {
    // Match the native worker preference without discarding evidence about
    // browsers that only accept their default adapter. Do not retry a timeout.
    const preferred={powerPreference:'high-performance'};
    let selected=preferred, adapter, firstError;
    try { adapter=await timeout(nav.gpu.requestAdapter(preferred)); }
    catch (e) {
      if(e?.name==='TimeoutError')throw e;
      firstError=e;
    }
    const fallback=a=>a?.info?.isFallbackAdapter===true||a?.isFallbackAdapter===true||
      /swiftshader|llvmpipe|lavapipe|softpipe|software|\bwarp\b|basic render driver/i
        .test([a?.info?.vendor,a?.info?.architecture,a?.info?.device,a?.info?.description].join(' '));
    p.preferredAdapter=firstError?'rejected':!adapter?'returned-null':fallback(adapter)?'software':'returned-adapter';
    if (!adapter||fallback(adapter)) {
      let other;
      try {other=await timeout(nav.gpu.requestAdapter());}
      catch(e){if(!adapter)throw e;error('default-adapter',e);}
      if(other&&(!adapter||!fallback(other))){adapter=other;selected=undefined;}
    }
    if (!adapter) {p.adapterRequest='returned-null';return p;}
    p.selectedPreference=selected?'high-performance':'default';
    p.adapterRequest='returned-adapter';
    p.adapter = true;
    let info = adapter.info;
    if (!info && adapter.requestAdapterInfo) {
      try { info = await timeout(adapter.requestAdapterInfo()); }
      catch(e) { error('adapter-info',e); }
    }
    p.vendor = info?.vendor || null;
    p.architecture = info?.architecture || null;
    p.fallback = info?.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null;
    const identity = [p.vendor,p.architecture,info?.device,info?.description].join(' ');
    const software = /swiftshader|llvmpipe|lavapipe|softpipe|software|\bwarp\b|basic render driver/i.test(identity);
    const known = /apple|amd|intel|nvidia|qualcomm|arm\b|imagination|mediatek/i.test(p.vendor || '');
    p.software = software || p.fallback===true ? true : known && p.fallback===false ? false : null;
    p.backend = identity.match(/\b(metal|vulkan|d3d12|direct3d 12|opengl)\b/i)?.[0] ?? null;
    p.features = Array.from(adapter.features).sort();
    for (const key of ['maxBufferSize','maxStorageBufferBindingSize','maxStorageBuffersPerShaderStage',
      'maxTextureDimension1D','maxTextureDimension2D','maxTextureDimension3D','maxTextureArrayLayers',
      'maxComputeWorkgroupStorageSize','maxComputeInvocationsPerWorkgroup','maxComputeWorkgroupsPerDimension',
      'maxComputeWorkgroupSizeX','maxComputeWorkgroupSizeY','maxComputeWorkgroupSizeZ']) {
      if (Number.isFinite(adapter.limits[key])) p.limits[key]=adapter.limits[key];
    }
    await exercise(adapter,false);
    stage = 'recovery-adapter';
    const fresh = await timeout(nav.gpu.requestAdapter(selected));
    if (!fresh) throw Error('Missing replacement adapter');
    await exercise(fresh,true);
    p.recovery.arithmetic = true;
  } catch(e) {
    if (p.adapterRequest==='pending')p.adapterRequest=e?.name==='TimeoutError'?'timeout':'rejected';
    error(stage,e);
  }
  return p;
}

// Optional independent observation. Never serialize process arguments or CDP errors.
export async function chromiumEvidence(browser) {
  const result={enableGpuFlag:null,systemInfo:'unavailable',flagSource:'unknown'};
  let cdp;
  try {
    cdp=await browser.newBrowserCDPSession();
    let flags=[];
    try {
      const {gpu,commandLine}=await cdp.send('SystemInfo.getInfo');
      result.systemInfo='received';
      result.features=gpu?.featureStatus?.webgpu;
      result.renderer=gpu?.auxAttributes?.glRenderer;
      if(typeof commandLine==='string')flags=commandLine.split(/\s+/).filter(v=>v.startsWith('--'));
      if(flags.length)result.flagSource='system';
    } catch { result.systemInfo='failed'; }
    if(!flags.length) {
      try {
        const {arguments:argv}=await cdp.send('Browser.getBrowserCommandLine');
        if(Array.isArray(argv)&&argv.length){flags=argv;result.flagSource='browser';}
      }catch{ /* Unsupported on some headless builds. */ }
    }
    if(flags.length)result.enableGpuFlag=flags.includes('--enable-gpu');
  }catch{ /* No browser CDP endpoint. */ }
  finally{try{await cdp?.detach();}catch{}}
  return result;
}
