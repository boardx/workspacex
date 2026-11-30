# S158 independent ratio recomputation

The original S158 contract requires independent computation from observations at the original grain and exact agreement with the denominator definition. This candidate checks one bounded synthetic metric for converted eligible observations divided by eligible observations in a half-open UTC window. Integer parts per million use nearest rounding with ties rounded up. Unknown eligibility or unknown conversion on an eligible observation blocks the result. Conversion on an ineligible observation also blocks the result. A zero denominator is unknown and cannot validate a claim.

The snapshot identifier is a SHA-256 of UTF-8 JSON tuples in the declared row order, each tuple containing observation ID, UTC timestamp, eligibility and conversion. The script checks this digest, field shape and matching metric and window references. Fixture references do not establish authority or time-window completeness. The method does not publish a report or clear any downstream gate.

| Practice source | License and source digests | Design decision |
| --- | --- | --- |
| [Anthropic validation practice](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/data/skills/validate-data/SKILL.md) | [Apache-2.0](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/data/LICENSE). Source SHA-256 `1e424822043480375b80aef9416227b1c8083af749ca536568716265f79ca54b`, license SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`. | Independently recompute instead of trusting aggregate ratios. |
| [Pandera error model](https://github.com/unionai-oss/pandera/blob/6e23433b4f010fdadc2e11b6229a43afd792abed/pandera/errors.py) | [MIT](https://github.com/unionai-oss/pandera/blob/6e23433b4f010fdadc2e11b6229a43afd792abed/LICENSE.txt). Source SHA-256 `d81ae81546d1c9b00bc437f4108ebb4b07f060dfa58a839660bbd8522b595948`, license SHA-256 `142d0a4e2b2ade63e1d3f85d8289865f729397aafeec9afced01877826c54640`. | Expose separate reasons for separate evidence failures. |

The code is original. Upstream artifacts are reference only, with independent review pending.
