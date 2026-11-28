# 云端 develop 数字人续研证据 / session handoff

五轮状态单源：[BACKLOG.md](../BACKLOG.md#云端五轮续研2026-11-28当前迭代账)。本文件只留命令和证据，不另建完成总表。

- 环境：独立云端 `/workspace/workspacex`，不接触 Mac。Node v22.23.5，pnpm 9.15.0；Docker 28.4.0。源码基线 c694d0dea1d30e9c1757a66677b19a288f6a839e。
- `git fetch origin develop`：exit 0，FETCH_HEAD 精确 SHA 如上；紧随的 `git switch ... FETCH_HEAD` exit 128（FETCH_HEAD 读出后不可解析）；改用已验证 exact SHA 创建 worker/cloud-digital-human-five-rounds-20261128，exit 0。无旧工作变更。
- GitHub `search_prs(repository_id=1000328649,state=open,query="",topn=30)`：成功，issues=[]。只读，不开 PR。
- `./init.sh`：exit 254，默认 pnpm 写不可写 HOME；`npm_config_cache=/workspace/.tooling/npm XDG_DATA_HOME=/workspace/.tooling XDG_CACHE_HOME=/workspace/.tooling/cache COREPACK_HOME=/workspace/.tooling/corepack npx --yes --package=node@22 --package=pnpm@9.0.0 --call './init.sh'`：exit 1，Electron GitHub 二进制下载 ECONNREFUSED。日志保留。
- 用 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`（本轮不运行 Electron），同缓存配置、pnpm@9.15.0 重跑 `./init.sh`：exit 0，关键依赖/生成物快速检查成功；不冒充 full 验证。原始日志 init-final。
- 后续命令 PATH 前缀 `/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin`，不改系统 Node。
- `pnpm harness readiness`：exit 0；`pnpm harness tick`：exit 1，COORD_GATEWAY_URL 未配置，未伪造身份、时钟或改远端权限。用户明确本地范围继续独立检查。
- `PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers pnpm --filter web exec playwright install chromium`：exit 0。
- `PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers pnpm run verify:work-stack-browser --project=work-stack-digital-human`：exit 1，0测试执行，compose 写 `/home/agent/.docker/buildx` 只读。注意 pnpm 追加 project 不替换脚本默认 project，因此同时选择 workflow/voice；数字人仍先行依赖。
- 第二次同标准入口增加 `DOCKER_CONFIG=/workspace/.tooling/docker`：exit 1，0测试，镜像内 HTTP apt 源连接被拒绝。

第一轮实际修改：官方启用改走组织管理 manage；普通成员先点目录卡片再在 agent-card-details 内查看能力。源码依据 `OrganizationAiCatalog` 的 canManage（orgRole=admin）及 `AgentCard` 的 opened/Modal 结构。未改权限，未降低持久化、精确 Skill、角色版本及刷新断言。模型断言待实跑判据后再处理。

下一动作：按本文件最终结果与原BACKLOG的CLOUD-R2接续；基础环境已恢复，D002候选版本已实读，W029已通过技术浏览器链。真实模型无凭据，不作专业质量/生产验收结论。历史 3/3 和 Mac 在途均不计本轮结果。

## 恢复基础设施与组件实测

- 临时 Dockerfile 使用 HTTPS apt、BuildKit 会话 CA secret（mode=0444 供 apt 降权读取），未关闭 TLS；第一次 CA 不可读 exit 100。第二次 apt 成功但容器内 GitHub fetch 停滞，终止本会话 build 客户端；宿主 clone apache/age 并 checkout 原 pin `2db2f060c4c9265a14d40f007eb8c56febf31e4c`，archive 同一源码到临时 build context，构建 exit 0。产品 Dockerfile/compose 未改。镜像保留 pgvector/PG16/AGE 同版；此环境构建并非生产镜像验收。
- 因 compose 的 pull_policy=build，使用项目已有 WORKSPACEX_REUSE_INFRA 支持：先在标准 isolation 分配的本任务 compose project 以 `--no-build --pull never --wait` 启动刚构建的镜像，再运行原 Playwright 配置。不会连接共享库。可复现脚本见 workspacex-cloud-browser.sh。
- 第三次浏览器：`DOCKER_CONFIG=/workspace/.tooling/docker PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-cloud-browser.sh`；exit 0，2/2 PASS、0skip/0flaky，生产 Next 构建与两个真实浏览器旅程通过。本次显式只选 digital-human/workflow，不启动语音验收。
- `pnpm --filter web exec tsc --noEmit`：exit 0（日志为空为正常成功）。`pnpm --filter web lint`：exit 0，完整 next lint/两项生成物检查/lint-design 链通过。
- 初次组件直接跑 Vitest：exit 1，隔离变量缺失，0测试；已用原 isolation 外壳和另一个新 PG 栈纠正，不复用浏览器库。
- `DOCKER_CONFIG=/workspace/.tooling/docker pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash /tmp/workspacex-cloud-components.sh`：exit 0；5文件30测试全部通过（W001 6、官方启用2、能力路由9、MCP真实HTTPS协议5、模型快照8），2026-11-28 15:27:28 UTC开始、Vitest 99.83秒；隔离栈已由外壳清理。MCP 是合成只读 query_contact 服务器，无真实 CRM / 邮件写入。W001 是真实 PG + LoopbackResearchSkillExecutor，publisher spy，不冒充浏览器产物。
- `pnpm run lint:work-stack-graph`：exit 0，320实体组合图闭合，作者化120/评审86仅文档分母。
- 原 Skills 库存 `--check`：exit 1 Inventory stale；原生成器刷新后 `--check` exit 0。当前200唯一ID、83打包、27suite、1subject、0PASS/55FAIL/28BLOCKED/117NOT_IMPLEMENTED；28项机器证据过期，83项运行证据过期，历史 SHA 中 suite/subject 文件无法核实时明确降级 STALE_EVIDENCE。没有重新执行200个Skill，不将库存变化当质量提升。
- 当前注册核对：create-workflow-runtime 默认图含产品/研究/引导式研究，content 接线包含 W029 1/2 和 W001 1/2；sales 定义模块存在，但未纳入默认图列表。本轮不绕过注册执行销售流程。

模型断言依据本 SHA 的 pg-chat-message-command-repository.ts 普通会话系统默认逻辑。Work Stack 专用配置明确 `KERNEL_DEFAULT_AGENT_MODEL_ID=FULLSTACK_E2E.agentModelId`（loopback-echo），真实 run 严格 deep-agent/loopback-echo；管理员先实际读取 organization/core-model 并断言 selection=null，作为无组织覆盖的前提；不再将作者旧 dashscope pin 当 run 模型。Mac 新回传旧 pin 2/2 仅作线索，未拷贝或重启其测试，不计此 SHA 通过。

## 第一轮执行投影（历史；第二轮见原BACKLOG）

```mermaid
flowchart TD
  G([目标：云端当前develop五轮续研])
  S1[1. 核实基线与既有验收]
  S2[2. 原账本补五轮计划]
  S3[3. 修正第一轮陈旧测试契约]
  S4[4. 真实浏览器与组件复验]
  S5[5. 本地提交与下一动作交接]
  G --> S1 --> S2 --> S3 --> S4 --> S5
  classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
  classDef doing fill:#fde68a,stroke:#d97706,color:#111827
  classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
  classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
  classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827
  class G doing
  class S1 done
  class S2 done
  class S3 done
  class S4 tested
  %% evidence S4: browser2/2 + components30/30 exit0; browser/summary.json, workspacex-components2.log
  class S5 done
```

本地首里程碑提交 `9fba374d57e60318b9beb41d8438472ee972c4d8`；无远端动作。组件30/30、Web lint/typecheck、组合图与库存check通过；后续轮次仍有BLOCKED/PARTIAL，图不标目标全紫。下一轮须继续同分支，不从旧Mac pin续改。

## 最终可复查结果 / progress

第三次浏览器报告 startTime=2026-11-28T15:26:54.471Z，Playwright 480844ms；外壳总计8m10s，exit 0。七角色用例58.292s，W029用例10.2s。真实组织管理员启用；普通成员七角色各发消息，7个独立run/thread/result，范围/刷新通过。W029 actor为合法测试组织管理员，四审批、16阶段、两条finalized effects、原生Markdown PRD打开与刷新通过。截图已实际打开检查。完整trace哈希见 browser/trace-manifest.json，原始zip在apps/web/test-results/work-stack-browser，不纳入Git大二进制。

实际JSON导出：browser/persisted-run-snapshots.json含7个精确角色版本、run/thread/message及系统模型；published-role-direct-skill-references.json含每候选Skill真实skillId/versionId/contentDigest。D002 pins=0/pending=10；其余角色同样0个已验证pin：12/14/14/10/10/9项pending。据此R2不能冒充研究任务完成，后续依现有权限/质量验证逐版本推进。W029证据含实际instance、approved gates、16阶段、effect receipts、产物version/contentHash及Markdown；没有CRM写入或邮件外发。

辅助followup suggestions发生7次模型调用失败并返回503，uptime probe也有down日志；这两项不作PASS。真实供应方质量、D002/W001浏览器全链、D005/MCP角色回执与刷新仍未验；MCP5/5仅合成只读协议组件。无收费模型请求、生产部署或迁移、远端push/审批。

清理：标准外壳已清理两套本会话compose栈；docker ps为空；Next自动添加的tsconfig distDir include已恢复，只保留有意改动。Web最终类型检查（补coreModel断言后）exit0；完整Web lint exit0；git diff --check exit0。当前余项及下一动作均在原BACKLOG，不另维护完成表。

归档日志仅规范化行尾空白及CR进度控制，原始日志仍在/tmp，原字节SHA256见log-normalization.json；执行结果不变。全分支diff whitespace检查发现日志行尾后已纠正。最后一次amend被仓库共享checkout的非快进保护hook拒绝，未绕过，改用普通追加提交保留历史。

第二轮续跑说明：初次新项目仍使用旧work-stack-browser结果目录，启动失败前已清理其中临时trace/raw summary；第一轮入库的截图、原日志、汇总与精确run/profile JSON仍保留，旧trace-manifest仅保留历史哈希，原zip当前不再可取。现已新增独立research配置/结果目录，避免以后互相清理。不得把第二轮trace当作第一轮trace。
