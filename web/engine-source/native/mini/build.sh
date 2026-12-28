#!/bin/sh
set -eu
cd "$(dirname "$0")"
for mode in repair solve scalar; do
 flags=; symbol="$mode"
 if [ "$mode" = scalar ]; then symbol=solve; fi
 if [ "$mode" = solve ]; then flags=-msimd128; fi
 "${CC:-clang}" --target=wasm32 -nostdlib -ffreestanding -O3 -fno-strict-aliasing $flags -Wl,--no-entry,--import-memory,--export="$symbol",--strip-all,-z,stack-size=32768 kernels.c -o "../../src/sherloq-mini-$mode.wasm"
done
