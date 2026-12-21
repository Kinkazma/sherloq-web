// The server exposes both ORT URLs through the same sealed, single-file block.
// Requesting its first byte runs blocks()'s full-file check. Do it once per block.
import { blocks, localFragments } from '../browser/segments.mjs';

export async function inspect(names, get = localFragments()) {
  const checked = new Map(), answers = {};
  for (const name of names) {
    if (!/^trufor-(?:v3|mini2p)\/ort\/ort-wasm-simd-threaded\.asyncify\.wasm$/.test(name))
      throw Error('Unexpected client block');
    const item = await get(name);
    if (!item || item.parts.length !== 1) throw Error('Expected a single runtime block');
    const [part] = item.parts;
    const key = JSON.stringify([part.file, part.size, part.mtime, part.sha256]);
    if (part.sha256 !== item.sha256 || part.size !== item.size)
      throw Error('Wrong client block identity');
    if (!checked.has(key)) {
      let count = 0;
      if (part.verify !== true) throw Error('Unverified client block');
      try {
        for await (const data of blocks(item,{start:0,end:0})) count += data.length;
      } catch (error) {
        if (error.code !== 'BLOCK_DIGEST_MISMATCH') throw error;
        checked.set(key,null);
        answers[name] = null;
        continue;
      }
      if (count !== 1 || part.verify) throw Error('Client content not checked');
      checked.set(key,item.sha256);
    }
    answers[name] = checked.get(key);
  }
  return answers;
}
