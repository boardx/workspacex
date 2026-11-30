#!/usr/bin/env bash
set -euo pipefail
pnpm --filter @repo/api exec tsx --test tests/work-skill/s084-reconciliation-binding.component.ts
