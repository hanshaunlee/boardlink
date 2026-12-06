# Local audio captions

The browser-only BoardLink release can open supplied VTT and SRT captions. This optional companion uses whisper.cpp to generate captions from your selected local video. Both versions use the same player, search tools, and exact math checker.

Install or build a local whisper.cpp CLI, get a compatible Whisper model, and ensure FFmpeg and ffprobe are available. The small English base model works for English recordings. Use a multilingual model to recognize other supported languages.

From the visual-search source directory, rebuild the page and launch the local server with Node 24.

```sh
node build.mjs
export BOARDLINK_WHISPER=/absolute/path/to/whisper-cli
export BOARDLINK_ASR_MODEL=/absolute/path/to/ggml-base.en.bin
node companion/server.mjs
```

Open the displayed loopback address, open a video and click **Transcribe audio** under **Find evidence**. The server writes temporary input and audio files on this device and removes them when the operation completes or is stopped. Use the caption file supplied with your recording when one is available. The generated words are marked in the caption controls.

To test the full local transcription callback against the bundled lecture excerpt, run `node tests/companion-real.mjs` with the same environment variables. To test just the browser without a native executable, use the offline browser workflow.

[whisper.cpp](https://github.com/ggml-org/whisper.cpp) · [Whisper models](https://huggingface.co/ggerganov/whisper.cpp/tree/main)
