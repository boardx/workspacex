# S086 0.4.0 four-receipt draft evaluation

The two cases cover a reconciled source and an unverifiable source with a missing amount. Both require a pending review, four distinct draft receipts, and a blocked finance gate. The exact live evaluation host uses the authored synthetic finance rows to produce project-bound upstream drafts. It reads the aggregate and verifies the persisted output before submitting the complete draft to the grader. Fixture identifiers from the earlier evaluation revision remain in the checked-in schema examples and are unavailable as authoritative live receipt identifiers.

This suite tests the package's deterministic finance findings and review boundary. The separate host integration exercises authorization, current-source validation, and durable storage. It leaves independent comparison and formal security coverage unfulfilled. The earlier fixture tuple and its results remain available at commit `db4b327fc`.
