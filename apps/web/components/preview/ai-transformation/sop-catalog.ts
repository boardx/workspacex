import { sessions } from "./sessions";
import { prompts, boards } from "./fieldbook";
import type { Role } from "./model";

// The ten workshop definitions remain authoritative for their methods and deliverables.
export type Step = {
  title:string; owner:Role; reviewer:Role; consult:string; input:string; method:string;
  ai:string; limit:string; output:string; fields:string; gate:string; rework:string; hours:number;
};
type ModuleSpec = {
  name:string; requires:number[]; trigger:string; steps:[Step,Step,Step];
};
const definitions:ModuleSpec[] = [
  {
    name:"明确委托", requires:[], trigger:"客户希望改变一项服务结果",
    steps:[
      {
        title:"锁定受益人与损失",owner:"advisor",reviewer:"business",consult:"发起人、一线、财务",hours:2,
        input:"客户投诉样本、当前目标和统计窗口，来源标明部门与日期",method:"追问最近一件返工对客户的实际影响，分别写出业务变化与替代解释",
        ai:"从匿名片段归纳损失，列出相反例子",limit:"不得从个案推算全量收益",
        output:"问题陈述",fields:"岗位、触发、损失、受益人、非 AI 选项",
        gate:"业务负责人能说清谁会受益，保留不采购 AI 的改法",rework:"回一线补最近一次失败，只委托诊断"
      },
      {
        title:"限定用途与资源",owner:"business",reviewer:"it",consult:"数据负责人、发起人",hours:4,
        input:"问题陈述、系统目录、预算和授权期限",method:"逐项划定可读字段、可用工具、截止日及停止权，写清谁能撤销",
        ai:"检查权限矩阵空格",limit:"不得自行扩大用途或访问原件",
        output:"委托边界表",fields:"允许动作、禁止动作、预算、失效日、撤销人",
        gate:"IT 用一项禁止动作反查，确实落在范围外",rework:"只保留合成演练，交数据负责人核准范围"
      },
      {
        title:"签收本期约定",owner:"advisor",reviewer:"business",consult:"咨询合伙人、财务、客户 IT",hours:2,
        input:"问题、委托边界表与现有指标口径",method:"冻结目标、对照、质量下限、交付节奏和退出条件",
        ai:"列出预算与目标的冲突",limit:"不得代签或承诺业务收益",
        output:"本期项目章程",fields:"负责人、分母、目标、护栏、复核日、退出",
        gate:"客户逐项复述决定权与叫停条件，记录异议",rework:"收窄本期承诺，未获授权的工作暂停"
      },
    ]
  },
  {
    name:"现场诊断", requires:[1], trigger:"委托生效，现场允许观察",
    steps:[
      {
        title:"还原最后一次返工",owner:"ops",reviewer:"fde",consult:"一线、服务对象",hours:4,
        input:"获准的工单编号、当事人同意和脱敏时间线",method:"跟完正常单与异常单，按时间记下等待、转派、复制和返工",
        ai:"把获准片段整理成时间线并标注缺口",limit:"不能将口述当日志，不能评价个人绩效",
        output:"现场旅程",fields:"事件、动作、时间、原话来源、待证假设",
        gate:"当事人复述一致，观察与推断分列",rework:"追加夜班或例外访谈，允许当事人更正"
      },
      {
        title:"核验系统轨迹",owner:"fde",reviewer:"it",consult:"系统管理员、数据负责人",hours:4,
        input:"现场旅程、只读事件号和系统时区",method:"用同一事件配对操作和日志，列出不一致及无法验证处",
        ai:"对时、标出缺失记录和版本冲突",limit:"不能补造不存在的事件",
        output:"证据对照表",fields:"证据编号、时间差、版本、权限、置信来源",
        gate:"客户 IT 能从原系统独立定位或标记未知",rework:"保留争议，向系统负责人补查，缺失不按零算"
      },
      {
        title:"冻结基线口径",owner:"advisor",reviewer:"business",consult:"财务、运营主管",hours:4,
        input:"已核实的事件对照、样本窗口和异常原因",method:"分层计算中位耗时、复开率与转接负荷，记录排除规则",
        ai:"检查分母、重复事件和极端值",limit:"不得自动删除慢单",
        output:"指标字典",fields:"定义、单位、分层、分子分母、样本、来源日期",
        gate:"另一个人复算得到一致结果，未知项单列",rework:"退回数据负责人，重抽样并保留原口径"
      },
    ]
  },
  {
    name:"组织权责", requires:[1], trigger:"能够调动实际岗位与排班",
    steps:[
      {
        title:"拆出关键判断",owner:"advisor",reviewer:"ops",consult:"班组长、员工代表",hours:3,
        input:"委托边界、现行岗位说明和一件例外",method:"逐段分解准备、执行、判断、复核、升级，找出隐形人工",
        ai:"标注无主动作与重复复核",limit:"不得决定裁撤岗位",
        output:"岗位动作表",fields:"岗位、判断、输入、裁量权、申诉入口",
        gate:"一线能指出拒绝 AI 的位置，班组长确认",rework:"再跟一次班，补上实际接手人"
      },
      {
        title:"演练容量与替补",owner:"ops",reviewer:"business",consult:"排班、人力、客户 IT",hours:2,
        input:"动作表、峰值来件、每单复核分钟和当班人数",method:"用班次容量工具模拟主管缺席与需求翻倍",
        ai:"计算缺口并给出限量方案",limit:"不能替主管排班或默许加班",
        output:"班次容量表",fields:"来件、工时、可用分钟、缺口、替补、暂停线",
        gate:"峰值有明确上限，夜班有可到岗的替补",rework:"减小范围或增援，未落实前不试点"
      },
      {
        title:"明确停止与恢复权",owner:"business",reviewer:"it",consult:"运营、风险负责人",hours:3,
        input:"岗位动作表、容量上限和事故响应制度",method:"逐项指定执行者、唯一裁决人、知会人和恢复条件",
        ai:"找出自批、无人接手和冲突授权",limit:"不能自行仲裁跨部门异议",
        output:"决策权表",fields:"动作、负责人、独立复核人、升级时限、恢复人",
        gate:"主管和 IT 分别演示叫停，不能单人自批恢复",rework:"争议交发起人裁定，停在人工流程"
      },
    ]
  },
  {
    name:"选择场景", requires:[2], trigger:"需要在多个机会间分配资源",
    steps:[
      {
        title:"汇集机会与替代方案",owner:"fde",reviewer:"ops",consult:"一线、业务分析师",hours:2,
        input:"已确认的基线、返工片段、现有流程办法",method:"按服务对象而非系统功能归并机会，列出流程简化和非 AI 选项",
        ai:"聚类相似问题并保留少数案例",limit:"不能抹去低频高损失事件",
        output:"机会卡集",fields:"问题、频次、损失、现有做法、替代方案",
        gate:"一线能把每张卡指回原事件",rework:"找不到事件的卡转为待研究"
      },
      {
        title:"比较投入与风险",owner:"advisor",reviewer:"business",consult:"财务、IT、风险负责人",hours:3,
        input:"机会卡、可动用人日和既有系统可行性",method:"按收益、证据强度、可逆性和失败代价分开比较",
        ai:"做成本与采用率敏感性推演",limit:"不得替客户分配预算",
        output:"取舍记录",fields:"方案、上限、风险、证据强度、选择理由",
        gate:"说明收益假设变化后名次是否反转",rework:"高风险低证据只做纸样或暂缓"
      },
      {
        title:"选定最小验证范围",owner:"business",reviewer:"ops",consult:"发起人、FDE",hours:2,
        input:"取舍记录、服务范围和试验资源",method:"圈定岗位、队列和对照对象，把不做事项逐条说清",
        ai:"生成验证清单和反证问题",limit:"不把落选事项排入实施",
        output:"场景清单",fields:"入选项、未选项及原因、预算、停止线、场景主责",
        gate:"承接班组能解释为什么试、何时停止",rework:"未获承接承诺就缩为诊断结案"
      },
    ]
  },
  {
    name:"共创分工", requires:[3,4], trigger:"受益岗位、决策权和试验范围明确",
    steps:[
      {
        title:"演一遍正常与冲突工单",owner:"fde",reviewer:"ops",consult:"一线坐席、班组长",hours:2,
        input:"入选场景、岗位决策权表、脱敏普通单与冲突单",method:"先让坐席重放，再让主管缺席，沿蓝图标出分歧",
        ai:"比较首条命中、全转人工与先查冲突",limit:"不可代替坐席裁决或发送答复",
        output:"人机服务蓝图",fields:"前台动作、后台判断、停止信号、接手与替补",
        gate:"坐席能拒绝错误草稿，主管缺席仍有明确接手人",rework:"退回 FDE 修改异常路径，责任争议回看决策权表"
      },
      {
        title:"约定最小委托动作",owner:"it",reviewer:"business",consult:"FDE、数据负责人",hours:3,
        input:"蓝图、政策版本和允许使用的数据字段",method:"逐步写明读取、生成、拒绝、工具权限与超时行为",
        ai:"检查范围不一致并生成负面用例",limit:"不能为自己申请写回权限",
        output:"人机任务契约",fields:"输入类型、允许工具、禁止写回、例外、超时、日志",
        gate:"业务能解释每个例外由谁处理，敏感输入不外发",rework:"撤销有争议工具，仅保留人工路径"
      },
      {
        title:"让一线反向演示",owner:"ops",reviewer:"fde",consult:"新员工、值班替补",hours:2,
        input:"任务契约、纸样、正常与冲突案例",method:"不给操作提示，请新人演一次拒绝、转接和恢复",
        ai:"按事件归纳卡点，区分不会用与实现错误",limit:"不能在盲演中提示答案",
        output:"已复演方案",fields:"契约版、例外、误用点、验收样例、改动说明",
        gate:"当班与替补都能解释不能做的动作",rework:"误用先改提示，越权先改契约再重演"
      },
    ]
  },
  {
    name:"工程验证", requires:[5], trigger:"已确定哪些判断必须交给人",
    steps:[
      {
        title:"限定测试数据",owner:"it",reviewer:"business",consult:"数据负责人、合规、FDE",hours:3,
        input:"已复演方案、字段清单和使用许可",method:"分开开发样例与客户保管的盲例，登记用途、保留期及销毁人",
        ai:"按白名单检查字段缺口",limit:"不能读盲例答案或把原件带出客户环境",
        output:"测试授权清单",fields:"数据集版本、用途、脱敏、有效期、保管人",
        gate:"数据负责人核实最小字段与回收路径，业务确认用途",rework:"改用合成数据，过期授权需重新取得"
      },
      {
        title:"跑通最小改动",owner:"fde",reviewer:"it",consult:"客户工程师、运维",hours:6,
        input:"授权清单、任务契约、基线版本与失败事件",method:"在隔离环境只改一处，按相同事件跑新旧规则，保留差异",
        ai:"在许可范围内回放并归类异常",limit:"不能部署、改预期或将可见结果当作审计",
        output:"工程切片",fields:"版本、输入摘要、预期、实际、日志引用、回退点",
        gate:"客户 IT 无提示复跑一致，越权、冲突、缺证区分记录",rework:"失败回改动，日志缺失回系统，缩范围必须披露"
      },
      {
        title:"冻结盲测与停用标准",owner:"fde",reviewer:"it",consult:"运营、风险负责人",hours:3,
        input:"工程切片记录、保留盲例与现场例外",method:"锁定判分规则、分层样本、停止阈值和错误处理，保留未覆盖项",
        ai:"为公开用例提出反例和边缘情形",limit:"不能看到盲例标签或运行后改阈值",
        output:"评测包",fields:"镜像版本、盲例保管、规则、排除项、停止标准",
        gate:"第三人能按同一版本重跑并分辨失败与缺证",rework:"换版本重建评测包，旧结果只作历史"
      },
    ]
  },
  {
    name:"试点决策", requires:[2,6], trigger:"技术边界已验证，需要判断是否改善业务",
    steps:[
      {
        title:"预先登记对照试验",owner:"advisor",reviewer:"business",consult:"财务、运营、FDE",hours:3,
        input:"评测包、基线字典、目标班组与知情说明",method:"先登记分组、周期、样本质量、保护指标与中止条件",
        ai:"检查分组差异与可能混杂因素",limit:"不能以事后最优子组替代预先范围",
        output:"试验协议",fields:"人群、对照、窗口、主指标、护栏、停点",
        gate:"业务接受人工对照与异常处理规则，结果未知时冻结",rework:"样本不够只做探索，延长观察或缩小结论"
      },
      {
        title:"并列体验和系统证据",owner:"ops",reviewer:"it",consult:"独立质检、客户工程师",hours:6,
        input:"试验协议、脱敏配对记录、独立日志",method:"一线盲演，IT 分别核验输出、人工接手、实际写回与审计",
        ai:"对照总耗时、异常率、缺失率和人工负荷",limit:"不能把缺失填零，不能从小样本宣称因果",
        output:"双轨证据表",fields:"样本数、失败、缺证、接手时长、质量、对照差异",
        gate:"业务样例与系统日志可配对，未配对项单列",rework:"出现越界即停，缺证补查，未解决不提交为通过"
      },
      {
        title:"做出去留决定",owner:"advisor",reviewer:"business",consult:"发起人、财务、客户 IT",hours:2,
        input:"双轨证据、维护成本、例外与排除项",method:"分别写继续、改造、停止的依据，客户选定范围和复核日",
        ai:"列出证据薄弱处和结论不能外推的范围",limit:"不能宣布上线或确认节约现金",
        output:"试点结论",fields:"结论、适用范围、风险、未决项、责任人、期限",
        gate:"业务确认结论，客户 IT 的保留意见进入下一步",rework:"不达标就停止或另立试验，不自动进入放行"
      },
    ]
  },
  {
    name:"限定放行", requires:[7], trigger:"客户选择申请限定验证",
    steps:[
      {
        title:"冻结放行申请",owner:"advisor",reviewer:"business",consult:"一线主管、风险负责人",hours:2,
        input:"获准继续的试点结论、版本指纹与影响清单",method:"确认本批对象、单量、有效时间、停止条件和支持人",
        ai:"对照试点范围列出新增风险",limit:"不得放大样本结论或代业务签认",
        output:"业务签认包",fields:"版本、上限、时间窗、例外、影响、业务签认",
        gate:"业务对固定版本明确同意，退回和未回应都不能启动",rework:"修改后新建一版，旧批意见保留但不沿用"
      },
      {
        title:"独立验证回退",owner:"business",reviewer:"it",consult:"运维、值班替补",hours:3,
        input:"业务签认包、恢复脚本、监控点及演练记录",method:"由客户 IT 核对同版指纹并在隔离环境演练切回人工",
        ai:"列出缺少的依赖与演练证据",limit:"不能自行解除暂停或签技术意见",
        output:"同版技术回执",fields:"业务版号、演练耗时、监控、恢复人、技术结论",
        gate:"业务与技术签认指向同一版，恢复路径可执行",rework:"任一方退回即冻结，改动使两方重签"
      },
      {
        title:"核对首批运行结果",owner:"it",reviewer:"ops",consult:"业务责任人、值班人",hours:4,
        input:"两份同版回执、获准窗口、首批运行日志",method:"由客户在其环境限量执行，运营核查首件、异常、回退和通知",
        ai:"只读汇总执行回执和偏差",limit:"不得发起生产执行或恢复服务",
        output:"运行与恢复记录",fields:"执行号、实际范围、异常、停用或回退、结果",
        gate:"运营能证明实际批量在上限内并确认接管值守",rework:"异常按约停用，保持人工，未恢复不得转交"
      },
    ]
  },
  {
    name:"客户接管", requires:[8], trigger:"客户准备在没有 FDE 的情况下运行",
    steps:[
      {
        title:"移交运维资产",owner:"fde",reviewer:"it",consult:"管理员、知识负责人",hours:4,
        input:"获准运行记录、配置、测试、数据字典与依赖",method:"逐件核对客户持有权、维护权限、到期凭证和替代工具",
        ai:"标出失效链接和供应商依赖",limit:"不得把密钥或客户资料复制到方法库",
        output:"资产清册",fields:"版本、位置、归属、维护人、访问测试、替代办法",
        gate:"客户独立取得资料并能在无顾问账号时使用",rework:"缺权限补授权，缺可维护版本拒收"
      },
      {
        title:"无提示接手演练",owner:"ops",reviewer:"it",consult:"新员工、夜班替补",hours:4,
        input:"资产清册、未知故障和恢复目标",method:"FDE 旁观，客户排错、恢复、验证，主管缺席再做一次",
        ai:"结束后整理错误步骤和求助次数",limit:"演练中不得暗示答案或替操作者完成",
        output:"岗位演练回执",fields:"操作者、耗时、提示次数、失败点、替补结果",
        gate:"原岗与替补均独立完成，关键动作可复查",rework:"有提示即标为带教，换盲例再测"
      },
      {
        title:"确认接管与撤权",owner:"it",reviewer:"business",consult:"运营、采购、项目顾问",hours:3,
        input:"演练回执、未决风险和外部账号清单",method:"核实维护责任与例外，逐项回收顾问授权并验证失效",
        ai:"比对未收回的授权和留存清单",limit:"不能代客户撤权或将未结风险隐藏",
        output:"接管确认单",fields:"资产归属、遗留项、撤权凭据、服务人、复盘日",
        gate:"客户能独立维护，外部访问核验已失效或有批准的限期例外",rework:"保留有期限的补交任务，不把带教记录当验收"
      },
    ]
  },
  {
    name:"复盘价值", requires:[9], trigger:"客户已独立接手，进入约定复盘日",
    steps:[
      {
        title:"复核持续采用",owner:"ops",reviewer:"business",consult:"员工代表、服务对象",hours:3,
        input:"接管记录、基线口径与第 7、30、90 天运行数据",method:"按岗位和班次拆分实际采用、弃用、异常和复开",
        ai:"归纳漂移与长尾反馈，标注低样本",limit:"不得给个人做绩效排名",
        output:"运营观察表",fields:"窗口、合格总量、采用数、质量、投诉、求助数",
        gate:"能定位弃用原因，未触达群体不算拒用",rework:"回访低采用岗位，质量恶化先缩小范围"
      },
      {
        title:"复算实际净价值",owner:"ops",reviewer:"business",consult:"财务负责人、成本会计",hours:3,
        input:"观察表、财务确认的工时率、模型和持续支持成本",method:"用获准汇总核算机会价值与实际现金，试算采用量减半",
        ai:"计算敏感性区间并列出漏项",limit:"不能把释放工时计作已兑现现金",
        output:"经营价值账",fields:"周期、工时、返工、持续成本、净值、假设",
        gate:"财务独立复算，避免重复计入省时和减员",rework:"数据不可得时列未知，不承诺投资回报"
      },
      {
        title:"决定是否复制",owner:"business",reviewer:"ops",consult:"发起人、下一团队、方法负责人",hours:2,
        input:"价值账、分组差异、保留意见与方法复用许可",method:"选择维持、调整、停止或另立新范围，列明接手人和再看日期",
        ai:"提炼去标识的候选模式和适用条件",limit:"不得跨客户复制原件或沿用旧授权",
        output:"再投资决定",fields:"适用条件、决定、负责人、期限、复用许可、下一验证",
        gate:"新团队能解释差异，跨项目复用只带授权方法",rework:"新环境重做委托与基线，停用保留恢复和通知记录"
      },
    ]
  },
];
export const catalog=definitions.map((d,index)=>({
  ...d,id:index+1,activity:sessions[index]!,board:boards[prompts[index]!.board]!,boardIndex:prompts[index]!.board
}));
export const spec=(id:number)=>catalog[id-1]!;
export const code=(n:number)=>String(n).padStart(2,"0");
export const stepID=(module:number,index:number)=>code(module)+"."+(index+1);
