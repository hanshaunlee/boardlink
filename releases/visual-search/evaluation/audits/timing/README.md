# Frozen sample-timing audit

A separate evaluator selected ten positive queries from previously unused installed iMovie winter documentary and mountain-bike footage. Four negatives include other domains and other shots of the same footage. An explicit replay control repeats the identical two-second shot near the end of a 9.25-second reel. Only the mountain-bike portion of the Adrenaline preview is searched; travel shots in its preamble were excluded. Source timestamps, crop specifications and transformed images were fixed before running either cadence. No personal media was used. The original videos and derived private cache are excluded from release.

The 27.29-second snow reel uses Documentary source shots 00–13. The 14.00-second bicycle reel uses Adrenaline shots 07–13. Each source was normalized to 480×270 and 24 fps in filename order. The queries are upright fractional-time screenshots. Eight of ten positives are cropped, all are resized to width 180 and JPEG-encoded at FFmpeg quality setting 10. Scoring uses whole-frame 256-pixel-longest-side samples. Positives must be the top-ranked peak within two seconds. Negative cases require zero accepted intervals. The two same-reel absences query an excluded shot while searching a specified subrange. The repeated shot is a deliberately constructed identifiability test.

The fixed policy accepts a frame if either the coarse or dense similarity reaches 0.78. Its ranking is 45% coarse and 55% dense when both are present and takes the dense box if its similarity is within 0.1 of coarse or higher. Contiguous accepted frames form one interval with one peak. Both arms use this precise policy; only the sampling cadence changes. Every study video is shorter than 60 seconds, so all qualify for 8 Hz under the adaptive scheduling policy. No tested video reached the 480-interval budget. The 1 Hz arm uses every eighth frame from the same decoded 8 Hz index.

| Untouched repertoire | 1 Hz | 8 Hz |
| --- | ---: | ---: |
| Top timestamp within two seconds | 3/10 | 9/10 |
| Snow | 3/5 | 5/5 |
| Mountain bike | 0/5 | 4/5 |
| False alarms on absent screenshots | 0/4 | 0/4 |
| Occurrences returned for the deliberately repeated shot | 0/2 | 2/2 |
| Median hit error | 0.330 s | 0.040 s |
| Median hit box IoU | .826 | .989 |
| Total comparisons across all 15 queries | 283 | 2,214 |
| Serial elapsed processing time, predecoded | 0.789 s | 5.724 s |

The one 8 Hz miss was a cyclist landing. The two repeat-control peaks were 0.875 and 8.125 seconds. The medians exclude abstentions and use different successful subsets. Exact-match times use output frame timestamps to the nearest sampling tick. The harness covers neither browser seeks nor video decoding time. These selected short clips do not test longer video, for which the 480-interval budget widens the sample spacing. A just-over-hour video has roughly 7.5 seconds between samples at this budget.

On the **previously viewed soccer/travel/UI regression**, the same 1 Hz and 8 Hz policy yielded 5/10 and 10/10 hits respectively. Both rejected all four absent controls. Both returned broad accepted intervals for two persistent UI crops. Durations were 0.786 and 5.172 seconds for 254 and 1,938 comparisons. These revisited queries are independent of the new snow and bike sequence but are development regression results, and do not increase the held-out denominator.

The fresh frozen manifest digest is `237e92d6ecd10818963c45c21ecd670dfad48d2e0fd928b4f98da490f087bc35`. Generated data can be reconstructed with the source builder and freeze/prepare scripts on the same machine. Set STRIDE to 1 for the 8 Hz run and to 8 for 1 Hz. Outputs include individual candidate intervals, scores, rectangles and module hashes.
