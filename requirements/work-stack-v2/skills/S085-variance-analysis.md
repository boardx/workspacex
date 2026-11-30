# S085 Variance Analysis

Status: candidate contract draft, pending domain review.

S085 owns variance decomposition. W033, W034, W035 and W039 consume it. This synthetic slice compares a budget or forecast against actuals within one period and currency, using one line per SKU. Duplicate SKUs fail the trial.

The retained source references identify the actual and baseline inputs. On a complete line, delta equals actual less baseline; the price effect is (actual price minus baseline price) times actual units, and the volume effect is (actual units minus baseline units) times baseline price. The interaction is allocated to price under this convention; the two effects sum to the delta. Unknown prices or units are reported explicitly and prevent a full bridge. Zero stays a known observation.

This slice excludes portfolio aggregation, mix effects, currency conversion, authoritative source access, independent qualification, and business recommendations. All outputs require review.

The source-bound 0.2.0 candidate accepts only exact actual and baseline references from one project. The worker rechecks membership, the current version and content digest on both sides before execution and before saving. Documents must agree on period, currency and SKU set. Each document may explicitly mark unknown observations, and neither may supply authoritative approval or a recommendation. The draft preserves both artifact IDs, version IDs and digests.
