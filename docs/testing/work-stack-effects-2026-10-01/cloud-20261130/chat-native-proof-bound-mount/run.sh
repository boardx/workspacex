#!/usr/bin/env bash
set -euo pipefail
mode=${1:?unit or types}
cd apps/api
testconf=$(mktemp -p . .chat-pinned-mount.XXXXXXXX.mts)
typeconf=$(mktemp -p . .chat-pinned-mount.XXXXXXXX.json)
trap 'rm -f -- "$testconf" "$typeconf"' EXIT
if [[ $mode == unit ]]; then
  cat > "$testconf" <<'CONFIG'
export default { test: { include: ["tests/agent-runtime/chat-pinned-script-inputs.test.ts", "tests/agent-runtime/pinned-sandbox-artifact-metadata.test.ts", "tests/agent-runtime/deep-agent-model-provider.test.ts", "tests/agent-runtime/deep-agent-resume-forwards-skills.test.ts", "tests/agent-runtime/deep-agent-produces-files.test.ts", "tests/agent-runtime/native-artifact-continuation-input.test.ts"] } };
CONFIG
  node_modules/.bin/vitest run --config "$testconf"
else
  cat > "$typeconf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/infrastructure/files/pg-agent-artifact-delivery-source.ts","src/infrastructure/agent-run/pg-native-run-inputs.ts","tests/agent-runtime/native-artifact-continuation-input.test.ts","src/application/agent-run/run-skill-script.ts","src/infrastructure/agent-run/deep-agent-model-provider.ts","tests/agent-runtime/chat-pinned-script-inputs.test.ts", "tests/agent-runtime/pinned-sandbox-artifact-metadata.test.ts","tests/agent-runtime/deep-agent-model-provider.test.ts"]}
CONFIG
  node_modules/.bin/tsc --project "$typeconf"
fi
