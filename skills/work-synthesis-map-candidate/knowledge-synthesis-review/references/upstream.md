# S169 synthetic proposition mapping

The reviewed S169 contract distinguishes exact duplicate propositions, conflicting statements, known decision revisions, and missing evidence. This bounded candidate processes pre-structured synthetic propositions only. Each item provides a topic, question, factual slot and context, plus a literal quote and its UTF-16 offset. Within the same declared topic and context, identical statements and revision references merge without losing any item. Different values in one slot remain separate; chronology applies only to one identified decision with unambiguous effective dates. The mapping never changes external knowledge.

Source metadata and root lineage are synthetic declarations. Exact quote matching is local to the supplied source text and does not establish permission, authority or independent source authenticity. The candidate emits no confidence, endorsement, conclusion, clinical analysis, or investment decision. It does not accept or transform an S171 report, or implement the W028 and W060 workflow wrappers.

| Practice source | License and source digests | Design decision |
| --- | --- | --- |
| [Anthropic knowledge synthesis](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/enterprise-search/skills/knowledge-synthesis/SKILL.md) | [Apache-2.0](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/enterprise-search/LICENSE). Source SHA-256 `8dc66c66ef0004010bbf2d569251163e90a6675b982e0cb99ef26b4dd1c5a0f6`, license SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`. | Keep conflict and revision distinct from duplicate compression. |
| [GitHub evidence map](https://github.com/github/awesome-copilot/blob/6c4d33b9cfca967a28bb2962ef4d55e4a384c88c/skills/build-evidence-map/SKILL.md) | [MIT](https://github.com/github/awesome-copilot/blob/6c4d33b9cfca967a28bb2962ef4d55e4a384c88c/LICENSE). Source SHA-256 `fb104196d94a0530eb5b86c56edfdaac0954a842f7cc71dfd4dcf87b20675fc9`, license SHA-256 `e32449d23085399adc1222f7a17408b730258e51627c153cb108ca9955823`. | Expose typed relationships and explicit gaps. |

WorkspaceX implements its own small method without copied text or code. Independent review remains pending.
