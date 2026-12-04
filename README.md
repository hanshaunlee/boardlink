# Boardlink v16 • Rewind the evidence

## Current release · Find the moment behind a screenshot

[Open BoardLink](https://boardlink-demo.harryslee.chatgpt.site) or [download the one-file offline demo](https://github.com/hanshaunlee/boardlink/releases/download/visual-search-v1.1/BoardLink-Visual-Search-1.1.zip). Search with a screenshot or mark part of a paused recording, inspect matching source moments, and replay the surrounding captions. Your video stays on your device.

[Current source and tests](releases/visual-search/) · [Evaluation and failure cases](releases/visual-search/EVALUATION.md)

## Earlier BoardLink release


Open **dist/Boardlink Demo.html** in desktop Chrome. It runs as one local file with no account, dependencies, or API key. Use a local recording you are authorized to review. An H.264 MP4 is the intended first format. Both bundled silent exercises use the same import, trace, comparison and export code.

## Try the full loop

1. **Open recording** or **Try a sample**. Play normally. An optional local VTT/SRT file gives you caption search and source jumps.
2. Pause on a result. Choose **Select scan area**, draw a tight box around the visible strokes, then **Trace selected ink**. The timeline separates earlier appearances, matches, uncertain frames, and scene mismatches. Open the suggested pair and verify it. **Scan** still finds general changes around the playhead.
3. If the scan abstains, choose **Browse frames**. Preview nearby thumbnails, use the earlier/later controls, and mark a before/after pair. You can also mark either frame directly from the player.
4. **Pinpoint the change** asks whether the change is already visible in successive source frames. **Obscured** tries other times without claiming what happened behind a hand. **Use narrowed pair** keeps the inspected anchors.
5. Write a recall question and your reasoning. **Save step** keeps it in the workspace. **Save session** downloads a JSON file that you can reopen against the same recording. **Export challenge** downloads a single question and its anchors. The explanation is opt-in. A recipient opens it against their own authorized copy of the same recording, predicts from the before frame, then reveals the after frame and can replay the original interval.

For a fast demo, choose **Try a code replay → Trace the new code → Compare evidence**. The guard arrives in two stages. The timeline marks partial evidence before the completed change. Or choose **Try a board replay → Trace the new equation** and ask “What operation gives 3x = 9?” The shortcuts supply a selected region and reference time. Detection runs live. Export a challenge and reopen it against the same bundled clip.

## Where it is useful

The same before/after challenge works on visual changes in a lecture, workshop, debugging walkthrough, or training recording. The automated tools focus on persistent visible marks, including handwriting and text changes. The trace can compensate for modest translations and zoom when the surrounding context aligns. It can abstain or suggest a wrong comparison, especially on camera cuts, occlusions, repeated marks, or transient writing. When the simpler rule finds a candidate that the trained verifier cannot confirm, the interface offers it separately as unverified. Manually marked pairs work wherever the browser can decode the video. The challenge is source-linked using a sampled SHA-256 fingerprint. An edited or re-encoded copy may not match. The file is unencrypted. Only export questions or explanations appropriate for the intended recipient.

**Math checker** works without a recording. It checks equality of real solution sets for univariate rational equations and inequalities, compares rational derivatives including their domains, and tests symmetric constant Hessians up to 4 × 4 with exact principal minors. Enter explicit multiplication such as 2*x. The checker keeps domain restrictions through cancellation, uses exact fractions and real-root isolation, and reports unsupported notation or resource limits. The exact checker also returns coefficients for linear combinations of augmented rows with rational entries, including their right-hand sides.

## Source and verification

- `src/` contains the product source. `node build.mjs` regenerates the single local HTML.
- `node --test tests/*.test.mjs` runs the detector, timeline, record format, and exact-math tests, plus the trace and trained-model tests.
- `node tests/entrypoint.mjs` executes the script from the built HTML in a deterministic DOM/media adapter with real decoded MP4 pixels. Requires FFmpeg. This checks both original replays and file import, target tracing, scan and abstention, comparison, guided recovery, challenge and session round trips, bounded playback, caption jumps, and the math entry point.
- `node tests/browser.mjs` is an optional desktop Chrome smoke script for a host that allows Chrome subprocesses. Set `BOARDLINK_CHROME` if Chrome is in a different location. The authoring host could not run the desktop browser flow. Native decoder timing, real file picker behavior, and iOS remain unverified.
- `tests/scan-video.mjs` scans a private local video through the same detector core using FFmpeg. It accepts an optional normalized area as left,top,right,bottom.

## Release lineage

This is a separate release based on v15. v14 and v15 sessions and challenges can reopen in v16 against the matching source. The original releases are preserved. The unavailable Stanford EE364A clip remains outside this evaluation. Both bundled samples are original. Real evaluation used locally available MIT OCW excerpts, which are excluded from the release.

See [EVALUATION.md](EVALUATION.md) for the test protocol, outcomes and failure examples. See [RESEARCH.md](RESEARCH.md) for the annotated reading list and research directions.

Training is reproducible with `node training/train.mjs`. The weights and metrics are included. See [PRODUCT.md](PRODUCT.md) for community signals and the showcase task.
