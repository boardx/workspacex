# S186 team delivery-flow comparison

The clean-room method uses bounded synthetic data. Delivered work is counted according to completion in a half-open UTC interval. Elapsed cycle time is delivery timestamp minus supplied work-start timestamp; an item can start before the window. The two windows must be disjoint and use equal elapsed durations, with unique work-item IDs across both snapshots. An even-sized median is the mean of the two central elapsed times.

The result is descriptive only. It does not assign causality, compare individual people, access engineering services or authorize actions. The declared team's scope and source authority require separate human verification.

| Practice source | License and source digests | Design decision |
| --- | --- | --- |
| [Anthropic Skill Creator measurement practice](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/skill-creator/SKILL.md) | [Apache-2.0](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/skill-creator/LICENSE.txt). Source SHA-256 `dcd4803e61e913e6fc27294184cd3a71f09f5e924ff20c8a9a20173e7b3c2bcf`, license SHA-256 `bc6b3af2f331cbc7fb0da1344efb2cbe5877a31498b4d70dbc7000f3405a1362`. | Keep repeatable measurements and scope visible alongside the judgment a reviewer must still make. |
| [wshobson KPI design practice](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/business-analytics/skills/kpi-dashboard-design/SKILL.md) | [MIT](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/LICENSE). Source SHA-256 `cf913b10f55605477461e093daffbb6e6aab41b6d8061cef8baf01086d6d496a`, license SHA-256 `f89abb55d9f073f38f1703e4518f0613c788c6174be7f13b8dfe48a1c076c746`. | Use consistent metrics and windows when comparing periods. |

The method is original. Both pins are reference only and remain pending independent review.
