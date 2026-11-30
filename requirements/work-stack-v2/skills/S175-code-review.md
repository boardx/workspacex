# S175 Code Review

Status: candidate contract draft, pending domain review.

This bounded synthetic slice prepares a functional review evidence matrix for a stated change revision. It relates required checks for behavior, error handling and compatibility to separately declared receipts. It distinguishes passing, failed, not run, missing and stale observations. A passing receipt from a different revision cannot satisfy the review. Duplicate check identities, duplicate receipt coordinates and receipts for undeclared checks are rejected.

The draft preserves supplied evidence references for later verification. It does not run tests, inspect production or approve the change. Human review remains required even when all synthetic checks pass.

Version 0.2.0 uses an exact current authorized synthetic revision upload and separate current check uploads. The preparer verifies actual file bytes, checks that all receipts belong to the documented change, and derives each receipt hash from its stored coordinate. A genuine receipt for an older change revision is retained as stale. These files are declarations for human review. The candidate does not run their checks or access GitHub. Shared trial registration and final current-source revalidation remain separate.
