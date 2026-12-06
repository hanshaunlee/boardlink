# BoardLink

Find the moment a detail changed in a recording you already have. Search for words printed on the screen, search imported captions, or match a screenshot. Each result opens the source frame. For printed words, BoardLink underlines the matching words and shows a small crop of the original.

**Try it offline.** Open the released `BoardLink.html` in desktop Chrome or open `dist/index.html` from source. Choose **Find a changed value**, enter **When did observed total change?**, and select the value pair to compare the original frames. The example uses the same file review and recognition as **Open my video**. Recognition runs on the device.

**Review a change in your own recording.** Pause where the result is visible, choose **Find the change**, and mark the detail and a little surrounding texture. BoardLink looks back up to 30 seconds. It first checks stable scene context, then tries to follow the marked detail when the location has changed. A comparison opens two original frames with tight crops. If there is no clear match, pick readable frames yourself. Adding a VTT or SRT file shows source captions beside the paused comparison.

[Evaluation, failures and reproducibility](EVALUATION.md) · [Research notes](../../RESEARCH.md)

The initial screenshot pass examines up to eight frames per second, with a budget of roughly 480 frames on longer videos. You can stop and keep partial results. Use **Search range** to check a narrower window around a known point, or use **Search near this match** to refine an approximate result. Short windows are sampled every eighth of a second. When a transcript is available, enter a phrase under **Search range** to limit image matching to nearby caption windows. Matching patches on a persistent slide can occur at many times. The earliest match means the earliest sampled match. A small crop, quick appearance, rotated camera photo or changed rendering can be missed. Open a video, a screenshot, and its VTT/SRT captions together, or import captions later. During context playback, the caption follows the source time directly under the image. The sample includes the corresponding excerpt of the MIT caption track.

- **Find two moments in order** searches for a first screenshot followed by a second within a chosen time window. Compare the matched source frames or replay the span.
- **Search across files** checks up to 16 chosen recordings locally. Open a result to inspect its original video. The selected files are held for the current tab.
- **Changed lighting or an overlay** compares the positions of local features. Try the ordinary screenshot mode for tiny, clean crops.
- **Words on screen** recognizes printed English in sampled frames. Results are available as the scan runs. Recognition can miss brief appearances, handwriting and small text. A nearby numeric value is shown only when the label and value repeat. This check uses their placement on the screen and can miss moving labels or crowded tables.
- **More frames near selection** shows four nearby source frames during manual before-and-after recovery. It keeps your chosen pair.
- **Previous caption**, **Play this caption** and **Next caption** let you review one cue at a time with the recording held in view.


## Rebuild and test

Use Node 24. Run `node build.mjs`, `node --test tests/*.test.mjs`, and `node tests/recovery.mjs`. The last test needs FFmpeg and ffprobe. Install the browser-test dependency with `npm install --ignore-scripts`. Then `node tests/search-browser.mjs` exercises the built HTML with a real desktop Chromium browser. Set BOARDLINK_CHROME to its executable path if needed.

## Samples and attribution

The lecture search sample is an excerpt of Gilbert Strang, MIT OpenCourseWare 18.06 Linear Algebra, Spring 2010, “Lecture 2: Elimination with Matrices.” It is trimmed and transcoded; the query is a cropped still from it. The player credits this and the two additional MIT recordings with their individual source links. MIT OpenCourseWare material is under CC BY-NC-SA 4.0 and retains its separate terms. The original code walkthrough and drawn board exercise are project-authored fixtures. No Stanford lecture footage is included.

https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/resources/lecture-2-elimination-with-matrices/
https://ocw.mit.edu/terms/

On-screen text search uses the bundled Tesseract.js 6.0.1 worker, Tesseract.js-core 6.0.0 WASM, and English data 1.0.0. Vendor notices are included in the HTML and source tree.

The original CS193T poster evaluated an earlier region-tracing system. Its findings do not evaluate screenshot retrieval. The project uses the earlier verifiers for an optional follow-up after finding a source moment.
