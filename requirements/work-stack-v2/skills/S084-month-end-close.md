# S084 Month-end Close

Status: candidate contract draft, pending domain review.

W033 consumes S084. This synthetic slice produces an evidence checklist for bank reconciliation, subledger tie-out, cutoff review, and journal review for one closing period. It reports each current and stale evidence ID, its disposition, and a review action. Zero is a known exception count. Supplying only a stale observation, an unknown count, contradictory current counts, or a positive count keeps the checklist open. Evidence IDs must be unique.

The checklist distinguishes evidence readiness from approval. Even when all checks have current observations with zero reported exceptions, a human must review the evidence and decide. Source authorization, ledger assertions, actual closing, approval, and posting are outside this candidate.

Version 0.2.0 accepts an actor-owned saved S158 finance reconciliation receipt and revalidates its exact package, file hash, project and current underlying source bytes. It takes the period from that receipt and shows PBC-to-ledger evidence separately. PBC-to-ledger matching covers none of the four close-control observations on its own, so the checklist remains open even when reconciliation passes. The generic S083 receipt has no closing period.
