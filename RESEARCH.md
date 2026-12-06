# Research directions for Boardlink

The useful question is “Where in this recording did **this visible thing** become true?” Standard video QA can produce plausible prose about the clip. Boardlink needs a verifiable answer with an earlier frame, a later frame, and a reason to abstain if the two scenes cannot be compared. The event and the reviewer should be able to disagree with the system.

v15 implements a light reference-guided baseline in plain JavaScript. It registers a tight region based on surrounding visual context, separately scores whether the board is visible and whether the selected ink is present, and outputs source timestamps for both states. None of the papers below is an integrated dependency or a tested performance claim about Boardlink.

## Highest-leverage papers

| Paper | What to borrow | What Boardlink must verify separately |
| --- | --- | --- |
| [TAPNext++ (2026)](https://arxiv.org/abs/2604.10582) | Track several **already visible, nearby landmarks** and measure whether each is recovered after a hand or body passes. Use the paper's focus on re-detection as an evaluation design. | “Landmark lost” and “new stroke wasn't there” are separate outcomes. A point tracker cannot date the creation of a point it was prompted to assume exists. |
| [V-JEPA 2.1 (2026)](https://arxiv.org/abs/2603.14482) | Replace brightness-only registration with dense patch correspondence in difficult moves. Use surface context to decide where to compare. | Semantic features may ignore the exact difference between minus and plus, or between two adjacent glyphs. Use original-resolution pixels to verify an edit. |
| [Ground, Cover, and Refine (2026)](https://arxiv.org/abs/2608.01660) | Save compute with a fixed observation budget. Cover the interval with sparse frames, add views on both sides of the candidate, refine only where necessary. | Compare complete, usable source pairs at equal frame and latency budgets. Preserve a distant negative anchor so a tight cluster does not imply a false boundary. |
| [SAM 3 (2025)](https://arxiv.org/abs/2511.16719) and [SAM 3.1 (2026 release note)](https://ai.meta.com/blog/segment-anything-model-3) | Use promptable masks and tracking for the board, writing instrument, hand, or person. The detector and tracker can have different responsibilities. | Mask quality on chalk, transparent overlays, screens and fast pointing. Label unknown overlap instead of reconstructing hidden content. |
| [EdgeTAM (2025)](https://arxiv.org/abs/2501.07256) | Prototype a local occlusion mask. Its mobile memory design makes on-device latency a concrete engineering comparison. | Test the actual export/runtime on the target devices. The paper's segmentation FPS is its own benchmark. |
| [CoTracker3 (2024)](https://arxiv.org/abs/2410.11831) and [TAPNext (ICCV 2025)](https://openaccess.thecvf.com/content/ICCV2025/html/Zholus_TAPNext_Tracking_Any_Point_TAP_as_Next_Token_Prediction_ICCV_2025_paper.html) | Track multiple board anchors jointly so translations or zoom can be estimated even when one region disappears. Use the online model as a cost-sensitive alternative. | Use held-out recordings with camera motion, covers, and scene cuts. Require geometric fit on points outside the edited pixels. |
| [Cutie (CVPR 2024)](https://openaccess.thecvf.com/content/CVPR2024/html/Cheng_Putting_the_Object_Back_into_Video_Object_Segmentation_CVPR_2024_paper.html) | Explicitly keep the selected target separate from visually similar distractors across a long clip. | Equations contain many identical zeros and minus signs. Wrong instance, correct timestamp is still a failure. |

## Grounding, tasks, and safeguards

| Paper | Specific use |
| --- | --- |
| [VideoGLaMM (2024 preprint)](https://arxiv.org/abs/2411.04923) | Benchmark an optional language prompt for boxes from a query such as “the coefficient on the second line.” Keep the source region and an explicit uncertainty state. |
| [TimeChat (CVPR 2024)](https://doi.org/10.1109/CVPR52733.2024.01357) | Get broad timestamp priors from language, especially for uploaded captions. Exact visual state still requires a local comparison. |
| [Video ReCap (CVPR 2024)](https://openaccess.thecvf.com/content/CVPR2024/papers/Islam_Video_ReCap_Recursive_Captioning_of_Hour-Long_Videos_CVPR_2024_paper.pdf) | Index at several timescales so a person can jump through an hour quickly and verify a specific transition at high resolution. |
| [E.T. Bench (2024 preprint)](https://arxiv.org/abs/2409.18111) | Test event-level tasks on windows with several similar events. Score temporal localization independently of answer plausibility. |
| [Ego-Exo4D (CVPR 2024)](https://openaccess.thecvf.com/content/CVPR2024/papers/Grauman_Ego-Exo4D_Understanding_Skilled_Human_Activity_from_First-_and_Third-Person_Perspectives_CVPR_2024_paper.pdf) | Design held-out tests around specific changes in physical skills. A new user should be able to mark a dressing, soldering, sports, or cooking step without forcing the ink matcher onto it. |
| [ScreenSpot-Pro (2025)](https://arxiv.org/abs/2504.07981) | Evaluate high-resolution software training replays. A visual description can be right about the app and wrong about the exact control. |
| [VideoHallucer (2024)](https://arxiv.org/abs/2406.16338) | Add controls where the requested change never occurs, was never visible, or is contradicted by the source. Measure overclaiming and abstention as distinct outcomes. |
| [Automated Detection of Handwritten Whiteboard Content in Lecture Videos for Summarization (2018)](https://doi.org/10.1109/ICFHR-2018.2018.00013) | Closest task-specific prior art in this reading set. It already addresses whiteboard content extraction with lecturer occlusion. A research contribution here needs a sharper task and evaluation than detecting board writing alone. |
| [Enhancing Lecture Capture with Deep Learning (2024)](https://www.sciencedirect.com/science/article/pii/S096599782400139X) | Contrast actual source evidence with removing a lecturer to improve readability. Reconstructed pixels can help a reader but should never be shown as proof that a particular stroke was visible at a particular time. |

## Next experiment

Freeze an instructor- and recording-level split. Give all systems the same visible reference marking and time budget. Compare current registered local contrast, the same matcher without registration, and tracked context landmarks with a separate visibility head. Run all three with unchanged controls for pointing, temporarily covered ink, similar symbols, camera cuts, and changes the camera never captured. Benchmarks should include complete before/after evidence, partial-edit rate, false suggestions on negative cases, source box overlap, and wall time. A separate paired task compares manual frame browsing with trace-assisted search for learner time and correctness.

The user-facing claim to earn is “a peer can verify why this thing changed from two original frames in less time.” The distribution mechanism is a local challenge file that references a recording recipients are already allowed to open. It adds value when a student has a useful question and can articulate the supporting evidence. Virality and learning improvement remain open questions.

## What made it into v16

| Research thread | Built or tested in v16 | Next comparison |
| --- | --- | --- |
| TAPNext++, CoTracker3, TAPNext, dense V-JEPA features | Match context outside the target. A near-identity view can veto a fitted absence when the target is still present. | Test learned multi-point correspondence and dense features under the same decode budgets. |
| SAM 3, SAM 3.1, Cutie, EdgeTAM | Separate visibility and identity, track the weakest connected components, and train on missing marks, shifts and overlaps. | Compare scene and occluder masks on authentic material and measure device memory. |
| Ground, Cover, and Refine, Video ReCap, TimeChat | Cover the lookback at 2 Hz and add up to six reads inside a supported interval. Keep caption search as a source-navigation route. | Measure adaptive against equally budgeted uniform reads in longer recordings. |
| VideoGLaMM, ScreenSpot-Pro | Carry distinct spatial coordinates for both source frames and test a small code edit in the original reader. | Compare local language grounding with user selection on real small-text walkthroughs. |
| E.T. Bench, Ego-Exo4D, VideoHallucer | Require complete evidence, count partial and false cases separately, and offer manual recovery for physically different tasks. | Add fresh hardware, workshop, sports, and skill recordings plus discriminating negative controls. |
| Whiteboard extraction and lecturer removal | Compare original visible strokes and expose uncertain gaps. | Compare transformed views for legibility separately from source evidence for timing or truth. |

The model shipped here was trained for Boardlink. None of the external research model weights run in the app.


## From lecture replay to visual revision search

| Work | Application to this release |
| --- | --- |
| [TAPIR, ICCV 2023](https://deepmind.google/research/publications/26336/) and [CoTracker3](https://arxiv.org/abs/2410.11831) | Establish correspondence independently of the patch that may have changed. BoardLink fits surrounding visual anchors and requires two agreeing observations per state. Its shipped fallback uses local correlation and is evaluated separately from learned point trackers. |
| [Ego4D Hands and Objects, CVPR 2022](https://github.com/ego4d/hands-and-objects) | Record the earliest readable postcondition and latest readable precondition as well as the actual transition when it can be labeled. A hand or blur can hide the instant itself. BoardLink shows the two source observations and leaves a visible time interval in that case. |
| [Negative Frames Matter in Egocentric Visual Query 2D Localization, 2022](https://arxiv.org/abs/2208.01949) and [Perception Test, 2023](https://github.com/google-deepmind/perception_test) | Test no-match and ambiguous recordings explicitly. The current controlled benchmark includes an unchanged moving detail, an obstruction, global lighting, a cut, a brief return and a duplicate. |
| [ScreenSpot-Pro, 2025](https://arxiv.org/abs/2504.07981) | Score the place as well as the time. The recording audit checks whether each underlined word is inside the labeled source region, including tiny toolbar text. Focused search increases local resolution and preserves the original source coordinates. |
| [Gaze Guidance for Captioned Videos for DHH Users, 2020](https://huenerfauth.ist.rit.edu/research.html) and [ClassInFocus](https://dhhcybercommunity.cs.washington.edu/publications/classinfocus-ac.pdf) | Make timing and attention part of the interface. Original captions sit beside paused evidence, and playback is optional. To test the accessibility claim, measure comprehension, retrieval time and perceived effort with deaf and hard-of-hearing users, including across caption sources and keyboard-only navigation. |

The current release preserves exact algebra checks as a separate tool. Those verifiers check typed expressions and their domains. Screen recognition identifies visible words and numbers and can confuse similar glyphs.
