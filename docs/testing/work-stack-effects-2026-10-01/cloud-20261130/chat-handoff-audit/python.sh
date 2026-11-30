#!/usr/bin/env bash
set -euo pipefail
cd apps/deep-agent-service
if [[ -n "${WORKSPACEX_UV_WHEEL_ARCHIVE:-}" ]]; then
  export PYTHONPATH="$PWD/src:$(find "$WORKSPACEX_UV_WHEEL_ARCHIVE" -mindepth 1 -maxdepth 1 -type d -printf '%p:' | sort)"
  export PYTEST_DISABLE_PLUGIN_AUTOLOAD=1
  exec python3.13 -m pytest -p pytest_timeout tests/test_skill_result_handoff.py tests/test_native_skill_activity.py tests/test_aidt_feedback_turn.py -q
fi
exec uv run --offline --locked --extra dev pytest tests/test_skill_result_handoff.py tests/test_native_skill_activity.py tests/test_aidt_feedback_turn.py -q
