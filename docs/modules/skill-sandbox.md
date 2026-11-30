# 技能沙箱隔离与离线分析

## Session isolation opt-in

The existing compose file is unchanged. Sessions require the separate override and a Linux host that passes the bubblewrap probe. The default Docker seccomp profile refuses user namespaces with `cap_drop: ALL`; the service returns 503 there. There is no host or macOS execution fallback.

From `apps/skill-sandbox`:

```sh
docker compose -f docker-compose.sessions.yml -p wx-e003 build
docker compose -f docker-compose.sessions.yml -p wx-e003 run --rm \
  --volume "$PWD/tests/session-container.mjs:/session-test.mjs:ro" \
  --entrypoint node skill-sandbox-sessions /session-test.mjs
docker compose -f docker-compose.sessions.yml -p wx-e003 down --volumes
```

For a private gateway deployment, use the standalone sessions compose file (Compose 2.24.4+) and its separate `/run/sessions/skill-sandbox.sock` transport. This launches only `skill-sandbox-sessions`, with its own socket volume, and returns 404 for `/run`. The original service keeps its original seccomp policy, socket and `/run` behavior. Do not publish this service on a public network. Session creation is trusted gateway access; returned session bearer tokens must never be passed to the model or executed environment. Review supported host-kernel behavior before enabling this override in production.

`docker-seccomp.json` starts from Moby profiles commit `61eaf32614c7c71b60bd8927d3e6a4ffc8ff1f31`, Apache-2.0 (see MOBY-LICENSE). Original file SHA256: `536529b665dd0972c37bfb569f5d4ac8a53592e7b00752bc39ff063ca9864c74`. Source: https://raw.githubusercontent.com/moby/profiles/61eaf32614c7c71b60bd8927d3e6a4ffc8ff1f31/seccomp/default.json . The only changes append allow rules for unshare, mount, umount2, pivot_root and clone. This is a fixed upstream baseline, not a claim of identity with a particular Docker binary's embedded profile.

The outer exceptions permit trusted bubblewrap setup. Before user code starts, bubblewrap's official `--seccomp FD` installs the immutable native-architecture BPF produced at image build through libseccomp. It denies unshare/setns/mount/umount2/pivot_root/chroot and every clone namespace flag. clone3 returns ENOSYS to preserve the normal libc clone fallback. Missing BPF or failed application causes the trusted probe to fail closed. No `/proc` is mounted. The second layer provides the nested-namespace prohibition, replacing bubblewrap's proc-dependent `--disable-userns` mechanism.

Only the session workspace is writable and its skills tree read-only. Runtime paths are read-only. No other session, control socket, service metadata, inherited environment or Docker socket is mounted. Container network-none, no-new-privileges, cap-drop ALL, non-root user, read-only rootfs and memory/CPU/PID limits remain mandatory. Shared service cgroup/tmpfs limits bound aggregate resources; they do not guarantee fairness between sessions. Session metadata and files are ephemeral: service restart invalidates tokens and tmpfs artifacts; durable artifacts must be downloaded to WorkspaceX storage before teardown.

The generated BPF is architecture-specific and built inside its target image. Rebuild for another architecture; do not copy compiled BPF between architectures. The generator currently uses native clone flags argument 0, as used on tested arm64 and x86_64; other syscall ABIs require review before support.

## Offline analysis dependency profile

Python 3.11 profile for WX-S007/WX-S020. `requirements.in` is the direct-dependency
input; `requirements.lock` is the generated complete transitive version/hash lock.
Builds install only binary wheels with `--require-hashes`; source builds are refused.
The install tree, including wheel license metadata, is copied into Debian Python's
`/usr/local/lib/python3.11/dist-packages`, visible through the existing read-only /usr
namespace. No pip/runtime installation or new mount is added.

```sh
uv pip compile apps/skill-sandbox/analysis/requirements.in --python-version 3.11 --generate-hashes --universal --output-file apps/skill-sandbox/analysis/requirements.lock
```

Direct dependencies: numpy/pandas for computation; matplotlib/seaborn for offline static
charts; openpyxl for the XLSX input adapter; defusedxml for openpyxl's documented XML
entity protection. CSV/JSON use pandas directly. This is a deliberately bounded compatible
profile, not a claim that these are the newest available releases. Full resolved versions
and wheel hashes are in the lock. Upgrade the lock only together with real sandbox fixtures.

No SciPy, PyArrow, Jupyter, database drivers, Plotly or browser dependencies are included.
Native execute clears inherited environment, so code sets BLAS threads to one and an
Agg backend with temporary writable font cache before imports (shared skill runtime ref).
The existing 1GiB/128PID/container/seccomp boundaries are unchanged.

Build-time AMD64 wheel download checks lock availability on that architecture; it does
not execute AMD64 binaries. Actual runtime architecture and evidence are recorded per run.

Chart PDFs use a separate static TrueType font derived from Noto CJK
revision `f8d157532fbfaeda587e826d4cd5b21a49186f7c` (SIL OFL1.1, `font-LICENSE`).
The generated font is committed as a build-context asset so production builds do not
depend on GitHub availability. Docker verifies its SHA256
`910a3152dfc32dfa63db8d1dc8bac55c526bb9ae4729274dd76d41524894c9fd` before use.
`AnalysisSans.NOTICE` records the pinned source, original checksum, generation details,
and redistribution terms; `font-LICENSE` contains the complete SIL OFL 1.1 text.
The modified font is renamed WorkspaceX Analysis Sans, preserving original copyright
metadata. Office's CFF font is unchanged. Latin, CJK punctuation/fullwidth and U+4E00–9FFF
are retained; coverage of arbitrary scripts/emoji or CJK extensions is not claimed.
Matplotlib uses pdf.fonttype=42 with actual glyf TrueType outlines. The final fixture
requires readable Chinese PDF text without font mismatch warnings plus real page rendering.
