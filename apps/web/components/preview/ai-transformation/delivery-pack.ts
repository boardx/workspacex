import { customerFor, fieldDetail, fileFor, limitFor, resultsFor, sectorChoices, sectorTitle } from "./sector-catalog";
import { industries, functions } from "./industry-catalog";
import { people, roles, type Role } from "./model";
import { spec } from "./sop-catalog";
import { list, planFor, problems, type Plan, type Task } from "./sop-model";

export const lodging=5;
const extension=industries[lodging-1]!;
type Detail={title:string;source:string;seat:number;act:string;assist:string;add:string;sample:string;check:string;failure:string};
function line(title:string,source:string,seat:number,act:string,assist:string,add:string,sample:string,check:string,failure:string):Detail {
  return {title,source,seat,act,assist,add,sample,check,failure};
}
// Only the industry delta lives here. The existing focus workshop owns 05.1–05.3.
const hotel:Record<string,Detail>={
  "01.1":line("定义客人真正等的结果","G01 · 柜台投诉摘要与退房耗时",2,"用客人原话重放两次追问，确认他在等准话",
    "并排整理住客、前台和客房部的损失","首次给出可靠答复的时点",
    "等了 18 分钟才知道能否延住。先试书面权益速查表，保留人工服务",
    "同时保留等待与误承诺，不能只优化首响","问候变快，客人仍要再问两次"),
  "01.2":line("只开放核对所需的四项资料","G02 · 会员字段表、顾问名单和访问期限",6,"核对等级、门店、适用日期、房态快照的使用范围",
    "找出不在许可表里的字段","访问到期点与撤权人",
    "仅用合成等级、门店、日期及房态。排除姓名、房号与行程。酒店 IT 可随时停用，资产移交后撤销",
    "拿掉个人行程仍能完成核对","测试表携带完整住店史"),
  "01.3":line("签定单店验证边界","G03 · 客诉记录与项目上限",7,"把等待改善与新增调房成本放在同一张表",
    "列出降低等待与增加误转的矛盾","人工对照与叫停权",
    "单店单渠道，对照权益速查表。等待中位数目标 ≤10 分钟，未经核实承诺须为零。四周后复核，品牌方可停止",
    "不得把诊断授权当作上线授权","章程允许新门店直接跟用"),
  "02.1":line("重放柜台等待的 18 分钟","H17 · 11:00 咨询、11:18 首次可靠回复",2,"在空柜台重演查询、致电和追问，标出两次等待",
    "按原话排列事件，推断单独列出","住客第一次拿到准话的时间",
    "11:00 收到申请，11:02 致电客房，11:07 再次追问，11:18 确认 14:00。前台确认时间线",
    "等待不能在经理接单时结束","把内部接单记成客人得到答复"),
  "02.2":line("把渠道承诺与房态对到同一时点","H17 · 预订条款 P7、房态快照 R3",4,"核对预订日、入住日、渠道及门店适用范围",
    "标记版本矛盾和没有日志的时间段","两份来源的版号与适用时点",
    "P7 宣传最晚 16:00，R3 当日只能到 14:00。两份均保留，11:02 通话只有口述",
    "IT 能定位两版且未知项单列","用最新一版覆盖顾客下单时的条款"),
  "02.3":line("约定等待、误转和错误承诺的分母","B01 · 上月脱敏的 80 次申请",9,"从各班抽样重算，按申请合并追问",
    "找重复咨询与未闭环样本","排除项及分组基线",
    "人工表格处理 60 普通单与 20 冲突单。等待中位 18 分钟，冲突误承诺 3/20，普通单误转 4/60",
    "质检能按同一分母复算三个指标","把三次追问计成三个订单"),
  "03.1":line("把核对、承诺和登记拆开","R01 · 岗位权限表和排班",1,"说明房态临时变化时谁有权决定",
    "从访谈提取动作与尚未认领的判断","最终承诺人",
    "前台查条款并保持联络，经理裁定冲突，授权前台登记，未确认前不得作承诺",
    "独立区分谁能查、谁能答应和谁能登记","把采纳建议直接当成批准"),
  "03.2":line("让值班经理临时离开柜台","R02 · 峰值班次到件数和替补表",8,"指定授权副理，再抽一班让两人同时繁忙",
    "估算每小时可接的冲突量","替补容量及超时出口",
    "一席每小时可用 40 分钟，每件需 5 分钟，容量 8 件。峰值 10 件，副理补 2 件。无人接收退人工并回告",
    "经理离场后仍能指出接收者和超时动作","只写“转主管”，无人认领"),
  "03.3":line("谁能撤掉错误建议","R03 · 经理授权和事故联系表",9,"注入错误肯定句，要求前台当场拒绝",
    "列出未覆盖的暂停与复核动作","恢复需要的双重确认",
    "前台可拒绝，经理可停用，IT 切回速查表。业务与 IT 核对同一新版本后再申请恢复",
    "在不联系顾问时也能停止服务建议","只有外部工程师可停用"),
  "04.1":line("让一张速查表与助手同场比较","C01 · 三种服务路径与同一批咨询",2,"先用纸表完成普通和冲突订单，再试助手",
    "把问题按等待、找错版本和沟通缺失聚类","最廉价的可用替代",
    "保留现状、整理速查表、增加双源核对三种选择。普通问答优先用速查表",
    "只用表格也能完成的事项留在人工路径","任何问题都要交给模型"),
  "04.2":line("比较误转、核对和调房代价","C02 · 班次工时与调房记录",7,"单列复核、维护及影响下位客人的成本",
    "按相同样本归并人工和辅助两组成本","新增整理与复核工时",
    "冲突核对值得试验，房态自动调整风险过高。每班额外复核上限 20 分钟，超限撤回",
    "不能用草稿节省抵消未计的履约成本","省去录入时间却漏算复核"),
  "04.3":line("冻结本轮最小场景","C03 · 机会排序与授权矩阵",4,"列出跨品牌订单及写入动作等排除项",
    "把审批边界转成反例清单","保留的人工出口",
    "只做金卡延时退房的内部核对草稿。排除退款、跨店变更和自动外发，遇冲突交当班经理",
    "业务与运营能指出两项明确不做的动作","候选包含自动延长房时"),
  "05.1":line(extension.steps[0]!.title,"H17 · 渠道 P7 与房态 R3",2,"先独立判断，再演一次经理离岗时怎样回复住客",
    "并列 16:00 条款与 14:00 房态，提示冲突并起草中性说明",extension.steps[0]!.add,
    "11:00 先告知需核实。经理离岗由授权副理接收，前台 11:05 前回告进展。11:09 经理核实后由前台确认 14:00",
    "前台能拒绝肯定式草稿，住客知道谁会何时回复","经理离岗后没有替补，也没有约定回电时间"),
  "05.2":line(extension.steps[1]!.title,"D02 · 对客渠道、只读数据和内部草稿区",6,"用最少字段重演并检查未产生写回",
    "找出只读边界里的矛盾与遗漏",extension.steps[1]!.add,
    "获准 P7、R3 只读，生成内部待核说明。缺版或冲突交经理。关闭外发和写回，保留版本与拒绝理由",
    "保存草稿后预订记录不变、没有消息发出","把草稿同步给了客人"),
  "05.3":line(extension.steps[2]!.title,"D03 · 陌生渠道单与替补名单",8,"先遮住答案，再放一条错误的肯定建议",
    "复演后整理新人拒绝建议的依据",extension.steps[2]!.add,
    "新人先独立查条款，拒绝了错误的 16:00 承诺，按时回电。普通单没有误转",
    "换班和换渠道后仍能分流普通与冲突两类","背熟固定题目却放过新冲突"),
  "06.1":line("隔离住客材料与盲测题","E01 · 合成订单集、授权清单和保管表",6,"拆分开发、验收和独立复测材料",
    "检查授权字段与样本标记的缺口","盲题保管与删除节点",
    "20 条开发例、30 条客户封存盲例分开。客户保管答案，评审后清除临时副本",
    "FDE 看不到盲题答案，样本可按授权回收","开发和验收共用同一组订单"),
  "06.2":line("跑通一笔只读查询","E02 · H17、合成房态与独立日志",4,"从业务侧检查条件句和来源，不让系统代为承诺",
    "整理两次回放差异并标注缺证","独立轨迹与恢复版本",
    "r1 错误肯定。r2 先核对双源，冲突转人工，日志 L17 可复查。缺 R3 时停写草稿，可退回纸表",
    "客户 IT 无提示复跑三条路径且无外发","回答正确但没有客户侧运行轨迹"),
  "06.3":line("锁定验收样本与停止线","E03 · 客户独立运行报告与候选 r2",9,"封存题目和答复，单列缺依据项",
    "汇总获准的分组计数，不接触盲题答案","冻结版本与失败分组",
    "r2 盲测 30 例，漏标 1 条来源后退回。r3 修复后以 30 条新题重验，30 条均可追溯。错误承诺即停",
    "盲题更换，版本固定，失败与缺证分别记账","把无日志项从分母删除"),
  "07.1":line("先定成功，再看结果","T01 · 人工基线、门店班次及 r3",9,"预先写出失败时保持人工服务的动作",
    "检查两组在时段、渠道和难度上的差异","普通单误转上限",
    "同类班次对照，各 60 普通与 20 冲突。等待中位 ≤10 分钟，普通误转 ≤4/60，未经核实承诺 0/20。任何误承诺即停",
    "结论揭晓前固定分母和叫停规则","看完结果才重写目标"),
  "07.2":line("把每次对话与实际回电对上","T02 · 双轨演练记录与独立回执",2,"核实联系住客的记录，不能只查经理确认",
    "配对事件，计算中位数和两项护栏","普通单误转与冲突承诺数",
    "人工 18 分钟、误转 4/60、误承诺 3/20。r3 辅助 9 分钟、误转 3/60、误承诺 0/20。全部可配对",
    "受损班次、普通单、回电记录均能独立追查","把 20 件冲突全转人工却没有普通单对照"),
  "07.3":line("决定下一步是否值得试","T03 · 两组试验、例外和工时",7,"查每班新增复核成本与未解决的排班问题",
    "并列维持人工、停止和小范围申请的依据","未验证环境清单",
    "现有演练满足预设条件，每班增加复核 12 分钟。只申请单店单渠道白班，夜班与其他品牌暂不开放",
    "试点结论只允许申请，停止则不再进入放行","把试点通过当作连锁推广许可"),
  "08.1":line("限定版本、时段和数量","REL · 客户业务申请 r3",1,"核对实际在岗人员、替补和可执行时段",
    "列出申请与先前排除项的差异","业务批准的版本与批量",
    "REL-r3 只含试点店、直营渠道、白班 10:00–12:00、最多 20 件。错承诺、超量或失联即停",
    "确认范围和版本均冻结，只凭业务回执不能运行","临时加开第二家店"),
  "08.2":line("把每台终端切回人工表","REL · 业务回执与恢复演练",9,"从停用决定开始计时，抽查备用平板",
    "汇总终端回执与最慢恢复耗时","技术复验的版本与最慢耗时",
    "复核 REL-r3。主台 2 分钟、备用平板 4 分钟恢复人工表，目标 ≤5 分钟，其他店未变化",
    "技术与业务同版，所有终端有回执","业务核准 r3，技术回执仍指向 r2"),
  "08.3":line("核销第一个班次","RUN · 两份同版回执和批次记录",2,"确认实际处理件数、冲突交接和结束时停用",
    "核对窗口、批量与排除条款","首批数量与结束回执",
    "模拟 RUN-01，10:00–12:00 共 18 件，冲突 4 件均人工确认。窗口结束关闭入口，未延期",
    "18 件未超上限，窗口结束后无新增执行","结束后入口仍可用"),
  "09.1":line("把所有运行资产交到酒店名下","A01 · 配置、测试集、字典、手册及依赖",6,"用酒店账号取回配置并指出每项资产维护人",
    "检查缺失的维护者、版本和交接说明","资产归属与访问复测",
    "五类资产在客户空间。IT 持有配置与恢复手册，运营维护权益表，质检保管盲题与回执。外部访问已停用",
    "从客户账号可独立读取和更新，不依赖顾问个人空间","恢复脚本仍在个人目录"),
  "09.2":line("换班后做六次无提示盲演","A02 · 未见过的换班冲突与恢复题",8,"打乱情境，让正岗和替补各做三题。记录每一次求助",
    "独立考核期间停用提示，由观察员手记","独立件数与提示次数",
    "首次 4/6 独立，1 件有提示、1 件失败。补训后换六道新题，正岗与替补各 3/3 独立，提示 0 次",
    "六件独立完成，拒绝错误、替补接手和恢复均演过","顾问点头提示一次，只有五件独立完成"),
  "09.3":line("验证授权已收回","A03 · 客户资产清单、账号清册与演练回执",9,"抽查顾问旧入口已失效，确认恢复和申诉联系人",
    "仅由客户检查撤权记录，不启用助手","撤权证据与值守人",
    "客户 IT 复查两名外部成员访问均失效，临时任务改由酒店持有，客户独立维护。运营值守，D+7/30/90 回看",
    "正岗、替补、资产、撤权全部成立，未恢复试点入口","还有依赖顾问身份的定时任务"),
  "10.1":line("跟踪顾问离开后的真实采用","V01 · 第 7、30、90 天的离线演练记录",2,"复述弃用原因，分开未触达和主动放弃",
    "汇总获准的岗位反馈，标出小样本","采用分母与未使用原因",
    "客户自办训练中采用 14/20、52/80、49/80。未用主要因夜班没有合适样例，单列未参训人员",
    "训练采用不能冒充生产流量，主动弃用已回访","只报告成功使用的人"),
  "10.2":line("让财务重算可用时间","V02 · 同月演练工时、维护与返工记录",7,"分开业务容量与实际变动的支出",
    "按相同口径列起草节省、核对和维护","净容量及现金证明",
    "月度演练假设少查表 12 小时，新增核对 4 小时、维护 3 小时、返工 1 小时，净容量 4 小时。未证明现金收益",
    "不把空闲时间折成已节约的工资","把 12 小时全部乘以时薪报收益"),
  "10.3":line("为第二家店重新立项吗","V03 · 价值账、夜班异议与模板授权",1,"说出另一门店的房态系统、人员与权益差异",
    "只提炼可公开的核对方法和适用限制","复用范围与下一次委托",
    "维持本店演练，不自动扩店。允许共享空白核对模板。下一店重新委托、定基线、验授权和排班",
    "另一团队能从零开始，不携带旧客户数据与签名","直接复制本店的授权和回执"),
};
export const weeks=["第 1 周","第 1 周","第 2 周","第 2 周","第 3 周","第 4 周","第 5 周","第 6 周","第 7 周","接管后 7 / 30 / 90 天"];
export const baseChoices=[
  {name:"全程转型",ids:planFor(0).ids,stop:"接管后复盘"},
  {name:"诊断选题",ids:planFor(1).ids,stop:"场景清单"},
  {name:"受控试点",ids:planFor(2).ids,stop:"试点结论"},
  {name:"交到客户",ids:planFor(0).ids.slice(0,9),stop:"客户接管"},
];
export type Brief={name:string;site:string;sector:number;ids:number[];manual:number[];extra:Record<number,string>};
export function defaultBrief():Brief{
  return {name:"金卡延迟退房",site:extension.company+" · 湖滨店",sector:lodging,ids:[...baseChoices[0]!.ids],manual:[],extra:{}};
}
export function briefFor(id:number):Brief{
  const file=fileFor(id);
  if(!file)return defaultBrief();
  return {...defaultBrief(),sector:id,name:file.name,site:customerFor(id)+" · "+file.site};
}
export const asPlan=(b:Brief):Plan=>({industry:b.sector||undefined,ids:b.ids,tuning:{}});
export function invalid(b:Brief,names:string[]=[]):string[]{
  if(!sectorChoices.includes(b.sector))return ["选择已有行业。"];
  const errs=problems(asPlan(b));
  if(!b.site.trim()||!b.name.trim())errs.push("填写项目名称与授权范围。");
  if(b.name.trim().length>36||b.site.trim().length>48)errs.push("名称最多 36 字，范围最多 48 字。");
  if(names.includes(b.name.trim()))errs.push("当前已有同名项目，请更换名称。");
  if(b.sector && b.sector!==lodging&&!fileFor(b.sector)&&!b.ids.includes(b.sector))errs.push("本行业的专项步骤未入选，请加入「"+spec(b.sector).name+"」或使用通用流程。");
  return errs;
}
export type Member=Role|`seat-${number}`;
const assigned:Partial<Record<number,Role>>={0:"business",3:"ops",5:"it"};
export const seat=(i:number):Member=>assigned[i]??`seat-${i}`;
export const roster:Member[]=["fde","advisor",...functions.map((_,i)=>seat(i))];
export const primary=(w:Member):w is Role=>roles.some(r=>r===w);
export function titleFor(b:Brief,w:Member){
  if(w==="fde"||w==="advisor")return people[w].title;
  const i=roster.indexOf(w)-2;
  return fileFor(b.sector)?.extra?.roles[i]??industries[b.sector-1]?.qs[i]?.role??(primary(w)?people[w].title:functions[i]+"代表");
}
export const phaseOutput=(b:Brief,n:number)=>resultsFor(b.sector)?.[n-1]??spec(n).activity.output;
export type Work=Task & Detail & {witness:Member;custom:boolean;addition:string;reference:string};
export function route(b:Brief):Work[]{
  const sector=industries[b.sector-1],file=fileFor(b.sector);
  return list(asPlan(b)).map(original=>{
    const staff=titleFor(b,seat(2));
    const t={...original};
    if(t.id==="09.2")t.method="顾问与 FDE 离场，客户主岗和替补分别独立排错、恢复和验证";
    if(file||b.sector===lodging){
      t.input=t.input.replace("客户投诉样本","现场问题样本").replace("工单编号","业务事件编号");
      t.method=t.method.replace("坐席",staff).replace("正常单与异常单","正常和例外情境")
        .replace("中位耗时、复开率与转接负荷","结果指标、异常率与人工复核负荷").replace("岗位、队列","岗位、任务");
      t.gate=t.gate.replace("坐席",staff);
      t.limit=t.limit.replace("坐席",staff).replace("慢单","耗时较长的样本");
    }
    const focus=t.mod===b.sector;
    const adapter=focus?sector?.steps[t.index]:undefined;
    const source=b.sector===lodging?hotel[t.id]:file?fieldDetail(file,t):undefined;
    const ix=sector?.qs.findIndex((q,i)=>q.slot===t.index+1&&!assigned[i])??-1;
    const person=source?.seat??(adapter&&ix>=0?ix:[2,6,9][t.index]!);
    const expert=adapter?sector?.qs[person]:undefined;
    const reference=source?.source.split(" · ")[0]??"演练 "+t.id;
    const add=source?.add??adapter?.add??"补充依据";
    const detail:Detail=source??{title:t.title,source:t.input,seat:person,act:expert?.fix??t.method,
      assist:t.ai,add,sample:expert?expert.fix+" "+expert.test:"",check:adapter?.gate??t.gate,
      failure:expert?.ask??t.rework};
    const manual=b.manual.includes(t.mod)||((b.sector===lodging||!!file)&&["09.2","09.3"].includes(t.id));
    return {...t,...detail,custom:!!source||!!adapter,witness:seat(person),manual,
      fields:source&&(!focus||file)?t.fields+"、"+add:t.fields,reference,addition:b.extra[t.mod]?.trim()??"",
      assist:manual?"本步关闭 AI，主责人按原始依据手工处理。":detail.assist,
      limit:manual?"不调用模型，不生成建议，不参与判断或签认。":t.limit+(source&&!focus?"。本行业另禁"+limitFor(b.sector):"")};
  });
}
export function gateText(w:Work){
  return [...new Set([w.gate,w.check,w.addition].filter(Boolean))].join("。");
}
export const packVersion="1.1";
export function blueprint(b:Brief){
  const steps=route(b);
  return {version:packVersion,industry:sectorTitle(b.sector),description:"仅含方法与岗位。项目范围、材料、签认、人员和现场补充须重新确认。",
    modules:b.ids.map(n=>({id:n,name:spec(n).name,requires:spec(n).requires,trigger:spec(n).trigger,output:phaseOutput(b,n),
      steps:steps.filter(w=>w.mod===n).map(w=>({id:w.id,title:w.title,input:w.input,method:w.method,fields:w.fields,output:w.output,
        owner:titleFor(b,w.owner),reviewer:titleFor(b,w.reviewer),contributor:titleFor(b,w.witness),task:w.act,ai:w.assist,limit:w.limit,
        manual:w.manual,acceptance:gateText({...w,addition:""}),rework:w.rework}))}))};
}
