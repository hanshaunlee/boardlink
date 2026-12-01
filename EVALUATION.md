# Boardlink v16 evidence audit

## Trained verifier

The product follows a user-marked result across original video. The v15 search estimates translation and zoom from surrounding context at 2 Hz. v16 adds a trained four-class network with 11 inputs, 24 hidden units and 388 parameters. It examines connected-component and per-tile stroke support, background match, and visibility. It separates complete, earlier, partial and unverifiable states. If the simpler rule has a suggestion that the trained stage cannot support, the user can choose “Inspect unverified interval.”

Once both states have support, the player can request up to six targeted reads. It keeps the coarser boundary when additional frames are ambiguous. A scene mismatch or contradictory order withdraws the verified pair and leaves manual recovery available.

## Generated classifier test

The generator renders pairs of original images with variable glyphs, strokes, light and dark surfaces, shifts, and occlusion. It uses 1,680 training pairs, 280 validation pairs, and 400 separately seeded test pairs. The test family adds a cover shape and stronger noise. All splits share a renderer. The selected epoch uses validation loss. The model and complete confusion matrix are included.

| Frame-state test | v15-like thresholds | Network |
| --- | ---: | ---: |
| Four-way accuracy | 82.50% | 94.25% |
| Partial frame classified as complete | 8/100 | 3/100 |
| Unverifiable frame classified as complete | 17/100 | 2/100 |
| Complete frame classified as complete | 100/100 | 100/100 |

The rule baseline uses the same features with v15-style stroke-support and background thresholds. It isolates the decision on a single frame pair. The deployed cascade also applies geometric and confidence checks. The synthetic scores do not estimate real recording accuracy.

## Regression on previously viewed footage

Both versions ran at 2 Hz on the same marked targets, crop and lookback. Complete recovery requires usable original frames on either side and the whole target in the final frame. The first verifier over-abstained and we adjusted its earlier-state gate after viewing these cases. This audit tests the initial 2 Hz phase. Adaptive reads were exercised in the decoded-video integration harness.

| Real regression set | v15 with registration | v16 verified tier |
| --- | ---: | ---: |
| Complete marked edits recovered | 4/7 | 3/7 |
| Partial edit proposed on positive cases | 1/7 | 0/7 |
| False suggestion on no-edit controls | 1/4 | 0/4 |

v16 withholds the premature arrow-plus-one pair and the spurious numerator edit. It preserves the chalk zeros, handwritten P, and matrix row. It loses a previously valid differential-equation denominator. Two missed events remain unresolved. The raw v15-style candidate is available for manual review where the rule proposed one.

Per-frame scores and older frozen results are in the tests. These selected examples are correlated by recorder and reviewer. They are not a fresh test of real-world generalization. The Stanford lecture remains unavailable for rerun. No participant outcomes were measured or lecture recordings distributed.

## Outside a board

The original code walkthrough adds an if guard and its continuation in two stages. At 2 Hz it proposed 7.5–9.0 s and labeled 8.0 and 8.5 s as partial. Both replays use the same no-install entry point. The screen example uses a different renderer from training and contains authored code, while remaining a generated example.

## Product verification

49 unit tests passed. The actual distribution HTML also ran in a deterministic media harness on FFmpeg-decoded MP4 frames. It tested both replays, local import, trace refinement, manual fallback, challenge/session round trips, playback of the source interval, captions, and exact math. Native Chrome and mobile execution remain unverified on this host. Mathematical checks run on supplied input.
