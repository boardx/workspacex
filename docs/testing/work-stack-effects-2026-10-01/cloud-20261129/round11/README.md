# CLOUD-R11 证据附件

唯一任务账在[BACKLOG](../../BACKLOG.md)。此处只存原始证据与复现说明。

基线65b8da2a713e49a0bb8bce28e088845555c26156；受测应用5041828520bb577437b716cdc234b1ac89e03952。冻结后仅旧API测试标题措辞调整和派生库存/文档；应用、包和浏览器用例未改。

- runtime-final.log、runtime-summary.json：真实隔离运行组58/58；runtime/s086-registered-runtime.json含8份PG trial、实际产物、version/run ID及source/output哈希、跨提交人404、UDS信息；末条含8/8正式报告、G0–G4 pass、G5 NO_BASELINE、写回403和晋升409。eval原JSON位于evals/work-stack/S086/reports，保留首轮错误及未绑定Runtime的红灯。
- domain-summary.json、domain.log：21/21，其中D032新增7，其余14为治理/政策回归；既有roles/local-components内有差异化样本、Markdown和source-hashes。
- unconfigured-cli.log/.exit：正式默认CLI exit1、8 error；baseline-refusal.log/.exit：exit2，没有基线。不能将可信测试组合根绑定推广为所有生产Runtime已配置。
- machine-schema.json/.log/.exit：全200严格编译exit1；canonical skills-all/machine-schema/report.json标精确sourceSHA；生成输出reports不参与作者输入新鲜度，全部作者文件仍受比对。旧runtime索引STALE不伪造更新。
- native-build*.log：真实完整镜像构建失败链。最后ResourceExhausted/ENOSPC，Docker vfs多层复制；没有native容器、seccomp或D005产品正向通过。build-ca-provenance.json仅哈希。构建临时overlay只增加既有云端公有CA的BuildKit secret信任，仍验证TLS、运行镜像不内置该证书。
- cleanup-selected/final-cleanup-selected.json和cleanup-own-dag/final-cache-cleanup.log：限定本任务构建cache IDs，无全局prune，无原镜像删除。初次Web构建ENOSPC为0用例，保留browser-resource-failure.log。后续标准回归结果在browser.log及browser/。
- final-api-typecheck.log、web-typecheck.log、api-lint.log：exit0。运行使用仓库原isolation wrapper、合成身份/实际PG和对象库，无共享测试库冒用，无真实供应商。

复现：先原init，再使用本附件runtime.sh/browser.sh配合 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash <script>`；依赖已有离线PG/Redis/MinIO镜像。runtime可信端口只在测试组合根绑定。全schema脚本命令见machine-schema.log，期望非零必须保留。DOCKER_CONFIG/XDG/PATH等采用本云端已有工具路径，未记录任何凭据。

待续：合法财务基线与专业审查/正常平台操作者资格写回；完整安全native镜像与D005原生UI全链；D032全部精确依赖/正式入口/项目存储；S010用新不可变版本按原完整契约双包适配。未push/merge/deploy，未改生产授权，未接真实CRM或付费模型，未使用Mac/AIDT。

最终标准回归10/10，浏览器组总9.6m（含构建）；browser-summary.json为本轮2026-11-29T06起始，非旧轮结果。10份trace、145个原PNG（附件重复另计）在browser/。角色业务2/原64与治理候选4分开，不能合为正式6/64。
