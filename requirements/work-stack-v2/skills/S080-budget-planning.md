# S080 Budget Planning

Status: candidate contract draft, pending domain review.

W034 and W036 reference S080. This slice checks a synthetic budget proposal in one month and currency at both plan and cost-center levels. Input caps and allocations carry evidence labels. The artifact retains individual allocations, exact minor-unit subtotals, and unknown values. Center and allocation IDs must be unique, and each allocation must name a declared center.

Missing amounts suppress final totals. With nonnegative allocations, a known subtotal above a known cap proves a minimum overage even when the final total is unknown. A missing cap or unresolved allocation otherwise leaves the cap comparison unverifiable. A declared center with no allocations has zero in this bounded proposal. The artifact requires human review and does not approve a budget or authorize spending.

Version 0.2.0 binds one current cap artifact and one current allocation artifact in the same authorized project. It checks the actual bytes and exact versions, rejects duplicate artifacts, and requires matching month and currency. Both exact source references remain in the draft. Integrating this candidate into the product trial also requires revalidation before persisting.
