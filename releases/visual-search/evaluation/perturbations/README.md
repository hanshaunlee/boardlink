# Image perturbation audit

This test uses local iMovie clips and contains no media. It measures whether the highest-ranked sample lands in the correct original shot. It does not measure exact timestamp recovery, and several frames in the same shot can be indistinguishable after a transform. The four holdout categories are separate from the four used for development, the 8 Hz bike/snow test and the sequence-search demo.

All queries are decoded screenshots resized to the audit canvas and JPEG-encoded at quality 58. The upright variants include 70×59 crops, lower brightness and saturation, reduced contrast with higher brightness, and a solid rectangular overlay in the lower portion. An absent query searches a reel from a different category. This absent control does not represent all look-alike scenes.

| Held-out screenshots | Original matcher, right shot | Local features, right shot |
| --- | ---: | ---: |
| Full screenshot | 78/78 | 78/78 |
| Ordinary crop | 78/78 | 78/78 |
| Small crop | 78/78 | 43/78 |
| Dimmed | 3/78 | 78/78 |
| Washed out | 51/78 | 78/78 |
| Partial overlay | 59/78 | 78/78 |
| Absent query generated a hit | 17/234 | 1/234 |

The six conditions reuse 78 original frames. The 468 positive queries must not be treated as 468 independent scenes. The new mode is optional because it needs enough distinct local features across the image. Very small crops can fail that requirement even when the exact screenshot matcher finds them.

The geometric matcher uses sign comparisons in local neighborhoods, a correspondence ambiguity check, and spatial consensus. A hit requires several consistent locations spread across the query. Lightweight feature extractors such as XFeat motivated the choice to evaluate fast geometric matching. BoardLink implements its own model-free search and uses no XFeat weights.

https://openaccess.thecvf.com/content/CVPR2024/html/Potje_XFeat_Accelerated_Features_for_Lightweight_Image_Matching_CVPR_2024_paper.html

## Rebuild

On a Mac with the relevant iMovie sample content installed, Python with Pillow, FFmpeg and Node:

```sh
python3 evaluation/perturbations/prepare.py /tmp/boardlink-holdout --split heldout
node evaluation/perturbations/run.mjs /tmp/boardlink-holdout /tmp/boardlink-original.json
node evaluation/perturbations/keypoints.mjs /tmp/boardlink-holdout /tmp/boardlink-features.json
```

A different iMovie installation can have different or missing clips. Compare the generated input hash with the committed audit. No iMovie images or videos are included in the release.
