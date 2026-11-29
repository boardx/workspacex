# 中国生产环境发布与初始化前提

> 当前应用发布操作以 [应用发布](../modules/deployment-release.md) 为准。以下保留旧流程及其部署记录，供追溯。

状态日期：2026-09-12。目标域名：`www.boardx.com.cn`。本文件记录已确认的生产配置和现场实施证据；通用配置接口仍以 `cloud-provision-guide.md` 为准。

## 已确认架构

- 地域：华东 2（上海，`cn-shanghai`），减少现有上海数据迁移的跨地域流量。
- 隔离：新资源全部进入资源组 `workspacex-cn-production`，不复用现有 ACR、ALB、Redis 或 OSS。
- 入口：不使用 ALB。新 ECS 绑定独立公网 IP/EIP，Caddy/Nginx 仅开放 HTTPS 入口并反代本机 Web/API。
- 镜像：全新 ACR 企业版经济型实例 `workspacex-cn-prod`（`cri-ttm0916mvdvg4ugx`）；私有 namespace `workspacex-prod`；Web、API、Deep Agent、Skill Sandbox 四个私有仓库启用版本不可变并固定到 digest。
- 数据：全新 RDS PostgreSQL 16 Serverless HA、Redis 7 HA/TLS 和私有 OSS ZRS；仅允许新 ECS 的 VPC 身份访问。
- 并行期：现有 Devapp 和旧生产继续运行。新系统通过 canary、业务探针和观察期后，另行执行旧资源退役。

## `main-cn` 发布分支

`main-cn` 是中国生产环境的发布指针，不承载日常开发。代码仍通过 PR 合入 `main`。`backend-gates` 在 `main` 成功后，`prepare-cn-release` 会提前构建四个应用镜像并封印 digest manifest；发布时只允许把已经封印且进入 `main` 的指定提交 fast-forward 到 `main-cn`。push 会触发 `deploy-cn-production`，生产只验证并激活该候选版本，不再构建 Next.js 或其他应用镜像。

日常操作统一使用 [GitHub 中国生产发布执行书](./cn-production-github-release.md)。`promote-cn-production` 接受 exact SHA 和当前 `main-cn` SHA，在 `production-cn` Environment 审批后验证不可变候选与准备收据，再用 CAS fast-forward 晋级；已有 `deploy-cn-production` 仍是唯一 activation 路径。

候选构建与生产激活共用 `/var/lib/workspacex-cn/runtime/release.lock`，避免构建、预热和切换同时修改发布工作区。候选构建通过 ECS RAM Role 获取一小时内有效的 ACR 临时密码，凭据只写入一次性 `DOCKER_CONFIG` 并在结束时注销、删除。目标机必须提供 root-owned `0600` 的 `/etc/workspacex-cn/publish.env`：

```dotenv
WSX_REGISTRY_PREFIX=<ACR registry host>/workspacex-prod
WSX_ACR_INSTANCE_ID=cri-ttm0916mvdvg4ugx
WSX_ACR_REGION=cn-shanghai
WSX_ECS_RAM_ROLE_NAME=<attached ECS RAM role>
WSX_PLATFORM=linux/amd64
WSX_NODE_IMAGE=<reviewed digest reference>
WSX_PYTHON_IMAGE=<reviewed digest reference>
WSX_POSTGRES_IMAGE=<reviewed pgvector/pgvector base digest; AGE is built on top and pushed as <prefix>/postgres-age>
# optional: WSX_AGE_REPOSITORY=<https git mirror of apache/age; the build pins and verifies the AGE commit>
WSX_REDIS_IMAGE=<reviewed digest reference>
```

每个 SHA 的候选构建、prepare、activation、runtime ready、浏览器验收和公网可用时间写入 `/var/lib/workspacex-cn/release-events/<SHA>.jsonl`。以 `candidate_sealed` 到 `production_available` 计算用户发起发布后的可见时间，候选镜像构建耗时单独报告。

流水线在目标机验证以下条件后才调用 root 拥有的受信部署入口：

1. 发布 SHA 是当前 `main-cn` tip，并且属于 `origin/main` 历史。
2. canonical release manifest 的 `sourceRevision` 等于发布 SHA，且 `.sealed.json` 记录的 SHA-256 与 manifest 原始字节完全一致。
3. 四个应用镜像位于 `CN_ACR_REPOSITORY_PREFIX` 指定的新 ACR namespace，全部固定为 `@sha256` digest。
4. PostgreSQL/Redis 镜像仍在 canonical manifest 中固定 digest，但 production 使用托管 RDS/Redis。Redis 不要求复制进 ACR；PostgreSQL 必须带 Apache AGE（ADR-114 / #4081），因此候选构建以 `WSX_POSTGRES_IMAGE`（pgvector 基础 digest）为底、从 `apps/api/docker/postgres-age` 构建并推送 `<prefix>/postgres-age:<SHA>`，需要在同一 namespace 预建版本不可变的 `postgres-age` 仓库。托管 RDS 同样必须提供 `age` 扩展，否则图检索报 `KG_GRAPH_UNAVAILABLE`。
5. runner 使用独立标签 `workspacex-cn-production`，GitHub Environment 固定为 `production-cn`；当前 Devapp workflow 不被触发。

## 五分钟 provision 之前必须完成

以下动作属于 prepare，不计入 300 秒：

- 新 ECS、VPC/vSwitch、安全组、EIP、RAM 实例角色、RDS、Redis、OSS 和 ACR 已创建并处于可用状态。
- 域名已备案；证书已签发并放入受保护引用；DNS 在 canary 阶段尚不替换旧记录。
- 四个应用镜像已构建、扫描并推入新 ACR，manifest 已解析到 digest；目标 ECS 已按 manifest 平台预拉镜像并校验 OCI source revision。
- RDS 开启 PostgreSQL `verify-full` 所需 TLS，应用、诊断、迁移、Graph、Memory runtime、Memory owner 身份和密码相互隔离。
- Redis 关闭 VPC 免密，启用 AUTH 与 TLS；OSS 桶为私有、ZRS、从未启用版本控制，ECS RAM role 只获得所需 prefix 权限。
- 目标主机已安装 Docker/Compose、AppArmor、反向代理和受信部署脚本；完整 release checkout/driver 已预置并验证。
- `adminEmail`、`platformSuperuserEmails`、模型 endpoint/model id/key 引用、LangGraph 生产许可或生产 Agent 服务地址已提供；需要从反馈转到 GitHub 开发时，`githubIssueProfile` 四项也必须写入正式配置源；要让平台发得出邮件（验证 / 忘记密码 / 反馈 / 后台测试邮件），`mailProfile` 四项也必须写入——它是可选项，漏掉不会阻塞部署，但所有邮件都会静默失败、后台测试邮件报 `MAIL_NOT_CONFIGURED`。

计时内只允许：复核 profile/资源身份/缓存 digest，读取秘密引用，空库迁移和 bootstrap，启动服务，执行 HTTPS 登录、真实模型、OSS 文件和 Sandbox 业务探针。不得 clone/fetch、安装依赖、构建或冷拉应用镜像。

## 当前成本基线

| 新资源 | 月度估算 |
|---|---:|
| ECS 4C16G + 100 GiB ESSD + 公网入口 | ¥795.70 |
| RDS PostgreSQL 16 Serverless HA（0.5–4 RCU） | ¥267.91 |
| Redis 7 HA/TLS 1 GiB | ¥153.30 |
| OSS ZRS | ¥3.00 |
| 生产日志预留 | ¥10.00 |
| ACR 企业版经济型 | ¥117.00 |
| **合计** | **¥1,346.91/月** |

年化约 ¥16,162.92。HTTPS 入口使用 ECS 公网 IP/EIP，不另计固定 ALB 费用；公网流量按实际发生。该数额不含模型 token、公网超额流量、超额备份、税费和价格/优惠变化。ACR 现场下单价已于 2026-09-12 在上海区确认：¥117/月。

现场已创建资源组 `rg-aek6krukghp2p4a`、VPC `vpc-uf6e7vt902oid0p1mwd6q`（`192.168.100.0/22`）、上海 E 区交换机 `vsw-uf6rqwne9b3cp48diptx1`（`192.168.100.0/24`）和上海 G 区交换机 `vsw-uf6epcojpvdltooni86u8`（`192.168.101.0/24`）。ACR 实例下单时落入默认资源组，迁入生产资源组后才能把“资源组隔离”标记为完成。

## 现场进度

```mermaid
flowchart LR
    DEC["配置确认<br/>无 ALB · 新 ACR · 新托管资源"] --> CODE["发布适配开发<br/>main-cn + ACR digest + TLS preflight"]
    CODE --> PR["#3453 PR / CI"]
    DEC --> RG["独立资源组<br/>workspacex-cn-production"]
    RG --> VPC["新 VPC + 双可用区交换机<br/>上海 E / G"]
    VPC --> ACR["新 ACR + 四个不可变私有仓库<br/>私网绑定等待 MFA"]
    VPC --> DATA["新 ECS / RDS / Redis / OSS"]
    ACR --> IMG["四镜像推送与预热"]
    DATA --> CANARY["canary 三轮 ≤300s"]
    IMG --> CANARY
    PR --> CANARY
    CANARY --> DNS["www.boardx.com.cn 切流"]
    DNS --> OBS["并行观察"]
    OBS --> RETIRE["旧资源退役（另行执行）"]

    classDef done fill:#dcfce7,stroke:#16a34a,color:#14532d;
    classDef accepted fill:#f3e8ff,stroke:#9333ea,color:#581c87;
    classDef active fill:#dbeafe,stroke:#2563eb,color:#1e3a8a;
    classDef pending fill:#f1f5f9,stroke:#94a3b8,color:#334155;
    class DEC,RG,VPC,CODE done;
    class ACR active;
    class PR,DATA,IMG,CANARY,DNS,OBS,RETIRE pending;
```

绿色表示已完成，紫色表示有验收证据，蓝色表示正在执行，灰色表示尚未执行。只有云端业务探针和三轮墙钟证据通过后，canary 才能标紫；创建了资源本身不等于验收通过。
