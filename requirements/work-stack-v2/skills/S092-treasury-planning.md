# S092 Treasury Planning

Status: candidate contract draft, pending domain review.

W036 references S092. This candidate reports monthly synthetic reserve coverage in one currency. It determines cash-only headroom from unrestricted cash minus the reserve target. It separately determines hypothetical supplemental coverage by adding the declared available facility. Restricted cash is shown for review and excluded from both calculations. Unavailable facilities contribute zero and unknown facility access or amount leaves supplemental headroom unknown. Missing unrestricted cash or target leaves both headroom values unknown.

Amounts use exact minor units. Duplicate months fail. Evidence labels and component values are kept for review. The output does not authorize or perform financing or cash movements, and it requires human review.
