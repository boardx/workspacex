# 深度研究交接

## 2026-12-31 · #8928

发布 Web 后，打开有已保存章节的失败记录，分别验证「继续生成」和「从头重新生成」。检查提交期间保留正文、进入综合阶段后来源数仅在进度卡出现一次、最终校验后显示真实已答数。回归入口为 apps/web/tests/ui/research-retry-progress.test.tsx。本次仅修改页面，未触发线上重试。

## 2026-12-30 · #8913

部署 API 与 Web 后，在原报告页点「继续生成」检查未完成章节。无需重建项目或重置来源。线上只读快照确认了检索中断，未获取该次数据库错误码，未代用户重试。再现时按 traceId 看 final_persistence 的 SQLSTATE，禁止输出网页或数据库详情。回归入口为 `pnpm --filter @repo/api run test:research-unit` 与 Web 的 `guided-research-report-stream.test.tsx`。

## 2026-12-30 · #8903

研究 PDF 已按格式区分渲染缓存。验证旧报告时请在部署新 API 后重新进入报告并生成 PDF，已下载的文件不会被替换。回归入口为 `pnpm --filter @repo/api run test:report-files-unit`，其中角标用例同时检查绘制位置和真实 PDF 提取内容。未进行生产部署。
