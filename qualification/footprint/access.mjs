// Optional Node pre-load, limited to a resource study on a local web worker.
// Retain relative asset names only. A Range request still needs the full file.
import {subscribe} from 'node:diagnostics_channel';
import {appendFileSync} from 'node:fs';
import {prefix} from '../browser/server.mjs';

const log = process.env.SHERLOQ_ACCESS;
if (!log) throw Error('A private trace file is required');
delete process.env.SHERLOQ_ACCESS;

const recorded = new Set();
let overflow = false;
function note(url, code) {
  if (overflow || !url.startsWith(prefix)) return;
  const path = url.split('?', 1)[0].slice(prefix.length);
  let name;
  try { name = decodeURIComponent(path); } catch { name = ''; }
  if (!name || name.length>512 || !/^[a-zA-Z0-9._/-]+$/.test(name) ||
      name.split('/').some((s,i)=>!s || (s.startsWith('.') && !(i===1 && s==='.build' && name.startsWith('unified-engine/.build/'))) ||
        s==='private' || s.startsWith('private-')) || recorded.size>=8192) {
    appendFileSync(log, 'null\n');
    overflow=true;
    return;
  }
  const key=JSON.stringify([code,name]);
  if (recorded.has(key)) return;
  recorded.add(key);
  appendFileSync(log,key+'\n');
}
subscribe('http.server.request.start',({request})=>note(request.url,0));
subscribe('http.server.response.finish',({request,response})=>note(request.url,response.statusCode));
