# S076 restricted source trial execution

The existing trial controller and worker now recognize the explicit S076 1.1.0 project handoff scope mode. It uses the authenticated synthetic project policy and current authorized artifact bytes. The worker runs the pinned candidate script directly, rechecks the exact source after execution, verifies the returned draft against the input, and saves through the existing trial-only object store. The request retains the exact source reference, and the trial ID scopes the saved object.

Focused tests exercise the production worker with test store and permission dependencies, plus real local process-level execution. They test normal blocked-scope draft saving, stale-source withholding, wrong-output withholding, and the existing inline trial path. No database, real design data, browser, call to a real model, or formal qualification is exercised.
