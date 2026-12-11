#!/usr/bin/env bash
# Put the Ollama binary where the desktop bundle expects it (apps/desktop/bin/ollama).
#
# Ollama publishes standalone archives per platform on GitHub Releases; this script downloads
# the one for the current machine (or $OLLAMA_TARGET: darwin-arm64 | darwin-amd64 | windows-amd64)
# and verifies it runs. Requires network; run once per release on the build machine.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/apps/desktop/bin"
VERSION="${OLLAMA_VERSION:-latest}"
TARGET="${OLLAMA_TARGET:-$(uname -s | tr '[:upper:]' '[:lower:]')-$(uname -m)}"
case "$TARGET" in
  darwin-arm64|darwin-aarch64) ASSET="ollama-darwin.tgz" ;;
  darwin-x86_64|darwin-amd64)  ASSET="ollama-darwin.tgz" ;;
  windows-amd64|windows-x86_64) ASSET="ollama-windows-amd64.zip" ;;
  linux-x86_64|linux-amd64)    ASSET="ollama-linux-amd64.tgz" ;;
  *) echo "unsupported target ${OLLAMA_TARGET:-}" >&2; exit 1 ;;
esac
if [ "$VERSION" = "latest" ]; then
  URL="https://github.com/ollama/ollama/releases/latest/download/$ASSET"
else
  URL="https://github.com/ollama/ollama/releases/download/$VERSION/$ASSET"
fi
mkdir -p "$OUT"
TMP="$(mktemp -d)"
echo "downloading $URL"
curl -fL --retry 3 -o "$TMP/$ASSET" "$URL"
case "$ASSET" in
  *.tgz) tar -xzf "$TMP/$ASSET" -C "$TMP" ;;
  # Git Bash 不一定带 unzip（windows-latest 上就没有保证）；PowerShell 的 Expand-Archive 一定在。
  *.zip) if command -v unzip >/dev/null 2>&1; then unzip -q "$TMP/$ASSET" -d "$TMP"
         else powershell -NoProfile -Command "Expand-Archive -LiteralPath '$(cygpath -w "$TMP/$ASSET")' -DestinationPath '$(cygpath -w "$TMP")' -Force"; fi ;;
esac
BIN="$(find "$TMP" -maxdepth 3 -type f \( -name ollama -o -name ollama.exe \) | head -1)"
[ -n "$BIN" ] || { echo "no ollama binary in $ASSET" >&2; exit 1; }
# The archive is one flat directory: `ollama` + `llama-server` + the ggml/llama dylibs. Ollama
# looks for llama-server NEXT TO its own binary, so ship the whole directory, not just `ollama`
# -- with only the binary, every model load fails with "llama-server binary not found"
# (Mac实测 2026-09-17, only visible on a machine that has no Ollama.app of its own).
rm -rf "$OUT"; mkdir -p "$OUT"
cp -R "$(dirname "$BIN")/." "$OUT/"
chmod +x "$OUT"/ollama* "$OUT"/llama-* 2>/dev/null || true
[ -f "$OUT/llama-server" ] || [ -f "$OUT/lib/ollama/llama-server" ] || { echo "archive layout changed: llama-server not found" >&2; exit 1; }
rm -rf "$TMP"
case "$TARGET" in
  darwin-arm64|darwin-aarch64) "$ROOT/scripts/local-bundle/thin-darwin-arm64.sh" "$OUT" ;;
  windows-amd64|windows-x86_64)
    # Prune multi-GB vendor-specific GPU toolkits (ROCm + CUDA 11/12/13 ≈ 3.7 GB) so the single-file
    # Windows Setup.exe stays ~1.1 GB while keeping CPU + cross-vendor Vulkan GPU acceleration.
    find "$OUT" \( -iname "*rocm*" -o -iname "*cuda*" -o -iname "*cublas*" -o -iname "*cudart*" \) -exec rm -rf {} + 2>/dev/null || true
    du -sh "$OUT" || true
    ;;
esac
"$OUT/ollama" --version 2>/dev/null || "$OUT/ollama.exe" --version
echo "ollama placed in $OUT"
