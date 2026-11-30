# S081 Cash Flow Forecast

Status: candidate contract draft, pending domain review.

W034, W036 and W039 reference S081. This synthetic slice models a dated base and downside scenario from one opening balance in a single currency. It calculates daily signed movement totals and closing balances on the horizon boundaries and movement dates, using exact minor-unit arithmetic. A date with no supplied movements reports zero net within this bounded scenario. Input movements outside the horizon, duplicate movement IDs within a scenario, invalid calendar dates and noncanonical amounts are rejected.

An unknown movement makes the closing balance unknown on and after its date. A subsequent known daily net remains visible even when the running balance cannot be reconstructed. The first known negative closing date is an observation within the supplied scenario. The result requires human review. This candidate excludes authoritative source resolution, access to real accounts, approval, and cash movement. The existing D033 treasury preview retains its separate product and version contracts.
