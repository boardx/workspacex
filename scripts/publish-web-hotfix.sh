#!/usr/bin/env bash
# 10-second frontend-only hot-update publisher for WorkspaceX (macOS & Windows clients).
# Modeled on AIDT's publish-web-hotfix.sh.
#
# Usage:
#   ./scripts/publish-web-hotfix.sh [--dry-run] [--skip-build] [--dist-dir <dir>] [web_version]
# Example:
#   ./scripts/publish-web-hotfix.sh 0.3.17-web.1
#   ./scripts/publish-web-hotfix.sh --dry-run 0.3.17-web.1
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

DRY_RUN=0
SKIP_BUILD=0
DIST_DIR="${WEB_DIST_DIR:-apps/web/out}"
WEB_VER=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    --dist-dir)
      DIST_DIR="$2"
      shift 2
      ;;
    -h|--help)
      sed -n '2,9p' "$0"
      exit 0
      ;;
    *)
      if [[ -z "$WEB_VER" ]]; then
        WEB_VER="$1"
      else
        echo "Unexpected argument: $1" >&2
        exit 1
      fi
      shift
      ;;
  esac
done

APP_VER=$(grep -m1 '^version' crates/workspacex-core/Cargo.toml | sed -E 's/.*"([^"]+)".*/\1/')
WEB_VER="${WEB_VER:-${APP_VER}-web.$(date +%Y%m%d%H%M)}"
BUNDLE_NAME="web-dist-${WEB_VER}.tar.gz"
BUNDLE_PATH="/tmp/${BUNDLE_NAME}"
OSS_BUCKET_PREFIX="oss://cn-boardx/workspacex"
CDN_BASE="https://files.workspacex.cn/workspacex"
MANIFEST_URL="${CDN_BASE}/latest.json"

echo "=== WorkspaceX 10s Web Hotfix Publisher ==="
echo "  appVersion : ${APP_VER}"
echo "  webVersion : ${WEB_VER}"
echo "  distDir    : ${DIST_DIR}"
echo "  ossTarget  : ${OSS_BUCKET_PREFIX}/${BUNDLE_NAME}"
echo "  dryRun     : ${DRY_RUN}"

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  echo "1/4 构建前端静态资源..."
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "  [dry-run] pnpm --filter @workspacex/web build"
  else
    pnpm --filter @workspacex/web build
  fi
else
  echo "1/4 跳过前端构建 (--skip-build)"
fi

echo "2/4 打包 ${BUNDLE_NAME} 并计算 SHA-256..."
if [[ "$DRY_RUN" -eq 1 && ! -d "$DIST_DIR" ]]; then
  BUNDLE_SHA256="0000000000000000000000000000000000000000000000000000000000000000"
  echo "  [dry-run] dist dir '${DIST_DIR}' not present; skipping tar & using placeholder sha256"
else
  if [[ ! -f "${DIST_DIR}/index.html" ]]; then
    echo "ERROR: ${DIST_DIR}/index.html not found" >&2
    exit 1
  fi
  tar -czf "$BUNDLE_PATH" -C "$DIST_DIR" .
  ls -lh "$BUNDLE_PATH"
  if command -v shasum >/dev/null 2>&1; then
    BUNDLE_SHA256=$(shasum -a 256 "$BUNDLE_PATH" | awk '{print $1}')
  else
    BUNDLE_SHA256=$(sha256sum "$BUNDLE_PATH" | awk '{print $1}')
  fi
  echo "  sha256: ${BUNDLE_SHA256}"
fi

echo "3/4 上传至 OSS (${CDN_BASE})..."
if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "  [dry-run] aliyun oss cp -e oss-cn-hangzhou.aliyuncs.com --force \"${BUNDLE_PATH}\" \"${OSS_BUCKET_PREFIX}/${BUNDLE_NAME}\""
else
  aliyun oss cp -e oss-cn-hangzhou.aliyuncs.com --force "$BUNDLE_PATH" "${OSS_BUCKET_PREFIX}/${BUNDLE_NAME}"
fi

echo "4/4 更新 latest.json 中的 webBundle 字段..."
LATEST_TMP="/tmp/workspacex-latest-hotfix.json"
if [[ "$DRY_RUN" -eq 1 ]]; then
  python3 - <<PY
import json
payload = {
    "version": "${APP_VER}",
    "webBundle": {
        "version": "${WEB_VER}",
        "minAppVersion": "${APP_VER}",
        "url": "${CDN_BASE}/${BUNDLE_NAME}",
        "sha256": "${BUNDLE_SHA256}",
    },
}
print("  [dry-run] webBundle patch preview:")
print(json.dumps(payload, ensure_ascii=False, indent=2))
PY
  echo "  [dry-run] aliyun oss cp -e oss-cn-hangzhou.aliyuncs.com --force --meta \"Cache-Control:no-cache#Content-Type:application/json; charset=utf-8\" \"${LATEST_TMP}\" \"${OSS_BUCKET_PREFIX}/latest.json\""
  echo "✓ [dry-run] 完成，未向 OSS 写入任何对象"
else
  curl -fsSL "${MANIFEST_URL}?t=$(date +%s)" -o "$LATEST_TMP"
  python3 - <<PY
import json
p = "${LATEST_TMP}"
with open(p, "r", encoding="utf-8") as f:
    d = json.load(f)
d["webBundle"] = {
    "version": "${WEB_VER}",
    "minAppVersion": "${APP_VER}",
    "url": "${CDN_BASE}/${BUNDLE_NAME}",
    "sha256": "${BUNDLE_SHA256}",
}
with open(p, "w", encoding="utf-8") as f:
    json.dump(d, f, ensure_ascii=False, indent=2)
PY
  aliyun oss cp -e oss-cn-hangzhou.aliyuncs.com --force \
    --meta "Cache-Control:no-cache#Content-Type:application/json; charset=utf-8" \
    "$LATEST_TMP" "${OSS_BUCKET_PREFIX}/latest.json"
  echo "✓ 前端热更新 ${WEB_VER} 已秒级上线：${CDN_BASE}/${BUNDLE_NAME}"
fi
