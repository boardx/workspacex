# S059 offline analytics event verification

A bounded synthetic plan specifies event names, metadata properties, allowed codes and minimum conforming sample count. The draft validates example sample metadata against that plan without any deployment or tracking effects.

| Practice source | License and source digests | Design decision |
| --- | --- | --- |
| [Marketing Skills analytics](https://github.com/coreyhaines31/marketingskills/blob/2bf95edb4ebd37198ab7fd18b99ba95c2145ec64/skills/conversion-tracking/SKILL.md) | [MIT](https://github.com/coreyhaines31/marketingskills/blob/2bf95edb4ebd37198ab7fd18b99ba95c2145ec64/LICENSE). Source SHA-256 `84a702f8583d468e039c6b53201b4189e895dde30a40883bffdee37f65d704b9`, license SHA-256 `b70d71e24e40fce5da8f4b6f9cd862096a048e433db7f3c8cac5e348e6d34591`. | Specify event purpose and payload before considering instrumentation. |
| [Claude SEO analytics channel reference](https://github.com/AgriciDaniel/claude-seo/blob/5d7d85ef32ade08dd4265cb678af8357ca6e6098/extensions/posthog/skills/seo-posthog/SKILL.md) | [MIT](https://github.com/AgriciDaniel/claude-seo/blob/5d7d85ef32ade08dd4265cb678af8357ca6e6098/LICENSE). Source SHA-256 `e42161e13470a238449fbe54f63201cec351cf60b41ccb8e9b2fab911d22cb1b`, license SHA-256 `a42b3b0253cecea9af810c5207a67b0be8c9a0cfbf52b9302c3d26b063e7a86b`. | Keep fixture coverage separate from service delivery. |

The implementation is original. No provider instructions or integration code were copied, and the candidate does not access analytics services.
