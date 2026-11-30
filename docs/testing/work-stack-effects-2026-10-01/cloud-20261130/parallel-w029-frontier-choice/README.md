# W029 G2 frontier choice

The ordinary approval drawer offers the opportunities on the server's frozen S065 frontier. The approval command verifies the existing approver, the current gate and state version, and membership in the frozen list before appending the decision event. The worker checks the reviewed map again before recording the selected target or passing it onward.

The focused Vitest run used the W029 frozen-material, stage-selection, trigger-v2 and approval-command suites. The command tests exercise production decision logic with synthetic event-store and receipt dependencies. The graph tests exercise the reviewer receipt, retired and off-frontier exclusions, downstream use and map version invalidation. Separate targeted TypeScript checks use the API and web tsconfigs. Exit codes and raw runner output accompany this note.

This slice covers selection from an available frontier. The no-evidence seed exception, browser UI, real approval and complete W029 end-to-end run remain outside this evidence.
