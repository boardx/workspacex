#!/usr/bin/env bash
# Install the optional assets locally so enabling pose tracking makes no external requests.
set -euo pipefail
app_dir="$(cd "$(dirname "$0")" && pwd)"
dest="${WSX_MEETING_POSE_ASSETS:-$app_dir/pose-assets}"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

curl -fsSL https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz -o "$stage/tasks.tgz"
curl -fsSL https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task -o "$stage/face_landmarker.task"
(
  cd "$stage"
  shasum -a 256 -c <<'CHECKSUMS'
343736570f433c0100ffc360dbe70f09cc502a5fc573f5cd95954692edc9cfde  tasks.tgz
64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff  face_landmarker.task
CHECKSUMS
)
tar -xzf "$stage/tasks.tgz" -C "$stage" package/vision_bundle.mjs package/wasm
mkdir -p "$dest"
cp "$stage/package/vision_bundle.mjs" "$stage/package/wasm/"* "$stage/face_landmarker.task" "$dest/"
