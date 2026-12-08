# Chat 免费多引擎搜索

在「查资料·读材料」选择「免费多引擎搜索」。Skill 调用现有 `web_search` 并传 `mode: "free-multi-engine"`。WorkspaceX API 进程会并行请求 DuckDuckGo HTML、Mwmbl 匿名 Search API 和对应语言的 Wikipedia REST Search API。这个模式需要出网权限，并随 API 一起部署，无需单独的搜索服务、配置地址或 API 密钥。

工具合并重复网址，保留原始目的链接和来源引擎，最多返回五条摘要。DuckDuckGo 包装的跳转链接在回传前直接读出原地址，应用不会跟随该跳转。已存在的普通搜索调用沿用原来的模式。免费模式不会回退到其他供应商。

Mwmbl 匿名请求按公布的每 IP 每秒 1 次及免费月额度提供服务，应用对该源按进程节流，超额时接受上游拒绝。对真实 HTTP 429，按 `Retry-After` 暂停该来源。其他来源继续处理，挑战页记为不可用。模型会看到查询覆盖受限的提示。来源摘要不能替代原文核验。

## 本地真实验证

2026-12-05，直接调用 WorkspaceX 的 `web_search` 服务。不使用代理、密钥或 SearXNG。四条主查询与原 SearXNG 试验相同，另保留一条定位故宫官网的补充探针。

| 查询 | 内置版耗时 | 内置版结果与先前 SearXNG 试验对照 |
| --- | ---: | --- |
| 中国载人航天工程 天宫空间站 | 1,254 ms | 5 条。国家航天局原文进入前五，先前未在前五找到直接官方资料。 |
| 故宫博物院 开放时间 官网 | 805 ms | 5 条。故宫官方导览第 1，先前未命中官网开放时间。 |
| Python pathlib documentation | 953 ms | 5 条。两版首条均为 Python 官方文档。 |
| NASA Artemis II mission | 955 ms | 5 条。两版首条均为 NASA 任务官网。 |
| 故宫博物院 开放时间 site:dpm.org.cn | 956 ms | DuckDuckGo 当次不可用，其余引擎未命中。工具明确返回降级状态与零条结果。先前由 SearXNG 抓取时首条命中官方导览。 |

受控测试把一个引擎换成 HTTP 429 响应，验证健康来源的原始链接仍被返回。所有引擎返回 429 时，工具返回 `rate_limited`；在 `Retry-After` 结束前的下一次查询不向该引擎发请求。另验证挑战页降级及 HTTPS 原始链接的回传。未向上游制造流量以触发限流。

参考 [DuckDuckGo HTML 入口](https://duckduckgo.com/duckduckgo-help-pages/features/non-javascript/)、[Mwmbl 匿名额度](https://developer.mwmbl.org/) 和 [Wikimedia API 访问要求](https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy)。
