# 深度研究交接

## 2026-12-30 · #8903

研究 PDF 已按格式区分渲染缓存。验证旧报告时请在部署新 API 后重新进入报告并生成 PDF，已下载的文件不会被替换。回归入口为 `pnpm --filter @repo/api run test:report-files-unit`，其中角标用例同时检查绘制位置和真实 PDF 提取内容。未进行生产部署。
