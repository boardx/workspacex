# PB10 分开暂停记忆、忘掉和删除来源 —— 断网沙箱真机 + 冷重启 + 重索引防复活验收证据

- **对应事项**：`M1 · P0 · PB10`（分开暂停记忆、忘掉和删除来源）
- **关联 Issue**：`#8947`（上游设计 `#8864` / PR `#8865` / 契约 `#8888` `UC-PB-02`、`I-PB-9`）
- **机器可读报告**：`./report.json`
- **复现命令**：
  ```bash
  node scripts/local-bundle/verify-pb10-memory-lifecycle.mjs
  ```

## 1. 验证环境与离线门控
- **离线强制机制**：macOS `/usr/bin/sandbox-exec` 内核级禁非回环 IP 出站（`(deny network-outbound (remote ip))` + `(allow network-outbound (remote ip "localhost:*"))`）。
- **外联预检与套接字审计**：`https://1.1.1.1`、`https://registry.ollama.ai`、`https://files.workspacex.cn` 全部内核级 `[EPERM]` 阻断；`lsof` 核验 Node 与本地 Ollama 进程 `nonLoopbackSockets = []`（0 非回环连接）。
- **真实数据与模型栈**：PGlite（完整跑通 `runMigrations` 含 `20261231100000_pb10_personal_memory_pause_and_forget.sql` + `runOwnerSeeds`）+ NestJS API + 本机 `qwen3.5:4b-mlx`。

## 2. 四动作分离与防复活核验结果

| 动作与边界 | 实测动作 | 关键结果（见 `report.json`） |
| --- | --- | --- |
| **撤回项目分享（`unshare`）** | 个人记忆确认后分享至「星河项目」，再调用 `POST /knowledge-graph/personal/claims/:id/unshare` | 目标项目共享副本从 `1` 归 `0`；本人 `personal` 原条目与原对话原件完整保留（`personalOriginalPreservedAfterUnshare: true`） |
| **暂停个人记忆（`setting`）** | `PUT /knowledge-graph/personal/setting` `{ "paused": true }` → 查简报/对话召回/发新消息/`reindex`/主动看 `/brain` → 恢复 `{ "paused": false }` | 暂停期间简报 `0` 条、跨会话召回 `0` 条、`reindex` `queued: 0`、新个人消息零入个人记忆；用户主动请求 `GET /knowledge-graph/personal` 仍可读既有条目且 `paused: true`；恢复后既有未忘条目立即恢复可召回 |
| **删除原消息（`source_deleted`）** | 物理删除唯一支撑原消息 `msg_pb10_del_001` | 触发 `F07` 级联失效，仅靠该原件支撑的派生记忆自动退出个人记忆与召回（`soleSourceDerivedMemoryRevoked: true`） |
| **忘掉这条记忆 + 重索引与冷重启零复活** | 对无来源手动条目与已分享的「琥珀网关」条目调用 `POST /knowledge-graph/personal/claims/:id/forget`；随后触发 `reindex` + 模拟 `kg-extract@v2-upgrade` 升级重抽，并完整关闭 NestJS + PGlite 基于同一 `pgDataDir` 冷重启后开新会话检索 | 无来源手动条目与带来源条目均成功忘掉；原对话消息正文完好保留（`originalChatMessageBodyPreserved: true`）；本人私聊来源条目与项目共享副本同步撤回；流水线升级重索引与冷重启后新会话检索均为 `0` 复活 |

## 3. 自动化测试与静态门控
- `pnpm --filter @repo/contracts run typecheck`：通过
- `pnpm --filter @repo/api exec vitest run --config vitest.kg-remediation-unit.config.ts`：`54/54` 通过（含 `pb10-memory-lifecycle.test.ts` 与 `recall-repo-guard.test.ts` `13/13`）
- `pnpm --filter @repo/api run typecheck && node apps/api/scripts/lint-permission-paths.mjs`：通过
- `pnpm --filter web exec vitest run tests/brain/pb10-memory-lifecycle-ui.test.tsx tests/brain/brain-screen.test.tsx tests/brain/about-me.test.tsx tests/brain/about-me-i18n.test.tsx tests/brain/share-to-project.test.tsx`：`41/41` 通过
- `pnpm --filter web run typecheck && pnpm --filter web run lint:design`：通过
- `cargo test --manifest-path crates/workspacex-core/Cargo.toml --test pb10_memory_lifecycle --test bilingual_and_local_brain`：`6/6` 通过
- 控制平面门控：`lint:root-router`、`lint:oss-secret-scan`、`lint-ui-prototyper-single-source`、`lint-contract-state-names`、`lint-rewrite-coverage.mjs --strict`、`lint-contract-route-coverage.mjs --strict` 全部通过
