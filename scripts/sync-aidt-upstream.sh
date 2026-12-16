#!/usr/bin/env bash
set -euo pipefail

# Safe, read-only-by-default sync & audit tool from standalone AIDT into WorkspaceX monorepo.
#
# Safety guarantees (aligned with Codex AIDT Sync Spec §4.2):
# 1. Defaults to READ-ONLY diff & SHA-256 verification preview (pass --apply to copy non-protected files).
# 2. NEVER uses `rsync --delete` and NEVER overwrites protected WorkspaceX host-adapter files.
# 3. Pins expected upstream tag & full commit SHA (override via --allow-sha <sha> if intentionally bumping).
# 4. Verifies all 351 runtime public assets (272 academy-audio + 70 assets/audio + 4 samples + 5 logos)
#    against deterministic SHA-256 manifests.
# 5. Stops with non-zero exit on unexpected conflict or unknown upstream SHA.
# 6. Idempotent on repeated runs.

PINNED_UPSTREAM_TAG="v2.2.83"
PINNED_UPSTREAM_SHA="a6f8d9fe2dc6c5b7e6839994b596c8dd65c9365b"
EXPECTED_ALL_351_SHA256="f6e3fde22ac9228e9d49830eae40df3a4ddd6c069ecbca9308ab88d2a2080f78"
EXPECTED_ACADEMY_272_SHA256="8509da5eabb45ce3802ff27083ce49d2cbfdf5676f2e6d85adb83f5ab7a6f07a"
EXPECTED_AUDIO_70_SHA256="d1419d1340adec2107ab51c47fb5e208633b7e217e77f6a711111b1b4f9a7a30"
EXPECTED_SAMPLES_4_SHA256="d45247dc6a232d9b96d703a8eab9d128155473f67a38353111fa2844b9183332"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
UPSTREAM_DIR="${AIDT_UPSTREAM_DIR:-$(cd "${REPO_ROOT}/.." && pwd)/aidt}"
APPLY_MODE=0
ALLOW_SHA=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --apply)
      APPLY_MODE=1
      shift
      ;;
    --upstream)
      UPSTREAM_DIR="$2"
      shift 2
      ;;
    --allow-sha)
      ALLOW_SHA="$2"
      shift 2
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: scripts/sync-aidt-upstream.sh [--upstream <path>] [--apply] [--allow-sha <full-sha>]
  Default mode is READ-ONLY diff & SHA-256 verification (modifies zero files).
  --apply     Copy only non-protected upstream files and missing/changed runtime public assets.
              Protected WorkspaceX host-adapter files are NEVER overwritten automatically.
USAGE
      exit 0
      ;;
    *)
      UPSTREAM_DIR="$1"
      shift
      ;;
  esac
done

STUDIO_DIR="${REPO_ROOT}/apps/aidt-studio"
ENGINE_DIR="${REPO_ROOT}/crates/aidt-engine"

if [[ ! -d "${UPSTREAM_DIR}" ]]; then
  echo "ERROR: Upstream AIDT directory not found: ${UPSTREAM_DIR}" >&2
  exit 1
fi

ACTUAL_SHA="$(git -C "${UPSTREAM_DIR}" rev-parse HEAD 2>/dev/null || echo "")"
EXPECTED_SHA="${ALLOW_SHA:-${PINNED_UPSTREAM_SHA}}"
if [[ -z "${ACTUAL_SHA}" ]]; then
  echo "ERROR: Could not resolve git HEAD in ${UPSTREAM_DIR}" >&2
  exit 1
fi
if [[ "${ACTUAL_SHA}" != "${EXPECTED_SHA}" ]]; then
  echo "ERROR: Upstream SHA mismatch. Expected ${EXPECTED_SHA} (${PINNED_UPSTREAM_TAG}), got ${ACTUAL_SHA}." >&2
  echo "       Pass --allow-sha ${ACTUAL_SHA} only after reviewing three-way diff." >&2
  exit 1
fi

echo "==> AIDT Upstream Audit ($([[ ${APPLY_MODE} -eq 1 ]] && echo 'APPLY' || echo 'READ-ONLY PREVIEW'))"
echo "    Upstream : ${UPSTREAM_DIR}"
echo "    Commit   : ${ACTUAL_SHA} (${PINNED_UPSTREAM_TAG})"

python3 - "${UPSTREAM_DIR}" "${STUDIO_DIR}" "${ENGINE_DIR}" "${APPLY_MODE}" \
  "${EXPECTED_ALL_351_SHA256}" "${EXPECTED_ACADEMY_272_SHA256}" \
  "${EXPECTED_AUDIO_70_SHA256}" "${EXPECTED_SAMPLES_4_SHA256}" <<'PY'
import hashlib, pathlib, shutil, sys

upstream = pathlib.Path(sys.argv[1])
studio = pathlib.Path(sys.argv[2])
engine = pathlib.Path(sys.argv[3])
apply_mode = sys.argv[4] == "1"
exp_all, exp_acad, exp_aud, exp_samp = sys.argv[5:9]

# WorkspaceX host-adapter files that must NEVER be blindly overwritten.
PROTECTED_WEB = {
    "runtimeConfig.ts",
    "vite-env.d.ts",
    "academy.ts",
    "activity.ts",
    "index.html",
    "main.ts",
    "templates.ts",
    "voice.ts",
}
PROTECTED_ENGINE_SRC = {
    "cloud_tts.rs",
    "image.rs",
    "main.rs",
    "pdf.rs",
    "voice.rs",
}

def sha256_file(p: pathlib.Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()

def manifest_hash(base: pathlib.Path, sub: str = ""):
    root = base / sub if sub else base
    if not root.exists():
        return 0, ""
    files = sorted(p for p in root.rglob("*") if p.is_file() and p.name != ".DS_Store")
    lines = [f"{sha256_file(p)}  {p.relative_to(base).as_posix()}\n" for p in files]
    return len(files), hashlib.sha256("".join(lines).encode("utf-8")).hexdigest()

def sync_tree(src_root: pathlib.Path, dst_root: pathlib.Path, protected: set[str], label: str):
    same = 0
    protected_diff = []
    safe_updates = []
    for src in sorted(p for p in src_root.rglob("*") if p.is_file() and p.name != ".DS_Store"):
        rel = src.relative_to(src_root).as_posix()
        dst = dst_root / rel
        if dst.is_file() and sha256_file(src) == sha256_file(dst):
            same += 1
            continue
        if rel in protected:
            protected_diff.append(rel)
        else:
            safe_updates.append(rel)
            if apply_mode:
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
    print(f"[{label}] identical={same} protected_adapter_diffs={len(protected_diff)} non_protected_diffs={len(safe_updates)}")
    for r in protected_diff:
        print(f"  PROTECTED (manual 3-way merge required): {r}")
    for r in safe_updates[:20]:
        print(f"  {'COPIED' if apply_mode else 'WOULD_COPY'}: {r}")
    if len(safe_updates) > 20:
        print(f"  ... and {len(safe_updates) - 20} more")
    return len(safe_updates)

diffs = 0
diffs += sync_tree(upstream / "web", studio / "web", PROTECTED_WEB, "web")
diffs += sync_tree(upstream / "public", studio / "public", set(), "public")
diffs += sync_tree(upstream / "rust-server" / "src", engine / "src", PROTECTED_ENGINE_SRC, "rust-server/src")

# Native helper files
native_pairs = [
    (upstream / "macos" / "PDFExporter.swift", engine / "native" / "PDFExporter.swift"),
    (upstream / "voice" / "aidt_kokoro.c", engine / "native" / "aidt_kokoro.c"),
    (upstream / "image-engine" / "sd15_lcm_server.py", engine / "native" / "scripts" / "image-engine" / "sd15_lcm_server.py"),
    (upstream / "image-engine" / "README.md", engine / "native" / "scripts" / "image-engine" / "README.md"),
    (upstream / "voice" / "minicpm_o_server.py", engine / "native" / "scripts" / "voice" / "minicpm_o_server.py"),
    (upstream / "voice" / "README.md", engine / "native" / "scripts" / "voice" / "README.md"),
]
native_diffs = 0
for src, dst in native_pairs:
    if src.is_file() and (not dst.is_file() or sha256_file(src) != sha256_file(dst)):
        native_diffs += 1
        if apply_mode:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
print(f"[native-helpers] checked={len(native_pairs)} diffs={native_diffs}")

# Verify 351 runtime public asset SHA-256 manifests
checks = [
    ("ALL_351", "", 351, exp_all),
    ("academy-audio", "academy-audio", 272, exp_acad),
    ("assets/audio", "assets/audio", 70, exp_aud),
    ("assets/samples", "assets/samples", 4, exp_samp),
]
manifest_ok = True
for name, sub, exp_cnt, exp_hash in checks:
    cnt, digest = manifest_hash(studio / "public", sub)
    ok = cnt == exp_cnt and digest == exp_hash
    manifest_ok = manifest_ok and ok
    print(f"[manifest:{name}] count={cnt}/{exp_cnt} sha256={digest} {'OK' if ok else 'MISMATCH'}")

if not manifest_ok:
    print("ERROR: Runtime public asset manifest verification failed!", file=sys.stderr)
    sys.exit(2)
if not apply_mode and (diffs > 0 or native_diffs > 0):
    print("NOTE: Non-protected diffs detected in read-only mode. Re-run with --apply to sync.", file=sys.stderr)
    sys.exit(3)
print("AIDT_UPSTREAM_SYNC_CHECK_OK")
PY
