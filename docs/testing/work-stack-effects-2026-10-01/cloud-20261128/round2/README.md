# CLOUD-R2 evidence and session handoff

五轮状态继续以[原BACKLOG](../../BACKLOG.md)为准，本目录仅存第二轮具体证据。

基线：5fce21c59607ac026466f83086ba76039a863533；同一云端worker/cloud-digital-human-five-rounds-20261128，不重跑Mac、不推远端。

候选S169@1.0.0的本地sha、包坐标/许可证声明及不满足官方准入的原因见candidate-check.json；没有验证上游许可证字节、没有标verified。退路为D002详情发起W001 Workflow技术切片，并非直接执行S169，也不把Workflow规则当官方direct Skill准入。

实际变更：新增W001 v3必填question、保留v1/v2；研究简报版本按Workflow发起用户归属（AI来源仍保留）；只对publish已成功的简报启用不可变文件回读，分发门待处理仍with_holds；现有Saved文件组件显示研究简报。模型适配仅在本地loopback脚本的W001请求分支，明确synthetic Atlas材料/低置信度，不修改生产执行器/门/权限/G5规则。

命令环境：Node22.23.5/pnpm9.15.0，PATH=/workspace/.tooling/npm/_npx/dfb3a9df98450982/node_modules/.bin:$PATH；DOCKER_CONFIG=/workspace/.tooling/docker，PLAYWRIGHT_BROWSERS_PATH=/workspace/.tooling/browsers。

- ./init.sh（ELECTRON_SKIP_BINARY_DOWNLOAD=1及workspace缓存）：exit0，基础快速检查通过。
- 专项首次：3文件19通过/1失败，测试误写creatorId，应为pinnedBy；修正后20/20。首次APItypecheck exit2，unknown未收窄；改为isContentSkillRequest类型谓词后exit0。
- 增加发布后读回/草稿不返回/损坏拒绝后21/21；扩大共享读回回归至W029/探索后5文件37/37，标准isolation+真实PG，新栈清理成功。命令见workspacex-r2-components.sh。
- API最终typecheck exit0；API/Web完整lint exit0；Web最终typecheck exit0。
- 浏览器首跑：标准隔离栈、生产Next build，在类型检查阶段exit1，0测试；测试跨包导入migrationConfig意外把cloud-deploy带入Next检查，报ProcessEnv缺NODE_ENV，移除该跨包导入后重跑。该失败不计产品PASS。
- 浏览器第二次：标准isolation+workspacex-r2-browser.sh，独立research配置和结果目录，运行中。目标为普通成员从D002目录/详情发起v3，G1本人确认，G2独立组织管理员确认，经过真实固定Skill读取/ModelContentSkillRunner/原生文件与PG，再停在分发门；没有分发审批或外发。

辅助追问503/uptime probe单列原BACKLOG的CLOUD-R2-FOLLOWUP，未诊断、未报PASS。真实模型专业质量未验。新浏览器有真实失败则保留错误/截图/trace再定位，不按单元数代替完整旅程。


第二次浏览器：生产Next构建成功，但Playwright CommonJS加载新spec时拒绝import.meta，exit1/0测试；已改createRequire的路径解析方式，标准入口`pnpm run verify:work-stack-research --list` exit0，准确发现1条测试后再启第三次。该错误属本轮测试接入问题，不写成产品回归。

受控适配器不仅替代模型回答，也提供S003阶段的合成materials；没有执行真实资料搜索。可证明的是固定版本Skill内容读取、生产内容执行器、Workflow门与持久化/回读接线，不是实际检索效果或专业研究质量。官方direct Skill与Workflow固定pin是两条既有机制。


## 本轮终态：真实阻塞，未完成浏览器切片

第三次：exit1，1条failed/0passed/0skip/0flaky；Playwright startTime=2026-11-28T15:58:57.849Z，503049ms（外壳8m34s）。生产Next编译/类型/静态页/启动成功，普通成员真实D002→W001v3表单提交HTTP201并确认G1；scope落库，search计费准入抛credit_required，reason=null，实例最终failed/stage_attempts_exhausted。浏览器等review_brief超时是该真实失败的后果。runner的额外error仅为max-failures=1停止提示，不是另一个已诊断根因。

只读快照credit-blocker-snapshot.json于库清理前取得，包含精确role/agentVersion、冻结5个Workflow Skill、事件、scope内容和G1回执，effect收据0。browser/trigger.json、scope-approval.json、projection.json来自真实trace网络记录；失败截图已实际打开检查。原始trace.zip已明确入库（约6.9MB），哈希见browser/trace-sha256.json，不再依赖临时结果目录保留。没有到G2，没有成功Skill产出、artifact或刷新成功，因此本轮NOT_COMPLETE/BLOCKED，不将37项组件检查升级为E2E通过。

候选S169的实际数据库门记录补齐：G0/G1 pass，G2 schema无效，G3缺拒绝/注入覆盖，G4无suite，G5 prior gate failed；channel仍candidate。candidate-check.json记录本地root SHA与实际已导入版本digest（两个不同分母），上游license字节未独立核验。不发布、不调整角色pending。

下一步由父任务接续同分支：先只读定位计费准入实际payer/上下文及现有合成fixture，不能直接断言余额不足，更不能关闭门、真实充值或写余额伪造前置。修好合法测试前置后，从新隔离库跑标准`pnpm run verify:work-stack-research`（云端镜像复用见脚本），补G2独立审核、5个Skill结果、原生版本与刷新。辅助503仍独立待核。

最终验证：5文件37/37组件、API/Web typecheck及完整lint均exit0；标准--list exit0；浏览器exit1。标准外壳已清理compose栈，Next自动生成的tsconfig include恢复。新代码本地起点8fb549aa18a3b5d8c3e26dcafdde76630848f7e3，后续仅修测试加载/留证；不推远端。
