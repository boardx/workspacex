# Chat 免费多引擎搜索

在 WorkspaceX 的「查资料·读材料」选择「免费多引擎搜索」。Skill 通过现有 `web_search` 请求免费模式。它返回搜索摘要、原始链接和可识别的引擎状态。需要核验结论时，使用 `fetch_url` 读公开原文。

## 启动自托管服务

为实例设置随机的 `SEARXNG_SECRET` 和公开的运营联系地址 `SEARXNG_CONTACT_URL`，然后从仓库根目录运行。

```sh
docker compose -f deploy/searxng/compose.yml up -d
```

在同一台宿主机运行的 WorkspaceX API 设置 `KERNEL_SEARXNG_URL=http://127.0.0.1:38081`。如果 API 也运行在容器内，将 API 与 SearXNG 接入同一个私有 Docker 网络，使用 `http://searxng:8080`。Compose 只向宿主机回环地址发布端口。启用后，`web_search` 统一使用 SearXNG，避免某次工具调用因为省略模式而走其他提供方。未配置的环境仍可使用原有普通搜索。免费模式在未配置、限流或上游无法使用时明确报错。

候选只来自配置允许的 DuckDuckGo、Brave 网页、Wikipedia 全文及 Yandex 网页，这些连接无需购买搜索 API。合并重复网页时保留选中的原始链接及搜索引擎。来源网址仍遵循已有的公开 HTTPS 策略。部分引擎失效时保留健康结果，整次 HTTP 429 返回限流状态，单次调用只请求一次。运行服务有资源成本。

## 真实查询验收

2026-12-05，在本机启动上述固定镜像，通过 WorkspaceX 的 `web_search` 服务对同一批中英文查询跑一轮。保留的 20 个链接均与 SearXNG 原始响应逐字相同，包括带章节锚点的链接。耗时包含上游查询。

| 查询 | 耗时 | 结果质量 |
| --- | ---: | --- |
| 中国载人航天工程 天宫空间站 | 1,643 ms | 5 条。前列有中文维基与中文媒体，未取得项目官网的直接证据。 |
| 故宫博物院 开放时间 官网 | 740 ms | 5 条。含北京故宫的介绍，也混入台北故宫及无关页面。前五条未提供官网开放时间。 |
| Python pathlib documentation | 1,009 ms | 5 条。Python 官方文档排第 1。 |
| NASA Artemis II mission | 933 ms | 5 条。NASA 任务页排第 1，另有 NASA 多媒体页。 |

对故宫追加 `site:dpm.org.cn` 限定查询，并省略模式参数以验证部署后的默认路由。结果首条为[故宫博物院官方导览](https://www.dpm.org.cn/Visit.html)，前五条均为故宫官网或子站，由 DuckDuckGo 和 Yandex 共同提供。

Brave 在真实查询中返回限流，中文查询还遇到 DuckDuckGo CAPTCHA。Wikipedia 和 Yandex 继续返回中文结果。另用一次本地 HTTP 429 故障注入验证整次限流，应用发起一次请求，返回 `rate_limited`，未调用旧提供方。故障注入与真实引擎限流为两个独立验证。

该轮验证覆盖真实引擎与现有工具服务。浏览器中由生产 Chat 模型自动选中 Skill 的体验需要单独验收。
