# S151 Inventory Planning

Status: candidate contract draft, pending domain review. The [original S151 contract](../../work-stack-v1/skills/S151-inventory-planning.md) remains the source.

## Candidate 0.1.0

The candidate prepares a synthetic stock coverage projection by SKU and location for at most 31 relative days. It starts with on-hand less reserved units, then applies confirmed receipts before same-day known demand. Proposed receipts do not restore coverage. A known shortfall and an unknown opening balance or demand are distinct. No later closing balance is assumed once a necessary input is unknown.

It retains stock and planning evidence references for human review. It does not access any inventory service, make purchase decisions, place orders or change inventory.
