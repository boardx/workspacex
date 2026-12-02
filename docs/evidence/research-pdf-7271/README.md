# Research PDF export: planning failure after artifact publication (#7271)

## Live diagnosis (2026-12-02, Devapp)

A report-file retry created job `3429833d-9703-4d41-89d5-5d991a3414fa`,
run `4caca1c2-029f-428d-842c-9d2f57433518`, and thread
`thr-931f6f5c-458c-4cd9-86bf-d469ed52f20d`. The authenticated browser trace
showed a published 4.1 MB PDF attachment, followed by repeated `write_todos`
validation failures: `todos: Input should be a valid list`. The model supplied
JSON text instead of an array, repeatedly attempted to finish the plan, and
exhausted the run's model-call limit. The report-file job consequently failed.
This reproduces the user's symptom on an accessible report; the originally
pictured report was inaccessible to the controlled browser account.

## Change and boundaries

Normalize only JSON-encoded arrays in `write_todos.args.todos` at the model
response boundary, before graph message persistence. Sync and async paths share
the same function. The original provider message is not mutated. Non-list JSON,
malformed JSON and strings longer than 65,536 characters remain unchanged.
Official TodoList tool identity and schema validation remain authoritative,
including invalid status rejection. Authority/HITL receive the same canonical
arguments as execution. No report-file success criteria, source binding, PDF
content validation, tool permissions or task budgets change.

## Verification

- Before implementation: actual production middleware + upstream planning tool,
  sync/async graph execution: **2 failed** with the observed list validation error.
- Regression command (from `apps/deep-agent-service`):
  `uv run --extra dev pytest tests/test_todo_argument_normalization.py tests/test_native_graph.py tests/test_native_tool_authority.py tests/test_native_artifact_publish.py tests/test_harness.py -q`.
- Result: **150 passed, 2 skipped** (optional native session fixtures); no new failing tests.
- New cases exercise canonical argument persistence, unchanged provider messages,
  metadata/call IDs, no-op/oversized/invalid input and upstream invalid-status rejection.
- Native sync/async graphs use the actual artifact publication tool against a local
  HTTP callback, then a JSON-encoded plan and final response. Assertions require
  one publication, two successful tool outcomes, canonical authority arguments,
  completed todo state and normal graph termination. This controlled graph does
  not generate real PDF bytes or claim live deployment success.
- `./init.sh` passed on the freshly fetched integration baseline.

## Deployment boundary

The failing live run predates this change. A passing controlled regression does
not prove the deployed runtime is fixed; after deployment, retry report export
and verify the resulting PDF is downloadable and readable.
