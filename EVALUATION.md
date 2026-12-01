# What we verified

## Release baselines

The handoff records that v13 abstained on both verified handwritten edits in Stanford EE364A Lecture 7 and produced no suggestions on two negative controls. The old release and original poster remain available separately. The original v12 clip, annotations, and exact detector source could not be recovered from this workspace, so the old behavior could not be rerun and that lecture could not be compared directly with v14.

The reproducible gate ablation uses the same v14 spatial and temporal logic with an absolute chroma cutoff. Pixels with a maximum minus minimum RGB channel above 32 are suppressed. This isolates one hypothesized failure mechanism. The exact v13 cutoff and remaining behavior are unknown here.

## Detector tests

Each 2 Hz scan compares two groups of three stable frames. Two intermediate frames allow a short transition. Per-frame masks score local luminance contrast at the chosen ink polarity. Stability, spatial support, footprint, and gross-change checks reject many transient or wholesale changes. The final detector was frozen before running the real lecture check.

| Data and test | Neutral gate | v14 contrast |
| --- | ---: | ---: |
| Original synthetic exercise in encoded MP4 | 0/2 edits bracketed | 2/2 edits bracketed |
| Generated pointing, occlusion, cut, still | 0/4 controls flagged | 0/4 controls flagged |
| Selected MIT lecture edits, full frame | 0/2 found | 0/2 found |
| Selected MIT negative windows, full frame | 0/3 flagged | 0/3 flagged |
| Same MIT selected windows, preselected board crop | 0/2 edits found, 0/3 controls flagged | 0/2 edits found, 0/3 controls flagged |

The MIT check uses a distinct recording acquired from the earlier Boardlink v3 demo. The windows, target boxes, and coarse crop are in the test labels. A hit requires a proposal centered in the labeled interval and overlapping the target rectangle. On the full recording, v14 also proposed a change at 128.75 s outside the labeled windows. Post-hoc inspection showed lecturer motion and pointing in the proposed region, with no visible new handwriting. The ablation made zero full-frame proposals. The crop made zero proposals with either gate. Proposal JSON is included without the recording or frames.

This check shows that the color problem can occur and that removing the gate is insufficient for the selected real lecture. The result says nothing about the color mechanism on the unavailable Stanford recording. It is a small real-footage stress test with a known earlier project recording, not an independent user validation or estimate of population-level accuracy.

The external test footage is from MIT OpenCourseWare, Gilbert Strang, 18.06 Linear Algebra, [Lecture 2: Elimination with matrices](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/resources/lecture-2-elimination-with-matrices/). The release includes only the original generated exercise.

## Recovering from a real miss

The developer reviewed source frames from the MIT excerpt for the appearance of two chalk zeros. Starting with a known bracket at 117.5–123.5 s, the six judgments recorded in the bracket test narrowed it to 120.40625–121.25 s. Two obscured candidates were skipped. The narrowed interval is about 0.84 s. This tests the procedure given a known starting window. It does not measure student search time, their chance of finding the right edit, or impact on learning.

## Product checks and boundaries

The compiled player's script passed the MP4-backed integration harness. The product workflow is the same for the embedded exercise and a selected file. The browser security policy did not allow opening the local entry point in the available browser surface, and a standalone headless Chrome test could not start. The integration harness supplied FFmpeg frames instead of live browser decoding, and it cannot validate browser permission dialogs, responsiveness, or assistive technology.

The challenge serialization tests check that the question and anchors travel without source video, captions, filename, or the explanation by default. A mismatched fingerprint prevents opening the anchors. A fingerprint verifies likely byte identity, not copyright, permission, or the author's interpretation. The question, times, and an optional explanation can still disclose information. The tool never transmits them. The author controls any later sharing.

No participant outcomes, adoption, or external delivery were evaluated.
