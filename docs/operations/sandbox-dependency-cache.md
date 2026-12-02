# Sandbox dependency cache on immutable ACR repositories

Issue: #7216. Incident: image-release run `46802156878`, sandbox job
`143191556961`. Python analysis installation/download took 375 seconds and
FFmpeg installation took 502 seconds. The registry imported the old cache,
but rejected its update with `The requested tag already exists and cannot be
overwritten` for `buildkit-cache-linux-amd64`.

## Design and implementation plan

Keep job-isolated BuildKit containers and the registry's immutable-tag policy.
Use `skill-sandbox:deps-linux-amd64-v1-<sha256>` for dependency caches. The key
includes Dockerfile bytes, dependency manifests/assets, dependency setup scripts,
exact base pins, dependency build arguments, platform and BuildKit image pin.
Application revision, release tag and application-only source/scripts are excluded.
The source Dockerfile still determines actual BuildKit layer validity.

The producer imports the keyed cache plus the legacy cache. On a keyed cache miss,
export all intermediate layers with `mode=max`; on a hit, omit cache export so
the immutable tag is never deliberately overwritten. Concurrent first writers
can race: one complete cache manifest wins, and duplicate cache-export errors
remain nonfatal. Authentication/network failures during the existence probe
must not be misclassified as a miss. Release image identity verification remains
mandatory and unchanged.

A mutable cache repository would require changing ACR policy. Long-lived local
builders retain downloads but consume build-host disk and need concurrency and
retention management. The selected approach reuses installed dependency layers
across fresh builders and all five runners without either change. Cache mounts
such as `/root/.cache/pip` remain builder-local; registry cache does not transport
them. Dependency input changes may legitimately require a cold build.

- [x] Reproduce old fixed-tag overwrite and warm-build failures in regression tests.
- [x] Implement dependency-keyed cache import/export in `scripts/registry-images.py`.
- [x] Test application-only key stability, dependency/pin invalidation, warm no-write
  behavior and authentication/DNS failures; guard new Dockerfile COPY inputs.
- [ ] Run two build-only sandbox workflows on the same exact source/pins; require
  the second to hit Python and FFmpeg installation layers. No deployment is needed.
- [ ] Submit PR to develop and follow required checks.

## Verification

```bash
python3 -m unittest discover -s tests -p 'test_registry*.py'
```

Cloud verification uses manual `image-release.yml`, `environment=devapp`,
`service=sandbox`, `build_only=true`. Record source SHA, both workflow URLs,
cache reference, seed/hit records, layer `CACHED` output and actual durations.
Workflow success alone is insufficient evidence of cache reuse.

Do not delete or unlock release tags to repair caches. A cache key is not a
release identity. Old dependency keys are registry storage, not build-host disk;
retention is separate from this fix and must retain active dependency keys.
