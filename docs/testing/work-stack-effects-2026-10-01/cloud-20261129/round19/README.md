# R19：收入运营、学习体验与 D003 审批后撤权边界

此目录只作为唯一 BACKLOG 的证据附件。基线 5856496028d40db5e3b3c6ff30fd0c370a2ae6b6，首轮冻结 3ae863133a176af4eb2c97c422a0b57c2aaf044c，运行源码冻结 7feb2393283362631d096568a8f56e8ae0faf985，显式夹具/测试冻结 6501465a73783e2d0c2cfecc7efc6c288cd020e3。沿用原云端工作分支，不占 Mac；无推送、合并、发布、生产操作、真实租户、CRM/LMS、开通资源或付费模型。

D045 原合同为 CRM、漏斗、流程、预测、效率。本次普通成员 `/agent` → `/work-stack/revenue` 是合成候选试运行：按快照与截止日对开放商机归类，逾期、期外、未知日期和丢单单列；概率是显式声明的基点假设，不推断概率。每币种独立计算分×基点精确分子，不跨币种换汇，不逐行先舍入。USD 开放10000分×5000基点=5000分，加上单列的快照已赢2000分；改7500基点只改变开放加权金额为7500分，EUR逾期不挤进未来期内预测。未知依据或不完整快照不补零；已赢快照不冒充期间收入、会计确认或可信预测。非法日期、未来已赢、重复、超安全整数乘积拒绝。

D047 原合同为学习目标、内容、活动、评估。本次普通成员 `/agent` → `/work-stack/learning` 是声明六级认知层级的设计覆盖检查：目标apply权重3、remember权重1，共享apply活动30分钟；目标1测评remember则低于目标，声明对齐权重1/4=25%，换成apply后4/4=100%。每目标权重一次，重复测题不加权，同一活动多个目标仅计时一次。未知目标/证据层级、缺活动/评估分别保留，不创造成绩、通过率或真实学习效果。悬空/重复目标引用与无效层级拒绝，无LMS写入或学员外发。

两者复用现有项目ACL、Files/PG/ObjectStore、不可变run.json与真实generated审计，独立源、adapter和lock摘要。creator=user、agent_run_id=null，不捏造Agent/Skill执行。原始角色合同还要求正式Agent身份/版本、真实Skill/Workflow、角色路由/交接/KPI、所有所需门，当前不满足；逐项依赖及精确缺口见strict-dependency-readiness.json。没有用组件替代所需专业Skill，也没有把候选作为正式角色。

正式线选D003：在7运行源码定义与15候选中，D003已有真实测试安装、W029@2四审批/原生PRD持久化与回读，适合独立验证实际写权限撤销；D002的普通成员W001也是受控正向证据，未声称存在客观排名。formal-role-selection.json列出选择依据、现有精确源依赖与各项原合同缺口。本次新增从真实产品角色入口启动W029，在prd_gate等待时通过真实管理员设置UI撤销artifact.write，再正常确认审批，要求现行逐次重查阻止persist；没有改授权实现、角色政策或门槛。模型生成仍是明确标注的回环，不能作为真实模型、专业质量或Skill G3/G5证据；测试组织管理员执行合法测试职责不等于普通成员通过。

S010不重复R18准备/替身测试：最小解锁仍是既有合法安全原生沙箱、完整默认安全探测、可证明VFS余量、正常execute审批、实际方法输入/运行/输出staging与私有回复回写验收。没有新增容量、隔离或已授权运行路线的证据，因此实际方法/业务回写仍未验证；不改seccomp、准入表、白名单或生产pin。D005同样没有重建或拉取镜像。辅助503、S003逐版本G5、S169与S086独立基线沿原缺口保留。

首轮API类型检查发现新增错误分支返回了字符串而不是既有reasonCode包装；已修正。该失败原日志保留，不能将初次检查称通过。

实际另跑S067源资格门exit1：G0/G1机械通过，G2因summary非JSON Schema关键字失败，G3缺注入/拒绝正式用例，G4缺suite，G5因前置失败拒绝。该报告不是对任一其它精确版本的资格；不改已发布包、正式门或审批。

第二轮浏览器21通过/1失败/2未运行：D045实际拒绝正确，断言误期待D046错误码；修正D045/D047测试码，不放宽拒绝。复核另外发现清空概率框会被Number转换为0，已改为null，并在最终D045真实UI用例直接清空输入、断言持久化probabilityBps=null与unknown-incomplete。最终代表性同提交回归为D005安全边界1、D002/W001与D003拒绝2、D003/W029正向1、D0451、D0471、新D003撤权1，共7项；初轮24项的实际结果另存intermediate，不能称24/24。

第三轮代表套件4通过/1失败/2未运行：D045在项目列表等待超时，缺此前由D063用例提供的合法合成项目成员前置。新增候选测试工具通过现有项目负责人的普通成员管理API查询/必要时添加同一合成组织成员，核实member且非host，再用独立普通成员会话执行业务；不改生产或产品权限判据。原失败保留在final-precondition-failure（退出1）。重试仍7用例，setup expect不另计数。新的编译缓存只复制到本轮独立目录；next build/类型检查完整执行，不共享服务，不修改产物代理目标，见compiler-cache-reuse.json。

最终测试冻结6501465a73783e2d0c2cfecc7efc6c288cd020e3（运行源码与7feb相同，修测试前置及独立缓存复制）。同一冻结真实浏览器7/7，0 skipped/flaky/unexpected：D005无授权工具拒绝1、D003/W001拒绝与D002/W001受控正向2、D003/W029受控正向1、D0451、D0471、D003实际撤权控制1。7份trace、131个原PNG（含附件重复），已人工核图。D045图示USD已赢快照2000分/开放加权5000分，改概率得7500，空概率真实保存null；D047图示低层级评估、声明权重1/4=25%，改层级4/4=100%，未知保留。两者各三份独立不可变产物、普通成员、原生Files回读、真实generated审计和拒绝均通过，仍是未安装/未资格通过候选。

D003新增真实控制证据已通过：真实UI撤销artifact.write，四个合法测试管理员gate决策均approved；实际effect gateway在persist前拒绝capability_exceeds_side_effect_cap，真实PG persist执行回执0、effect_blocked事件存在，API无文件输出，刷新同一blocked_permission投影。D003/W029执行actor仍为测试组织管理员，生成上游仍回环；这不是普通成员正向、专业质量、S067 G3/G5或完整角色验收。formal-role-selection.json、D003-revocation-receipt.json和逐角色派生formalControlEvidence同源可查。

API组件20/20于3ae冻结执行，API/契约/Skill字节至最终650完全相同（api-source-equivalence.json），不伪称命令在后续提交重新运行；初轮20与复验20重叠不累加。API typecheck/lint、最终Web typecheck/完整build、证据设施12/12、库存--check、角色生成/--check各exit0。正式S067源门exit1；未跑全200 Runtime。首次浏览器启动超时零执行、第二次21过/1错误断言/2未跑、第三次4过/1缺成员前置/2未跑均保留原日志/summary/trace，不能报24/24，也不与最终7相加。

分母对账：7运行源码定义+40仅规格+17候选入口=64，受控候选旅程17；原受控业务2和历史聊天7分列。完整正式0/64、真实外部0、发布0。200 Skills仍0PASS/56FAIL/28BLOCKED/116未实现，92manifest/84唯一来源/29套件/3注册是另一个库存口径。可交本地评审测试分支，不可发布。原12390756分支保留，本轮隔离栈清理，无Mac、推送、合并、部署、生产授权或外部CRM。

下一切片优先S067有效自包含合约的新候选版本与正常导入/旧版共存、现行正式套件/真实执行器的可独立门，原1.0.0和生产pin不改；合法独立基线/人类资格不具备时保留红灯。D003再补普通成员在现有允许Workflow的实际入口/资源隔离、真实运行精确依赖回执；D003/W001的既有拒绝不改政策。角色线可按原合同核D049需求与验收追溯（W052/W029/W009/W055，S018/S014/S063/S012/S141/S162）、D050流程瓶颈与交接损耗（W055/W059/W052/W056，S018/S011/S156/S162/S148/S164）；不得以相同模板或未资格依赖标正式。S010原生真实方法/私有写回、D005容量与隔离、S086独立基线和辅助503继续按原具名缺口。


复跑入口（仓库根目录、已有本地PG/Redis/MinIO镜像与工具）：设置当前云端PATH、XDG_DATA_HOME、XDG_CACHE_HOME、DOCKER_CONFIG和PLAYWRIGHT_BROWSERS_PATH后，运行 `pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round19/browser-final.sh`。不设置WORK_STACK_BROWSER_BUILD_CACHE_SEED即完整新建编译缓存；browser-retry.sh保留本次实际优化命令，其旧seed是临时缓存，不是复跑依赖。组件同理运行components.sh。所有服务均回环、独立合成测试库，wrapper负责清理。

用户新增64角色持续目标已建立托管迭代任务：按小时检查同一云端并从干净检查点续接；在途开发/测试、工作区非干净或无法确认空闲时只读跳过，不并发覆盖。只有全部64满足授权范围内全部真实开发/发布前技术标准才报告一次交付并暂停，原fullRoleAcceptance标准、未授权人类批准/发布仍保留。创建和排程成功不等于未来执行成功，见continuation-loop.json。仓库协调tick实际exit1因COORD_GATEWAY_URL缺失，未宣称获得权威租约；不为此新开资源。


R19执行计划终态（64角色目标仍在进行）：

```mermaid
flowchart LR
 G([64角色开发与严格验收]) --> A[核实原合同与基线]
 A --> B[实现D045与D047独立业务]
 B --> C[接入成员入口和持久化]
 C --> D[验证D003实际撤权控制]
 D --> E[冻结代表性回归]
 E --> F[封存本地证据]
 F --> N[推进S067与后续角色]
 classDef todo fill:#e5e7eb,stroke:#6b7280,color:#111827
 classDef doing fill:#fde68a,stroke:#d97706,color:#111827
 classDef done fill:#bbf7d0,stroke:#16a34a,color:#111827
 classDef tested fill:#ddd6fe,stroke:#7c3aed,color:#111827
 classDef blocked fill:#fecaca,stroke:#dc2626,color:#111827
 class G doing
 class A tested
 class B tested
 class C tested
 class D tested
 class E tested
 class F tested
 class N todo
 %% evidence A: init.log; strict-dependency-readiness.json
 %% evidence B: components-summary.json 20/20
 %% evidence C: browser-summary.json; member fixture; independent artifacts/audits
 %% evidence D: D003-revocation-receipt.json
 %% evidence E: browser-summary.json 7/7 at6501465
 %% evidence F: SHA256SUMS; final-source-and-cleanup.json; git diff --check
```

6项R19步骤已测试；64目标进行中，下一切片未开始。整体正式验收未通过，不可发布。
