# What BoardLink can recover

## Review a change using its source frames

The code-walkthrough browser test opens the packaged HTML offline, imports the recording and searches for “observed total.” It checks that two word underlines accompany a small source crop and that the recording can be replayed and paused at that source moment. The recorded values are $30 and $23. The numeric comparison opens the last sampled $30 and the first sampled $23. The separate registered-pixel change finder, given a mark around the displayed value and a playhead near 14 s, opens source frames at 11.5 and 12.0 s. The sample is also a development fixture.

The change finder estimates small camera translations and exposure from pixels outside the selected region. A comparison needs an earlier state with agreeing changed pixels and a later state that matches the paused frame in adjacent samples. It rejects overlarge changes and exposure shifts. It locates a compact connected region and opens the original video frames. A returned time pair is a visible bracket around the edit.


### Moving details under compression

Two-stage matching keeps the edited pixels out of registration. It fits the scene around the mark first. When scene registration is poor, a fallback locates the marked patch using luma anchors around its center. A small RGB filter limits compression shimmer before state comparison. The fallback needs a recurring earlier difference and adjacent matches to the paused state. It rejects ambiguous positions, scene cuts and brief returns. Crops use connected evidence in each original frame.

We encoded 117 synthetic clips as H.264 at CRF 23. The same marked coordinates and endpoint criteria were used for both paths. A positive required a bracket containing the annotated transition, extending at most one second on each side. Compare the registered approach alone with the same approach plus the moving-patch fallback.

| Controlled cases | Registered only | With moving fallback |
| --- | ---: | ---: |
| Translating detail changes | 0/13 | 13/13 |
| Translating detail changes behind brief occlusion | 0/13 | 13/13 |
| Detail changes during synthetic camera zoom | 0/13 | 0/13 |
| False triggers on 78 negative controls | 0/78 | 0/78 |

Negative controls cover a moving but unchanged state, a hand-like obstruction, a brightness step, a hard cut, a brief state return and a similar duplicate. Both positives and negatives use the same authored panel generator. The results isolate behavior under translation and codec changes. They do not measure accuracy on authentic moving-object footage. Reproduce with `node evaluation/review/measure-moving.mjs` and FFmpeg.

The browser workflow imports ordinary H.264 files and marks one region using the same mouse interaction as the application. It verifies the exact before and after timestamps for a moving state change and checks that an unchanged moving state abstains. It also imports source captions after the result is open and verifies that two different cues remain next to their respective frames while a shared cue is rendered once.


### Revisit the lecture audit

The new marked-area path was checked against the two private EE364A lecture-7 edits and the pointing and cut controls from the earlier audit. The same audit footage informed development, and the outcome is a diagnostic.

| Labeled window | Frozen v12 | Marked-area rewind |
| --- | --- | --- |
| Schur denominator | Abstained | Abstained. Manual source comparison remains available. |
| Term squared in place | Abstained | 1012.0–1016.5 s. The superscript is absent before and visible after. |
| Pointing only | Abstained | Abstained |
| Hard cut | Abstained | Abstained |

The before frame of the second edit still shows the pointer near the expression. The new code recovered one of two edits on this diagnostic. This does not measure performance on unfamiliar handwriting.


## The task

Given a compressed full screenshot or an upright crop, find the original moment, outline its source location, and replay the explanation with any supplied captions. A match is evidence of visual similarity. The same slide, chart or motion can appear several times. Each interval gets its own source control.

## Controlled comparison

The final held-out test used ten off-grid screenshots from previously unused snow and mountain-bike shots. Eight queries were cropped. All were resized to 180 pixels wide and JPEG-compressed. Query times, source restrictions and evaluation criteria were specified before measuring either cadence. Both conditions used identical ranking, acceptance and spatial fitting. Success required the highest-ranked moment to fall within two seconds of the source.

| Held-out result | 1 frame/s | 8 frames/s |
| --- | ---: | ---: |
| Snow | 3/5 | 5/5 |
| Mountain bike | 0/5 | 4/5 |
| Combined timestamp hits | 3/10 | 9/10 |
| Absent queries producing a match | 0/4 | 0/4 |
| Occurrences recovered in a deliberately repeated shot | 0/2 | 2/2 |

The remaining miss was a cyclist landing. The tests used short sequences assembled from installed iMovie footage. They establish a benefit of denser sampling on these shots. They do not measure acceptance by students, usage of accessibility accommodations, or general video understanding. The raw results and reproducibility notes are under evaluation/audits.

## Appearance changes and multi-image retrieval

There is a separate [702-query screenshot perturbation audit](evaluation/perturbations/README.md) on four held-out categories. The local-feature option recovers dim, washed-out and partially covered crops that the original screenshot matcher can miss. The original matcher still covers more small, clean crops. Neither option identifies the meaning of the scene.

The ordered search test builds a repeated sequence from two MIT lecture excerpts. The second screenshot appears both before and after the first. The browser test checks that opening the result goes to the later appearance and that the user can compare the two source frames. This isolates chronological disambiguation and is not an estimate of student task success.

## What happened on a longer recording

In a separately constructed ten-minute reel, the default scan sampled every 1.25 seconds. It recovered an eight-second insertion and skipped a half-second insertion positioned between samples. Selecting the exhaustive eight-frames-per-second scan recovered both. Shared sequential decoding and matching took 2.77 and 26.13 seconds respectively in the evaluation harness. Browser latency depends on the codec, machine, playback path and recording.

BoardLink 1.2 adds a focused scan that uses the same match function and 8 Hz grid inside short selected ranges. A separate desktop Chrome regression imports a constructed ten-minute MP4 and searches for a half-second appearance of a board screenshot. The default search misses it, and a ten-second range around the occurrence recovers it. This isolates sampling coverage. It does not measure general retrieval accuracy on ten-minute recordings. The Chrome test also covers using a caption phrase to narrow image search in the MIT sample.

## Why the product changed

The previous main action required a viewer to know where and when to mark a missed detail. We tested automatic discovery on handwritten material first. A frozen full-frame detector missed all three labeled chalk edits and emitted 39 spurious suggestions across six no-edit windows. The release centers on a query the student can actually verify: a screenshot or visible detail. The poster's marked-region trace, original before/after frames, manual recovery, and exact math checks remain available after retrieval. The original poster and walkthroughs evaluate earlier work.

A second experiment showed why a stronger pixel check alone was insufficient. Switching to verification improved a development set from six to eight timestamp hits out of nine, yet reduced hits from five to three out of ten on separate soccer, travel and screen-tutorial material sampled at 1 Hz. The release preserves broad retrieval and uses registered pixels for ranking; the final held-out cadence comparison is reported above.

## Technical lineage

Local patch matching and spatial verification motivated searching position and scale before fitting a continuous crop. BoardLink implements its own color-integral search and registration. Patch-NetVLAD uses learned descriptors; BoardLink's screenshot matcher is training-free. The earlier learned handwriting verifier is used for the separate trace action.

https://openaccess.thecvf.com/content/CVPR2021/html/Hausler_Patch-NetVLAD_Multi-Scale_Fusion_of_Locally-Global_Descriptors_for_Place_Recognition_CVPR_2021_paper.html

Segment-level video copy localization evaluates time overlap and repeated source material. BoardLink shows independently clickable matching intervals and tests a deliberate replay. The screenshot query, held-out footage and tests here are separate from VCSL.

https://openaccess.thecvf.com/content/CVPR2022/html/He_A_Large-Scale_Comprehensive_Dataset_and_Copy-Overlap_Aware_Evaluation_Protocol_for_CVPR_2022_paper.html

## Stanford EE364A audit replay

This is a diagnostic on the earlier lecture-7 audit windows, using the official source and the archived v12 driver. The recording, excerpt and contact sheets were processed locally. The excerpt starts at source time 879 seconds and is 480 pixels wide. The original v12 driver was run once, then a copy was run with only its RGB-range neutrality condition disabled. Each proposed pair was checked against the source frames.

| Earlier audit window | Frozen v12 | Neutrality condition disabled | Manual recovery in the current app |
|---|---|---|---|
| 984–1004 s, Schur denominator | Abstained | Suggested 998.12–1001.65 s. The denominator is already present in both frames. | Compared readable source frames at 984 and 998 s |
| 1006–1026 s, term squared in place | Abstained | Abstained | Compared readable source frames at 1010 and 1018 s |
| 893–910 s, pointing only | Abstained | Abstained | Control for the automatic audit |
| 949–967 s, hard shot cut | Abstained | Abstained | Control for the automatic audit |

The archived RGB condition removes visual evidence from the yellow-paper recording, but removing it alone did not recover either edit. A second probe of the current window scanner returned no denominator proposal and a late proposal after the square was already visible. The application therefore keeps manual recovery visible after the trace abstains. **More frames near selection** adds source frames half a second and a second and a half on each side, where available. It preserves earlier frame choices and does not promote a comparison to an automatic detection.

The two manual comparisons ran through the built application's file-import, selection, trace, recovery and comparison entry points using FFmpeg-decoded source pixels. This checks the interaction and the two private source pairs. The independent browser suite uses redistributable recordings. The audit does not estimate generalization.

[Stanford Engineering Everywhere, EE364A lecture 7](https://see.stanford.edu/Course/EE364A/89)
