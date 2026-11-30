# S160 single-view query preparation

The original reviewed contract is the WorkspaceX S160 SQL Query document at commit `ddddbec4292648eb90b1cd23d514e73290a29b05`. Only a structured synthetic fixture is supported here. The local method limits the plan to one declared view, up to three group columns, a count, sum or ratio, bounded equality predicates and a UTC half-open window. It rejects restricted, absent or incompatible fields and groups outside the declared row budget. A typed overflow sentinel in the plan is not an execution receipt. Null denominators and null sums must remain unknown to any future result consumer.

The SQL template and parameter values are separate. The existing standard SQL tool only accepts an SQL string and has no binding support for these parameters. This draft is not suitable for direct execution by that tool. Native integration requires preserving parameters and using its ordinary source authorization, approval, read-only and truncation paths; the draft never establishes those controls.

| Practice source | License and source digests | Design decision |
| --- | --- | --- |
| [Anthropic query planning](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/data/skills/write-query/SKILL.md) | [Apache-2.0](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/data/LICENSE). Method SHA-256 `4c7ef791db1f23504c457cc52de0d8855d26f176d5acf037260deb1b98e5e34e`, license SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`. | Bound scope and grain before query preparation. |
| [PostgreSQL query practice](https://github.com/github/awesome-copilot/blob/6c4d33b9cfca967a28bb2962ef4d55e4a384c88c/skills/postgresql-optimization/SKILL.md) | [MIT](https://github.com/github/awesome-copilot/blob/6c4d33b9cfca967a28bb2962ef4d55e4a384c88c/LICENSE). Method SHA-256 `9b511a7d706302761a7700cd6b87df9793650fa7f7f3299fe33243fc339e3c9f`, license SHA-256 `e32449d23085399adc1222f7a17408b730550258e51627c153cb108ca9955823`. | Keep SQL confined to PostgreSQL semantics. |

The candidate code is original. The pinned materials were inspected as reference only, and independent approval remains pending.
