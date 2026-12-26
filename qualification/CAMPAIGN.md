# Recording a browser campaign

Open **Actions → SHERLOQ Web campaign → Run workflow** on `main`. Only the repository owner can start a campaign. The workflow accepts the first attempt of a manual dispatch.

## Preview a plan

Leave **action** set to `plan`. Try `field-sample` with Chromium and the default settings. The preview reports the number of tasks, registered inputs and blocked tasks, along with two identifiers. Use the complete **plan** hash for `expect-plan`. The **program** hash also binds the recording options and resolved assets. It runs without a browser or a private connection. It cannot confirm that a runner has enough space or that a model will load.

**Treat every field as public.** Never paste credentials, private filenames, image data, logs or a replay record into the form.

| Field | What to enter |
|---|---|
| suite | The name of a JSON file in [suites](suites) without its extension, or `profile-` followed by a compatible [profile](profiles) name. Use `custom` for an inline public recording definition. |
| browser | Chromium, Firefox or WebKit. Each run uses one browser across the selected machines. |
| sampling, exports | Keep `inherit` for the suite defaults. Choose overrides supported by the selected suite. |
| options | A JSON object with the recording options described below. |
| assets | Start with `core`. The planner adds dependencies for the requested tasks on each machine. To include more files, supply comma-separated manifest paths such as `core,trufor-v3`. The preview estimates extra staging space and flags unavailable assets. A run requires all selected assets. |
| endpoint, fingerprint | Leave both empty for previews. A run requires a temporary rendezvous label and the public certificate fingerprint supplied by the receiver. |

The recorder uses the same [argument parser](capture/__main__.py) as local runs. Omit the leading dashes in JSON keys. For example, try `{"menu-count":2,"menu-window":2}` with `observer-menu` or `{"max-jobs":2,"max-space-mib":32}` with `science-smoke`.

- String or integer values select `seed`, `cycle`, `slot`, `stride`, `station`, `wave`, `export-tools`, `ui-count`, `menu-count`, `menu-window`, `parameter-count`, `download-kind`, `gpu-launch`, `dense`, `timezone`, `not-before`, `until`, `max-jobs`, `max-seconds`, `max-bytes`, `max-space-mib`, `min-free-mib` and `expect-plan`.
- Opening a panel can start a calculation. The full menu tour can require over 18 GB of temporary space for models alone. Limit the selection with `menu-count` or choose panels with `menu-tool`. For Chromium menu navigation, `menu-window` controls session reuse. It does not reduce the selection and cannot be combined with `follow-result`.
- Arrays supply repeated values for `ui-extra`, `menu-tool`, `field`, `parameter-tool` and `window`. The flags `wait` and `follow-result` take booleans.
- For `custom`, put a suite, observer or recording program object in `definition`. The workflow owns the output location. Local paths and in-place resume are unavailable. Send targeted replays through the private channel.

Use UTC for `not-before` and `until`, for example `2027-01-15T12:00:00Z`. The planner accepts the equivalent `+00:00` suffix. A recording budget has to cover the opening records and room for closure.

### Split a large selection

A comparison repeats the same selection on each machine. To vary a sample, assign a different `slot` to each program and check the resulting task lists. For a panel tour, divide `menu-tool` or `parameter-tool` across programs. Each program needs enough space for its own dependencies, the browser, the working set and the journal.

For a smaller alternative to `field-full` or `page-full`, run `field-full-base` or `page-full-base` for the stages outside the catalogue. For the catalogue itself, use `profile-coverage-core`, `profile-coverage-clones`, `profile-coverage-localization`, `profile-coverage-maps` and `profile-coverage-models`. For the shorter night selection, replace `coverage` with `night` in these five names. The split covers the default requests in independent sessions. It cannot measure what a single session retains between stages.

The broad selections record exclusions for missing SelfDM assets, D2PRL above 1 MP or an input side above 448, and automatic presets that invoke D2PRL above 1 MP. Check the exclusions and missing inputs before interpreting the task count. A specific request can still select a large calculation.

### DinoLizer

Choose `science-dinolizer` to run DinoLizer and DinoLizer Mini on the same pair of registered controls. A private selection can replace the controls. Both variants use WebGPU in automatic mode. A custom profile can request WebGPU explicitly. Mini also requires `shader-f16`. CPU-only jobs cannot run these models. GPU availability depends on the browser and the machine. A Linux memory preset cannot supply a hardware adapter.

The journal records the weight manifest, checkpoint and probability map digests when the product reports a complete inference. Compare the same variant across machines. The two variants use different weights and window strides. A dispatch count alone cannot establish hardware acceleration or detection accuracy. An explicit GPU run can report a completed calculation and an inconclusive acceleration check if the submission count is missing.

## Choose the machines

The default pair runs Ubuntu 26.04 on x64 and ARM64, with all available resources. For a single architecture, set **arch** to `x64` or `arm64`. **system** also offers Ubuntu 24.04 and 22.04. Each task gets a separate runner and a unique identifier, even when two tasks request the same image.

| power | Logical CPUs | Memory limit |
|---|---:|---:|
| max | All available | No additional limit |
| tiny | 1 | 2 GiB |
| low | 1 | 4 GiB |
| modest | 2 | 4 GiB |
| medium | 2 | 8 GiB |
| standard | 4 | 12 GiB |
| mobile-2gib | All available | 2 GiB |
| mobile-4gib | All available | 4 GiB |
| mobile-6gib | All available | 6 GiB |
| mobile-8gib | All available | 8 GiB |

Choose `compare-mobile` to run the same plan at full capacity and with each of the four memory limits. This schedules five jobs per architecture. The number of available CPUs stays unchanged. These Linux jobs test memory pressure. A phone or tablet can have a different browser, GPU, memory policy and interface.

Choose `compare` to repeat the same plan under the first six presets. This schedules six jobs on one architecture or twelve on both. For a custom budget, choose `custom` and enter `{"cpus":2,"memoryMiB":3072}` in **limits**. Either key may be omitted. Valid ranges are 1–4 CPUs and 1–16,384 MiB. A limit can only reduce the resources available on the host.

On a standard VM, the Linux cgroup covers the browser, the recorder and their descendants. The transport runs separately. An explicit memory limit also disables swap for that group. The receipt includes CPU affinity, CPU time, throttling, memory limits, peak usage where available and memory-related terminations. Elapsed time includes setup of the recording process and transfers. Use task timings in the journal to compare computations. A capped VM can reproduce resource pressure, but the browser may still report the host's hardware characteristics.

### Assign different tasks

Keep **arch** on `both` and put an array in **machines**. For example, with `page-sample` as the main suite, the first two jobs below run different suites on the same type of runner.

```json
[
  {"arch":"x64"},
  {"arch":"x64","suite":"observer-pca-layout"},
  {"arch":"arm64","power":"tiny"},
  {"arch":"arm64","power":"custom","limits":{"cpus":2,"memoryMiB":3072}},
  {"arch":"x64","system":"22.04","power":"low"},
  {"arch":"slim","suite":"page-sample"}
]
```

The list supports up to 20 jobs after expansion. GitHub may queue some of them. The optional `work` index selects an order prepared by the private launcher. Use that launcher for mixed private orders. With `custom` power, a machine can override one limit and inherit the other. Keep the same recording options and inputs for direct comparisons. Each task returns its own journal.

### Ubuntu Slim

**GitHub stops the job after 15 minutes, including checkout and browser setup.** Select `slim` with Chromium and `max`. This runner uses its own Ubuntu image, one CPU and 5 GB of memory. Try a short run with a small public fixture, even for an expensive tool. Select only the required model assets. The workflow imposes no extra time cutoff based on the model.

Slim runs without the privileged mounts used for private images. It accepts named programs using public fixtures. It refuses private attachments, custom definitions, targeted replays and station identifiers. A failed VM isolation check never redirects a private task to Slim. If GitHub interrupts the job, only journal fragments already received may be recoverable.

See [GitHub-hosted runner specifications](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) and [concurrency limits](https://docs.github.com/en/actions/reference/limits).

## Run and collect

A run needs a matching receiver before dispatch. The operator can send the detailed order through the authenticated channel by selecting `private` and keeping the public browser and asset selection in sync. The receiver checks the run and job identities before releasing any registered inputs. Each runner checks the order and input digests. Standard VMs isolate the browser from the external network.

Select the inputs and model families for each run. A job count limit restricts the tasks that start. It does not reduce the initial input selection. The private channel accepts registered samples and their declared attachments. For other photos, the operator can prepare a temporary manifest for one independent `nativePhotos` step. Each job receives its own selection. The manifest uses numbered aliases, dimensions, file types and SHA-256 digests. The runner checks the size and digest of each transfer. The browser checks the digest again before analysis.

Keep the original paths and the recipe on the operator’s machine. Check the assignment of every file to each machine before approving the order locally. A repeated suite inherits the selected inputs. A change of suite requires a new explicit selection if the previous selection was explicit. A copy made from decoded pixels strips file metadata and changes the encoding. Choose original bytes for compression or metadata analysis. This also sends any embedded metadata to the runner. Both modes disclose the image to the runner. A transparent pixel may still carry RGB values. A private selection supplies no ground truth. Tasks that require registered auxiliary data still use their original catalogues.

### Open original files and test PDF batches

Choose `private` for the workflow and set the suite in the private order. Both suites below use standard VMs. Keep paths, names and file digests out of the workflow form. Original files include any metadata and other content in the file, including the rest of each PDF.

* `file-open` opens each [supported image](port/image-extensions.json) through the application's file picker. It checks the original bytes, decoded dimensions and canvas visibility. Lossy and lossless files keep their original encoding. A RAW extension does not guarantee support for every camera.
* `file-batch` opens any combination of the [same image types](port/image-extensions.json) and whole PDFs in Batch Processing. It preserves the original files. For an image embedded in a PDF, SHERLOQ can keep the JPEG stream or decode the pixels to PNG. The receipt counts both paths. Text and vector drawings do not count as embedded images. Some documents yield no eligible images.

Batch runs SIFT and ORB on eligible images with automatic backend selection. Images that need human review stay unselected. When one document fails to decode, the receipt identifies it by position. The recorder continues with the remaining eligible images if it can still account for every input. The batch keeps its failure status and the results of completed runs.

For either suite the launcher supplies `documents` as an ordered array of triples. Each triple contains the base64 SHA-256 digest, byte count and lowercase extension without a dot. The order and original files travel over the authenticated private channel. The batch pilot leaves ambiguous images for review. The receipt binds the lot to the ordered inputs, counts occurrences before deduplication and reports the display interval for each eligible result. A reported backend alone cannot establish that the GPU performed the calculation. For a tool profile that needs native dimensions, use the digest and dimensions from the corresponding opening receipt.

For an analysis on a private original, the recorder checks the input digest and native dimensions. Older receipts may show `automatic-full-original` when the recorder supplied the full image through a compatibility reader. This label does not certify human review. A successful import does not establish that a particular tool can process the image.

Both file suites accept time windows such as `{"window":["22:00-06:00"],"timezone":"Europe/Paris","wait":true}`. The preview checks the first reservation. Allow extra time for setup. A window or budget limits which tasks can start. It does not predict when a calculation will finish.

An order can carry up to 512 private inputs totalling 200 MiB. The encoded program must fit in 40,000 bytes. Plan smaller runs if the selected assets exceed the available disk space. Time windows and recording budgets control admission. Hosted runner limits still apply.

The jobs return compressed journal fragments to the receiver as the campaign progresses. The workflow uploads no result images or journal artifacts. The receiver acknowledges the final digest after saving the journal. An interrupted transfer may leave a partial journal. Recovery distinguishes an incomplete prefix from a complete journal and reports whether a receipt confirms the prefix. Exit code 3 indicates a partial recording, 1 an interruption and 0 a closed recording. A `RECORDED` event means that a task returned a report. Check each mode for missing or partial outputs, parameter mismatches, read errors, fallback and cleanup errors before counting completed calculations.
