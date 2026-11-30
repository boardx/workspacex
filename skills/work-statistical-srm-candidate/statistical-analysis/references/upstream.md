# S161 sample-ratio mismatch preflight references

| Practice source | License and source digests | Design decision |
| --- | --- | --- |
| [Anthropic statistical analysis](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/data/skills/statistical-analysis/SKILL.md) | [Apache-2.0](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/data/LICENSE). Skill SHA-256 `91a15cfc144efffcd622b09827362a73993a3ff30e3a78114801832477c9f8a0`, license SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`. | Separate test output from the professional conclusion. |
| [K-Dense statistical analysis](https://github.com/K-Dense-AI/claude-scientific-skills/blob/49c6e97775eaa18ba791bebe23162a70ae601c18/skills/statistical-analysis/SKILL.md) | [MIT](https://github.com/K-Dense-AI/claude-scientific-skills/blob/49c6e97775eaa18ba791bebe23162a70ae601c18/LICENSE.md). Skill SHA-256 `1b1d63fd667ef454a8e0cadf32457a511883d3308dcc79c47c48bc565d9a23f7`, license SHA-256 `09b02a3c9df3053c55531d503357a9c7cde275970e6c3ceaa1ddf5f0e90b40c1`. | Check design and applicability before fitting the test. |

WorkspaceX implements its own bounded sample-ratio mismatch check from the reviewed S161 contract. No upstream text or method implementation was copied. Independent review remains pending.
