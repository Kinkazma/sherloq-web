# Chromium CPU pressure run

The manual `pressure.yml` workflow runs the order `pressure-10-30` from the default branch on Linux x64 and ARM64. It accepts no user files or arbitrary arguments. Operators with the appropriate access can use the Actions page or this command.

```sh
gh workflow run pressure.yml --repo Kinkazma/sherloq-web --ref main -f order=pressure-10-30
```

Each runner opens one browser tab, leaves the engine profile unchanged and feeds eight requests to the batch interface.

| Sequence | Request | Images |
|---|---|---:|
| 1–2 | PCA projection and classical ELA | 2 × 10 MP |
| 3–6 | PCA projection, Krawetz gradient, brightness, classical ELA | 4 × 30 MP |
| 7 | Krawetz gradient on three different seeded noise charts in a single batch | 3 × 30 MP |
| 8 | Repeat the starting PCA in the same tab | 1 × 10 MP |

Each machine handles ten synthetic inputs totalling 240 MP. Each request releases its own batch before the next request. The input count deliberately exceeds the request count. A first and last image with the same pixel digest allow a check for residual state. The browser may have warmed up in between. This is a workload test and does not simulate a phone memory limit.

The checkout reuses the integrity-checked CPU resource list and sixteen additional runtime files. There is no model download. The application writes temporary exports inside the browser. The upload contains only a bounded `events.jsonl` journal and a `summary.json` receipt, retained for three days. Check the revision, architecture, run ID and attempt. Verify the SHA-256 of the journal against `journalSha256`. A partial run can still provide the last phase reached. A driver heartbeat does not establish that the engine is advancing.

Compare runs offline. Match the configuration, decoded inputs, settings, dimensions and domain before comparing the `samples` digest of the decoded output, the per-cell aggregates or the signed sketch. A changing compressed file digest alone cannot establish that the samples changed. Compare `actual` separately from the request and from a provider declaration. Unknown values stay unknown.

The engine's accounting peak and the proportional resident memory of the browser and driver process tree refer to different populations. Process memory is sampled every half second and on request boundaries. A short peak may be missed. The `partial` counter indicates samples where some process data were unavailable. Free host RAM and free disk space apply to the machine. The batch cleanup counters apply only to the batch store. No arbitrary per-calculation timer ends work.
