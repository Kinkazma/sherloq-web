// Optional observer loaded by Node before the qualification worker. Log only
// completed HTTP requests for application assets, without queries or headers.
import {subscribe} from 'node:diagnostics_channel';
import {appendFileSync} from 'node:fs';
import {prefix} from '../browser/server.mjs';

const log = process.env.SHERLOQ_ACCESS;
if (!log) throw Error('A temporary access log is required');
subscribe('http.server.response.finish', ({request, response}) => {
  const name = request.url.split('?', 1)[0];
  if (!name.startsWith(prefix)) return;
  const path = decodeURIComponent(name.slice(prefix.length));
  appendFileSync(log, JSON.stringify([response.statusCode, path]) + '\n');
});
