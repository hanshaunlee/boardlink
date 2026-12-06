# BoardLink · Visual Search

Open a screenshot and find the original video moment. BoardLink searches locally for an upright crop at different positions and scales, fits it to the source pixels, and returns matching intervals. Pick a result to see the outlined area, replay four seconds on either side, or trace the detail backward using the poster's original workflow. If you only have the video, pause it, mark an area and choose **Find this detail throughout the video**.

Double-click **dist/index.html** in desktop Chrome. All application code and samples are in that file. BoardLink uses the browser player for variable-rate and rotated recordings. For eligible MP4s it checks up to seven sample frames against the player before using the bundled Mediabunny demuxer and WebCodecs. Recordings that fail this check use the player for the whole search. Other supported recordings fall back to the browser player. It runs offline. The sample button supplies a real video and a JPEG to the same search used by the file picker. No API key or account is required for the downloaded copy.

[Evaluation, failures and reproducibility](EVALUATION.md)

The initial pass examines up to eight frames per second, with a budget of roughly 480 frames on longer videos. You can stop and keep partial results. Use **Search range** to check a narrower window around a known point, or use **Search near this match** to refine an approximate result. Short windows are sampled every eighth of a second. When a transcript is available, enter a phrase under **Search range** to limit image matching to nearby caption windows. Matching patches on a persistent slide can occur at many times. The earliest match means the earliest sampled match. A small crop, quick appearance, rotated camera photo or changed rendering can be missed. Open a video, a screenshot, and its VTT/SRT captions together, or import captions later. During context playback, the caption follows the source time directly under the image. The sample includes the corresponding excerpt of the MIT caption track.

- **Find two moments in order** searches for a first screenshot followed by a second within a chosen time window. Compare the matched source frames or replay the span.
- **Search across files** checks up to 16 chosen recordings locally. Open a result to inspect its original video. The selected files are held for the current tab.
- **Changed lighting or an overlay** compares the positions of local features. Try the ordinary screenshot mode for tiny, clean crops.
- **Find on-screen text** recognizes printed English in sampled source frames. Open the search while the scan is still running, then jump to the highlighted source line. It works offline without captions. Handwriting and text too small to read can be missed.
- **More frames near selection** shows four nearby source frames during manual before-and-after recovery. It keeps your chosen pair.
- **Previous caption**, **Play this caption** and **Next caption** let you review one cue at a time with the recording held in view.


## Rebuild and test

Use Node 24. Run `node build.mjs`, `node --test tests/*.test.mjs`, and `node tests/recovery.mjs`. The last test needs FFmpeg and ffprobe. Install the browser-test dependency with `npm install --ignore-scripts`. Then `node tests/search-browser.mjs` exercises the built HTML with a real desktop Chromium browser. Set BOARDLINK_CHROME to its executable path if needed.

## Samples and attribution

The new sample is an excerpt of Gilbert Strang, MIT OpenCourseWare 18.06 Linear Algebra, Spring 2010, “Lecture 2: Elimination with Matrices.” It is trimmed and transcoded; the query is a cropped still from it. The player credits this and the two additional MIT recordings with their individual source links. MIT OpenCourseWare material is under CC BY-NC-SA 4.0 and retains its separate terms. The original code walkthrough and drawn board exercise are project-authored fixtures. No Stanford lecture footage is included.

https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/resources/lecture-2-elimination-with-matrices/
https://ocw.mit.edu/terms/

On-screen text search uses the bundled Tesseract.js 6.0.1 worker, Tesseract.js-core 6.0.0 WASM, and English data 1.0.0. Vendor notices are included in the HTML and source tree.

The original CS193T poster evaluated an earlier region-tracing system. Its findings do not evaluate screenshot retrieval. The project uses the earlier verifiers for an optional follow-up after finding a source moment.
