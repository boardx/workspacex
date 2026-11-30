# W030 controlled intake target-review provenance

The existing authorized native PRD reader supplies the approved source snapshot and verifies the current file version and immutable bytes. W030 computes a fingerprint over that snapshot's map and G2 receipt source records. A partly present pair is rejected. A historical approval with neither record keeps its previous input shape. Planning checks the actual approved PRD and the gate against the saved intake, then carries the new fingerprint into the plan's source. Review and fresh publication recheck it.

The focused test runs the real controlled graph and native PRD reader in-process with temporary file storage, synthetic approval events and an in-memory artifact repository. It covers changed intake PRD, mismatched or partial target provenance, held publication, and unchanged approval publishing only an internal plan. The first run has a deliberately retained test-fixture error from an incomplete synthetic PRD frame, corrected before the final rerun.

This work does not execute formal Skills, approve a real workflow, create tasks, or exercise production and browser integration.
