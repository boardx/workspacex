# W038 candidate version coverage

| Exact Skill | Install pack | Covered business behavior | Open boundary |
| --- | --- | --- | --- |
| S083 0.2.0 | work-audit-checks 0.2.0 | Authorized current ledger and statement, stable evidence keys, mismatch amount in minor units | Scoped reconciliation only |
| S090 0.2.0 | work-audit-checks 0.2.0 | Authorized current model snapshot, linear sum mismatch, formula and input anchors | Other model rules and reviewer judgment |
| S014 2.0.0 | work-document-review 0.2.0 | Authorized current document and standard, required exact text, cited matching and absent anchors | Scope and standards remain subject to human review |
| S158 3.0.0 | work-data-validation 0.3.0 | Authorized PBC and ledger snapshots, exact full outer key reconciliation and decimal bridge, explicit duplicate and missing-amount uncertainty | Finance gate blocks until double-entry, account mapping, closed-period integrity and exchange-rate coverage are established |
| S086 0.2.0 | work-audit-evidence 0.1.0 | Two exact owned saved receipts, pending review | S014 and S158 absent |
| S086 0.3.0 | work-audit-evidence 0.2.0 | Adds the current S014 receipt and independently checked document and standard | S158 absent |
| S086 0.4.0 | work-audit-evidence 0.3.0 | Four exact receipts, separate findings, pending review and explicit finance block | Qualified pinned dependencies, published Workflow and authorized Chat/Board entry remain outstanding |

The original three-profile integration records are in [R107](../round107-w038/runtime-receipt.json). The exact package functional replay against the original four receipts is in [R123](../round123-w038-functional/developer-receipt.json).

The separate revocation test submits the v3 aggregate with a visible project, removes the isolated ordinary member's project membership before the worker starts, and checks the queued run produces no sandbox call or stored artifact. It then restores membership to recheck the existing PBC rollover during execution behavior.

The output-integrity code checks the per-version schema, the authorized data selected at preparation, and the exact output file before the worker stores any object. Its unit test describes a shape-valid changed source finding and invalid draft structure. The phase 2 worker-integrated output-integrity regression remains to be run.

Formal registration and promotion, official D008/D032/D048 binding, durable published W038 execution, and external audit or accounting decisions are outside the evidence in this matrix.
