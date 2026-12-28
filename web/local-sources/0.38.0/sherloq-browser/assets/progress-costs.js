// Coarse first-run estimates in ms, using local panel traces (roughly
// 1 MP) and archived successful sessions for the more expensive families.
// The second number excludes the panel's initial preparation. Backend,
// resolution, cold start and user choices subsequently have separate histories.
// The last term, where present, covers the transfer and first full paint.
export const additionalCosts={
 'file.digest':[25,260], 'file.hex':[10,8], 'metadata.structure':[22,470],
 'metadata.thumbnail':[22,360], 'metadata.location':[20,345], 'metadata.exiftool':[22,345],
 'metadata.c2pa':[16,55], 'comparison.image':[65,260], 'inspection.magnifier':[32,32],
 'inspection.sherloq7c':[345,1670], 'inspection.adjust':[65,55],
 'colors.plots':[110,80], 'ela.bitrate':[18,29], 'ela.energy':[475,265],
 'noise.prnu':[70,540], 'noise.noisesniffer':[64,1800], 'm2.splicebuster':[495,650],
 'jpeg.quality':[40,128], 'jpeg.multiple':[15,23], 'jpeg.ghosts':[32,55], 'jpeg.zero':[40,337],
 'jpeg.comprint':[370,6500], 'tampering.resampling':[52,17100], 'composite':[480,5100],
 'tampering.copyMove.sparse':[145,2900], 'tampering.copyMove.dense':[240,54000],
 'analysis.complete':[490,97000], 'analysis.clones':[480,93000],
 'm2.cfa':[550,1750], 'm2.catnet':[65,16200], 'm2.rita':[640,24500],
 // Importing the worker and loading the network take place inside compute().
 'm2.dinolizer':[45,3720], 'm2.dinolizer-mini':[38,1470],
 'm2.trufor-v3':[105,5100], 'm2.trufor-mini2p':[105,5180],
 'ai.text.doctamper':[350,4500], 'ai.sources.safire':[100,12850,4110],
 'ai.localization.focal':[90,11400,4210], 'ai.localization.adaifl':[90,9380,4070],
 'ai.clones.d2prl':[140,37000], 'ai.generation.dda':[360,5250],
 'ai.generation.gapl':[340,5300], 'ai.generation.spai':[53,6600],
 'ai.generation.prl':[360,4100], 'ai.generation.community-forensics':[315,1390],
 'ai.generation.bfree':[116,3200], 'ai.generation.detect':[340,4100],
 'various.ocr':[145,1560], 'various.median':[190,1820], 'various.stereogram':[55,102]
};
export function timingOperation(operation,panel){
 return operation==='ai.generation.detect'&&panel?.startsWith('ai.generation.')&&Object.hasOwn(additionalCosts,panel)?panel:operation;
}
