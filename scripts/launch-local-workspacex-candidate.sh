#!/usr/bin/env bash
# WorkspaceX v0.3.22 + AIDT v2.2.83 Turn-Key Local Candidate Launcher (RC-20)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
MODE="isolated"
LAUNCH_GUI=0
DRY_RUN=0
DEFAULT_DEPLOY_DIR="/tmp/wsx-local-deploy/RC-20"
if [[ ! -d "$DEFAULT_DEPLOY_DIR" && -d "/tmp/wsx-local-deploy/RC-19" ]]; then
  DEFAULT_DEPLOY_DIR="/tmp/wsx-local-deploy/RC-19"
fi
DEPLOY_DIR="${WSX_DEPLOY_DIR:-$DEFAULT_DEPLOY_DIR}"
DATA_DIR=""
CORE_PORT="${WSX_CORE_PORT:-43110}"
AIDT_PORT="${WSX_AIDT_PORT:-43111}"
OLLAMA_PORT="${AIDT_OLLAMA_PORT:-11434}"
REAL_HOME="${HOME:?HOME must be set}"

usage() {
  cat <<'EOF'
Usage: bash scripts/launch-local-workspacex-candidate.sh [options]
  --mode <isolated|local-full>  Execution profile (default: isolated)
  --gui                         Launch isolated desktop GUI (isolated) or open browser (local-full)
  --dry-run | --print-plan      Print resolved binaries, SHA-256s, ports & env plan without starting daemons
  --deploy-dir <path>           Staged RC bundle root (default: /tmp/wsx-local-deploy/RC-20, fallback: /tmp/wsx-local-deploy/RC-19)
  --data-dir <path>             Writable runtime data root (default: /tmp/wsx-user-acceptance/<mode>-data)
  --core-port <port>            workspacex-core gateway port (default: 43110)
  --aidt-port <port>            aidt-engine sidecar port (default: 43111)
  --ollama-port <port>          Host Ollama port for --mode local-full (default: 11434)
  -h, --help                    Show this help message
EOF
}
die_cli() { echo "[wsx-launch] ERROR: $1" >&2; exit 2; }
need_val() { [[ $# -ge 2 && -n "${2:-}" && "${2:-}" != --* ]] || die_cli "Missing value for $1"; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode) need_val "$@"; MODE="$2"; shift 2 ;;
    --mode=*) MODE="${1#*=}"; [[ -n "$MODE" ]] || die_cli "Empty --mode"; shift ;;
    --gui) LAUNCH_GUI=1; shift ;;
    --dry-run|--print-plan) DRY_RUN=1; shift ;;
    --deploy-dir) need_val "$@"; DEPLOY_DIR="$2"; shift 2 ;;
    --deploy-dir=*) DEPLOY_DIR="${1#*=}"; [[ -n "$DEPLOY_DIR" ]] || die_cli "Empty --deploy-dir"; shift ;;
    --data-dir) need_val "$@"; DATA_DIR="$2"; shift 2 ;;
    --data-dir=*) DATA_DIR="${1#*=}"; [[ -n "$DATA_DIR" ]] || die_cli "Empty --data-dir"; shift ;;
    --core-port) need_val "$@"; CORE_PORT="$2"; shift 2 ;;
    --core-port=*) CORE_PORT="${1#*=}"; shift ;;
    --aidt-port) need_val "$@"; AIDT_PORT="$2"; shift 2 ;;
    --aidt-port=*) AIDT_PORT="${1#*=}"; shift ;;
    --ollama-port) need_val "$@"; OLLAMA_PORT="$2"; shift 2 ;;
    --ollama-port=*) OLLAMA_PORT="${1#*=}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die_cli "Unknown argument '$1'" ;;
  esac
done

[[ "$MODE" == "isolated" || "$MODE" == "local-full" ]] || die_cli "Unsupported --mode '$MODE' (use isolated|local-full)."
check_port() {
  [[ "$2" =~ ^[0-9]+$ ]] && (( $2 >= 1024 && $2 <= 65535 )) || die_cli "Invalid $1 '$2' (must be 1024..65535)."
  [[ "$1" == "ollama-port" || ( "$2" != "11434" && "$2" != "3200" && "$2" != "3100" ) ]] || die_cli "Port $2 collides with reserved host port."
}
check_port "core-port" "$CORE_PORT"
check_port "aidt-port" "$AIDT_PORT"
check_port "ollama-port" "$OLLAMA_PORT"
[[ "$CORE_PORT" != "$AIDT_PORT" ]] || die_cli "--core-port and --aidt-port must be distinct."

[[ -n "$DATA_DIR" ]] || DATA_DIR="/tmp/wsx-user-acceptance/${MODE}-data"
DESKTOP_BIN="$DEPLOY_DIR/bin/workspacex-desktop-tauri"
CORE_BIN="$DEPLOY_DIR/bin/workspacex-core"
AIDT_BIN="$DEPLOY_DIR/bin/aidt-engine"
AIDT_STUDIO_DIR="$DEPLOY_DIR/resources/aidt-studio"
for req in "$DESKTOP_BIN" "$CORE_BIN" "$AIDT_BIN" "$AIDT_STUDIO_DIR/index.html"; do
  [[ -e "$req" && ! -L "$req" ]] || { echo "[wsx-launch] ERROR: Missing or symlinked artifact: $req" >&2; exit 1; }
done

CANON_DATA_DIR="$(node -e '
const fs = require("fs"), path = require("path"), os = require("os");
const raw = path.resolve(process.argv[1]), mode = process.argv[2];
if (fs.existsSync(raw) && fs.lstatSync(raw).isSymbolicLink()) process.exit(2);
let cur = raw, tail = [];
while (true) {
  try { cur = path.join(fs.realpathSync(cur), ...tail.reverse()); break; }
  catch { const p = path.dirname(cur); if (p === cur) break; tail.push(path.basename(cur)); cur = p; }
}
if (mode === "isolated") {
  const denied = [os.homedir(), process.env.HOME, "/Applications"].filter(Boolean).flatMap((h) => {
    const r = [path.resolve(h)]; try { r.push(fs.realpathSync(h)); } catch {} return r;
  });
  for (const h of denied) for (const t of [raw, cur]) {
    const rel = path.relative(h, t); if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) process.exit(2);
  }
}
process.stdout.write(cur);
' "$DATA_DIR" "$MODE")" || die_cli "--data-dir '$DATA_DIR' violates symlink or \$HOME isolation boundary."

DESKTOP_SHA="$(shasum -a 256 "$DESKTOP_BIN" | awk '{print $1}')"
CORE_SHA="$(shasum -a 256 "$CORE_BIN" | awk '{print $1}')"
AIDT_SHA="$(shasum -a 256 "$AIDT_BIN" | awk '{print $1}')"
STUDIO_FILES="$(find "$AIDT_STUDIO_DIR" -type f | wc -l | tr -d ' ')"
HOST_MODELS_DIR="${WSX_HOST_MODELS_DIR:-$REAL_HOME/.workspacex/models}"
CORE_URL="http://127.0.0.1:${CORE_PORT}"
AIDT_URL="http://127.0.0.1:${AIDT_PORT}"
ENV_LOCAL_FILE="${WSX_ENV_LOCAL_PATH:-$REPO_ROOT/.env.local}"
CLOUD_BASE_URL="${WORKSPACEX_CLOUD_BASE_URL:-}"
CLOUD_API_KEY="${WORKSPACEX_CLOUD_API_KEY:-}"
if [[ "$MODE" == "local-full" && -f "$ENV_LOCAL_FILE" ]]; then
  [[ -n "$CLOUD_BASE_URL" ]] || CLOUD_BASE_URL="$(grep -E '^(WORKSPACEX_CLOUD_BASE_URL|KERNEL_MODEL_BASE_URL)=' "$ENV_LOCAL_FILE" | tail -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
  [[ -n "$CLOUD_API_KEY" ]] || CLOUD_API_KEY="$(grep -E '^(WORKSPACEX_CLOUD_API_KEY|KERNEL_MODEL_API_KEY)=' "$ENV_LOCAL_FILE" | tail -n1 | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
fi
CLOUD_STATE="unset"; [[ -n "$CLOUD_BASE_URL" && -n "$CLOUD_API_KEY" ]] && CLOUD_STATE="configured (secret redacted)"

echo "=== WorkspaceX v0.3.22 + AIDT v2.2.83 Candidate Launch Plan ==="
echo "  Mode              : $MODE (gui=$LAUNCH_GUI, dry_run=$DRY_RUN)"
echo "  Deploy Root       : $DEPLOY_DIR"
echo "  Desktop Binary    : $DESKTOP_BIN (sha256=$DESKTOP_SHA)"
echo "  Core Binary       : $CORE_BIN (sha256=$CORE_SHA)"
echo "  AIDT Binary       : $AIDT_BIN (sha256=$AIDT_SHA)"
echo "  AIDT Studio Assets: $AIDT_STUDIO_DIR ($STUDIO_FILES files)"
echo "  Canonical Data Dir: $CANON_DATA_DIR"
echo "  Gateway & Studio  : ${CORE_URL}/  |  ${CORE_URL}/_aidt/  (sidecar: ${AIDT_URL})"
if [[ "$MODE" == "isolated" ]]; then
  echo "  Isolation Policy  : STRICT (WORKSPACEX_ISOLATED_MODE=1, \$HOME untouched, port 11434 blocked, cloud keys stripped)"
else
  echo "  Local Full Stack  : read-only models=$HOST_MODELS_DIR | ollama=http://127.0.0.1:${OLLAMA_PORT} | cloud=$CLOUD_STATE"
fi
if (( DRY_RUN == 1 )); then
  echo "[wsx-launch] Dry-run verification PASSED (0 daemons started, 0 GUI windows opened)."
  exit 0
fi

mkdir -p "$CANON_DATA_DIR/core" "$CANON_DATA_DIR/workshops" "$CANON_DATA_DIR/output" "$CANON_DATA_DIR/models" "$CANON_DATA_DIR/logs"
PIDS=()
cleanup() { for pid in "${PIDS[@]:-}"; do kill "$pid" 2>/dev/null || true; done; wait 2>/dev/null || true; }
trap cleanup EXIT INT TERM
wait_ok() { local u="$1" n=75; while (( n-- > 0 )); do curl -fsS --noproxy '*' "$u" >/dev/null 2>&1 && return 0; sleep 0.2; done; echo "[wsx-launch] ERROR: Timeout waiting for $u" >&2; exit 1; }

if [[ "$MODE" == "isolated" ]]; then
  mkdir -p "$CANON_DATA_DIR/home" "$CANON_DATA_DIR/tmp"
  env -i PATH="$PATH" HOME="$CANON_DATA_DIR/home" TMPDIR="$CANON_DATA_DIR/tmp" NO_PROXY="127.0.0.1,localhost" \
    AIDT_ISOLATED_MODE=1 WORKSPACEX_ISOLATED_MODE=1 AIDT_PORT="$AIDT_PORT" AIDT_DATA_DIR="$CANON_DATA_DIR/workshops" \
    AIDT_OUTPUT_DIR="$CANON_DATA_DIR/output" AIDT_MODELS_DIR="$CANON_DATA_DIR/models" WORKSPACEX_MODELS_DIR="$CANON_DATA_DIR/models" \
    AIDT_CORE_GATEWAY_URL="$CORE_URL" AIDT_EMBEDDED_MODE=1 AIDT_DISABLE_WEB_HOTFIX=1 \
    "$AIDT_BIN" >"$CANON_DATA_DIR/logs/aidt-engine.log" 2>&1 & PIDS+=("$!")
  wait_ok "${AIDT_URL}/api/health"
  env -i PATH="$PATH" HOME="$CANON_DATA_DIR/home" TMPDIR="$CANON_DATA_DIR/tmp" NO_PROXY="127.0.0.1,localhost" \
    WORKSPACEX_ISOLATED_MODE=1 WORKSPACEX_CORE_HOST=127.0.0.1 WORKSPACEX_CORE_PORT="$CORE_PORT" \
    WORKSPACEX_DATA_DIR="$CANON_DATA_DIR/core" WORKSPACEX_KNOWLEDGE_DB="$CANON_DATA_DIR/core/knowledge.db" \
    WORKSPACEX_POLICY_PATH="$CANON_DATA_DIR/core/model-routing.json" WORKSPACEX_MODELS_DIR="$CANON_DATA_DIR/models" \
    WORKSPACEX_AIDT_UPSTREAM="$AIDT_URL" WSX_ISOLATED_ALLOWED_AIDT_UPSTREAM="$AIDT_URL" WORKSPACEX_AIDT_STATIC_DIR="$AIDT_STUDIO_DIR" \
    "$CORE_BIN" >"$CANON_DATA_DIR/logs/workspacex-core.log" 2>&1 & PIDS+=("$!")
  wait_ok "${CORE_URL}/_core/health"
  if (( LAUNCH_GUI == 1 )); then
    env -i PATH="$PATH" HOME="$REAL_HOME" USER="${USER:-}" LOGNAME="${LOGNAME:-}" DISPLAY="${DISPLAY:-}" \
      WORKSPACEX_ISOLATED_PROFILE_DIR="$CANON_DATA_DIR" WORKSPACEX_AIDT_UPSTREAM="$AIDT_URL" WSX_ISOLATED_ALLOWED_AIDT_UPSTREAM="$AIDT_URL" \
      "$DESKTOP_BIN" >"$CANON_DATA_DIR/logs/desktop-tauri.log" 2>&1 & PIDS+=("$!")
  fi
else
  NO_PROXY="127.0.0.1,localhost" AIDT_PORT="$AIDT_PORT" AIDT_DATA_DIR="$CANON_DATA_DIR/workshops" AIDT_OUTPUT_DIR="$CANON_DATA_DIR/output" \
    AIDT_MODELS_DIR="$HOST_MODELS_DIR" WORKSPACEX_MODELS_DIR="$HOST_MODELS_DIR" AIDT_OLLAMA_PORT="$OLLAMA_PORT" \
    AIDT_CORE_GATEWAY_URL="$CORE_URL" AIDT_EMBEDDED_MODE=1 AIDT_DISABLE_WEB_HOTFIX=1 \
    "$AIDT_BIN" >"$CANON_DATA_DIR/logs/aidt-engine.log" 2>&1 & PIDS+=("$!")
  wait_ok "${AIDT_URL}/api/health"
  NO_PROXY="127.0.0.1,localhost" WORKSPACEX_CORE_HOST=127.0.0.1 WORKSPACEX_CORE_PORT="$CORE_PORT" \
    WORKSPACEX_DATA_DIR="$CANON_DATA_DIR/core" WORKSPACEX_KNOWLEDGE_DB="$CANON_DATA_DIR/core/knowledge.db" \
    WORKSPACEX_POLICY_PATH="$CANON_DATA_DIR/core/model-routing.json" WORKSPACEX_MODELS_DIR="$HOST_MODELS_DIR" \
    WORKSPACEX_AIDT_UPSTREAM="$AIDT_URL" WORKSPACEX_AIDT_STATIC_DIR="$AIDT_STUDIO_DIR" WORKSPACEX_WEB_UPSTREAM="" WORKSPACEX_API_UPSTREAM="" \
    OLLAMA_HOST="http://127.0.0.1:${OLLAMA_PORT}" WORKSPACEX_CLOUD_BASE_URL="$CLOUD_BASE_URL" WORKSPACEX_CLOUD_API_KEY="$CLOUD_API_KEY" \
    "$CORE_BIN" >"$CANON_DATA_DIR/logs/workspacex-core.log" 2>&1 & PIDS+=("$!")
  wait_ok "${CORE_URL}/_core/health"
  if (( LAUNCH_GUI == 1 )) && command -v open >/dev/null 2>&1; then open "${CORE_URL}/_aidt/"; fi
fi
echo "[wsx-launch] READY -> Browser: ${CORE_URL}/ | AIDT Studio: ${CORE_URL}/_aidt/ (Ctrl+C to stop)"
wait
