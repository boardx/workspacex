# Meeting background processing

The browser runs MediaPipe Image Segmenter in a dedicated worker. Only
the composited stream is passed back to the meeting. The worker accepts
local bitmaps only. Its response policy allows scripts and connections on
this origin, including the WebAssembly and model downloads.

- [Google MediaPipe SelfieSegmenter (landscape)](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter), float16 version 1, [Apache License 2.0](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Landscape). The unmodified [model](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/1/selfie_segmenter_landscape.tflite) is stored here as `selfie_landscape.tflite`. SHA-256 `490e9ea734313e0de10fa0cd9e3c6133e36ea4db2b7a49bde9ef019f72796b8e`.
- [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) is pinned in the Web app. Next copies the classic worker runtime, [Apache License 2.0](./vendor/LICENSE) and [third-party notices](./vendor/NOTICE) from the installed package when building or serving the app.
