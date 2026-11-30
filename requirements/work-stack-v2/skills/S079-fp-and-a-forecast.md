# S079 FP&A Forecast

Status: candidate contract draft, pending domain review.

W034, W035 and W039 reference S079. This slice computes a synthetic monthly operating forecast in one currency. Each scenario-month has a single row of volume, unit price, variable cost per unit and fixed cost with evidence labels. Revenue equals volume times price. Variable cost equals volume times variable cost per unit. Operating result is revenue less both costs. Money and quantities use exact nonnegative integers; a loss remains signed. Duplicate scenario-months fail.

Unknown drivers remain explicit. A missing fixed cost leaves independently computable revenue and variable cost available but suppresses operating result. A scenario may include zero-volume observations. This artifact requires human review and makes no approval, accounting assertion, or spending action.

Version 0.2.0 takes only an exact project upload reference. Preparation checks authorization, the current version, source bytes and digest, and the driver contract. The draft retains the source project, artifact, version and digest. The shared trial path must revalidate the source before saving when this candidate is integrated.
