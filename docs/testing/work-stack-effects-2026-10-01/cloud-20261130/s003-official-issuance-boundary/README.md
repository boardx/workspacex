# D002 隔离候选的官方发布边界

隔离迁移的项目授权已记录。现有官方角色运行时的认证材料是代码内置发行包及其内容摘要，仓内这条路径没有可配置的测试签名密钥。现有 `AGENT_STARTER_PACK_ROOT` 可替换包文件来源。格式校验会验证包 ID、版本、内容哈希和指令哈希；固定坐标解析同时要求发行器计算出的内置官方包摘要。重算本地 D002 候选 JSON 的哈希仍无法让该候选进入官方坐标解析。真实升级入口也直接从内置发行器取包。同版补绑只能增加已核验的原坐标，不能替换现有 pin。

代码依据见 [包校验](../../../../../apps/api/src/domain/agent/starter-pack.ts)、[来源适配器](../../../../../apps/api/src/infrastructure/agent/file-agent-starter-pack-source.ts)、[官方坐标解析](../../../../../apps/api/src/infrastructure/agent/resolve-official-role-skill-refs.ts)、[升级入口](../../../../../apps/api/src/application/agent-import/upgrade-official-roles.ts) 和 [同版升级约束](../../../../../apps/api/src/infrastructure/agent/pg-official-role-upgrade-repository.ts)。

当前受信的后续产物是由**官方角色发行维护者**核准并提供的一份新版本角色包及可信构建标识。该产物应绑定 D002、S003 1.0.1 内容摘要、当前 D002 来源包摘要及隔离组织范围，并有对应的受信运行时发行物承认其正式坐标。仓内未查到具名发行维护者。现有授权也允许产品负责人选择另立隔离专用发行路径；这需要明确的信任方案决策和限定为隔离组织的实现。独立评测负责人仍须另行登记等工具同输入对照并提供精确版本回执。执行时由目标组织现有管理员走正式升级入口。

本轮只读执行 `pnpm --filter @repo/api exec tsx scripts/verify-official-role-packs.ts`，将 Skill 起步包和 Workflow 目录明确指向当前仓库。退出 0，实际验证 7 个内置官方角色、8 个包、26 条 Workflow。没有启动服务、生成签发物、改变信任配置、写入资格状态或执行迁移。[原始回执](shipped-admission.json)
