# Screenshot retrieval evaluation package

The three release experiments are **field** (soccer, travel and screen tutorials), **timing** (separate snow and mountain-bike footage), and **long** (a constructed ten-minute temporal coverage stress test). The **development** folder contains the earlier, separately labeled MIT/Tahoe regression. Each includes numerical results, protocol and code. Local media is supplied by the person running the evaluation. No recordings or screen captures are distributed.

## Replay

Requirements are Node.js, Python 3, FFmpeg and FFprobe with libx264. The field and timing source builders use the installed iMovie trailer-preview movies at their declared system locations. The field and long builders additionally use the specified macOS video resources. Different OS/app releases may contain different assets. The long run requires local temporary space for its generated montage. The output files below are examples of fresh results. Run commands from the package root in a writable copy.

    python3 field/build_sources.py
    python3 field/prepare.py
    COARSE=1 node field/run.mjs matcher/visual-search.mjs matcher/visual-verifier.mjs field > field/local-coarse.json
    node field/run.mjs matcher/visual-search.mjs matcher/visual-verifier.mjs field > field/local-verified.json

    python3 timing/build_sources.py
    python3 timing/freeze.py
    python3 timing/prepare.py
    STRIDE=8 node timing/run.mjs matcher/visual-search.mjs matcher/visual-verifier.mjs timing > timing/local-1hz.json
    STRIDE=1 node timing/run.mjs matcher/visual-search.mjs matcher/visual-verifier.mjs timing > timing/local-8hz.json

    python3 long/build.py
    node long/run.mjs matcher 1.25 > long/local-default.json
    node long/run.mjs matcher .125 > long/local-dense.json

For the revisited field regression, prepare field inputs at 8 Hz with the command below, then apply timing/run.mjs with the final argument field and STRIDE=8 or STRIDE=1. Run the original field comparison before rebuilding its frame cache.

    python3 prepare-field-regression.py

For the development result, read development/README.md for the additional private inputs, run python3 development/prepare.py, and use field/run.mjs with development as its final argument.

## Reproducibility

The three release protocols can be recreated independently on a host with identical installed assets. The field dense-only and independent timing 8 Hz cases were rebuilt in a separate workspace from the packaged generator, rerun, and checked. Replayed numerical rows are labeled accordingly; timing numbers vary by run. Archived JSONs preserve the original manifest hashes, including the rendering host's source path representation. Packaged manifests use portable relative names for generated source files. The extraction times, crops and scoring inputs are unchanged. The ten-minute test is a constructed stress case, not an observed distribution of naturally occurring short edits. Its runtime includes a shared sequential decode for two queries; timings from short-video harnesses exclude source seeking and decoding. The MIT regression requires non-distributed source excerpts and cannot be reproduced from this package alone.
