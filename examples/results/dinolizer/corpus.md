# DinoLizer and Mini · Dataset and detailed results

I tested both versions on the same **1,043 files** from **815 distinct photographs**. For 228 of them, the set includes both the source photo and its edited version.

| Dataset and type of edit | Sources | Edited | Unedited | Files |
| --- | ---: | ---: | ---: | ---: |
| [CoCoGlide](https://github.com/grip-unina/TruFor#cocoglide-dataset) · GLIDE inpainting on COCO | 512 | 512 (63.76%) | 163 (67.92%) | 675 (64.72%) |
| [SAGI-D](https://mever-team.github.io/SAGI/) · inpainting and removal on Open Images | 208 | 208 (25.90%) | 0 (0.00%) | 208 (19.94%) |
| [Korus](https://pkorus.pl/downloads/dataset-realistic-tampering) · manual edits | 28 | 28 (3.49%) | 28 (11.67%) | 56 (5.37%) |
| [IMD2020](https://adamnovozamsky.com/article/novozamsky2020imd.pdf) · real-world edits collected online | 37 | 33 (4.11%) | 19 (7.92%) | 52 (4.99%) |
| [CoMoFoD](https://www.vcl.fer.hr/comofod/) · copy-move | 16 | 8 (1.00%) | 16 (6.67%) | 24 (2.30%) |
| [My own photos](../../studies/rita-trufor/mini-study-rita-trufor.md#data-and-method) · Stable Diffusion 1.5 inpainting | 12 | 12 (1.49%) | 12 (5.00%) | 24 (2.30%) |
| [COVERAGE](https://github.com/wenbihan/coverage) · copy-move among similar objects | 2 | 2 (0.25%) | 2 (0.83%) | 4 (0.38%) |
| **Total** | **815** | **803** | **240** | **1,043** |

Percentages refer to each column’s total. CoCoGlide and SAGI-D account for **84.66%** of this test set.

## How I scored the results

I compared flagged pixels with the reference masks. A single pixel scoring above 0.5 flags the photo, even if it falls outside the edit. Pixel scores pool all annotated pixels. I estimated pixel AUROC from score histograms.

| Measure | DinoLizer | Mini |
| --- | ---: | ---: |
| Photos · F1 | 0.9336 | 0.9276 |
| Photos · IoU | 0.8754 | 0.8649 |
| Photos · AUROC | 0.9500 | 0.9448 |
| Pixels · F1 | 0.7331 | 0.7320 |
| Pixels · IoU | 0.5787 | 0.5773 |
| Pixels · Estimated AUROC | 0.9503 | 0.9501 |

Each mask covered at least one edited pixel in **738 of the 803 photos**. Mini missed five edits that DinoLizer found and picked up five that DinoLizer missed.

## WebGPU timing

In Chromium on an M1 Max, with the models already loaded, total processing time from decoded image to mask was **53 min 07 s** for DinoLizer and **13 min 43 s** for Mini. I reduced the overlap between analysis windows and quantized some of the weights for Mini.

## Authors’ results

On **CoCoGlide**, the DinoLizer authors report a mean F1 of **0.82** and a mean IoU of **0.74** in [Table II of their paper](https://janbutora.github.io/assets/pdfs/dinolizer.pdf#page=4).

## Image credits

The three edited inputs come from [CoCoGlide](https://github.com/grip-unina/TruFor#cocoglide-dataset) by Fabrizio Guillaro, Davide Cozzolino, Avneesh Sud, Nicholas Dufour and Luisa Verdoliva. The photographs were cropped and edited using generative inpainting.

| Original photograph | COCO | Licence |
| --- | --- | --- |
| [My tiny girl](https://www.flickr.com/photos/11234011@N06/2888219798/) by rhadaway | [443303](https://cocodataset.org/#explore?id=443303) | [CC BY-NC 2.0](https://creativecommons.org/licenses/by-nc/2.0/) |
| [T’as de beaux yeux, tu sais](https://www.flickr.com/photos/l_amande/6949409387/) by L'amande | [330790](https://cocodataset.org/#explore?id=330790) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| [The Happy Trio](https://www.flickr.com/photos/rdvortex/3904379072/) by Rd. Vortex | [50844](https://cocodataset.org/#explore?id=50844) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |

The second column reproduces the reference annotations from [Figure 3 of the DinoLizer paper](https://janbutora.github.io/assets/pdfs/dinolizer.pdf#page=4), enlarged from 112 × 112 pixels. SHERLOQ Web produced the yellow outline and both red masks from the 256 × 256 inputs at a threshold of p > 0.5. Mini is a SHERLOQ adaptation.
