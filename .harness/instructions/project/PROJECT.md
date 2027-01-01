# <项目名> 项目事实单点（project facts）

> **填这份文件是接入模板的第一步**。`.harness/instructions/` 里其余文档是可移植的
> 方法论标准；域名、URL、部署目标这类**本项目专属事实**全部收拢到这里，通用文档
> 引用本文件而不是各自硬编码。凭据**永远不放这里**（也不放任何进 git 的文件），
> 只放"凭据文件的路径"。

## 身份
- GitHub org/repo：`boardx/workspacex`。
- 开发集成默认：以最新 `origin/develop` 为基线，PR 目标显式设为 `develop`（2026-10-27 人类指令）；所有开发改动只合入 `develop`；自动代码检测仅在目标为 `develop` 的 PR/merge_group 与 `develop` push 上执行（2026-10-30 人类指令）。`main` / `main-us` 直接同步已验证的同一 `develop` SHA，不再创建同步 merge commit 或重复运行代码检测；镜像仅由 develop 构建一次，CN/US 发布引用相同 immutable tag/digest，不分别重建；生产部署的环境、迁移、健康和浏览器验收继续执行。该约定不等同于修改 GitHub 仓库的 default branch 设置。
- 发布触发：所有环境及官网、开发者门户、协调网关均由 `workflow_dispatch` 手动发布；合并 / push 只运行代码检查，不自动构建发布镜像或部署（2026-11-03 人类指令）。
  2026-11-03 人类补充（#6187）：devapp/CN/US 共用一套手动发布流程。显式选择任一环境后，不填 tag 则为所选分支冻结的 exact SHA 构建唯一 run-attempt tag 后部署；填 tag 则复用原镜像、不重建。分支只决定 auto 的默认环境，不限制显式目标。发布不再另行等待 Devapp 专用历史 CI 准入；PR 代码检查保留，所有环境共用镜像身份、配置、备份、迁移记录、服务就绪与失败恢复。代码检查及完整功能回归在 GitHub 处理，服务器不重复执行浏览器业务测试。

- 同步配置：`.harness/config/github-sync.yaml` 的 `repo` 字段要与此处一致

## 部署面
| 平面 | 域名 | 载体 | CD workflow |
|---|---|---|---|
| <例：开发者门户> | `<域名>` | `<Cloudflare Pages / Vercel / 自托管…>` | `.github/workflows/<文件>` |
| <例：应用全栈> | `<域名>` | `<单机 / k8s / …>` | `.github/workflows/<文件>` |

规则（源自上游事故，见 coordinator-sop 铁律）：**有 CD 的目标不手动部署**；
env/secret 变更必须与部署原子（同 PR 或先加后删）。

## 本机端口分配（devapp VM，127.0.0.1 回环）
> 端口归属的**单一事实源**（PR #941 审查 P1-4：此前散在两个脚本的注释里各自复述）。
> 脚本注释引用这里，不再自带端口清单；新占端口先登记再用。

| 端口 | 归属 | 端口值的机器声明处 |
|---|---|---|
| 2024 | `open_deep_research` 容器（deep-research agent 上游，先占用） | 该容器自身的 run 配置 |
| 2025 | `workspacex-deep-agent` 容器宿主侧（deep-agent-service，容器内 2024） | `/opt/workspacex/deploy.env` 的 `KERNEL_DEEP_AGENT_BASE_URL`（deploy.sh 第 4h 步由 `deep_agent_resolve_host_port` 反解端口，唯一声明处） |
| 7880 | 同机 LiveKit 信令和 RoomService 就绪检查，仅宿主回环地址 | `scripts/unified-release-livekit.py` 的 `PORT` 与 `ADDRESS` |

## 协调服务 coord-gateway（未接线时协调类命令 fail-closed 报错，不静默降级）
- 基址：`<https://….workers.dev，或留空>`（`COORD_GATEWAY_URL`；配套 `COORD_API_TOKEN`
  + `COORD_REPO`。接线命令与自检见 `.harness/instructions/agent-bootstrap.md` 第 3 步）
- 协议契约见 `docs/coordination-protocol.md`；客户端在 `packages/coord-protocol`
- 未接线时：`pnpm harness tick` / `pnpm harness cycle-report` 明确报错并非零退出——
  问不到权威就不出报告，不按本地时钟硬猜（issue #381）
- 旧 coord-service 的 `COORD_SERVICE_URL`/`COORD_SERVICE_TOKEN` 已退役（ADR-017），
  配了也不会被读取

## 凭据（只列路径，值永不入 git/聊天/issue）
- 本机缓存目录：`.harness/state/.cache/`（已 gitignore）
- CI：repo secrets `<清单>`

## 词汇单一事实源（2026-09-23 定）

同一事实不得声明在两处——名字也一样。下面两组各自只有一个正确叫法，
由 `.harness/scripts/lint-vocabulary.mjs` 机械核对。

| 用这个 | 指什么 | 不要混的 |
|---|---|---|
| **技能包** | 商业与分发单元。仓库既有词汇：`ensure-standard-skill-packs.ts`、`skills/`、`SKILL.md`、`capability_id`、`skill-sandbox` | **MAAU 画布**（`maau-canvas`，WX-S021）是设计方法，不是分发单元，保留原名 |
| **平台大脑** | 平台层面的记忆：跨所有客户实例的运行事实，加上工作、创新与学习的全部积累（ADR、sprint 历史、方法论、经验、GTM 与案例知识）。不卖、不交付。此前叫团队记忆（范围说小了） | **组织大脑**是产品概念（`brain-promotion`、`batchConfirmAndWriteBackToBrain`），指客户把产出物沉淀进本组织知识库 |

代码标识符（`@repo/maau-*`、`capability_id`、目录名）**允许滞后**——
标识符不是叫法，改它波及 40 个代码文件，要改另开 issue。
迭代记录（`*-iterations*.md`）是逐轮追加的历史，**整份豁免**：它记录当时说了什么，改写它等于抹痕迹。

## 模块清单（对应 .agents/skills/mod-*）
mod-chat（聊天/对话） / mod-agent-skill-runtime（Agent/Skill 运行时与契约） /
mod-research-studio（研究/访谈/录制/检索/模板） / mod-asset-artifact（产出物/资产治理；画布归官方 mod-canvas-diagram） /
mod-org-identity（身份/鉴权/组织后台） / mod-coord-platform（RepoHub/Directory/Brain/
Projection/Protocol/网关） / mod-devportal（开发者门户） /
mod-project（项目容器：三类容器 / 议程环节 / 项目成员 / 项目工作台外壳）
（2026-08-09 定稿，边界对应 apps/api 的 domain 子目录与 packages/coord-* 的协议边界；
2026-08-12 补 mod-project——它对应 `apps/api/src/domain/project` 与 `packages/contracts/src/project.ts`，
定稿那天漏了，不是新拆的边界；出处 PR #980）；
每个模块复制 `.agents/skills/mod-_template/` 建立自己的活知识库）
