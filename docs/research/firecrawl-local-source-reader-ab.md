# 深度研究公开来源读取 A/B

实验以 GitHub [#7592](https://github.com/boardx/workspacex/issues/7592) 跟踪。启用 `KERNEL_GUIDED_FIRECRAWL_LOCAL_URL` 后，深度研究把已通过来源策略的公开 URL 交给 Firecrawl Local。留空时使用现有读取器。

## 复现

使用 Firecrawl Local 0.1.1，绑定在本机回环地址，关闭 Firecrawl Cloud 回退并保留默认的私有地址限制。动态样本需要本机 Chrome 或 Chromium。引用测试使用 Ollama 中已安装的 `qwen3.5:4b`。

```sh
FIRECRAWL_CLOUD=off firecrawl-local serve --port 34267
```

```sh
KERNEL_GUIDED_FIRECRAWL_LOCAL_URL=http://127.0.0.1:34267 \
  node --import tsx apps/api/scripts/benchmark-guided-source-readers.ts
```

## 计分

取文测试对 6 个固定公开 URL 各重复 3 次，每次交替两组的请求顺序并顺序执行。p50 和 p95 计入成功和失败的所有尝试。每条正文必须包含预先指定的事实证据才算成功，错误页和只有标题的页面无法得分。

引用测试取各组最后一轮的正文，每源给模型最多 8,000 字符。两组使用同一模型、种子、温度和问题。有效引用要求答案正确、来源 ID 正确，且引文能在对应的模型输入中定位，并支持答案。引用精确率以实际给出了答案或引文的记录为分母，覆盖率以所有问题为分母。此处测的是受控的引用生成，WorkspaceX 完整报告生成的时间和引用质量需要另跑。

本地抓取和本地模型只计 $0 外部按调用费用。模型 token 数单独记录，计算资源和部署运维费用不在该金额里。Cloud 无密钥预检返回 HTTP 403，本实验选用本地版。

## 实测结果（2026-12-05）

macOS ARM64，Chrome 可用，Firecrawl Local 0.1.1，研究读取器基线为 `1a0dff88b8f9`。每组 18 次真实取文，单个请求采用 10 秒预算。p95 对这一小样本等于最慢一次请求。

| 指标 | 现有读取 | Firecrawl Local |
| --- | ---: | ---: |
| 可用正文 | 6/18（33%） | 11/18（61%） |
| 取文 p50 | 1,084 ms | 732 ms |
| 取文 p95 | 4,228 ms | 10,004 ms |
| 引用精确率 | 2/3（67%） | 4/4（100%） |
| 正确引用覆盖 | 2/6（33%） | 4/6（67%） |
| 模型输入 / 输出 token | 4,889 / 162 | 5,138 / 228 |
| 引用生成耗时 | 25.09 s | 25.68 s |
| 外部按调用费用 | $0 | $0 |

| 样本 | 现有读取可用次数 | Firecrawl Local 可用次数 |
| --- | ---: | ---: |
| 英文静态网页 | 3/3 | 3/3 |
| 中文静态网页 | 3/3 | 3/3 |
| JavaScript 动态网页 | 0/3 | 2/3 |
| W3C 文本 PDF | 0/3 | 0/3 |
| FileDone 文本发票 | 0/3 | 3/3 |
| FileDone 扫描件 | 0/3 | 0/3 |

第一次使用 5 个样本时，现有读取 p50 为 1,032 ms，Firecrawl Local 为 1,687 ms，动态网页成功 3/3。补入 FileDone 文本发票后，同一组分别为 1,084 ms 和 732 ms，动态网页成功 2/3。两轮中位数的变化说明总体速度对样本构成和网络波动敏感。对 W3C 单独复核时，Firecrawl 返回站点 HTTP 403，适配器将它判为失败。扫描件可下载，但本地引擎明确报告缺少 OCR。

实验开关保留，用于深度研究的动态页和文本 PDF 后续试验。Chat 暂缓接入 Firecrawl，待真实用户样本中验证取文尾延迟与端到端报告引用。

样本依据来自 [动态网页对照版](https://quotes.toscrape.com/)、[FileDone 数字发票答案](https://filedone.ai/sample-files/sample-invoice-pdf) 和 [扫描件答案](https://filedone.ai/sample-files/sample-scanned-pdf)。
