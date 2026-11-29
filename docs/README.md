# docs/ — 文档分层标准（2026-07-18 起）

> 为把本仓的工程方法论打包成可复用模板（`agentic-harness-template`），全仓文档按
> 「现行标准 / 决策记录 / 历史档案」三层归位。**放错层的文档会在打包时把噪音带出去，
> 或把该带走的标准漏掉。**

## 模块说明入口

产品模块的使用、配置和实现说明集中在 [docs/modules/](modules/README.md)。同一模块优先维护一份说明，复杂功能可单独成篇。

| 位置 | 主要内容 |
| --- | --- |
| `docs/` | 模块说明、架构决策、设计、部署、测试和证据 |
| `phases/`、`requirements/` | 阶段交付、契约、签核和需求输入 |
| `evidence/`、`evals/`、`tests/` | 验收记录、评估及测试夹具 |
| `.harness/`、`.agents/`、`.claude/`、`skills/` | 工作规范、技能及工具加载资料 |
| `apps/`、`packages/`、`deploy/`、`scripts/` | 源码旁的说明、运行手册与脚本资料 |

首次盘点以归并前 Git 跟踪的 Markdown 为样本，共 4,782 份。`docs/` 有 1,581 份，其中证据 568 份、设计 421 份、验证 120 份、测试 111 份。`phases/` 有 1,531 份，`requirements/` 有 544 份，根目录下的 `evidence/` 有 486 份。盘点也覆盖了源码旁的 README、部署手册和技能目录。

全仓复扫以 Git 跟踪的 Markdown 为输入，逐字比对找到 21 组重复文件，共 27 份额外副本。相同内容分别承担测试夹具、验收快照、阶段契约或独立技能包资产的用途，仍由各自流程管理。按去空白后的共享正文筛出 464 对候选，另按主题核对自托管、发布和白板说明。发布文档存在版本冲突时，以当前工作流、运行脚本和项目发布约定为准。旧 CN 发布材料在原路径标记为历史，当前操作统一指向模块目录。

## 分层规则（新文档落笔前先对号入座）

| 层 | 位置 | 判据 | 打包 |
|---|---|---|---|
| **现行标准** | `.harness/instructions/` | 今天开工要照着做的规范。过时即删或迁档案层 | ✅ 通用部分随模板走 |
| **项目事实单点** | `.harness/instructions/project/` | 本项目专属事实（域名/URL/模块清单/凭据路径） | ❌ 新项目替换同名文件 |
| **决策记录** | `docs/adr/` | 为什么这样定。头部标注`适用层`：方法论（可移植）/ 项目实现（专属） | ✅ 仅方法论层 |
| **设计文档** | `docs/design/` | 产品愿景/界面设计等一次性设计输入 | ❌ |
| **提案档案** | `docs/proposals/` | 已被 ADR/标准吸收或搁置的 proposal 原文 | ❌ |
| **事故复盘** | `docs/postmortems/` | postmortem 全文（结论应已回流到标准/ADR/skill） | ❌ |

例外：`docs/CONCEPTS.md`（思想导读）与 `docs/coordination-protocol.md`（协议契约）
是**现行标准**放在 docs/ 的两个例外——它们面向模板使用者而非日常开工路径。

## 判据一句话版
- 「照着做」→ instructions/；「为什么」→ adr/；「当时怎么想的」→ proposals/、design/；
  「烧过什么」→ postmortems/。
- instructions/ 里**不允许**出现 proposal/postmortem/vision——它们的**结论**回流成标准，
  **原文**归档到 docs/。

## 已知待办
- `work-cycle-proposal.md` 实为现行标准（C-cycle），名字带 proposal 是历史遗留；
  因被 cli.ts / cycle-report.ts / devportal 线上 doc 路由按路径引用，改名需连动，
  留待模板抽取时一并处理。
