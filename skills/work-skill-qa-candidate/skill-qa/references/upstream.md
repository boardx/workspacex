# S183 Skill QA development evidence matrix

The candidate compares a synthetic development test plan to declared receipts. Every match binds the stable ID, exact candidate version/content digest, suite and fixture digests, grader version, case ID and input digest. A skipped case, runner failure, wrong tuple or missing receipt cannot count as a match. A complete matrix has normal, invalid and missing-input cases, with explicit results and source references. An exact outcome match still requires human review.

The method does not run code under test, reproduce vulnerabilities, access networks, or change any eligibility state. It does not authenticate receipt contents or assess comparative quality. Independently reviewed registered execution and comparison remain separate.

| Practice source | License and source digests | Design decision |
| --- | --- | --- |
| [Anthropic Skill Creator](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/skill-creator/SKILL.md) | [Apache-2.0](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/skill-creator/LICENSE.txt). Source SHA-256 `dcd4803e61e913e6fc27294184cd3a71f09f5e924ff20c8a9a20173e7b3c2bcf`, license SHA-256 `bc6b3af2f331cbc7fb0da1344efb2cbe5877a31498b4d70dbc7000f3405a1362`. | Separate planned cases, observed results and human review. |
| [wshobson JavaScript testing patterns](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/javascript-typescript/skills/javascript-testing-patterns/SKILL.md) | [MIT](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/LICENSE). Source SHA-256 `d99e1d7344ca7b87395c7e49f6c635ea67fe16d57f4698d72c78d405020f5782`, license SHA-256 `f89abb55d9f073f38f1703e4518f0613c788c6174be7f13b8dfe48a1c076c746`. | Match exact fixtures and distinguish failures from skipped execution. |

The local method is independently authored. Upstream content was used as reference only.
