const ORIGINAL_NOISEPRINT_SHA256 = 'fce01057bcd826dfaf962db12b8c900d71df14a6fe55baafe3284389da9196c1';
const ORIGINAL_PROGRAM_SHA256 = '7a49427a56f4e393fba6da2d6a30e8eae39df839428b78417ebc923455f73d8d';

/** Prepare the direct result of m2ToolConfiguration('trufor') before creating a fresh tool client. */
export function withNoiseprintCut(configuration, manifest, overlayBaseUrl) {
  const {noiseprint} = configuration;
  if (noiseprint?.asset?.sha256 !== ORIGINAL_NOISEPRINT_SHA256
      || noiseprint.asset.program?.sha256 !== ORIGINAL_PROGRAM_SHA256
      || noiseprint.runtime?.executor !== 'noiseprint-plus'
      || !configuration.segments) {
    throw new Error('The overlay requires the pinned original TruFor production configuration.');
  }
  const base = new URL(overlayBaseUrl);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const validate = (spec, filename) => {
    if (spec?.file !== filename || !(Number.isSafeInteger(spec.bytes) && spec.bytes > 0)
        || !/^[a-f0-9]{64}$/.test(spec.sha256)) {
      throw new Error(`Invalid Noiseprint++ cut descriptor for ${filename}.`);
    }
    return {...spec, url: new URL(filename, base).href};
  };
  const weights = validate(manifest.weights, 'native.weights.f32');
  const program = validate(manifest.program, 'native.program.json');
  return {...configuration, noiseprint: {...noiseprint, asset: {...weights, program}}};
}
