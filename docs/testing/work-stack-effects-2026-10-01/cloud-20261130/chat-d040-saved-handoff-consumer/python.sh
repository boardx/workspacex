#!/usr/bin/env bash
set -euo pipefail
cd apps/deep-agent-service
if [[ -n "${WORKSPACEX_UV_WHEEL_ARCHIVE:-}" ]]; then
  export PYTHONPATH="$PWD/src:$(find "$WORKSPACEX_UV_WHEEL_ARCHIVE" -mindepth 1 -maxdepth 1 -type d -printf '%p:' | sort)"
  export PYTEST_DISABLE_PLUGIN_AUTOLOAD=1
  exec python3.13 -m pytest -p pytest_timeout tests/test_native_kpi_plan_consumer.py tests/test_native_method_http_dispatch.py tests/test_native_skill_method_execution.py tests/test_native_skill_method_admission.py tests/test_native_skill_method_index.py tests/test_native_graph.py tests/test_native_factory.py tests/test_native_tool_admission.py -q
fi
exec uv run --offline --locked --extra dev pytest tests/test_native_kpi_plan_consumer.py tests/test_native_method_http_dispatch.py tests/test_native_skill_method_execution.py tests/test_native_skill_method_admission.py tests/test_native_skill_method_index.py tests/test_native_graph.py tests/test_native_factory.py tests/test_native_tool_admission.py -q
