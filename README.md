# Boardlink v14 • Rewind the step

Open **dist/Boardlink Demo.html** in desktop Chrome. It runs as one local file with no account, dependencies, or API key. Use a local recording you are authorized to review. An H.264 MP4 is the intended first format. The bundled 25-second silent exercise runs through the same import, scan, comparison and export code.

## Try the full loop

1. **Open recording** or **Try a sample**. Play normally. An optional local VTT/SRT file gives you caption search and source jumps.
2. Stop near a change and choose **Scan**. For a noisy recording, use **Select scan area** to crop the analysis to the relevant board or page. A suggestion shows the full frames with a region outline, without moving the playhead.
3. If the scan abstains, choose **Browse frames**. Preview nearby thumbnails, use the earlier/later controls, and mark a before/after pair. You can also mark either frame directly from the player.
4. **Pinpoint the change** asks whether the change is already visible in successive source frames. **Obscured** tries other times without claiming what happened behind a hand. **Use narrowed pair** keeps the inspected anchors.
5. Write a recall question and your reasoning. **Save step** keeps it in the workspace. **Save session** downloads a JSON file that you can reopen against the same recording. **Export challenge** downloads a single question and its anchors. The explanation is opt-in. A recipient opens it against their own authorized copy of the same recording, predicts from the before frame, and reveals the after frame.

For an immediate example, scan the sample, choose the first suggested change, and ask “What operation gives 3x = 9?” To try the recovery branch on the same product, play to about 0:12, select the far right edge of the sample as the scan area, and scan. The relevant change is outside that area, so you can recover it manually from the full-frame thumbnails.

## Where it is useful

The same before/after challenge works on visual changes in a lecture, workshop, debugging walkthrough, or training recording. The scan is designed for persistent ink on a stable surface and has limited coverage on moving footage. Manually marked pairs work wherever the browser can decode the video. The challenge is source-linked using a sampled SHA-256 fingerprint. An edited or re-encoded copy may not match. The file is unencrypted. Only export questions or explanations appropriate for the intended recipient.

**Math checker** works without a recording. It checks equality of real solution sets for univariate rational equations and inequalities, compares rational derivatives including their domains, and tests symmetric constant Hessians up to 4 × 4 with exact principal minors. Enter explicit multiplication such as 2*x. The checker keeps domain restrictions through cancellation, uses exact fractions and real-root isolation, and reports unsupported notation or resource limits. Its code and supported input surface are specific to v14.

## Source and verification

- `src/` contains the product source. `node build.mjs` regenerates the single local HTML.
- `node --test tests/*.test.mjs` runs the detector, timeline, record format, and exact-math tests.
- `node tests/entrypoint.mjs` executes the script from the built HTML in a deterministic DOM/media adapter with real decoded MP4 pixels. Requires FFmpeg. This checks sample and file import, scan and abstention, comparison, guided recovery, challenge and session round trips, caption jumps, and the math entry point.
- `node tests/browser.mjs` is an optional desktop Chrome smoke script for a host that allows Chrome subprocesses. Set `BOARDLINK_CHROME` if Chrome is in a different location. The authoring host could not run the desktop browser flow. Native decoder timing, real file picker behavior, and iOS remain unverified.
- `tests/scan-video.mjs` scans a private local video through the same detector core using FFmpeg. It accepts an optional normalized area as left,top,right,bottom.

## Release lineage

This is a distinct, standalone v14 build. The v13 project and releases were preserved. This workspace had access to an earlier locally downloaded demo, but could not recover the archived v13 source or the v12 Stanford EE364A lecture footage. The v13 release remains the reference for its original checker, pose grounding, and session format. v14 uses a new step/challenge format and a fresh exact checker. It does not convert older sessions or implement the previous audio/pose pipeline. For detector evidence and limits, see [EVALUATION.md](EVALUATION.md).
