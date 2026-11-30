# S150 synthetic inbox triage

The method uses bounded synthetic thread status, explicit UTC deadlines and a fixed review horizon. An unknown deadline is distinct from a declared absence. It cannot move, modify, read or send mailbox messages and does not consume message bodies or add a recipient.

| Practice reference | License and source digests | Design decision |
| --- | --- | --- |
| [Anthropic triage practice](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/customer-support/skills/ticket-triage/SKILL.md) | Repository [Apache-2.0](https://github.com/anthropics/knowledge-work-plugins/blob/da38ec1ee89d41e5380e652a97382695003396e7/customer-support/LICENSE). Source SHA-256 `d0e5e95443e358ad2a74811b196071d10807ca95aa20351ab5760feeecee1294`, license SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`. | Use distinct evidence for triage priority and actual routing. |
| [n8n dataset comparison design](https://github.com/n8n-io/n8n/blob/3b62dc8dfa815c2bc1ee9f20d5ac6a2e565f7d43/packages/nodes-base/nodes/CompareDatasets/CompareDatasets.node.ts) | [Sustainable Use License](https://github.com/n8n-io/n8n/blob/3b62dc8dfa815c2bc1ee9f20d5ac6a2e565f7d43/LICENSE.md), public design reference only. Source SHA-256 `8b65c04b14bda5c0538a445b78b1259aaa76832769ca13cd9b87070d53c0def3`, license SHA-256 `d2f621f59aa4c10eab79b6333e59d9d3d5b53307dcfd16dbd75e40e679e84965`. | Separate matches, exceptions, and unpaired records. |

No upstream expression or code is copied, linked at runtime, or distributed. Independent license and domain review remain pending.
