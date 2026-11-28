# CLOUD-R2 evidence and session handoff

五轮状态继续以[原BACKLOG](../../BACKLOG.md)为准，本目录仅存第二轮具体证据。

基线：5fce21c59607ac026466f83086ba76039a863533；同一云端worker/cloud-digital-human-five-rounds-20261128，不重跑Mac、不推远端。

候选S169@1.0.0的本地sha、包坐标/许可证声明及不满足官方准入的原因见candidate-check.json；没有验证上游许可证字节、没有标verified。退路为D002详情发起W001 Workflow技术切片，并非直接执行S169，也不把Workflow规则当官方direct Skill准入。

实际变更：新增W001 v3必填question、保留v1/v2；研究简报版本按Workflow发起用户归属（AI来源仍保留）；只对publish已成功的简报启用不可变文件回读，分发门待处理仍with_holds；现有Saved文件组件显示研究简报。模型适配仅在本地loopback脚本的W001请求分支，明确synthetic Atlas材料/低置信度，不修改生产执行器/门/权限/G5规则。

命令环境：Node22.23.5/pnpm9.15.0，PATH=/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin:$PATH；DOCKER_CONFIG=/workspace/.tooling/docker，PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers。

- ./init.sh（ELECTRON_SKIP_BINARY_DOWNLOAD=1及workspace缓存）：exit0，基础快速检查通过。
- 专项首次：3文件19通过/1失败，测试误写creatorId，应为pinnedBy；修正后20/20。首次APItypecheck exit2，unknown未收窄；改为isContentSkillRequest类型谓词后exit0。
- 增加发布后读回/草稿不返回/损坏拒绝后21/21；扩大共享读回回归至W029/探索后5文件37/37，标准isolation+真实PG，新栈清理成功。命令见workspacex-r2-components.sh。
- API最终typecheck exit0；API/Web完整lint exit0；Web最终typecheck运行中。
- 浏览器首跑：标准隔离栈、生产Next build，在类型检查阶段exit1，0测试；测试跨包导入migrationConfig意外把cloud-deploy带入Next检查，报ProcessEnv缺NODE_ENV，移除该跨包导入后重跑。该失败不计产品PASS。
- 浏览器第二次：标准isolation+workspacex-r2-browser.sh，独立research配置和结果目录，运行中。目标为普通成员从D002目录/详情发起v3，G1本人确认，G2独立组织管理员确认，经过真实固定Skill读取/ModelContentSkillRunner/原生文件与PG，再停在分发门；没有分发审批或外发。

辅助追问503/uptime probe单列原BACKLOG的CLOUD-R2-FOLLOWUP，未诊断、未报PASS。真实模型专业质量未验。新浏览器有真实失败则保留错误/截图/trace再定位，不按单元数代替完整旅程。
