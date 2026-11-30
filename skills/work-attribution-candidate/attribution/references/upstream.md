# S058 synthetic attribution accounting

The candidate processes synthetic journey references only. The declared lookback includes its first instant. A touch exactly at conversion time is held because ordering is unknown. Same-time touches with conflicting channel labels are held. As in all other cases, a conversion receives at most one credit even when eligible touches share a timestamp and channel.

| Practice source | License and source digests | Design decision |
| --- | --- | --- |
| [Marketing Skills analytics](https://github.com/coreyhaines31/marketingskills/blob/2bf95edb4ebd37198ab7fd18b99ba95c2145ec64/skills/analytics/SKILL.md) | [MIT](https://github.com/coreyhaines31/marketingskills/blob/2bf95edb4ebd37198ab7fd18b99ba95c2145ec64/LICENSE). Source SHA-256 `45f0d00c1f8ea9ef836882a1ebbc1dadca12f96db8e921c4252e34a4126c903a`, license SHA-256 `b70d71e24e40fce5da8f4b6f9cd862096a048e433db7f3c8cac5e348e6d34591`. | Define measurement scope and exclusions before comparison. |
| [Claude SEO analytics channel reference](https://github.com/AgriciDaniel/claude-seo/blob/5d7d85ef32ade08dd4265cb678af8357ca6e6098/extensions/posthog/skills/seo-posthog/SKILL.md) | [MIT](https://github.com/AgriciDaniel/claude-seo/blob/5d7d85ef32ade08dd4265cb678af8357ca6e6098/LICENSE). Source SHA-256 `e42161e13470a238449fbe54f63201cec351cf60b41ccb8e9b2fab911d22cb1b`, license SHA-256 `a42b3b0253cecea9af810c5207a67b0be8c9a0cfbf52b9302c3d26b063e7a86b`. | Keep channel attribution distinct from the analysis provider. |

The implementation is original. No provider instructions or integration code were copied, and the candidate does not access analytics services.
