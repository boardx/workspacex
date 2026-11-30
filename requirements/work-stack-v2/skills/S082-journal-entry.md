# S082 Journal Entry

Status: candidate contract draft, pending domain review.

W033 references S082. This synthetic slice checks a bounded batch of debit and credit lines in one period and currency. It retains every line's evidence reference and calculates exact known subtotals in minor units. Duplicate line IDs fail the trial. Unknown accounts keep a draft incomplete even when the arithmetic balances. Unknown amounts suppress the final difference. A known zero is distinct from missing, and an all-zero draft is flagged separately.

A balanced draft is ready for human review of this candidate's arithmetic. The candidate does not verify an authoritative chart of accounts, approve a journal, clear an S084 month-end control, or write to a ledger.

Version 0.2.0 takes a project and exact upload reference. The preparation component calls the current authorized project-source reader, checks the returned bytes against the source digest and validates the whole synthetic document. Its draft carries the source artifact, version and digest. Product admission and final source revalidation before saving belong to the shared trial path.
