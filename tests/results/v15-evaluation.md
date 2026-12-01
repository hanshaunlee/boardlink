# v15 evidence audit

## What changed

The broad v14 detector searches for any persistent change. v15 also accepts a **visually selected result** and rewinds through original frames looking for a previous appearance. This is a different interaction, so the comparison below gives the old detector the exact same crop. We also ran v14 on full frames. The added user input is part of the feature, and there is no claim about improved unguided detection.

The prototype extracts local contrast at 2 Hz, estimates a translation and isotropic scale from context around the target, then tests surrounding background consistency separately from stroke support. It can return four frame states. It requires two corroborating observations on each side of an interval, stops at an unaligned view, and declines gaps wider than six seconds. Frame spacing is 0.5 seconds. All timestamps are candidate source anchors, and an “earlier appearance” classification can be wrong.

## Real footage

The tests reuse MIT OpenCourseWare excerpts available on disk from the prior project. The positive target prompts consist of a reference frame, a selected region and a lookback window defined from source frames before running the corresponding freeze. Controls are selected visible regions where no qualifying change should be returned. A positive counts only if both emitted frames show the target's earlier state and the completed selected state. Developer review of the original frames confirmed or rejected each proposal. Cases are correlated by source and evaluator.

| Evaluation stage | Complete selected edits | Negative controls flagged | Detail |
| --- | ---: | ---: | --- |
| Development clip, two chalk zeros | 1/1 | — | Trace returns 120.0–121.5 s. The broad v14 detector missed the marked edit. |
| First frozen trace, different instructors | 0/4 | 0/3 | Nearly all frames were rejected in some cases after modest zoom, motion, or a shot change. Fixed-coordinate trace scored 1/4 in this pass. |
| Refined trace on those same examples, after inspecting first-freeze failures | 2/4 | 1/3 | “P” and “dt” recovered. The arrow proposal shows only a partial edit. Theta was missed. A wrong shift made the unchanged numerator look new. |
| Refined trace, fresh excerpts, same instructor as development | 1/2 | 0/1 | 2.0–4.0 s shows the addition of the complete second matrix row. The “E” label had no result. |
| Frozen v14 broad detector on the fresh excerpts | 0/2 | 0/1 | Both full-frame and same-region passes missed the two marked edits. |
| Refined trace with fixed coordinates on the fresh excerpts | 1/2 | 0/1 | The valid second-row example had negligible camera motion. This audit does not isolate a registration benefit on fresh footage. |

Labels live in `trace-evaluation.json` and `trace-validation.json`. Results include on/off registration rows and v14 crop controls. Registration improved recall on the revisited denominator case but also caused the wrong-shift false positive above. The ten generated cases with a translated/scaled background and an obscured transition bracketed all edits with and without registration. No comparative benefit was demonstrated in the generated cases.

### Cases to inspect

- **Valid plus held out:** The first display of the second row in the elementary matrix at 2.0–4.0 s, with the new row visible at the later anchor.
- **Partial:** The Derivatives sample compares 9.5–10.5 s. Its output stops during the downward arrow. The “1” in the selected final result appears later.
- **False suggestion:** In the differential equations sample, the numerator was already present. At 4.0 s, a shift put the highlighted comparison to the left of the real numerator. Geometry confidence needs reliable local landmarks and an explicit disagreement check.

Sources are [MIT 18.06 Lecture 2, Elimination with matrices](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/resources/lecture-2-elimination-with-matrices/), [MIT 18.01 Lecture 3, Derivatives](https://ocw.mit.edu/courses/18-01-single-variable-calculus-fall-2006/resources/lecture-3-derivatives/) and [MIT 18.03 Lecture 3, Solving first-order linear ODEs](https://ocw.mit.edu/courses/18-03-differential-equations-spring-2010/resources/lecture-3-solving-first-order-linear-odes/). The ZIP contains the original generated exercise only. The earlier Stanford lecture was unavailable for reproduction.

## Product checks

The 43 unit tests cover the original workflow and exact checker, trace state boundaries, translated and occluded fixtures, and no-edit controls. The executable script in the actual distribution HTML also passed the deterministic media harness with FFmpeg-decoded MP4 frames. It tested general scan, target trace, manual fallback, writing and reopening a challenge, bounded replay, and the math checker. Native desktop Chrome integration and mobile behavior could not be confirmed by the build runtime. No student study or deployment was performed.

A challenge includes a sampled source fingerprint and timestamps the recipient can check against their own recording. The app includes only prompts and explicitly selected explanation text. It cannot validate authorship, permission, semantic truth or cancellation once a file is shared. Viewers can compare the original frames after every suggested step.
