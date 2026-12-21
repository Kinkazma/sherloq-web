import {serializeEngineError} from '../../src/errors.js';
import {installWorkerMessageProtocol} from '../../src/worker-message-protocol.js';
let resident,residentURL;
installWorkerMessageProtocol(self,async data => {
  let module;
  try {
    if(resident&&data.moduleUrl!==residentURL)throw Error('Different postprocess module');
    module=resident??await (await import(data.moduleUrl)).default();
    const n=data.width*data.height;
    if(data.recycle===true){resident=module;residentURL=data.moduleUrl;}
    const ip = module._malloc(data.raw.byteLength), op = module._malloc(n * 16), interval = typeof module._d2prl_postprocess_interval==='function'?module._malloc(8):0; if (!ip || !op) throw Error('Postprocess allocation');
    try {
      module.HEAPF32.set(data.raw, ip / 4); self.postMessage({phase: 'compute',heapBytes:module.HEAPU8.length});
      if (module._d2prl_postprocess(ip, data.width, data.height, data.minimum, op, op + n * 12) !== 1) throw Error('Postprocess rejected');
      const masks = module.HEAPF32.slice(op / 4, op / 4 + 3 * n), filtered = module.HEAPF32.slice(op / 4 + 3 * n, op / 4 + 4 * n);
      const minimumInterval=interval&&module._d2prl_postprocess_interval(interval)===1?[module.HEAP32[interval/4],module.HEAP32[interval/4+1]]:undefined;
      self.postMessage({ok: true, masks, filtered, heapBytes: module.HEAPU8.length,...(minimumInterval?{minimumInterval}:{})}, [masks.buffer, filtered.buffer]);
    } finally { module._free(interval); module._free(ip); module._free(op); }
  } catch (error) { self.postMessage({ok:false,heapBytes:module?.HEAPU8?.length,error:serializeEngineError(error)}); }
},{label:'d2prl-postprocess',onFailure:error=>self.postMessage({protocolFailure:true,ok:false,error:serializeEngineError(error)})});
