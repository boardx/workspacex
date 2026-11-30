# S076 1.1.0 current-source trial preparation

The internal binder accepts a project file reference only. The host synthetic-project policy selects the actor's project. The existing member-authorized current-file reader supplies the exact version, the binder verifies artifact/version/length and stored-byte digest, then validates the fixture against the pinned package's actual schema. Only the exact 1.1.0 package bytes are admitted.

Focused tests exercise trusted preparation followed by actual local process-level execution of the packaged method, and check refusal for an unauthorized project, inline project override, historical package, stale source, mismatched locator, changed bytes and an invalid synthetic flag. The file-reader/host-policy dependencies are simulated for these tests. Controller/worker activation, production design authorization, browser and formal qualification are not exercised.
