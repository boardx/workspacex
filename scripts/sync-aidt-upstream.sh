#!/usr/bin/env bash
set -euo pipefail

# Deterministic source-only sync from standalone AIDT into WorkspaceX monorepo:
#   - apps/aidt-studio/  (web frontend + tiny UI logos < 500 KB)
#   - crates/aidt-engine/ (Rust Axum engine + native helper sources)
#
# Explicitly excludes:
#   data/, output/, target/, third_party/, node_modules/, dist/,
#   public/academy-audio/, public/assets/audio/, docs/, prd/, .git/

UPSTREAM_DIR="${1:-/Users/shenyanbin/Documents/projects/aidt}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

STUDIO_DIR="${REPO_ROOT}/apps/aidt-studio"
ENGINE_DIR="${REPO_ROOT}/crates/aidt-engine"

MAX_LOGO_BYTES=$((500 * 1024))      # 500 KB
MAX_FILE_BYTES=$((2 * 1024 * 1024)) # 2 MB

if [[ ! -d "${UPSTREAM_DIR}" ]]; then
  echo "ERROR: Upstream AIDT directory not found: ${UPSTREAM_DIR}" >&2
  exit 1
fi

for required in "web" "rust-server/src" "rust-server/Cargo.toml" "tsconfig.json" "vite.config.ts"; do
  if [[ ! -e "${UPSTREAM_DIR}/${required}" ]]; then
    echo "ERROR: Missing expected upstream path: ${UPSTREAM_DIR}/${required}" >&2
    exit 1
  fi
done

RSYNC_EXCLUDES=(
  --exclude='data/'
  --exclude='output/'
  --exclude='target/'
  --exclude='third_party/'
  --exclude='node_modules/'
  --exclude='dist/'
  --exclude='public/academy-audio/'
  --exclude='public/assets/audio/'
  --exclude='docs/'
  --exclude='prd/'
  --exclude='.git/'
  --exclude='.DS_Store'
)

echo "==> Syncing AIDT sources from: ${UPSTREAM_DIR}"
mkdir -p "${STUDIO_DIR}/web" "${STUDIO_DIR}/public/assets" "${ENGINE_DIR}/src" "${ENGINE_DIR}/native"

# 1. Frontend sources: web/*
# Preserve monorepo-owned helper files (runtimeConfig.ts, vite-env.d.ts) if already present.
rsync -a --delete \
  "${RSYNC_EXCLUDES[@]}" \
  --exclude='runtimeConfig.ts' \
  --exclude='vite-env.d.ts' \
  "${UPSTREAM_DIR}/web/" "${STUDIO_DIR}/web/"

# 2. Root frontend config files
cp "${UPSTREAM_DIR}/tsconfig.json" "${STUDIO_DIR}/tsconfig.json"

if [[ -f "${STUDIO_DIR}/vite.config.ts" ]] && grep -q "WORKSPACEX_MONOREPO_MANAGED" "${STUDIO_DIR}/vite.config.ts"; then
  echo "    Preserving monorepo-managed apps/aidt-studio/vite.config.ts"
else
  cp "${UPSTREAM_DIR}/vite.config.ts" "${STUDIO_DIR}/vite.config.ts"
fi

if [[ -f "${UPSTREAM_DIR}/index.html" ]]; then
  cp "${UPSTREAM_DIR}/index.html" "${STUDIO_DIR}/index.html"
fi

# 3. Tiny UI logos only (public/assets/logo-*.png, strictly < 500 KB)
rm -f "${STUDIO_DIR}/public/assets"/logo-*.png
logo_count=0
shopt -s nullglob
for logo in "${UPSTREAM_DIR}/public/assets"/logo-*.png; do
  size_bytes=$(wc -c < "${logo}" | tr -d ' ')
  if (( size_bytes >= MAX_LOGO_BYTES )); then
    echo "ERROR: Logo exceeds 500 KB limit (${size_bytes} bytes): ${logo}" >&2
    exit 1
  fi
  cp "${logo}" "${STUDIO_DIR}/public/assets/$(basename "${logo}")"
  logo_count=$((logo_count + 1))
done
shopt -u nullglob
echo "    Synced ${logo_count} UI logo PNG(s) (< 500 KB each)"

# 4. Rust engine sources: rust-server/src/* and rust-server/Cargo.toml
rsync -a --delete \
  "${RSYNC_EXCLUDES[@]}" \
  "${UPSTREAM_DIR}/rust-server/src/" "${ENGINE_DIR}/src/"

if [[ -f "${ENGINE_DIR}/Cargo.toml" ]] && grep -q 'name = "aidt-engine"' "${ENGINE_DIR}/Cargo.toml"; then
  echo "    Preserving monorepo-managed crates/aidt-engine/Cargo.toml"
else
  cp "${UPSTREAM_DIR}/rust-server/Cargo.toml" "${ENGINE_DIR}/Cargo.toml"
fi

# 5. Native helper sources
if [[ -f "${UPSTREAM_DIR}/voice/aidt_kokoro.c" ]]; then
  cp "${UPSTREAM_DIR}/voice/aidt_kokoro.c" "${ENGINE_DIR}/native/aidt_kokoro.c"
fi
if [[ -f "${UPSTREAM_DIR}/macos/PDFExporter.swift" ]]; then
  cp "${UPSTREAM_DIR}/macos/PDFExporter.swift" "${ENGINE_DIR}/native/PDFExporter.swift"
fi

# 6. Record upstream sync metadata
UPSTREAM_COMMIT="$(git -C "${UPSTREAM_DIR}" rev-parse HEAD 2>/dev/null || echo "unknown")"
UPSTREAM_VERSION="$(git -C "${UPSTREAM_DIR}" describe --tags --always 2>/dev/null || echo "unknown")"
SYNCED_AT="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

cat > "${STUDIO_DIR}/UPSTREAM_SYNC.json" <<EOF
{
  "upstreamRepo": "aidt",
  "upstreamCommit": "${UPSTREAM_COMMIT}",
  "upstreamVersion": "${UPSTREAM_VERSION}",
  "syncedAt": "${SYNCED_AT}",
  "targets": [
    "apps/aidt-studio",
    "crates/aidt-engine"
  ]
}
EOF

# 7. Hard guard: fail if any synced source/asset file exceeds 2 MB
# (Ignore local build/dependency directories if already present in working tree.)
OVERSIZED_FILES="$(
  find "${STUDIO_DIR}" "${ENGINE_DIR}" \
    \( -name node_modules -o -name dist -o -name target -o -name .git \) -prune -o \
    -type f -size "+${MAX_FILE_BYTES}c" -print
)"

if [[ -n "${OVERSIZED_FILES}" ]]; then
  echo "ERROR: Synced file(s) exceed 2 MB limit:" >&2
  echo "${OVERSIZED_FILES}" >&2
  exit 1
fi

echo "==> Sync complete: ${UPSTREAM_VERSION} (${UPSTREAM_COMMIT}) at ${SYNCED_AT}"
