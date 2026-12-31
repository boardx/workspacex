# PB09 —— 让本人用一句话维护个人档案（M1 · P0 · Refs #8942）

## 验证命令

```bash
pnpm --filter @repo/contracts run typecheck
pnpm --filter @repo/api exec vitest run --config vitest.kg-remediation-unit.config.ts
pnpm --filter @repo/api run typecheck && node apps/api/scripts/lint-permission-paths.mjs
pnpm --filter web exec vitest run tests/brain/pb09-personal-profile-ui.test.tsx tests/brain/about-me.test.tsx tests/brain/about-me-i18n.test.tsx tests/ui/kg-extraction-feedback-chip.test.tsx tests/ui/i18n-chat-memory-notices.test.tsx
rm -rf apps/web/.next && pnpm --filter web run typecheck && pnpm --filter web run lint:design
cargo test --manifest-path crates/workspacex-core/Cargo.toml --test pb09_personal_profile --test bilingual_and_local_brain
node scripts/local-bundle/verify-pb09-personal-profile.mjs
```

## 关键实测结论（见 `report.json`）

1. **严格离线沙箱（`sandbox-exec`）**：`https://1.1.1.1`、`https://registry.ollama.ai`、`https://files.workspacex.cn` 预检全部被内核阻断（`[EPERM]`），`lsof` 复核本进程与本机 `ollama`（`qwen3.5:4b-mlx`）非回环 TCP 套接字为 `0`。
2. **转述与假设语句拦截（`I-PB-5`）**：输入他人引号内第一人称（`客户王总在电话里说：“我的目标是月底结项…”`）与假设条件句（`假如我是财务负责人，我的目标是先把差旅预算砍半…`）后，第一人称自述泄露条数 `0`，自动复制入个人空间条数 `0`，且跨轮次上下文历史不会把上文引号内第一人称误抄到后续消息。
3. **原话可见、一键确认与一句话纠正**：
   - `getMessageExtraction` 下发原话 `excerpt` 与 `triState`；聊天反馈条 `ExtractionFeedbackChip` 与 `/brain`「关于我」`AboutMe` 均可查看原话摘录、一键确认或一句话纠正；
   - 第一人称个人约束（`我是华东交付组负责人` / `我不能在对外周报里提内部代号`）自动复制入个人空间（初始保持 `proposed / pending`，不冒充已确认），一键确认后升为 `accepted`；
   - 一句话纠正个人目标后生成 `accepted` 新条目，旧目标转入 `replaced`（`superseded`），新条目仍保留原对话 `excerpt` 来源。
4. **决定与同源支撑原因成对关联及冷重启跨会话召回（`D-PB-04 = Option A` / `I-PB-6`）**：
   - 同一人类消息中的 `decision` 与支撑原因 `fact` 自动建立 `supported_by` 边并成对复制入个人空间；
   - 完整关闭 `NestJS` 与 `PGlite` 并基于同一 `pgDataDir` 冷重启后，在全新个人会话中提问个人目标仅召回改写后的新说法（旧说法 `0` 命中）；提问决定（与「凌云网关 / 断网演练」零字面重合）时，决定与同源支撑原因 `fact` 一并联合召回。
