// The source model is immutable. Append the diagnostic branch only when
// creating the V3 session, in the same byte buffer as the downloaded weights.
const SOURCE_SHA256 = '078016b5d6efeae0eb5dd0a5e2d63513eab2ff340ba9c8f62823e081c9f85bc1';
const SOURCE_BYTES = 264848867;
export const DIAGNOSTIC_GRAPH_SHA256 = '79a15e209e1fbb5835eab89a5eeda26bea9f78a636b758d9b8a9ce26b7a5ca0a';

// GraphProto fragment generated and checked by verify.py. A single Gather
// on /localization/5/Relu_output_0, axis 1, index [13] (= 333 - 5 * 64).
// Only [1,1,ceil(H/4),ceil(W/4)] leaves the graph, never the 64-channel band.
const BRANCH = Uint8Array.from(atob(
  'ClYKHS9sb2NhbGl6YXRpb24vNS9SZWx1X291dHB1dF8wCgpzcTMzM2luZGV4EhRuZXVyb24zMzNfYWN0aXZhdGlvbiIGR2F0aGVy' +
  'KgsKBGF4aXMYAaABAioTCAEQBzoBDUIKc3EzMzNpbmRleGIqChRuZXVyb24zMzNfYWN0aXZhdGlvbhISChAIARIMCgIIAQoCCAEKAAoA'
), c => c.charCodeAt(0));

export const diagnosticGraphBytes=SOURCE_BYTES+BRANCH.length;
export async function openDiagnosticGraph(response, expected, budget) {
  if (expected !== SOURCE_SHA256) throw Error('Unsupported TruFor V3 decoder for channel 333');
  const graphBytes = new Uint8Array(SOURCE_BYTES + BRANCH.length);
  const reader = response.body.getReader();
  let n = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value.length > SOURCE_BYTES - n) {
        await reader.cancel();
        throw Error('Oversized V3 graph');
      }
      graphBytes.set(value, n);
      n += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (n !== SOURCE_BYTES) throw Error('Truncated V3 graph');
  const copy=budget?.reserve(n);
  let digest;
  try{digest=await crypto.subtle.digest('SHA-256',graphBytes.subarray(0,n));}
  finally{copy?.();}
  const verifiedSha256 = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
  if (verifiedSha256 !== SOURCE_SHA256) throw Error('V3 graph fingerprint differs');

  // These offsets apply only to the exact digest checked above. Move the
  // 23 trailing ModelProto bytes (opsets), then extend field 7 (graph).
  const end = SOURCE_BYTES - 23;
  graphBytes.copyWithin(end + BRANCH.length, end, SOURCE_BYTES);
  graphBytes.set(BRANCH, end);
  graphBytes.set([0xce, 0x8c, 0xa5, 0x7e], 19); // varint(264848821 + 153)
  return {graphBytes, verifiedSha256};
}
