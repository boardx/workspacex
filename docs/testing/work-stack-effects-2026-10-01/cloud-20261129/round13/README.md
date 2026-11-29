# CLOUD-R13 证据附件

结论与下一批只在[唯一BACKLOG](../../BACKLOG.md)维护。基线f5b4f9a28c664ccb67835bd78353c2e84846e108，受测应用/测试/套件冻结3cbeeedb133aee9742d5e22c013e039f0a2f8896；后续只改派生视图与证据文档。

- components-final.log / components-summary.json：最终9文件93/93。runtime-evidence/s010-dual-runtime.json：两个合成组织各7个正式Runtime样本、另各1范围拒绝，实际PG版本digest、UDS/L2、ObjectStore内容、读回/actor与tenant404、源G1/G2/G4机械通过与G0/G3/G5红灯、写回403/晋升409。14样本在2项集成测试内，不加成107测试。正式报告原JSON保留evals/work-stack/S010/reports，包括0/7的未绑定Runtime红报告。
- cases.jsonl的outputSample是实际观测的schema例子，独立判分只看字面assertions；原始样本来源文件在runtime-before-output-samples/s010-dual-runtime.json，哈希与原run/version在套件OUTPUT-SAMPLE-PROVENANCE.json。不是回填期望让错误通过，也不是独立基线。
- d001-d007-pending-migration.json：源pin原值与两个相同候选digest、破坏性输入差异、剩余工程与审批。未应用迁移、未验证角色业务、没有生产pin检查/切换。
- machine-schema.json/.exit：全200仍exit1；92源manifest/84ID/29suite/28个全源可编译ID，S010新2合约可编译、旧2仍红。库存不是正式可用清单。注册对象3且未绑定Runtime默认仍失败。
- d048-dependency-scope.json：原角色/工作流矩阵逐行来源；实际候选只做声明规则与控制的匹配和日期缺口，不调用正式Skills，不给法律/合规结论。
- d005-readonly-reuse-decision.json、sandbox-metadata.zip/.json、github-job-excerpt.log与原github-sandbox-job.log、sandbox-source-comparison.json：既有GitHub构建线索只读核实；ZIP hash已核，92文件相同。小ZIP与manifest字节不等于OCI层大小；VFS充分性未知、浮动base二进制未核、宿主native probe未做，未拉取/运行镜像、无ACR写入/费用/新权限/DevApp请求。下载的只是GitHub metadata ZIP；临时签名URL没有写入仓库。
- preserved-byte-proof.json：旧S010/S086、旧packs、官方role pin、资格规则与baseline以及sandbox全部不改。source-level GitHub读取不触发工作流；读取历史AIDT提交元信息不恢复AIDT任务。

复现：原init.sh；用components.sh、browser.sh配合 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash <script>`，仅自己的缓存基础镜像与独立栈。API/Web typecheck及API lint日志exit0。首次测试错误和较早不完整/中间结果保留，不能用它们替代final日志；test work元数据类型、resetOrgs签名及SQL列名修正不涉及生产或迁移。源码与作者文档检查空白，原始证据保持字节并单独SHA256SUMS。

最终标准浏览器12/12（原11回归+新D0481）、0 flaky/skipped，12份trace与169个原PNG（含附件重复）。D048普通项目成员真实UI产生三份不同原生产物各version1、刷新同版、无项目权限管理员拒绝及PG审计；没有称完整角色。截图已实际查看。
