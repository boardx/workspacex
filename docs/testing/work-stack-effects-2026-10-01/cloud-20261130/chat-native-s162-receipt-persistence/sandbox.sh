#!/usr/bin/env bash
set -euo pipefail
cd apps/skill-sandbox
case "${1:-unit}" in
  unit) exec node_modules/.bin/vitest run tests/session-d040-native-abi.test.ts tests/session-native-method.test.ts tests/session-http.test.ts tests/session-manager.test.ts tests/session-capacity.test.ts tests/session-command-outcome.test.ts tests/session-inputs.test.ts ;;
  types) exec node_modules/.bin/tsc --noEmit ;;
esac
