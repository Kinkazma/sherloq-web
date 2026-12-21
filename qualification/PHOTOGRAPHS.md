# Private photographic runs

This optional receiver runs the CPU browser tests on two temporary Linux machines. It uses real photographs selected by an operator. It does not publish inputs, maps or receipts. The public pressure test remains available separately in [PRESSURE.md](PRESSURE.md).

## Scope

- `photo-check` exercises a single photograph and a three-photo batch using non-sensitive control images. It must complete before private inputs are admitted by the sender.
- `photo-10-30` repeats the single-tab sequence of the pressure test with photographs sized to approximately 10 and 30 megapixels. The last PCA repeats the first input. The batch combines three different photographs. An enlarged input can test memory use without providing the detail of a native sensor at that resolution.

The fixed receiver only runs by manual dispatch on the original repository's main branch, by its owner. The separate sender must initiate the dispatch, supply the files and collect the observations. Clicking the workflow alone cannot run a campaign. Do not enter credentials, image URLs, paths or private content into workflow inputs.

## Data boundary

The fingerprint identifies a temporary public certificate. The client checks that fingerprint before requesting a GitHub identity token. The sender must verify the token signature, challenge, exact approved workflow, revision, run, attempt and individual job before returning any input. The browser runs with loopback networking only, inside an isolated file system. A shutdown check with an empty browser precedes the order.

The four JPEG payloads are validated and passed through memory-backed storage with generated filenames. The browser imports them through the ordinary SHERLOQ batch path. Each input is removed after its last scheduled use. No upload step or results cache is configured. The public job log contains progress milestones. The sender receives the detailed observations through the encrypted connection. Failures must not redirect private diagnostics to the public log.

The execution platform necessarily processes the decoded input. Only use photographs whose owner permits processing on the selected hosted runners. An interrupted or unverified run is incomplete.
