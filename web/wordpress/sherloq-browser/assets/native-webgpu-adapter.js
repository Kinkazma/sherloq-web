// The planning engine and session workers share the same adapter selection.
// A session always requests a fresh adapter in its own execution realm.
export {requestNativeWebGpuAdapter} from './unified-engine/src/gpu-native-boundary.js';
