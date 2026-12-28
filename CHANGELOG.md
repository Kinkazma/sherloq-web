# Changelog

## 0.38.0 — Memory use across analysis tabs

### Tabs and memory

- On phones and tablets, SHERLOQ can move results from inactive tabs to temporary browser storage before starting the next analysis. On computers, it takes account of available memory and the needs of the next calculation.
- Returning to a tab restores the selected view, settings and zoom. The 3D views also retain their camera angle. Results remain available during the session.
- Exporting all tabs reads the results one at a time to keep memory use down.

### Opening images and tracking progress

- Images open faster, particularly large JPEGs. On supported devices, WebGPU speeds up the conversion of RAW and 16-bit TIFF images for display.
- Both progress bars follow preparation, computation, transfers and display. Between updates from the engine, they estimate progress from the time taken by comparable steps. They finish when the image appears or the report is ready.

### Batch processing and exports

- The batch file picker accepts all 43 image file extensions recognized by the engine, as well as PDFs.
- Exported filenames distinguish the selected views and settings. PNG, WebP, TIFF, AVIF and HEIC exports record the available processing parameters in XMP metadata.
- Importing two archives of the same photo keeps TruFor and TruFor Mini 2P results separate.
- Large scientific exports require fewer copies in memory.

### Analysis tools

- View and export the channel 333 map from TruFor Mini 2P without running the model again.
- SHERLOQ equalization offers Precision, Fast and Mini. Mini is the default and works at the original resolution. Each mode remembers the last size selected in the tab.
- In Precision and Fast modes, the CPU and GPU can run part of the calculation in parallel.

### Fixes

- The magnifier respects the selected equalization size.
- Analyses that failed after opening an EXR file can now read the image in blocks.
- Comprint reuses its temporary storage if the browser refuses a second allocation.
- Highlighting new tools now includes DinoLizer, DinoLizer Mini, OCR and SHERLOQ equalization on phones and computers.

## 0.37.2 — Automatic layout selection

- Use touch support and screen and window dimensions alongside browser identification to recognize phones, including iPhones that Safari identifies as Macs.
- Remember explicit layout choices separately for phones and computers. Ignore older preferences that do not identify the device type. Choose **Restore automatic layout** to return to automatic selection.

## 0.37.1 — Desktop layout at startup

- Computers open in the desktop layout even if the browser remembers a previous phone preview or blocks local storage. Reloading the page ends a phone preview. Phones still remember your layout preference.
- The desktop shortcut in the phone menu now switches layouts in the same tab. If a document is open or an analysis is running, SHERLOQ keeps the current view until you can switch safely.

## 0.37.0 — DinoLizer and DinoLizer Mini

- Locate generative inpainting with DinoLizer or its lighter SHERLOQ adaptation, DinoLizer Mini. Compare the yellow outline with the source image, inspect the mask or view the underlying scores.
- Run either model on a single image or in a batch. Select them separately for offline use. The two profiles share one weight block.
- See the [examples and comparison](README.md#neural-maps-and-combined-analysis) and the [dataset and detailed results](examples/results/dinolizer/corpus.md).

## 0.36.1 — Mobile layout, tool search and TruFor memory use

- Choose the phone or desktop layout in Settings and restore automatic selection. Keep the chosen layout across sessions and defer switching while a document is open.
- Find tools by name in the desktop workspace and improve search on phones.
- Fix parallel worker startup and distinguish nested worker requests when multiple analyses start together.
- Reduce peak memory for TruFor and TruFor Mini 2P on constrained phones. Mini 2P can temporarily store intermediate maps while processing a large image. Keep the full desktop execution path and share the required offline modules when either model is removed.

## 0.36.0 — Phone workspace and model memory use

- Open a touch layout on phones. The desktop workspace remains available in a separate tab. Rotating the phone preserves the active workspace.
- Reduce peak memory on constrained phones by loading TruFor Mini 2P stages as needed and processing TruFor in windows. FOCAL, SAFIRE, AdaIFL, DTD, B-Free and SPAI also use smaller working sets.
- Release idle resources between analyses, reuse D2PRL buffers and wait for source preparation to complete. Correct reduction sizes in the affected inference modules.
- Support a manual paired CPU check on x64 and ARM64 in the portable qualification workflow.

## 0.35.1 — TruFor Mini 2P and reproduction tools

- Fix a mismatch that caused TruFor Mini 2P to reject completed results. Check the model descriptors and the code loaded by the browser during packaging.
- Align packaged runtime files with the resource catalogue and remove an absolute build path from TIFF diagnostics.
- Update the Python dependencies for TruFor Mini reproduction and export. Verify weight files against trusted hashes before loading them.

## 0.35.0 — Web sources and portable qualification

- Reuse model graphs across compatible tasks and bound temporary allocations for SIFT, image segmentation, noise analysis and tiled processing.
- Bind batch recovery to the original bytes, settings and engine edition. Retain usable results across partial failures and group errors by operation.
- Restore panel settings after source binding. Keep explicit settings imports active on open panels.
- Refresh the TruFor display and preserve separate V3 and Mini 2P routes, the original models and the linked studies.
- Add a [portable qualification runner](qualification/README.md) with pinned inputs, staged resources, resumable receipts and offline comparisons. Browser and hardware qualification remain separate from this source publication.

## 0.34.0 — TruFor WebGPU and workspace controls · 2026-12-03

- Use the WebGPU V3 graph for TruFor and add TruFor Mini 2P for preliminary batch screening. Keep TruFor (Original) and TruFor Mini (V1) available in Deprecated tools and optional in new offline installations.
- Open the [TruFor WebGPU study](examples/studies/trufor-webgpu/TruFor-WebGPU-EN.pdf) in the integrated PDF reader from either new tool. Keep the historical Mini V1 study accessible.
- Offer History and By family views in the tool catalogue, with History selected by default. Simplify the shared controls and name Noiseprint consistently.
- Export available analysis tabs from the active workspace in one archive. Close analysis tabs together and confirm separately before closing the original.
- Set DTD’s default and reset threshold to 0.85. Correct manual JPEG DCT validation, SHERLOQ equalization’s initial rendering and XFeat GPU admission.

## 0.33.3 — PCA view continuity and result reuse · 2026-11-18

- Keep the PCA scene, camera and image surfaces in place across display changes when the source and scientific model remain the same. Replace the raster after the next rendering is ready.
- Give the 3D view a usable opening area when space is constrained, while keeping the divider freely adjustable afterwards.
- Restore the visible parameter reset, keep the 3D view reset at the lower right, and reset opacity to 55% on double-click.
- Reuse exact completed whole-image PCA renderings in 8 and 16 bits when the same settings return and their resources remain cached. Preserve memory budgets, acknowledged eviction, CPU/GPU selection and normal calculation on a cache miss.

## 0.33.2 — Native precision and image inspection · 2026-11-18

- Preserve native image data separately from the screen preview, improve supported HDR/AVIF and embedded-colour-profile rendering, and correct the framing and presentation of supported RAW inputs. Sensor data and developed RGB remain distinct analysis domains.
- Extend compatible image operators to native 16-bit processing, including adjustments, equalization, gradients, magnifiers, frequencies, wavelets, noise separation, channel tools and graphical PCA. Learned models retain their own preprocessing requirements.
- Make general preparation optional, show early previews and reuse valid shared statistics and panel preparation without reducing the final analysis population or resolution.
- Consolidate local and whole-image channel histograms, with native-depth statistics, RAW sensor views, pinned selections, persistent placement and graph export.
- Improve graphical PCA layout, native computation and continuous navigation through the shared viewer.
- Add experimental Last Bit Analysis: an SDR RGB8 quantization residual with adjustable removal from 0 to 2 bits in 0.1 steps, a default 8-to-7-bit view and global stretching.
- Restore tile prefetch and continuous navigation in both magnifiers. Preserve zoom and alignment when comparing with the original, including reduced-size results, and synchronize shared equalization choices.
- Correct the composition of global adjustments, equalization and tonal scanning; restore the other effects after scanning is disabled and reuse the calculated result.
- Fix runtime module resolution for DDA, GAPL, PRL and Community Forensics without changing the models or their preprocessing. Open the comparative detector study in an overlay with continuous scrolling and zoom.
- Reuse the exact SHERLOQ revelation blend during slider changes and retain intermediate frames until the final requested value is ready, including compatible native 16-bit sources. The initial scientific calculation is unchanged.
- Refresh the project presentation and add two Last Bit Analysis examples, with source references and interpretation notes.

## 0.33.1 — Gradient preview admission · 2026-11-07

- Reject invalid gradient settings, dimensions and overflowing memory estimates before reserving optional preview resources. Normalize valid partial settings without changing the image calculation.
- Align regression fixtures with the consolidated clone menu, local-histogram lifecycle and versioned numeric controls.

## 0.33.0 — Channel histograms, TruFor Mini and luminance gradients · 2026-11-07

- Consolidate clone detection under one menu entry, using the expanded matching tool and its existing profiles; migrate legacy navigation and favourites to that entry.
- Restored the original Sobel/Krawetz calculation and intensity paths at their native settings. Added a shared historical component rendering for the other operators and corrected HSV strength encoding.
- Made Krawetz with RGB components/magnitude the default gradient panel selection.
- Kept display, intensity, equalization, luminance, physical borders and compatible spatial settings shared when switching gradient methods, including batch recipes. Added explicit Krawetz luminance, border and sampling extensions while retaining its original defaults.
- Moved supplementary gradient controls into a collapsed Advanced settings menu with the yellow outlined parameter-button styling; removed redundant result-layer and data toggles from this panel.
- Kept processor selection, Cancel and Reset in the primary gradient command flow before the inline advanced controls.
- Reduced the gradient method and display selectors, with their complete selected labels available on hover.
- Stabilized weak-contrast and single-axis gradient calculations on CPU/WebGPU, including heavily smoothed fields and the native RGB magnitude modes.
- Corrected clipped-halo memory admission, GPU recovery and retry ownership, scoped progress, and complete cleanup after temporary-storage failures.

- Added configurable luminance-gradient operators with historical component, colored orientation (HSV) and structure-tensor coherence views.
- Connected the field views to adaptive parameter previews, the common equalization pipeline and batch recipes with acquisition/exclusion domains.
- Added bounded CPU and WebGPU derivative execution; retained historical Sobel/Krawetz API rendering. See `docs/LUMINANCE-GRADIENT-FIELDS.md` for operator definitions and numerical contracts.

- Add TruFor Mini as a separate method with native localization, its own Noiseprint++ residual, WebGPU and CPU execution, batch support and independently selectable offline resources. Retain full TruFor and Channel 333.
- Preserve exact feature-catalogue bytes during local bridge updates so differences in JSON escaping or formatting cannot break offline integrity checks.
- Add a shared local and whole-image channel histogram with selectable regions, overlaid or separate RGB curves, luminance, pixel values and regional statistics. Reuse the whole-image result when leaving a live region.
- Retain a selected region and pixel when pinned; restore the normal pointer immediately after pinning. Release the selection without rerunning the source analysis.
- Decode supported native Adobe CMYK/YCCK JPEG and unsigned, uncompressed-strip TIFF channels instead of deriving CMYK values from rendered RGB. Preserve explicit rendered-RGB fallback for unsupported inputs and native-source ownership during panel closure.
- Retain the native JPEG colour decoder in the offline application shell and versioned local-update inventories.
- Render histogram curves at the screen’s pixel density and redraw cached counts when the view changes size. Export the same sharp chart through the shared PNG, WebP, TIFF, AVIF and HEIC workflow.
- Update the equalization comparison, SHERLOQ method description and source links, study documentation access and image-generation provenance.

## 0.32.0 — Recompression, SHERLOQ equalization and AI detectors · 2026-11-06

- Add experimental recompression choices to the analyses that use encoded residuals: JPEG, WebP, AVIF, HEIC/HEVC, quantized-palette PNG, JPEG2000, JPEG XL and GIF. Preserve the historical JPEG path and original encoded input for format-dependent methods.
- Share native input preparation and codec plans, batch independent quality probes and retain bounded CPU/GPU execution and recovery.
- Add ELA Synthesis from independent recompressions of the same original, with native histogram preparation, exact median combination and reuse by Energy and Biomes.
- Reuse retained Biome fields and complete exact previews, coalesce superseded gestures and keep the last accepted frame visible while its successor is prepared.
- Improve native TIFF/RAW imports, early compatible-image presentation, worker warmup and storage-aware memory admission without silently resizing scientific inputs.
- Add the frozen SHERLOQ equalization engine to Inspection, shared experimental equalization and batch processing. Keep standalone batch analysis on the whole original while retaining other methods' selections and exclusions.
- Preserve continuous sliders and decimal entry, use integer arrow nudges for SHERLOQ revelation and microcontrast, and default new SHERLOQ settings to 100% for both controls. Align region outlines and clicks with reduced outputs and contain menus within the viewport.
- Integrate optimized Splicebuster with native maps, validity fields and streaming scientific export.
- Add the independent experimental DDA, GAPL, PRL and Community Forensics 384 detectors alongside B-Free and SPAI. Retain native scores and preprocessing, lazy resource loading, shared budgets and method-specific warnings.
- Retain TruFor channel 333 during full inference and expose its diagnostic response as a cached view and numeric field. Use the grouped decoder graph without changing the original anomaly, confidence or image-level classifier.
- Correct admitted GPU routes for signal separation and rectangular Sobel gradients while preserving the reference CPU restrictions where required.
- Add the compact per-model evaluation tables, complete six-detector study and chronological method/backbone credits. Keep presentation examples and full study access separate from the change history.

## 0.31.0 — Image opening and Chromium PDF recovery · 2026-10-31

- Show an early preview for compatible images and keep it visible when a tool is opened while the native source is prepared. Calculations and exports continue to use the validated native source and selected regions.
- Reuse an available native source without waiting behind an independent queued calculation. Preserve source ownership, cancellation and cleanup.
- Start automatic calculations exactly once when a tool moves into the background before its first native display, and retain the result when returning to the tool.
- Include Chromium extension 0.5.9 sources, with PDF recovery through the source tab and the official PMC Article Datasets service when direct downloading fails. Keep the original PDF and existing permissions.
- Add the equalization example’s article reference and an attributed repository copy of the original PDF.


Implementation changes and their verification are recorded here. The [README](README.md) presents the available workflows and examples; [source identities](docs/SOURCE-IDENTITY.json) and [validation records](docs/VALIDATION.md) hold the detailed evidence.

## 0.30.0 — GPU execution, equalization and retained workflows · 2026-10-30

### Startup and saved preferences

- Prepare the resource worker before loading engine-backed preference validation, so existing 0.25 installations can migrate without clearing their caches. Read the startup language without modifying stored settings.
- Keep validated settings and favourites usable when storage prevents writing a preservation backup. Preserve the original records and keep protected writes transactional.

### Resource delivery

- Include the ELA, JPEG Ghost, JPEG-quality and Noisesniffer shader sources in the verified downloadable and offline libraries. Retain their pinned bytes and component notices.
- Bind the retained PDF reader to its native display module while keeping standard PDF.js separate. Use the current wrapper version for both the app and block editor.
- Check source-owned runtime companions independently of the manifest during reconstruction. Include the feature catalogue in locally reconstructed archives and retain restricted-model import policy.

### Display equalization

- Replace user-facing equalization controls with one compact method menu and a shared slider that retains a separate value for each method. List Histogram, CLAHE and AHE first.
- Add bi-histogram, recursive, weighted, dynamic, exposure-based and contextual equalization families, together with adaptive gamma correction. Retain the original references and experimental digital conventions in the [method notes](web/engine-source/docs/equalization.md).
- Connect the menu to global adjustments, gradients, PCA, reference comparison, signal separation, magnifier effects, classic ELA and their batch recipes. Preserve independent Linear ELA and auto-contrast controls, native analysis caches, source-region membership and existing GPU routes.
- Keep the original histogram and historical CLAHE settings on their native calculation paths. Apply other selections as bounded presentation transforms without replacing original bytes or scientific fields.

### Sobel and Krawetz luminance gradients

- Add the choice “Gradient de Sobel” / “Gradient de Krawetz” within the existing gradient analysis. Preserve Sobel as the default and retain separate display settings for each method.
- Reconstruct the Krawetz directional gradient from its published example, with fixed native blue amplitude, optional tone/inversion/equalization, and available-neighbour boundaries.
- Apply the selected method throughout native, segmented, worker and admitted-region calculations, automatic provisional proxies, batch recipes, provenance and export names. Keep excluded observations outside derivatives and tone histograms.

- Add the ELA Biome preset “Variante-4 / Variant-4” with histogram fields 30 / 520, deviation fields 10 / 50, quality 85 and overlay opacity 70.
- Preserve full adjustment slider ranges and saved backend preferences.

### GPU computation and retained native results

- Accelerate the shared dense PatchMatch core used by Zernike, SIFT, combined, mirrored and extended profiles. Reuse descriptor transport, norms and matching work while preserving the native search domain and method settings.
- Avoid a redundant GPU completion wait after successful D2PRL convolution readback. Keep its numerical operators and shared callers; retain failed GPU resources for acknowledged retry in the D2PRL ownership path.
- Generate D2PRL random candidates directly from native Philox tickets on GPU. Preserve stream state, coordinates, search iterations and retry checkpoints while removing the intermediate noise readback.
- Avoid uploading metadata unused by unmasked D2PRL evaluation. Keep the numerical shader and full strict or masked metadata unchanged.
- Add D2PRL input sides 448, 896, 1344 and 1792. Mark larger sides as experimental and retain source-region admission, native parameters and result exports.
- Correct the dedicated XFeat/LighterGlue caller to retain global attention keys, exclude self-identity in cross attention and apply spatial constraints at final assignment. Preserve the existing ALIKED and SIFT LightGlue callers. Keep admitted CNN contexts aligned to the Original image without reading excluded RGB.
- Select qualified XFeat/LighterGlue CPU and GPU partitions from completed useful work. Reuse the measured choice and compiled context under explicit memory ownership; preserve an explicit CPU route.
- Reuse one EfficientLoFTR CPU worker and a bounded cache of unchanged native graph cuts during each analysis. Retain full FP32 populations and outputs; keep GPU execution unavailable until context retirement is qualified.
- Accelerate classical SIFT, RootSIFT and G2NN extraction and matching, including bounded paged inputs. Retain native geometric verification and existing display controls.
- Choose median-feature CPU/GPU pages from distinct useful work in the requested analysis, accounting for compilation, consumption and retirement. Preserve GPU memory debts on failed fences or destruction and retry them before admitting new work.
- Reduce repeated scheduling waits while constructing PRNU fingerprints. Preserve the binary64 running mean, native crop order, training membership, HDF5 exports and sensor-coordinate matching.
- Group temporary PRNU complex-plane transfers into bounded byte windows. Preserve native FFT values and retain construction, archive and rollback owners until cleanup succeeds.
- Buffer consecutive PRNU training-mean writes into complete IndexedDB pages under the shared memory budget. Keep the native binary64 recurrence and exact fallback when optional staging cannot be admitted.
- Cancel PRNU construction cooperatively while preserving the worker, source and previous database. Retain failed temporary-session cleanup for acknowledged retry.
- Add qualified GPU stages and native CPU optimizations to signal separation, stereogram decoding, reference comparison, Noisesniffer, PRNU, wavelets, resampling, Fourier processing and median-filter detection. Preserve native threshold decisions with exact paths where numerical sensitivity requires them.
- Reuse native JPEG transforms for quality and recompression analysis. Accelerate Ghost means with the original integer JPEG operators and binary64 reduction order; retain encoded native JPEG data when archive or coefficient evidence is required.
- Accelerate ZERO and ELA energy analysis while reusing retained fields for presentation. Let classic ELA use the measured automatic backend rather than forcing CPU in the interface.
- Preserve the native cell population in scoped ELA Biomes: only complete admitted cells enter global peer statistics and segmentation. Export the admitted-cell mask and explicitly distinguish unsupported cells from observations.
- Perform scientific work on inclusions minus exclusions, preserve original coordinates and reuse complete analysis identities. Keep trace visibility and overlap controls independent from expensive inference and dense matching.
- Accelerate SSG binary morphology using the same four native periodic lines, complete padding and intermediate crops. Keep the original binary64 fallback for nonbinary and exceptional values; retain SSIM, components and thresholds.
- Accelerate SSG word-neighbour queries with the same native balanced tree, binary64 distance order and original candidate identities. Retain the scalar reference path and bounded arena ownership.
- Expose existing CPU/GPU/automatic choices for the newly accelerated families. Keep currently unqualified Plain XFeat and EfficientLoFTR GPU routes unavailable.
- Reduce per-band projection waits for retained neural results without changing native interpolation, masks or thresholds. Preserve complete result reuse for D2PRL minimum edits.
- Reuse the owned stores of a verified single full-frame D2PRL projection instead of composing them a second time. Keep native finite-value checks, masks and general multi-region composition.
- Retire worker, codec, host and GPU resources only after their ownership acknowledgements. Keep failed retirements reachable for retry, retain the primary error and preserve sources and previous results through qualified cooperative cancellations.

## 0.25.0 — Native regions, PDF magnifiers and retained results · 2026-10-26

- Let optional manifest-cache operations fall through to verified HTTP instead of waiting indefinitely. Bound small startup metadata transfers, preserve timeout causes and allow a fresh retry after failure.
- Discover revised worker scripts without delaying compatible windows or forcing active calculations to migrate. Defer analysis and offline-management modules until needed, and record startup phases.

- Treat selected acquisitions as independent native windows by default, with an explicit union mode. Preserve original coordinates and exclusions through computation, retained results, presentation and standard exports; report unsupported native contexts explicitly.
- Share region editing between Original image, individual tools and batch processing. Preserve local selections independently and leave automatic text exclusion disabled by default.
- Restore PDF page inspection, embedded-image transitions, magnifier effects and global adjustments. Add a separate placement magnifier whose enlargement follows the current image zoom.
- Preserve multi-digit input, exact numeric bounds, explicit saved zero values and per-family step settings. Start new magnifier step controls at 10 and reactivate them after image replacement.
- Reuse admitted native preparation, source statistics, model stages and display fields across compatible controls. Coalesce obsolete previews and keep native final calculations distinct from provisional views.
- Keep Biomes as the default clone view. Add finer optional trace layers, length and overlap filters, distributed pair selection and stable pair colours without modifying the Biome groups or their colours.
- Reconnect native source contexts, populations, exclusions and projections across classical operators, JPEG/CFA/noise analysis, learned matching, clone segmentation and neural forensic maps. Preserve model weights and numerical settings.
- Strengthen ownership, worker transport, cancellation and resource retirement; retain the primary error when cleanup also fails.
- Preserve partial automatic analyses and typed window-bank outputs in standard archives. Offer an explicit whole-image retry when a selected domain is unsupported, without changing the original selection after refusal.
- Show Comprint display thresholds on the same relative 0–100% scale as its heatmap. Keep raw compression distances unchanged and structured preview details in diagnostics.
- Rebuild native support resources with portable source references and retained licences. Extend verified runtime, shell, catalogue and local-update inventories coherently.

## 0.24.0 — Source regions, OCR and PDF inspection · 2026-10-20

- Add a compact RGB/HSV orientation cube with six face choices, drag rotation and 3D axis alignment. Preserve original colours, initial framing and reliable gesture completion.
- Reuse retained Fourier data and complete the Hermitian plane in bounded bands, improving frequency-separation responsiveness and progress reporting without changing the native results.
- Reuse Noise Sniffer statistics and selection stages across compatible adjustments, with adaptive previews and native final results.
- Add selectable OCR under Misc: official PP-OCRv6 Medium detection/recognition, PP-LCNet text-line orientation and Tesseract English/French LSTM best data. Keep the batch Small detector unchanged; load optional resources through the shared library.
- Open PDFs in their own reader with progressive pages, an embedded-image gallery, retained native image layers, high-density page rendering, shared loupe effects and atomic frame/camera changes. Text and vectors remain a finite raster representation.
- Select acquisitions and exclusions in Original image. Preserve native coordinates, immutable source domains and independent per-tool selections through supported native RGB, grayscale, JPEG, OCR and neural paths. Automatic ELA accepts a native rectangular selection while retaining original JPEG evidence. Unsupported domains fail explicitly; Energy/Biomes with internal holes remain unsupported.
- Reuse bounded segmented Energy/Biome presentation samples and keep idle/I/O time out of CPU cooperation accounting. Visual adjustments preserve the native scientific results and exports.
- Extend resource inventories, reconstruction and local updates with the OCR resources and retained upstream notices. Keep explicit saved slider preferences and the enabled-by-default Sliders everywhere setting.

## 0.23.0 — Interactive controls and adaptive previews · 2026-10-20

- Enable Sliders everywhere by default, preserving explicit saved opt-outs. Compact theme-aware hover controls reuse each numeric field's bounds and step without shifting the layout; the preference survives settings export/import and recovery.
- Keep brief and repeated clicks on the direct native path. Held gestures and dragging use bounded adaptive previews before restoring the exact native result on release, including release outside the control. Serialize final presentations, reject obsolete responses and keep provisional output separate from scientific results and standard exports.
- Calibrate preview resolution against measured presentation cost and memory admission, retaining reusable cost profiles and native results. The 50 ms target is adaptive rather than a universal cold-start guarantee; final methods, precision, source geometry and worker settings remain unchanged.
- Decode segmented PNG inputs with native libpng grayscale for the blocking noise filter, including 16-bit samples before reduction. Preserve RGB decoding and parity with the complete native path; this correction does not extend TIFF support.

- Enable original pixel colours by default in RGB/HSV plots, preserving saved choices and restoring the coloured view on Reset.

- Introduce the RGB/HSV point cloud with one short 3D rotation, keeping the third axis at a clear lower-left angle. Preserve the camera through previews and recalculation, let interaction cancel the introduction, and rearm it only after Reset or a new source. Double-click remains an exact aligned fit, and reduced-motion settings are respected.
- Separate existing numeric Automatic settings from the manual slider range. Reaching Automatic requires deliberate movement beyond the numeric minimum and a brief hold; the thumb enters a distinct compact area. Preserve valid zero values, source-dependent maxima and each tool’s native automatic semantics, including global adjustment and batch settings.

- Recalculate JPEG Ghosts, ZERO and stereogram results automatically after a setting changes. Complete discrete clicks directly, and restore native results after continuous previews.
- Preserve the selected JPEG Ghosts quality or original layer through previews and recalculation, choosing the nearest quality when the requested grid changes.
- Reuse retained native ZERO votes and stereogram period data for bounded provisional views. Add adaptive SAFIRE grouping previews with a 200 ms target, followed by full native grouping from retained proposals on release.
- Update FOCAL map and overlay presentation on the first change, including native menus that consume the pointer release event.
- Bound RGB/HSV sampling and hexadecimal offsets to the original source. Keep hexadecimal page navigation consistent with the current page size and allow the exact end of the file.
- Add a zero detent followed by Automatic to the wavelet decomposition-level slider, preserving the native automatic setting and nonnegative threshold semantics.
- Keep the original image when closing analysis windows, and add a button to copy the complete displayed diagnostic.
- Finish a pending native response presentation before refreshing the active tool’s available functions, preventing a stale provisional overlay.

## 0.22.0 — RITA and individual tool controls · 2026-10-19

- Reuse exact RITA graph sessions, the invariant first RGB projection and verified completed results, while prioritizing feature banks over an incomplete model cache.
- Batch native query transfers and GPU output readbacks without merging graph computations; account for their temporary buffers and preserve historical CPU query shapes on fallback. Sample retained scores directly for fast visual controls.
- Add RITA beside TruFor, using the supplied checkpoint at native dimensions with FP32 global attention. Default to the colour overlay and a display threshold of 0.5; retain the scores for fast threshold previews and exact full-resolution presentation on release.
- Add the supplied RITA/TruFor comparison for ten mixed-retouch examples in an accessible hover panel, with plain-language pixel metrics and unchanged measured values.
- Reuse the shared CPU/GPU admission, automatic RAM policy and lossless temporary storage. Allow completed neural feature banks to spill under pressure, then retry only an uncommitted working window when necessary, preserving native source geometry and scientific settings.
- Remove duplicate JSON, scientific NPZ and per-layer export controls from individual panels, including automatic analysis and the older ELA and composite panels. Keep the standard File image export and session diagnostics.
- Wire RITA into batch recipes, native-map previews, image/report archives and result reuse. Keep restricted or excluded scopes explicitly raw-only, without filtered scientific votes. Include RITA as an optional offline feature with its shared-runtime dependency and verified resource inventory.
- Finish ELA parameter previews after single spinner clicks, repeated held gestures and late change events. Retain the newest exact Energy request across obsolete replies or failures, and commit retained response views after global gesture endings without rerunning their models.
- Correct the web repository link in About and adapt the offline button to the selected light or dark theme.
- Add reconstruction and numerical qualification scripts for externally supplied RITA source and weights. See [RITA native execution](docs/RITA-NATIVE.md).

## 0.21.0 — AI detectors, document and compression analysis · 2026-10-16

- Add four independent commands: B-Free and SPAI under AI Solutions, DTD / DocTamper under Tampering, and Comprint under JPEG. The existing new-feature preference controls their yellow outline.
- Hide B-Free, SPAI and DTD by default behind the saved Enable experimental tools setting. Add a warning symbol and a brief reminder to DTD that its result can be wrong and does not constitute proof. Keep the unboxed reminder between the CPU/GPU selector and secondary actions without increasing the control height; hovering over its text shows the synthetic-example and original-publication results over the image, and the panel remains open while the pointer is over it.
- Preserve ELA results and their memory reservations after the computation workspace is released, including segmented results.
- Simplify the four added tool panels by keeping the standard image export and removing duplicate JSON, scientific NPZ and per-layer export buttons. Add adjustable DTD overlay opacity, initially 70%.
- Add two DTD presentations from the same retained response: a fixed-range heatmap by default and a colour overlay, with no reference-mask input. Add a five-pair synthetic document example with exact counts and stated limits.
- Add Comprint heatmap, colour overlay and grayscale map presentations. Add a native-distance opacity curve for the colour overlay, reaching 50% at 194 and rapidly approaching full opacity, with no additional inference.
- Add display thresholds for DTD and Comprint. Slider movement uses a cached 256-pixel proxy with integer-rounded Comprint distances and quantized DTD activations, then restores the precise view on release without another inference.
- Start the four new tools automatically when opened. Keep TruFor’s standard anomaly map as the default and offer the additional heatmap with its graduated legend.
- Present B-Free and SPAI as experimental AI detectors, with a warning symbol, a model-index gauge alongside the complete scientific table, and separate per-model results from the independent CONVEX study. Remove redundant result descriptions and model-weight notices from the four tool panels.
- Reuse shared image decoding, CPU/GPU admission, memory budgets, graph pools and temporary scientific storage. Keep whole-image scores distinct from spatial maps, preserve full numerical outputs and discard obsolete display responses.
- Include the pinned Pyodide runtime and NumPy, SciPy, scikit-image dependency closure in Comprint's resource library. Each optional tool participates in local installation, removal and restoration; the browser does not need an installed Python interpreter.
- Let local resource-presence probes fall through on missing optional files, so restoration can use another cached alias, archive or public resource without waiting for an unrelated download retry.
- Reuse an already activated local worker for resource-archive exports, including an older bridge serving the current version, without requiring a new script download while offline.
- Wait for the offline worker’s activation transaction before adopting a freshly prepared installation, avoiding a competing activation request.
- Retain the scientific and ELA runtime increments, their predecessor inventories and source/executable identities when composing the additional browser-method layer. [Methods and interpretation](docs/BROWSER-INSPECTION-METHODS.md).

## 0.20.0 — ELA views, native previews and RGB/HSV navigation · 2026-10-14

- Present ELA as Classic, Energy and Biome views, retaining explicit saved choices and migrating the former Energy-biome mode. Add the unified red/blue energy view while preserving separate signed views and independent map/overlay presentation.
- Keep the last view visible during recalculation. Coalesce continuous Classic and Biome parameter previews, reject obsolete source/gesture responses and restore the exact native result and exports on release. Shared JPEG preparation and cached residuals avoid redundant compatible recompression; draft previews cannot become scientific exports.
- Add Classic Auto using current JPEG quantization tables first, then a bounded independent native-grid DCT estimate where supported. Ambiguous traces retain the chosen quality. Residual-based gain calibration is a documented visibility rule, not a forgery probability or unique compression history. [ELA views and limits](docs/ELA-VIEWS.md).
- Show native residual and signed-score histograms for Biome with separate percentile/score units, valid original reference bounds, zero-score counts, logarithmic bar heights and provisional versus exact threshold markers.
- Preserve the exact reviewed inventory and distinct source/executable locks when exporting reconstruction sources, rather than regenerating receipt-bound metadata.
- Allow a new workspace to start alongside existing tabs and workers while pinning each owner to its immutable resource inventory. Preserve migration and resource-deletion safeguards. Compose the new five-module ELA delivery with the unchanged scientific receipt and retained predecessor locks.
- Align the initial 3D RGB/HSV view with 2D. Honor the common mouse/trackpad preference, pointer-anchored zoom after panning, visible-center buttons, fractional CSS dimensions and camera preservation across rendering fallback. Points and scientific CSV/JSON data remain unchanged. [RGB/HSV navigation](docs/RGB-HSV-PLOTS.md).

## 0.19.1 — Downloads and batch result display · 2026-10-14

- Restore normal browser download dispatch for every explicit export, including browsers offering native Save as. Retain the prepared file and native Save as fallback without claiming a completed standard download.
- Store independent Biomes and Corroboration opacities, starting at 100% and 35%, and preserve both choices through archive import/export with explicit legacy migration.
- Enlarge and restore the batch window within the viewport; inspect native result PNGs inside the batch using shared mouse/trackpad navigation, Space panning and double-click fit. End interrupted gestures, preserve an open inspection across unchanged result refreshes, and release it when the source, scientific scope or results change, without another detector run.
- Keep batch result thumbnails static during page scrolling and arrange results in two responsive columns. Reserve image zoom/panning for the large inspection opened by click or keyboard; retain bounded lazy previews, selected views, opacity and unchanged scientific artifacts.

## 0.19.0 — Interactive regions, scientific scope and exports · 2026-10-14

- Align the public WordPress wrapper header, preview URL and editor-script version with 0.19.0.
- Add mouse editing of acquisition and exclusion zones, shared individual Zones / Biomes controls, immutable geometry restoration and native paired-biome presentation. Exclusions take priority inside acquisitions.
- Admit neural matching candidates before correlation using explicit scientific scope receipts; retain original CNN context and unchanged model identities. Preserve published D2PRL/SSG optimizations and optional-feature policies.
- Add native Save as with a compact common tools-dock shelf, durable prepared files, verified destination closure and coordinated update activity. Retain internal preference backups before activation or archive navigation.
- Preserve runtime increment identities in scientific resume, archived disabled-feature states and exact native evidence. Restart a cancelled result preview when it returns into view after an export.
- Preserve the earlier local updater, resource choices, settings recovery and compatibility inventories.

## 0.18.0 — Local updates, feature choices and recovery · 2026-10-13

- Add verified local release preparation, resumption, atomic activation, repair and rollback, retaining the active application until every window is idle. Batch imports, native display rendering, exports and local model operations also participate in the activity guard.
- Add the optional local “Auto update” startup check, translated in English and French. A styled prompt offers update preparation, postponement, suppression for that version or disabling future checks. Disabling asks for a second confirmation; Settings can enable checks again. Installation continues through the verified update controls.
- Add a functional resource catalogue and selective archive export. Stable exclusions survive updates; shared dependencies, recovery versions and imported optional models remain protected. Existing TAR resources are read in place and only changed resources are received.
- Preserve per-tool settings, profiles, favorites and recoverable original values through backup and restoration, including the current batch export/view preferences and independent neural subimage settings.
- Integrate these controls with the published D2PRL and batch improvements. Record the selection overlay separately from the retained scientific source identities; model weights, numerical settings and compatibility inventories remain unchanged.
- Keep WordPress and web installation packages private. Public reconstruction uses reviewed source code, authorized resources and build scripts.

## 0.17.3 — Batch results, archive export and individual tools · 2026-10-13

- Add Biomes / Corroboration display choices and opacity controls using archived scientific data. Sparse and dense paired groups retain their native geometry and colors; partial and legacy results keep the views supported by their recorded data.
- Add PNG, WebP, TIFF, AVIF and HEIC options for ZIP images. Default validated PNG sources retain their encoded identity for archive resume; explicit conversions preserve original analyses in history. Geometry references remain valid after flattening archive paths.
- Use 7-pixel matching separation, 15-pixel displayed length and four witnesses per side for new sparse/dense batch clone recipes, with explicit and restored settings taking priority. Individual, SSG and neural defaults remain unchanged.
- Add independent automatic subimage selection for D2PRL, MGCFDN and SelfDM. Neural settings prepare the task; Calculate starts it. Shared clients read the engine's actual configured variant and serialize model configuration with inference.
- Increase the local launcher's HTTP request backlog to support concurrent browser module loading.
- Restore the retained result after tracing, clear stale displays on failure and name JSON/NPZ/image exports after the actual operation and profile. Add streamed, SHA-verified local import of the listed optional model files, with removal limited to chunks introduced by the dialogue.

Integration passes 437 interface checks and 12 archive/export checks on the retained 0.17.2 engine delivery. Fresh Chrome verifies the packaged export and model-library controls, source pixels/lossless export, native configuration capability and shared-engine ownership. The supplied paired-biome and real individual-path qualification is retained; its native grouping recipe was not repeated. Engine sources, models, worker scheduling, resource locks and seven compatibility manifests are preserved.

## 0.17.2 — Clone matching and worker transport · 2026-10-13

- Reuse dense descriptor banks when a batch repeats the same bank, and respect an explicitly selected CPU backend for paged PatchMatch.
- Optimize SSG scalar image preparation, identity resizing and ordered accumulation while retaining its existing geometry and results.
- Use the audited ordered float32 distance helper for XFeat banks above 100 actual points. Smaller banks retain the previous matcher; cached results clear obsolete native-distance observations.
- Handle worker deserialization errors through actual event listeners and reject malformed envelopes, with cancellation and resource ownership preserved.
- Update D2PRL's exact half-round decode table and the matching WASM loader identity. Model weights, preparation 448, 40 iterations and seed 22 remain unchanged.

The supplied D2PRL comparisons retain exact outputs, masks, views, exports and refilters. Median paired analysis gains were about 9.3% on the supplied 30 MP and 96 MP cases, relative to the already optimized runtime, with two balanced timing pairs per size. These measurements describe those inputs and test host.

Integration passes 368 interface checks, 150 targeted engine checks and 19 retained scheduling/resource checks. Fresh Chrome verifies pixels and lossless export, PP-OCR text detection, D2PRL and SSG native loading, and exact ordered XFeat distance calls with the descriptor bank released. Existing batch preparation and atomic SIFT scheduling are preserved. Experimental dense GPU transport reuse remains disabled by default.

## 0.17.1 — D2PRL execution and memory · 2026-10-13

- Integrated the qualified HWC PatchMatch evaluator with exact half decoding and SIMD interpolation, windowed descriptor transfer, reusable buffers and the bounded D2PRL role runtime. Existing evaluator variants remain selectable; the general 512 MiB runtime and other methods are preserved.
- Added immutable parameter publications, reusable finiteness validation, SHA-verified parameter caching and bounded OPFS/IndexedDB spill/recovery. The model retains preparation 448, 40 iterations, seed 22, ordered reductions and explicit FMA.
- Retained the improved batch workflow, atomic SIFT scheduling, startup manifests, noindex correction and local/offline features. The resource stager validates its runtime catalogue and handles a stale primary WASM hiding the qualified fallback.

The supplied real 30 MP and 96 MP qualifications passed native-array/mask checks, refiltering without inference and large paged export/reimport. The 30 MP timing is a single functional comparison; full bit parity with Torch and a universal speed gain are not claimed. Detailed image/array qualification reports stay local.

Independent integration checks pass 368 interface tests, 256 D2PRL/projection checks and 78 shared-resource checks. The scientific qualification above comes from the completed supplied runs.

## 0.17.0 — Scientific batch preparation and exports · 2026-10-12

- Verified the immutable dependency origin through anonymous HTTPS and fresh Chrome checks of the text detector and runtime resources. [Delivery evidence](docs/evidence/batch-publication-0.17.0.json).
- Added acquisition preclassification and PP-OCRv6 detector-only text polygons for native-coordinate exclusions. Ambiguous OCR proposals can be reviewed without losing their source/model provenance; original pixels remain unchanged.
- Corrected native neural window bounds for D2PRL and MGCFDN while keeping exact scientific polygons for filtering. Small annotations already outside acquisitions are shown explicitly.
- Added biomes-only single-method views, multi-method corroboration, source-linked flat archives, restored history and partial-run PDF/journal exports. Journal reads use ordered bounded windows and report incomplete exports.
- Qualified shared SSG callers and reject a different algorithm injected into the automatic SIFT provider before computation. The local preview serves pinned SSG logical URLs from existing pieces. This local 404 correction is not claimed as a production WordPress failure.
- Preserved the 0.16.0 method integrations, normal SIFT worker capacity, immutable models/WASM, startup migration, local/offline workflows and the noindex correction.

The user accepted this version as functional. The interrupted four-method run is not counted as sixteen completed analyses; scientific accuracy on all 86 images and full MATLAB parity remain unestablished. See [batch preparation evidence](docs/evidence/batch-scientific-preparation-local.json) and the separate SSG records.

## 0.16.0 — Browser methods and batch integration · 2026-10-12

- Removed the hardcoded `noindex,nofollow` robots directive from the WordPress workspace template.
- Integrated CMSeg-Net, MGCFDN, SelfDM, ALIKED + LightGlue, EfficientLoFTR and complete SSG into individual and batch workflows. Profiles remain part of their method families.
- EfficientLoFTR requires two actual image rectangles. SSG publishes a mask in the original image dimensions, retaining holes and components; its localization controls reuse a completed checkpoint where supported.
- Corrected VIG mapped GPU output lifetime and bounded CMSeg correlation-tile transfer. Scientific parameters and the declared numerical scope remain documented with the implementations.
- Batch clone tasks and between-study comparisons now explicitly request biomes alone, without circles, lines or points. This is a display correction; automatic exclusion of text, charts and diagrams in mixed figures is still not accepted.
- Preserved the atomic SIFT phase handoff, browser-private output files, streaming ZIP32/ZIP64, native SIFT NPZ data, startup migration and offline layout.
- Added verified local resource imports for optional SelfDM/SuperPoint/SuperGlue graphs. Missing files produce an explicit local-resource requirement rather than a failing remote download; bulk public downloads skip these optional files.
- Preserved exact hashes for factories that receive already verified WASM binaries. Corrected offline preparation to reuse models in a connected local folder. Repeated private builds start from clean reviewed inputs.
- The frozen interface passes 317 tests; the combined batch contracts pass 15 tests. The earlier real interface/batch method runs produced 14 scientific NPZ files with 249 independent checks. These are functional and export checks, not acceptance of the scientific filtering workflow.
- The generated delivery passes Chrome 154 and WebKit 26.6 checks on two local origins: exact synthetic pixels, lossless WebP, ranges across two chunks, verified local-model import, SSG factory ABI and independently read TAR/offline resources. These records do not establish a new 96 MP, physical-mobile or universal numerical-parity qualification.

- A fresh Chrome run against the actual pinned GitHub origin verifies native pixels, lossless WebP export, SSG factory/WASM identities and ABI, with zero remote requests at startup. Anonymous HTTPS checks verify the manifest and new model/factory resources against their hashes, sizes and CORS policy. [Browser checks](docs/evidence/methods-public-origin-browser.json) · [HTTP checks](docs/evidence/methods-public-origin-http.json).

[Method/resource notices](docs/METHODS-RESOURCE-LICENSES.txt) · [Declared method scope](web/engine-source/docs/local-methods-integration.txt)

## Batch 0.2.0 — Memory correction and output storage · 2026-10-12

I corrected a SIFT scheduling error during CPU/GPU phase changes. The scheduler now queues the continuation and releases its previous lease atomically, keeping the normal worker capacity and existing memory budgets. Outputs are stored in browser-private files and read on demand; ZIP32/ZIP64 export and import use bounded windows instead of retaining the whole output archive in memory.

The complete human-selected batch of **86 images from seven PDFs** finished **172 analyses with zero errors**, using SIFT + G2NN + RANSAC + Panels + Text and Forgeryscope Auto. Its 1.17 GB of output artifacts exported and reimported successfully; all 172 NPZ files passed independent checks. Three reference images produced exactly the same scientific arrays at nine to ten workers as at three workers. This is a functional/export qualification, not a speed benchmark or a verdict on the supplied publications. [Batch workflow and qualification](docs/TRAITEMENT-PAR-LOT.md).

**The scientific filtering requirements have not been accepted.** Text, charts and diagrams inside mixed figures are not reliably excluded and can generate false positives. The default display also includes circles and lines alongside biomes, whereas the requested default is biomes alone. Successful execution and intact exports do not validate these requirements.

The limitations above describe that recorded batch stage. The biome display defaults are corrected in 0.16.0; the scientific filtering requirement remains unaccepted.

## 0.15.2 — Startup migration and offline presentation · 2026-10-12

### Startup after a WordPress plugin update — 0.15.2

Replacing the plugin directory could remove the immutable manifest still requested by an installed older service worker, blocking navigation before the replacement workspace could open. The update retains deployed manifests, keeps startup documents/configuration/modules reachable, and stores SHA-verified manifest copies that survive a worker restart. A temporary manifest failure remains retryable.

A persistent Chrome profile reproduced the original navigation failure, migrated to 0.15.2, and reopened successfully after every server manifest was forced to return 404. Shared-memory isolation remained active. [Migration checks and source identity](docs/evidence/startup-migration-0.15.2.json).

### Offline setup presentation

The blue **Take offline / Emporter hors ligne** button sits immediately before Settings. The preparation page shares SHERLOQ’s typography and themes, supports French and English, and presents its three steps once in the main content. The Home Screen landing resolves all shared styles and font modules correctly. [Presentation and path checks](docs/evidence/offline-layout-0.15.2.json).

## Execution and export increment — Interface 0.15.1 / engine 0.35.0-export.3

I integrated corrections to shared ONNX Runtime residency and memory admission, worker startup and error reporting, and reusable transform workers. Local strip recovery retains completed work. The interface uses the views actually published by M2, preserves useful magnifier previews after a failure, accepts valid decimal gamma settings, and keeps calculation progress tied to the active calculation.

Automatic diagnostics now distinguish partial results, suspension, resumption and intentional cancellation. NPZ export preserves D2PRL masks whose native contours contain only one or two points. Model weights and WASM binaries are unchanged. The existing batch workflow is retained; its PDF/ZIP dependencies load on demand through the same hashed resource library.

[Causes, source revisions, qualification and integration checks](docs/EXECUTION-CORRECTIONS.md). The separate [SAFIRE admission issue](https://github.com/Kinkazma/sherloq-web/issues/1) remains open. This delivery does not claim a new 96 MP qualification or a universal speed benchmark.

## Earlier tool integrations and restorations

I focus the new examples on the work added to the [original SHERLOQ baseline](https://github.com/GuidoBartoli/sherloq/tree/3fe95fcb56037e47e2eefbc2d3785804a31a74f5): Copy-Move Forgery 2 and its dense/geometric matching, Noisesniffer, ZERO JPEG Grids, Adaptive CFA, AI clone methods including D2PRL and Forgeryscope Auto, combined automatic workflows, and CAT-Net, SAFIRE, FOCAL and AdaIFL. These integrate existing research methods; their original authors retain credit.

Illuminant Map and Dead/Hot Pixels used existing menu labels but lacked working implementations in that baseline. Multiple Compression was also restored and expanded. The energy/territory views extend ELA, which was already present. TruFor was already an upstream integration and is not presented as a newly invented detector.

## Dense copy-move display correction

The web renderer now accepts the compact point arrays produced by PatchMatch. This fixes the error after `dense-geometry` without changing detector settings or the scientific arrays. The reported spiral example completes and its cached result can be redrawn. [Correction and regression evidence](web/engine-source/docs/dense-render-correction.md).

## 0.14.3 — Startup and update scheduling

The workspace shows progress from the first page load and continues when a slow resource installation finishes, without requiring a manual reload. Temporary startup errors are retried. A new service worker only takes over early when every open window confirms it is waiting for that exact version and has no mounted workspace, preserving an already open session. [Verification, including a deliberately delayed 32-second manifest response](docs/evidence/wordpress-0.14.3-proof.json).

## 0.14.2 — WordPress isolation headers and language

The PHP workspace entry explicitly supplies the isolation headers required by the page and its workers, including on hosts that do not apply `.htaccess` rules to static assets. Service-worker updates carry a version identity. The default language follows the visitor's French or English browser preference; an explicit language choice is retained. [Reproduction and verification](docs/evidence/wordpress-0.14.2-proof.json).

## Initial dependency-distribution checks

The supplied Chrome 154, Firefox 155 and WebKit 26.6 records cover two distinct local origins: resource transport, a large model range spanning two pieces, a real engine operation and lossless export on synthetic 67 × 65 pixels, reuse of a local resource library, and independently read standard TAR archives.

Startup transferred 2,363,985 application bytes with no remote resource requests in those checks. This is a startup measurement, not an inference-speed claim. The records do not establish public-host performance or the scientific accuracy of every catalogue method. See [the exact scope](docs/VALIDATION.md).
