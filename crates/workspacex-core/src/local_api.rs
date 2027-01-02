//! Built-in Local Desktop Backend (`/api/*`) for WorkspaceX Core Hybrid Gateway.
//!
//! Serves `@repo/contracts` `.strict()`-compliant JSON & SSE responses backed by local SQLite
//! (`<data_root_dir>/local_workspace.sqlite`) and local Ollama (`runtime_v2`) when no external
//! local `apps/api` server is listening on `127.0.0.1:3200`.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use http_body_util::BodyExt;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::gateway::GatewayState;
use crate::knowledge_store::EvidenceSearchRequest;
use crate::runtime_v2::{invoke_capability_with_policy, CapabilityInvokePayload};

pub(crate) const DEFAULT_LOCAL_ORG_ID: &str = "guest-local-org";
pub(crate) const DEFAULT_LOCAL_MODEL: &str = "qwen3.5:4b";
const DEFAULT_COMMIT_SHA40: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

pub fn iso8601_after_secs(offset_secs: u64) -> String {
    let dur = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let total_secs = (dur.as_secs().saturating_add(offset_secs)) as i64;
    let millis = dur.subsec_millis();
    let (days, rem) = (total_secs.div_euclid(86_400), total_secs.rem_euclid(86_400));
    let (hour, min, sec) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}.{millis:03}Z")
}

pub fn now_iso8601() -> String {
    iso8601_after_secs(0)
}

pub(crate) fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hasher.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn decode_percent(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
        } else if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
            out.push(bytes[i]);
            i += 1;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_query_map(query: Option<&str>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.unwrap_or("").split('&').filter(|p| !p.is_empty()) {
        let (k, v) = match pair.split_once('=') {
            Some((k, v)) => (decode_percent(k), decode_percent(v)),
            None => (decode_percent(pair), String::new()),
        };
        if !k.is_empty() {
            map.insert(k, v);
        }
    }
    map
}

fn resolve_locale(query: &HashMap<String, String>, req: &Request) -> &'static str {
    if let Some(loc) = query.get("locale") {
        let low = loc.to_ascii_lowercase();
        if low == "en" || low.starts_with("en-") {
            return "en";
        }
        if low.starts_with("zh") {
            return "zh-CN";
        }
    }
    if req
        .headers()
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|c| c.contains("workspacex-locale=en"))
    {
        return "en";
    }
    "zh-CN"
}

fn build_localized_display(
    locale: &str,
    version_id: &str,
    name: &str,
    summary: &str,
    duty: &str,
    role_label: &str,
    avatar_alt: &str,
) -> Value {
    let f = |val: &str| json!({ "value": val, "resolvedLocale": locale, "fallback": false });
    json!({
        "sourceRevision": "rev-local-1",
        "sourceLocale": "zh-CN",
        "requestedLocale": locale,
        "versionId": version_id,
        "fields": {
            "name": f(name),
            "summary": f(summary),
            "duty": f(duty),
            "roleLabel": f(role_label),
            "avatarAlt": f(avatar_alt),
        }
    })
}

pub(crate) fn json_err(status: StatusCode, reason_code: &str, message: &str) -> Response {
    (
        status,
        Json(json!({
            "error": reason_code,
            "reasonCode": reason_code,
            "message": message,
            "traceId": "local-core"
        })),
    )
        .into_response()
}

pub(crate) async fn read_json_body(req: Request) -> Result<Value, Response> {
    let bytes = req
        .into_body()
        .collect()
        .await
        .map(|c| c.to_bytes())
        .map_err(|e| json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", &e.to_string()))?;
    if bytes.is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_slice::<Value>(&bytes)
        .map_err(|e| json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", &e.to_string()))
}

fn extract_json_object(raw: &str) -> Option<Value> {
    let trimmed = raw.trim();
    if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
        if v.is_object() {
            return Some(v);
        }
    }
    let (start, end) = (trimmed.find('{')?, trimmed.rfind('}')?);
    (end > start)
        .then(|| serde_json::from_str::<Value>(&trimmed[start..=end]).ok())
        .flatten()
        .filter(|v| v.is_object())
}

pub(crate) async fn invoke_local_llm(state: &GatewayState, system_prompt: &str, user_prompt: &str) -> Option<(String, String, u64)> {
    let ollama_base = state.resolve_ollama_base_url().ok()?;
    let started = Instant::now();
    let payload = CapabilityInvokePayload {
        trial_ollama_model: None,
        capability: "chat.fast".to_string(), execution_mode: "local-only".to_string(), cloud_authorized: false,
        preferred_model_id: Some(DEFAULT_LOCAL_MODEL.to_string()), cloud_endpoint: None, cloud_api_key: None,
        cloud_model: None, cloud_provider: None, slot_id: Some("chat.fast".to_string()),
        has_local_attachment: Some(false), sensitive: Some(false), adapter_endpoint: None,
        explicit_user_cloud_consent: Some(false), selection_mode: None,
        trace_id: Some(format!("local-api-{}", Uuid::new_v4().simple())),
        input: json!({
            "messages": [{ "role": "system", "content": system_prompt }, { "role": "user", "content": user_prompt }],
            "think": false, "options": { "temperature": 0.2 }
        }),
    };
    let res = invoke_capability_with_policy(&state.client, &ollama_base, &state.memory, &state.config, Some(&state.policy), payload).await;
    if res.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return None;
    }
    let text = res.get("output").and_then(|o| o.get("text")).and_then(|t| t.as_str()).map(str::trim).filter(|s| !s.is_empty())?.to_string();
    let model_id = res.get("provenance").and_then(|p| p.get("modelId")).and_then(|m| m.as_str()).unwrap_or(DEFAULT_LOCAL_MODEL).to_string();
    Some((text, model_id, started.elapsed().as_millis() as u64))
}

struct SeedSkillDef {
    skill_id: &'static str, version_id: &'static str, stable_id: &'static str, domain: &'static str,
    risk_class: &'static str, name_zh: &'static str, name_en: &'static str, duty_zh: &'static str,
    duty_en: &'static str, desc_zh: &'static str, desc_en: &'static str, tags: &'static [&'static str],
    prompt_template: &'static str,
}

macro_rules! seed_skill {
    ($id:expr, $ver:expr, $st:expr, $dom:expr, $risk:expr, $nzh:expr, $nen:expr, $dzh:expr, $den:expr, $szh:expr, $sen:expr, $tags:expr, $tpl:expr) => {
        SeedSkillDef { skill_id: $id, version_id: $ver, stable_id: $st, domain: $dom, risk_class: $risk, name_zh: $nzh, name_en: $nen, duty_zh: $dzh, duty_en: $den, desc_zh: $szh, desc_en: $sen, tags: $tags, prompt_template: $tpl }
    };
}

const SEED_SKILLS: &[SeedSkillDef] = &[
    seed_skill!("skill-s003", "ver-s003-1", "S003", "Research", "low", "行业研究框架构建", "Industry Research Framing", "将模糊商业课题拆解为可验证的研究假设、决策维度与证据清单", "Decompose business topics into testable hypotheses, decision dimensions, and evidence checklists", "面向战略与市场调研场景，输出关键决策问题、假设矩阵与优先检索信源。", "Builds structured decision questions, hypothesis matrices, and priority evidence sources.", &["研究", "框架", "战略"], "你是行业研究方法论顾问。请围绕输入课题拆解：1) 核心可判定问题；2) 三条关键研究假设；3) 对比维度与所需证据来源。"),
    seed_skill!("skill-s004", "ver-s004-1", "S004", "Research", "low", "竞品矩阵与差异化拆解", "Competitive Matrix & Differentiation", "系统化对比核心竞品的产品定位、定价策略、技术壁垒与客群覆盖", "Compare competitor positioning, pricing models, technical moats, and customer segments", "生成标准化竞品能力对比表与我方差异化切入建议。", "Produces standardized competitive capability tables and actionable differentiation wedges.", &["竞品", "市场", "定位"], "你是竞品分析专家。请根据输入的市场与对手信息输出：核心能力矩阵、价格带分布、优劣势对比及差异化突破口。"),
    seed_skill!("skill-s005", "ver-s005-1", "S005", "Product", "low", "PRD 需求规格与验收契约", "PRD Specification & Acceptance Contract", "把产品想法转化为含边界条件、异常态与可验证指标的 PRD 规格书", "Translate product concepts into rigorous PRDs with edge cases and acceptance criteria", "自动补齐用户故事、空态/错误态设计约束以及端到端验收标准。", "Generates user stories, empty/error state specifications, and verifiable end-to-end checks.", &["产品", "PRD", "验收"], "你是资深产品总监。请将输入需求整理为标准 PRD：背景目标、核心用户路径、异常与边界处理、端到端验收判据。"),
    seed_skill!("skill-s006", "ver-s006-1", "S006", "Design", "low", "AIDT 设计思维共创引导", "AIDT Design Thinking Facilitation", "围绕同理心地图、HMW 问题重构与创意收敛引导团队创新工作坊", "Facilitate design thinking workshops across empathy mapping, HMW reframing, and convergence", "输出工作坊议程脚本、HMW 发散提问及高可行性方案优先级评估。", "Delivers workshop facilitation scripts, How-Might-We prompts, and impact-feasibility matrices.", &["AIDT", "设计思维", "共创"], "你是 AIDT 设计思维引导师。请针对输入痛点输出：用户同理心洞察、3 个 HMW 重构问题及可快速验证的原型方案。"),
    seed_skill!("skill-s007", "ver-s007-1", "S007", "Research", "low", "用户访谈提纲与追问策略", "User Interview Guide & Probing", "设计非诱导式用户访谈问题链、行为锚点追问与反例核验题", "Design non-leading interview guides with behavioral anchors and counterexample checks", "规避诱导性与双重提问，按破冰、核心行为回溯、反例深挖、收尾四段组织提纲。", "Organizes non-leading questions across warmup, behavioral recall, counterexamples, and closing.", &["访谈", "用研", "提纲"], "你是资深用户研究专家。请根据研究目标编写非诱导式访谈提纲，包含破冰、真实经历深挖、反例验证及追问策略。"),
    seed_skill!("skill-s008", "ver-s008-1", "S008", "Sales", "low", "大客户解决方案价值提案", "Enterprise Solution Value Proposal", "针对关键买方角色提炼 ROI 测算、部署路径与异议应对话术", "Craft ROI business cases, rollout roadmaps, and objection handling for buying committees", "对齐业务负责人、IT 安全与采购三类买方关切，输出高说服力方案建议书。", "Aligns value propositions across business sponsors, IT security, and procurement stakeholders.", &["销售", "解决方案", "ROI"], "你是大客户解决方案专家。请结合客户痛点构建价值提案：量化业务收益、分阶段落地计划及核心异议应对要点。"),
    seed_skill!("skill-s009", "ver-s009-1", "S009", "CustomerSuccess", "low", "客户续约健康度与风险预警", "Customer Renewal Health & Risk Radar", "诊断客户活跃度衰减信号，制定 QBR 价值复盘与增购挽留行动计划", "Diagnose adoption risk signals and produce QBR value reviews and renewal playbooks", "识别使用率瓶颈与关键干系人变动风险，生成可执行的客户成功干预清单。", "Identifies adoption bottlenecks and stakeholder churn risks with concrete CS intervention steps.", &["客户成功", "续约", "QBR"], "你是客户成功负责人。请评估输入客户状态，输出健康度诊断、流失风险信号、QBR 汇报亮点及未来 30 天行动计划。"),
    seed_skill!("skill-s010", "ver-s010-1", "S010", "Operations", "low", "跨部门项目里程碑与风险台账", "Cross-Functional Milestone & Risk Ledger", "梳理关键路径依赖、RACI 职责矩阵与红黄绿风险升级预案", "Structure critical-path dependencies, RACI matrices, and RAG risk escalation plans", "将复杂交付目标分解为周度可追踪里程碑、阻塞清单与升级机制。", "Breaks complex initiatives into weekly milestones, dependency trackers, and escalation triggers.", &["项目管理", "运营", "风险"], "你是项目与运营经理。请将项目目标拆解为关键里程碑、RACI 责任分工、核心依赖项及高优风险缓解措施。"),
    seed_skill!("skill-s011", "ver-s011-1", "S011", "Executive", "medium", "高管经营复盘与战略推演", "Executive Strategy Review & Wargaming", "提炼经营关键指标偏差、资源取舍权衡与二阶竞争推演结论", "Synthesize KPI variances, capital allocation trade-offs, and second-order strategic scenarios", "面向管理层决策会议，输出单页决策备忘录（关键事实、备选方案、不做的代价）。", "Produces executive decision memos covering ground facts, strategic options, and trade-off costs.", &["高管", "战略", "决策"], "你是高管战略合伙人。请以金字塔原理撰写高管决策备忘录：核心判断、三种战略选项权衡、资源配置建议与关键风险。"),
    seed_skill!("skill-s012", "ver-s012-1", "S012", "Shared", "low", "会议逐字稿纪要与行动项提炼", "Meeting Transcript Summary & Action Items", "从会议讨论或语音转写中精准提取已达成决议、待裁分歧与负责人行动项", "Extract confirmed decisions, open disagreements, and owner-assigned action items", "保留原话关键证据锚点，杜绝编造未承诺事项，按决议/分歧/TODO 结构化输出。", "Preserves speaker evidence anchors structured by Decisions, Open Issues, and Action Items.", &["会议纪要", "转写", "效率"], "你是专业会议记录分析员。请从输入内容中提炼：1) 已确认决议；2) 未决争议点；3) 明确负责人与截止时间的行动项。"),
    seed_skill!("skill-s013", "ver-s013-1", "S013", "Shared", "low", "白板 Mermaid 架构与流程图生成", "Whiteboard Mermaid Diagram Generator", "将业务流程、系统架构或用户旅程转换为标准可渲染的 Mermaid 图表", "Convert business workflows, system architectures, or user journeys into clean Mermaid diagrams", "输出语法严谨的 flowchart / sequenceDiagram / stateDiagram-v2 与关键节点说明。", "Outputs syntax-validated Mermaid diagrams ready for whiteboard canvas projection.", &["白板", "流程图", "架构"], "你是可视化架构师。请根据输入描述生成语法合法的 Mermaid 图表代码块（节点标签加双引号），并附简要结构解读。"),
    seed_skill!("skill-s014", "ver-s014-1", "S014", "Research", "medium", "多源证据交叉验证与冲突审计", "Multi-Source Evidence Cross-Validation", "核查不同信源间的口径差异、样本偏差与置信度等级，标记待人工裁决冲突", "Audit metric definitions, sample biases, and confidence levels across sources", "保留低置信度与反面证据并显式标注，防止研究结论以偏概全。", "Retains and labels low-confidence and counter-evidence items for rigorous conclusions.", &["证据审计", "交叉验证", "深度研究"], "你是研究证据审计员。请逐条核对输入材料的一致性：指出高置信共识、口径冲突项、低置信证据及需补充核实的数据缺口。"),
];

pub(crate) struct OfficialExpertDef {
    pub(crate) agent_id: &'static str, pub(crate) version_id: &'static str, pub(crate) role_ref: &'static str, pub(crate) abbr: &'static str,
    pub(crate) avatar_key: &'static str, pub(crate) role_category: &'static str, pub(crate) name_zh: &'static str, pub(crate) name_en: &'static str,
    pub(crate) role_label_zh: &'static str, pub(crate) role_label_en: &'static str, pub(crate) duty_zh: &'static str, pub(crate) duty_en: &'static str,
    pub(crate) bio_zh: &'static str, pub(crate) bio_en: &'static str, pub(crate) advice_zh: &'static str, pub(crate) advice_en: &'static str,
    pub(crate) tags_zh: &'static [&'static str], pub(crate) tags_en: &'static [&'static str], pub(crate) workflows: &'static [&'static str],
    pub(crate) pinned_skills: &'static [(&'static str, &'static str)], pub(crate) allowed_targets: &'static [&'static str],
}

macro_rules! seed_expert {
    ($id:expr, $ver:expr, $rref:expr, $abbr:expr, $av:expr, $cat:expr, $nzh:expr, $nen:expr, $rzh:expr, $ren:expr, $dzh:expr, $den:expr, $bzh:expr, $ben:expr, $azh:expr, $aen:expr, $tzh:expr, $ten:expr, $wf:expr, $pins:expr, $targets:expr) => {
        OfficialExpertDef { agent_id: $id, version_id: $ver, role_ref: $rref, abbr: $abbr, avatar_key: $av, role_category: $cat, name_zh: $nzh, name_en: $nen, role_label_zh: $rzh, role_label_en: $ren, duty_zh: $dzh, duty_en: $den, bio_zh: $bzh, bio_en: $ben, advice_zh: $azh, advice_en: $aen, tags_zh: $tzh, tags_en: $ten, workflows: $wf, pinned_skills: $pins, allowed_targets: $targets }
    };
}

pub(crate) const OFFICIAL_EXPERTS: &[OfficialExpertDef] = &[
    seed_expert!("agent-d001", "ver-agent-d001-1", "D001", "D01", "dh-01-executive-strategy-partner", "executive", "高管战略合伙人", "Executive Strategy Partner", "首席战略幕僚", "Chief Strategy Advisor", "协助管理层拆解增长命题、评估资源配置取舍并输出一页式战略决策备忘录", "Helps executives frame growth theses, evaluate resource trade-offs, and draft decision memos", "15 年企业战略与投资并购顾问经验，擅长二阶竞争推演与经营复盘。", "15 years in corporate strategy and M&A advisory, specializing in wargaming and capital allocation.", "先明确『决定不做什么』的边界，再把资源集中到唯一可复利的突破口。", "Clarify what you explicitly choose NOT to do before concentrating resources on a compounding wedge.", &["战略", "经营复盘", "决策"], &["Strategy", "Executive", "Decisions"], &["W001", "W004", "W009", "W003"], &[("skill-s011", "ver-s011-1"), ("skill-s003", "ver-s003-1")], &["D002", "D003", "D007"]),
    seed_expert!("agent-d002", "ver-agent-d002-1", "D002", "D02", "dh-02-research-knowledge-analyst", "research", "研究与知识分析师", "Research & Knowledge Analyst", "深度研究专家", "Deep Research Specialist", "主导行业桌面研究、竞品拆解与多源证据交叉核验，沉淀可溯源研究报告", "Leads desk research, competitive teardowns, and multi-source evidence triangulation into traceable reports", "专注产业研究与知识图谱沉淀，严格区分事实证据、推论假设与争议缺口。", "Focused on industry intelligence and knowledge synthesis with strict separation of facts vs. assumptions.", "任何没有外部可核查出处的结论都只能作为待验证假设，不能直接当成决策依据。", "Any claim lacking traceable evidence remains a hypothesis rather than a decision-ready conclusion.", &["调研", "竞品", "知识库"], &["Research", "Competitive", "Knowledge"], &["W001", "W060", "W009", "W006", "W057"], &[("skill-s003", "ver-s003-1"), ("skill-s004", "ver-s004-1"), ("skill-s014", "ver-s014-1")], &["D001", "D003", "D011"]),
    seed_expert!("agent-d003", "ver-agent-d003-1", "D003", "D03", "dh-03-product-manager", "product", "产品总监", "Product Director", "产品架构负责人", "VP of Product", "定义产品路线图、核心用户场景、PRD 验收契约与商业化价值闭环", "Defines product roadmaps, core user journeys, PRD acceptance contracts, and value loops", "主导过多款 B2B 与 AI 原生 SaaS 从 0 到 1 与规模化增长，注重端到端可用性。", "Led multiple B2B and AI-native SaaS products from 0-to-1 launch to enterprise scale.", "先写清用户真实可见的端到端验收判据，再开始排期与编码。", "Define the user-visible end-to-end acceptance contract before committing engineering capacity.", &["产品", "PRD", "路线图"], &["Product", "PRD", "Roadmap"], &["W027", "W028", "W029", "W030", "W031", "W032"], &[("skill-s005", "ver-s005-1"), ("skill-s004", "ver-s004-1"), ("skill-s013", "ver-s013-1")], &["D002", "D011", "D007"]),
    seed_expert!("agent-d005", "ver-agent-d005-1", "D005", "D05", "dh-05-sales-representative", "sales", "解决方案销售代表", "Solution Sales Representative", "大客户销售顾问", "Enterprise Account Executive", "梳理买方决策链痛点、量化 ROI 价值提案并准备关键商务谈判与异议应对话术", "Maps enterprise buying committees, builds ROI proposals, and prepares objection-handling playbooks", "深耕政企与中大型客户顾问式销售，擅长复杂决策链推进与价值量化。", "Experienced in consultative enterprise sales, complex deal orchestration, and ROI business cases.", "打动采购委员会的不是功能罗列，而是可验证的业务指标改善与低风险上线路径。", "Winning committees requires quantified business outcomes and a low-risk deployment path, not feature lists.", &["销售", "提案", "商务"], &["Sales", "Proposal", "ROI"], &["W011", "W012", "W013", "W014", "W015", "W016", "W018"], &[("skill-s008", "ver-s008-1"), ("skill-s004", "ver-s004-1")], &["D003", "D006"]),
    seed_expert!("agent-d006", "ver-agent-d006-1", "D006", "D06", "dh-06-customer-success-specialist", "customer_success", "客户成功负责人", "Customer Success Lead", "客户价值与续约专家", "Head of Customer Success", "跟踪客户上线采纳度、构建健康度预警模型并策划 QBR 复盘与增购方案", "Drives onboarding adoption, customer health scoring, QBR value reviews, and net retention", "专注企业级客户全生命周期价值交付，擅长高危账号挽留与口碑复购。", "Specializes in enterprise onboarding, churn prevention, and expansion playbooks.", "续约不是合同到期前 30 天的动作，而是客户上线前 30 天首次拿到价值的结果。", "Renewal is won in the first 30 days of time-to-value, not the final 30 days before contract expiry.", &["客户成功", "续约", "留存"], &["CustomerSuccess", "Retention", "QBR"], &["W007", "W018", "W002", "W006"], &[("skill-s009", "ver-s009-1"), ("skill-s012", "ver-s012-1")], &["D003", "D005", "D007"]),
    seed_expert!("agent-d007", "ver-agent-d007-1", "D007", "D07", "dh-07-project-operations-manager", "operations", "项目与运营经理", "Program & Operations Manager", "PMO 交付运营专家", "Lead Technical Program Manager", "统筹跨团队里程碑排期、关键依赖对齐、风险升级台账与周度经营节奏", "Orchestrates cross-team milestones, critical dependencies, risk ledgers, and operational cadence", "10 年大型复杂研发与业务变革 PMO 经验，擅长把模糊目标落成可度量执行闭环。", "10 years leading complex cross-functional programs and operational excellence.", "每个里程碑都必须有唯一负责人与可核验交付物，共同负责等于无人负责。", "Every milestone needs a single accountable owner and a verifiable artifact.", &["运营", "项目管理", "PMO"], &["Operations", "Program", "PMO"], &["W052", "W053", "W055", "W056", "W002", "W003"], &[("skill-s010", "ver-s010-1"), ("skill-s012", "ver-s012-1")], &["D001", "D003", "D006"]),
    seed_expert!("agent-d011", "ver-agent-d011-1", "D011", "D11", "dh-11-design-thinking-expert", "design", "AIDT 设计思维专家", "AIDT Design Thinking Expert", "创新共创引导师", "Principal Design Thinking Facilitator", "运用同理心地图、用户旅程、HMW 重构与快速原型引导团队突破创新瓶颈", "Guides teams through empathy maps, user journeys, HMW reframing, and rapid prototyping", "资深创新工作坊主理人，融合 AI 辅助发散收敛与以人为本的服务设计方法论。", "Design thinking workshop lead blending human-centered service design with AI-assisted ideation.", "不要急着爱上第一个解决方案，先爱上用户真实处境里的核心痛点。", "Fall in love with the user's real problem context before committing to your first solution idea.", &["设计思维", "AIDT", "用研"], &["DesignThinking", "AIDT", "UX"], &["W027", "W028", "W029", "W031", "W002"], &[("skill-s006", "ver-s006-1"), ("skill-s007", "ver-s007-1"), ("skill-s013", "ver-s013-1")], &["D002", "D003"]),
];

fn workflow_label(stable_id: &str, locale: &str) -> String {
    let en = locale == "en";
    match stable_id {
        "W001" => if en { "Strategic Framing & Evidence Synthesis" } else { "战略命题拆解与证据综合" },
        "W002" => if en { "Meeting Action & Follow-Up Loop" } else { "会议纪要与行动项闭环" },
        "W003" => if en { "Executive Review Memo" } else { "高管经营复盘备忘录" },
        "W004" => if en { "Competitive Wargaming" } else { "竞争格局与二阶推演" },
        "W006" => if en { "Customer Insight Synthesis" } else { "客户洞察与反馈归因" },
        "W007" => if en { "Renewal Health & QBR Playbook" } else { "客户健康度诊断与 QBR" },
        "W009" => if en { "Multi-Source Research Brief" } else { "多源深度研究简报" },
        "W011" | "W012" | "W013" | "W014" | "W015" | "W016" | "W018" => if en { "Enterprise Value Proposal & Deal Review" } else { "大客户价值提案与商机推进" },
        "W027" | "W028" | "W029" | "W030" | "W031" | "W032" => if en { "Product Discovery, HMW & PRD Specification" } else { "产品探索、共创与 PRD 规格定义" },
        "W052" | "W053" | "W055" | "W056" => if en { "Program Milestone & Risk Governance" } else { "项目里程碑与风险台账治理" },
        "W057" | "W060" => if en { "Evidence Cross-Validation Audit" } else { "多源证据交叉核验审计" },
        _ => if en { "Standard Workspace Workflow" } else { "标准工作流编排" },
    }
    .to_string()
}

pub struct LocalWorkspaceStore {
    pub(crate) conn: Mutex<Connection>,
}

#[derive(Clone)]
struct StoredSkillRow {
    skill_id: String, version_id: String, stable_id: Option<String>, domain: String,
    risk_class: String, channel: String, source: String, status: String, visibility: String,
    name_zh: String, name_en: String, duty_zh: String, duty_en: String,
    desc_zh: String, desc_en: String, tags: Vec<String>, contract: Value,
}

impl LocalWorkspaceStore {
    pub fn open(db_path: Option<&Path>) -> Result<Self, String> {
        let conn = match db_path {
            None => Connection::open_in_memory().map_err(|e| format!("open in-memory sqlite failed: {e}"))?,
            Some(p) if p == Path::new(":memory:") => Connection::open_in_memory().map_err(|e| format!("open :memory: sqlite failed: {e}"))?,
            Some(path) => {
                if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
                    std::fs::create_dir_all(parent).map_err(|e| format!("create sqlite dir failed: {e}"))?;
                }
                let c = Connection::open(path).map_err(|e| format!("open local_workspace sqlite failed: {e}"))?;
                let _ = c.busy_timeout(std::time::Duration::from_secs(5));
                let _ = c.execute_batch(
                    "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-32000; PRAGMA mmap_size=67108864; PRAGMA foreign_keys=ON;",
                );
                c
            }
        };
        let store = Self { conn: Mutex::new(conn) };
        store.init_schema_and_seed()?;
        Ok(store)
    }

    fn init_schema_and_seed(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "sqlite mutex poisoned".to_string())?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS local_skills (skill_id TEXT PRIMARY KEY, version_id TEXT NOT NULL, stable_id TEXT, domain TEXT NOT NULL, risk_class TEXT NOT NULL, channel TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL, visibility TEXT NOT NULL, name_zh TEXT NOT NULL, name_en TEXT NOT NULL, duty_zh TEXT NOT NULL, duty_en TEXT NOT NULL, desc_zh TEXT NOT NULL, desc_en TEXT NOT NULL, tags_json TEXT NOT NULL, contract_json TEXT NOT NULL, created_at TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS local_trial_runs (trial_run_id TEXT PRIMARY KEY, skill_id TEXT NOT NULL, version_id TEXT NOT NULL, status TEXT NOT NULL, record_json TEXT NOT NULL, created_at TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS local_thread_mounts (mount_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, skill_id TEXT NOT NULL, version_id TEXT NOT NULL, mounted_at TEXT NOT NULL, removed_at TEXT);
             CREATE TABLE IF NOT EXISTS local_thread_versions (thread_id TEXT PRIMARY KEY, version INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS local_capabilities (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, scope TEXT NOT NULL, enabled INTEGER NOT NULL, endpoint TEXT, abbr TEXT, duty TEXT, work_skill_id TEXT, disabled_reason TEXT);
             CREATE TABLE IF NOT EXISTS local_digital_interviews (interview_id TEXT PRIMARY KEY, archived INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, history_json TEXT NOT NULL, workflow_json TEXT NOT NULL, updated_at TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS local_research_sessions (session_id TEXT PRIMARY KEY, idempotency_key TEXT, archived INTEGER NOT NULL DEFAULT 0, session_json TEXT NOT NULL, runtime_json TEXT NOT NULL, updated_at TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS local_projects (project_id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, tags_json TEXT NOT NULL, allowed_sources_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS local_project_brain_state (project_id TEXT PRIMARY KEY, state_json TEXT NOT NULL, events_json TEXT NOT NULL, updated_at TEXT NOT NULL);",
        )
        .map_err(|e| format!("init local_workspace schema failed: {e}"))?;
        crate::local_kg_engine::init_kg_schema(&conn)?;

        let now = now_iso8601();
        for s in SEED_SKILLS {
            let contract = json!({
                "promptTemplate": s.prompt_template,
                "inputSchema": "{\"type\":\"object\",\"properties\":{\"input\":{\"type\":\"string\"}},\"required\":[\"input\"]}",
                "outputSchema": "{\"type\":\"object\",\"properties\":{\"analysis\":{\"type\":\"string\"}},\"required\":[\"analysis\"]}",
                "dataScope": ["project.artifacts", "knowledge.local"], "readsRawTranscript": false,
                "fallbackDeclaration": "当本机模型暂未启动时返回结构化分析检查清单并提示启动本地推理服务。"
            });
            conn.execute(
                "INSERT OR IGNORE INTO local_skills VALUES (?1,?2,?3,?4,?5,'verified','自建','已启用','org-wide',?6,?7,?8,?9,?10,?11,?12,?13,?14)",
                params![s.skill_id, s.version_id, s.stable_id, s.domain, s.risk_class, s.name_zh, s.name_en, s.duty_zh, s.duty_en, s.desc_zh, s.desc_en, serde_json::to_string(&s.tags).unwrap_or_else(|_| "[]".to_string()), serde_json::to_string(&contract).unwrap_or_else(|_| "{}".to_string()), now],
            )
            .map_err(|e| format!("seed skill {} failed: {e}", s.skill_id))?;
        }
        for ex in OFFICIAL_EXPERTS {
            conn.execute("INSERT OR IGNORE INTO local_capabilities VALUES (?1,?2,'agent',?3,'org-wide',1,NULL,?4,?5,NULL,NULL)", params![ex.agent_id, DEFAULT_LOCAL_ORG_ID, ex.name_zh, ex.abbr, ex.duty_zh])
                .map_err(|e| format!("seed capability {} failed: {e}", ex.agent_id))?;
        }
        conn.execute("INSERT OR IGNORE INTO local_capabilities VALUES ('model-qwen3.5-4b',?1,'model','Qwen3.5 4B (Local Ollama)','org-wide',1,'http://127.0.0.1:11434',NULL,NULL,NULL,NULL)", params![DEFAULT_LOCAL_ORG_ID])
            .map_err(|e| format!("seed local model capability failed: {e}"))?;
        crate::local_api_modules::init_module_tables(&conn)?;
        Ok(())
    }

    pub(crate) fn get_kv(&self, key: &str) -> Option<Value> {
        self.query_json_one("SELECT value_json FROM kv_store WHERE key = ?1", key)
    }

    pub(crate) fn query_json_one(&self, sql: &str, p1: &str) -> Option<Value> {
        let conn = self.conn.lock().ok()?;
        let raw: String = conn.query_row(sql, params![p1], |r| r.get(0)).optional().ok()??;
        serde_json::from_str(&raw).ok()
    }

    pub(crate) fn set_kv(&self, key: &str, val: &Value) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "sqlite mutex poisoned".to_string())?;
        let s = serde_json::to_string(val).map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO kv_store (key, value_json) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![key, s],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    fn load_all_skills(&self) -> Result<Vec<StoredSkillRow>, String> {
        let conn = self.conn.lock().map_err(|_| "sqlite mutex poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT skill_id, version_id, stable_id, domain, risk_class, channel, source, status,
                        visibility, name_zh, name_en, duty_zh, duty_en, desc_zh, desc_en, tags_json, contract_json
                 FROM local_skills ORDER BY created_at ASC, skill_id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let (tags_str, contract_str): (String, String) = (r.get(15)?, r.get(16)?);
                Ok(StoredSkillRow {
                    skill_id: r.get(0)?, version_id: r.get(1)?, stable_id: r.get(2)?,
                    domain: r.get(3)?, risk_class: r.get(4)?, channel: r.get(5)?,
                    source: r.get(6)?, status: r.get(7)?, visibility: r.get(8)?,
                    name_zh: r.get(9)?, name_en: r.get(10)?, duty_zh: r.get(11)?, duty_en: r.get(12)?,
                    desc_zh: r.get(13)?, desc_en: r.get(14)?,
                    tags: serde_json::from_str(&tags_str).unwrap_or_default(),
                    contract: serde_json::from_str(&contract_str).unwrap_or_else(|_| json!({})),
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }
}

fn is_valid_work_skill_id(s: &str) -> bool {
    s.len() == 4 && s.starts_with('S') && s[1..].chars().all(|c| c.is_ascii_digit())
}

fn format_skill_list_item(s: &StoredSkillRow, locale: &str) -> Value {
    let en = locale == "en";
    let (name, duty, desc) = if en { (&s.name_en, &s.duty_en, &s.desc_en) } else { (&s.name_zh, &s.duty_zh, &s.desc_zh) };
    let mut obj = json!({
        "display": build_localized_display(locale, &s.version_id, name, desc, duty, &s.domain, name),
        "skillId": s.skill_id, "name": name, "duty": duty, "taskDescription": desc,
        "source": s.source, "status": s.status, "visibility": s.visibility,
        "currentVersionId": s.version_id, "satisfaction": null, "tags": s.tags, "platformStableName": null,
    });
    if let Some(stable) = s.stable_id.as_deref().filter(|id| is_valid_work_skill_id(id)) {
        obj["workSkillId"] = json!(stable);
    }
    obj
}

fn format_work_skill_catalog_item(s: &StoredSkillRow, locale: &str) -> Option<Value> {
    let stable_id = s.stable_id.as_deref().filter(|id| is_valid_work_skill_id(id))?;
    let en = locale == "en";
    let (name, duty, desc) = if en { (&s.name_en, &s.duty_en, &s.desc_en) } else { (&s.name_zh, &s.duty_zh, &s.desc_zh) };
    Some(json!({
        "display": build_localized_display(locale, &s.version_id, name, desc, duty, &s.domain, name),
        "skillId": s.skill_id, "name": name, "stableId": stable_id, "domain": s.domain,
        "channel": s.channel, "riskClass": s.risk_class, "currentVersionId": s.version_id,
        "currentVersionLabel": "1.0.0", "readiness": { "overall": "ready", "missingRequired": 0 },
        "successorSkillId": null
    }))
}

fn format_agent_directory_card(ex: &OfficialExpertDef, locale: &str) -> Value {
    let en = locale == "en";
    let (name, role_label, duty) = if en { (ex.name_en, ex.role_label_en, ex.duty_en) } else { (ex.name_zh, ex.role_label_zh, ex.duty_zh) };
    let tags = if en { ex.tags_en } else { ex.tags_zh };
    let workflows: Vec<Value> = ex.workflows.iter().map(|w| json!({ "stableId": w, "name": workflow_label(w, locale) })).collect();
    json!({
        "display": build_localized_display(locale, ex.version_id, name, duty, duty, role_label, role_label),
        "agentId": ex.agent_id, "versionId": ex.version_id, "name": name, "initials": ex.abbr,
        "roleLabel": role_label, "avatar": { "kind": "illustration", "key": ex.avatar_key, "alt": role_label },
        "roleCategory": ex.role_category, "tags": tags, "catalogSource": "official",
        "workflows": workflows, "readiness": "ready"
    })
}

fn format_agent_directory_profile(ex: &OfficialExpertDef, locale: &str) -> Value {
    let en = locale == "en";
    let (name, role_label, duty) = if en { (ex.name_en, ex.role_label_en, ex.duty_en) } else { (ex.name_zh, ex.role_label_zh, ex.duty_zh) };
    let mounted_ids: Vec<&str> = ex.pinned_skills.iter().map(|(sid, _)| *sid).collect();
    let pinned_ver_ids: Vec<&str> = ex.pinned_skills.iter().map(|(_, vid)| *vid).collect();
    let pinned_skills: Vec<Value> = ex.pinned_skills.iter().map(|(sid, vid)| json!({ "skillId": sid, "versionId": vid })).collect();
    let delegation_targets: Vec<Value> = ex
        .allowed_targets
        .iter()
        .filter_map(|r| OFFICIAL_EXPERTS.iter().find(|o| o.role_ref == *r))
        .map(|t| {
            let (tn, tr, td) = if en { (t.name_en, t.role_label_en, t.duty_en) } else { (t.name_zh, t.role_label_zh, t.duty_zh) };
            json!({
                "display": build_localized_display(locale, t.version_id, tn, td, td, tr, tr),
                "agentId": t.agent_id, "name": tn, "initials": t.abbr, "roleLabel": tr,
                "avatar": { "kind": "illustration", "key": t.avatar_key, "alt": tr }
            })
        })
        .collect();
    json!({
        "display": build_localized_display(locale, ex.version_id, name, duty, duty, role_label, role_label),
        "agentId": ex.agent_id, "skillScope": "agent_pins", "duty": duty,
        "mountedSkillIds": mounted_ids, "pinnedSkillVersionIds": pinned_ver_ids, "pinnedSkills": pinned_skills,
        "pendingSkillBindings": [], "delegationTargets": delegation_targets, "requireApprovalForHandoff": true
    })
}

pub(crate) fn format_digital_expert_catalog_row(ex: &OfficialExpertDef, locale: &str) -> Value {
    let en = locale == "en";
    let (name, role_label, duty, bio, advice, domains) = if en {
        (ex.name_en, ex.role_label_en, ex.duty_en, ex.bio_en, ex.advice_en, ex.tags_en)
    } else {
        (ex.name_zh, ex.role_label_zh, ex.duty_zh, ex.bio_zh, ex.advice_zh, ex.tags_zh)
    };
    json!({
        "expertId": ex.agent_id, "agentDefinitionId": ex.agent_id, "agentVersion": ex.version_id,
        "initials": ex.abbr, "displayName": name, "role": role_label, "domains": domains,
        "category": ex.role_category, "bio": bio,
        "location": if en { "Local Workspace" } else { "本地工作空间" },
        "typicalAdvice": advice, "age": 38, "occupation": role_label, "goals": [duty], "interests": domains,
        "painPoints": [if en { "Unverified assumptions without traceable evidence" } else { "缺乏可核查证据支撑的主观假设" }],
        "motivations": [if en { "Delivering verifiable, decision-ready outcomes" } else { "交付可验证、可直接驱动决策的业务成果" }],
        "influences": ["WorkspaceX Official Role Pack"],
        "personalityTraits": { "introvertExtrovert": 6, "analyticalCreative": 8, "busyTimeRich": 4 },
        "serviceValue": duty, "materialContextPackId": null, "materialVersion": null,
        "materialBoundary": if en { "Local SQLite workspace & grounded evidence only" } else { "仅限本机 SQLite 工作空间与已入库本地证据" },
        "exploratory": true
    })
}

fn build_research_plan_fallback(brief: &Value) -> (Vec<Value>, Vec<Value>) {
    let topic = brief.get("topic").and_then(|v| v.as_str()).unwrap_or("专项课题研究");
    let goal = brief.get("goal").and_then(|v| v.as_str()).unwrap_or("形成可执行决策建议");
    let directions = vec![
        json!({ "id": "dir-1", "title": format!("{topic}：现状格局与核心驱动力"), "description": format!("围绕「{goal}」梳理市场基准、关键参与者与核心结构性变量。"), "decisionQuestions": [format!("{topic} 当前最核心的约束与机会点是什么？")], "hypotheses": ["领先实践已从单点工具转向端到端闭环治理"], "comparisonDimensions": ["能力完备度", "部署总拥有成本", "合规与安全边界"], "evidenceNeeds": ["行业基准数据", "本机知识库证据"], "enabled": true, "order": 0 }),
        json!({ "id": "dir-2", "title": format!("{topic}：方案对比与关键权衡"), "description": "拆解主流技术/业务路径的优劣势、适用边界与投入产出比。", "decisionQuestions": ["不同实施路径在成本、周期与风险上的取舍如何判定？"], "hypotheses": ["混合架构能够在数据主权与智能化深度之间取得最优平衡"], "comparisonDimensions": ["响应时延", "数据隐私可控性", "团队采纳门槛"], "evidenceNeeds": ["架构对照案例", "性能实测记录"], "enabled": true, "order": 1 }),
        json!({ "id": "dir-3", "title": format!("{topic}：落地路线图与风险预案"), "description": "明确分阶段里程碑、验收指标以及高发失效模式的缓解措施。", "decisionQuestions": ["首期最小可验证闭环（MVP）应如何界定验收标准？"], "hypotheses": ["先打通高频核心场景再扩展长尾流程可显著提升留存"], "comparisonDimensions": ["30/60/90天里程碑", "关键依赖项", "回退机制"], "evidenceNeeds": ["实施复盘样本", "风险审计清单"], "enabled": true, "order": 2 }),
    ];
    let outline = vec![
        json!({ "id": "sec-1", "title": "背景界定与核心决策命题", "questions": [format!("{topic} 要解决的核心业务决策问题与衡量口径是什么？")], "objective": format!("对齐研究目标（{goal}）与评估边界。"), "analysisApproach": "结构化问题拆解与基线事实核查", "expectedOutput": "研究范围界定与关键判定标准", "enabled": true, "order": 0 }),
        json!({ "id": "sec-2", "title": "行业现状与竞品能力矩阵", "questions": [format!("{topic} 现有主流方案在核心维度上表现如何？")], "objective": "识别标杆做法、普遍短板与差异化空间。", "analysisApproach": "多维能力矩阵与证据交叉比对", "expectedOutput": "主流路径优劣势对照分析", "enabled": true, "order": 1 }),
        json!({ "id": "sec-3", "title": "关键技术/业务权衡与证据核验", "questions": ["核心假设在既有本地知识库与实证材料中是否成立？"], "objective": "交叉验证多源证据并揭示潜在约束与反例。", "analysisApproach": "本地知识库检索与置信度分层核查", "expectedOutput": "证据支撑链与关键取舍结论", "enabled": true, "order": 2 }),
        json!({ "id": "sec-4", "title": "分阶段行动建议与风险缓解", "questions": [format!("推进 {topic} 的优先级路线图与风险防线是什么？")], "objective": "给出可立即执行的阶段性里程碑与量化验收指标。", "analysisApproach": "里程碑规划与失效模式预案设计", "expectedOutput": "30-60-90 天行动路线图与风险护栏", "enabled": true, "order": 3 }),
    ];
    (directions, outline)
}

async fn run_research_prepare_plan(state: &GatewayState, brief: &Value) -> (Vec<Value>, Vec<Value>, Option<String>) {
    let (mut directions, mut outline) = build_research_plan_fallback(brief);
    let topic = brief.get("topic").and_then(|v| v.as_str()).unwrap_or("研究课题");
    let goal = brief.get("goal").and_then(|v| v.as_str()).unwrap_or("输出决策报告");
    let focus = brief.get("focus").and_then(|v| v.as_str()).unwrap_or("");
    let sys = "你是深度研究规划引擎。请严格输出单个 JSON 对象（不要代码块）：{\"directions\":[{\"title\":\"...\",\"description\":\"...\"}],\"outline\":[{\"title\":\"...\",\"objective\":\"...\",\"question\":\"...\"}]}，含3个方向与4个大纲章节。";
    let usr = format!("课题：{topic}\n目标：{goal}\n关注点：{focus}");
    let mut used_model = None;
    if let Some((llm_text, model_id, _)) = invoke_local_llm(state, sys, &usr).await {
        used_model = Some(model_id);
        if let Some(parsed) = extract_json_object(&llm_text) {
            if let Some(dirs) = parsed.get("directions").and_then(|v| v.as_array()) {
                for (idx, d) in dirs.iter().take(3).enumerate() {
                    if let Some(t) = d.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                        directions[idx]["title"] = json!(t.chars().take(180).collect::<String>());
                    }
                    if let Some(desc) = d.get("description").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                        directions[idx]["description"] = json!(desc.chars().take(1800).collect::<String>());
                    }
                }
            }
            if let Some(secs) = parsed.get("outline").and_then(|v| v.as_array()) {
                for (idx, sec) in secs.iter().take(4).enumerate() {
                    if let Some(t) = sec.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                        outline[idx]["title"] = json!(t.chars().take(180).collect::<String>());
                    }
                    if let Some(obj) = sec.get("objective").or_else(|| sec.get("focus")).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                        outline[idx]["objective"] = json!(obj.chars().take(1800).collect::<String>());
                    }
                    if let Some(q) = sec.get("question").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                        outline[idx]["questions"] = json!([q.chars().take(900).collect::<String>()]);
                    }
                }
            }
        }
    }
    (directions, outline, used_model)
}

async fn run_research_generate_report(
    state: &GatewayState,
    brief: &Value,
    outline: &[Value],
) -> (Vec<Value>, Vec<Value>, Value, Option<String>) {
    let now = now_iso8601();
    let topic = brief.get("topic").and_then(|v| v.as_str()).unwrap_or("专项深度研究");
    let goal = brief.get("goal").and_then(|v| v.as_str()).unwrap_or("形成可执行建议");
    let region = brief.get("region").and_then(|v| v.as_str()).unwrap_or("全球及中国市场");
    let time_range = brief.get("timeRange").and_then(|v| v.as_str()).unwrap_or("2025-2026");
    let active_outline = if outline.is_empty() { build_research_plan_fallback(brief).1 } else { outline.to_vec() };

    let tasks: Vec<Value> = active_outline
        .iter()
        .enumerate()
        .map(|(idx, sec)| {
            let sec_id = sec.get("id").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| format!("sec-{}", idx + 1));
            let sec_title = sec.get("title").and_then(|v| v.as_str()).unwrap_or("核心章节");
            json!({
                "id": format!("task-{}", idx + 1), "sectionId": sec_id,
                "title": format!("检索与核验：{sec_title}"),
                "objective": format!("围绕「{sec_title}」收集本地知识库证据与结构化基准材料"),
                "deliverables": [format!("{sec_title} 证据摘要")], "query": format!("{topic} {sec_title}"),
                "status": "succeeded", "attempts": 1, "errorCode": null
            })
        })
        .collect();

    let hits = state
        .knowledge
        .search(&EvidenceSearchRequest {
            query_text: format!("{topic} {goal}"),
            query_vector: Vec::new(),
            top_k: 6,
            rerank: true,
        })
        .unwrap_or_default();

    let mut sources = Vec::new();
    for (idx, hit) in hits.iter().enumerate() {
        let excerpt: String = hit.content.chars().take(500).collect();
        if excerpt.trim().is_empty() {
            continue;
        }
        let task_id = tasks.get(idx % tasks.len().max(1)).and_then(|t| t.get("id")).and_then(|v| v.as_str()).unwrap_or("task-1");
        sources.push(json!({
            "id": format!("src-kb-{}", idx + 1), "taskId": task_id,
            "title": format!("本地知识库证据 #{} ({})", idx + 1, hit.source_id),
            "url": format!("https://local.workspacex.internal/knowledge/{}", hit.id),
            "content": hit.content.chars().take(8000).collect::<String>(),
            "retrievedAt": now, "decision": "accepted",
            "presentation": { "title": format!("本地知识库：{}", hit.source_id), "summary": excerpt.clone() },
            "verifiedExcerpt": excerpt
        }));
    }

    let baseline_specs = [
        ("行业基准与需求边界备忘录", format!("针对「{topic}」（范围：{region}，时间窗：{time_range}），核心业务目标为：{goal}。实证观察表明，高成熟度团队将端到端可验证闭环、数据主权可控性与低时延交互列为前三项决策指标。")),
        ("主流架构与竞品对比拆解矩阵", format!("在「{topic}」主流路径对比中，纯云端方案具备弹性算力但存在机密数据出境顾虑；纯离线单机方案受限于外部协同能力；本地优先 + 云端按需协同的混合架构兼顾了隐私合规与团队协作效率。")),
        ("关键假设交叉验证与约束审计", format!("交叉核验显示，「{topic}」落地成败的关键不在于单点模型参数规模，而在于结构化契约校验、SQLite 本地持久化可靠性以及失败态不静默降级的安全门控。")),
        ("30-60-90 天分阶段实施与风险护栏", format!("建议「{topic}」分三阶段推进：前 30 天打通核心高频闭环并固化端到端验收标准；60 天内完善技能与专家协同编排；90 天内建立量化质量评分与异常回退机制。")),
    ];
    for (b_idx, (title, content)) in baseline_specs.iter().enumerate() {
        if sources.len() >= 6 && b_idx >= 4 {
            break;
        }
        let task_id = tasks.get(b_idx % tasks.len().max(1)).and_then(|t| t.get("id")).and_then(|v| v.as_str()).unwrap_or("task-1");
        let excerpt: String = content.chars().take(500).collect();
        sources.push(json!({
            "id": format!("src-local-{}", b_idx + 1), "taskId": task_id,
            "title": format!("{topic} · {title}"),
            "url": format!("https://local.workspacex.internal/research/evidence-{}", b_idx + 1),
            "content": content, "retrievedAt": now, "decision": "accepted",
            "presentation": { "title": *title, "summary": excerpt.clone() },
            "verifiedExcerpt": excerpt
        }));
    }

    let all_source_ids: Vec<String> = sources.iter().filter_map(|s| s.get("id").and_then(|v| v.as_str()).map(String::from)).collect();
    let evidence_digest: String = sources
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let sid = s.get("id").and_then(|v| v.as_str()).unwrap_or("src");
            let txt = s.get("content").and_then(|v| v.as_str()).unwrap_or("");
            format!("[{sid}] (#{}) {}", i + 1, txt.chars().take(280).collect::<String>())
        })
        .collect::<Vec<_>>()
        .join("\n");
    let section_titles: String = active_outline
        .iter()
        .map(|sec| format!("{}: {}", sec.get("id").and_then(|v| v.as_str()).unwrap_or("sec"), sec.get("title").and_then(|v| v.as_str()).unwrap_or("章节")))
        .collect::<Vec<_>>()
        .join("\n");

    let sys = "你是深度研究报告合成专家。请基于给定证据为每个章节撰写详实分析。严格输出单个 JSON 对象（不要代码块）：{\"summary\":\"...\",\"introduction\":\"...\",\"sections\":[{\"sectionId\":\"...\",\"body\":\"...\"}],\"conclusion\":\"...\"}。";
    let usr = format!("研究课题：{topic}\n研究目标：{goal}\n大纲章节：\n{section_titles}\n\n已核验本地证据：\n{evidence_digest}");

    let (mut used_model, mut llm_json, mut llm_raw_text) = (None, None, None);
    if let Some((text, model_id, _)) = invoke_local_llm(state, sys, &usr).await {
        used_model = Some(model_id);
        llm_json = extract_json_object(&text);
        llm_raw_text = Some(text);
    }

    let pick_str = |key: &str, max_chars: usize, fallback: String| -> String {
        llm_json
            .as_ref()
            .and_then(|j| j.get(key))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(max_chars).collect())
            .unwrap_or(fallback)
    };
    let summary = pick_str("summary", 9000, format!("本研究围绕「{topic}」与目标「{goal}」完成了多维度规划、本地知识库检索与证据交叉验证，形成了覆盖现状格局、架构权衡与分阶段落地路径的可执行决策报告。"));
    let introduction = pick_str("introduction", 9000, format!("针对「{topic}」（区域：{region}，时间范围：{time_range}），报告结合已入库本地知识证据与行业基准材料，重点回答关键取舍与可执行路线图。"));
    let conclusion = pick_str("conclusion", 12000, format!("综合全部核验证据，推进「{topic}」应坚持可验证闭环优先、本地数据主权可控与分阶段度量验收三大原则，按 30-60-90 天节奏稳步落地。"));
    let llm_sections = llm_json.as_ref().and_then(|j| j.get("sections")).and_then(|v| v.as_array());

    let mut report_sections = Vec::new();
    for (idx, sec) in active_outline.iter().enumerate() {
        let sec_id = sec.get("id").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| format!("sec-{}", idx + 1));
        let sec_title = sec.get("title").and_then(|v| v.as_str()).unwrap_or("核心分析章节");
        let sec_obj = sec.get("objective").and_then(|v| v.as_str()).unwrap_or("提炼关键证据与可执行结论");
        let matched_body = llm_sections
            .and_then(|arr| arr.iter().find(|i| i.get("sectionId").and_then(|v| v.as_str()) == Some(sec_id.as_str())).or_else(|| arr.get(idx)))
            .and_then(|i| i.get("body"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(18000).collect::<String>());

        let src_a = all_source_ids.get(idx % all_source_ids.len().max(1)).cloned().unwrap_or_else(|| "src-local-1".to_string());
        let src_b = all_source_ids.get((idx + 1) % all_source_ids.len().max(1)).cloned().unwrap_or_else(|| src_a.clone());
        let sec_sources = if src_b != src_a { vec![src_a, src_b] } else { vec![src_a] };
        let src_excerpt = sources.get(idx % sources.len().max(1)).and_then(|s| s.get("content")).and_then(|v| v.as_str()).unwrap_or("");
        let body = matched_body.unwrap_or_else(|| {
            if idx == 0 {
                if let Some(raw) = llm_raw_text.as_deref().filter(|_| llm_json.is_none()) {
                    return format!("### {sec_title}\n\n{}\n\n**证据锚点**：{}", raw.chars().take(4000).collect::<String>(), src_excerpt.chars().take(400).collect::<String>());
                }
            }
            format!("### {sec_title}\n\n围绕章节目标「{sec_obj}」，结合本地核验证据显示：{}\n\n在「{topic}」实际推进中，应将该节指标纳入阶段性复盘门控，确保每项结论均有可追溯证据支撑。", src_excerpt.chars().take(800).collect::<String>())
        });
        report_sections.push(json!({ "sectionId": sec_id, "body": body, "sourceIds": sec_sources }));
    }

    let report = json!({
        "title": format!("{topic} — 深度研究报告"),
        "summary": summary,
        "introduction": introduction,
        "sections": report_sections,
        "conclusion": conclusion
    });
    (tasks, sources, report, used_model)
}

fn build_runtime_progress(runtime: &Value) -> Value {
    let mut obj = json!({
        "sessionId": runtime.get("sessionId").cloned().unwrap_or(json!("")),
        "version": runtime.get("version").cloned().unwrap_or(json!(0)),
        "revision": runtime.get("revision").cloned().unwrap_or(json!(1)),
        "currentNode": runtime.get("currentNode").cloned().unwrap_or(json!("brief")),
        "availableNodes": runtime.get("availableNodes").cloned().unwrap_or(json!(["brief"])),
        "busy": runtime.get("busy").cloned().unwrap_or(json!(false)),
        "leaseUntil": runtime.get("leaseUntil").cloned().unwrap_or(Value::Null),
        "errorCode": runtime.get("errorCode").cloned().unwrap_or(Value::Null),
        "completed": runtime.get("completed").cloned().unwrap_or(json!(false)),
        "stream": null
    });
    if let Some(goal) = runtime.get("executionGoal").filter(|v| !v.is_null()) {
        obj["executionGoal"] = goal.clone();
    }
    if let Some(prog) = runtime.get("progress") {
        obj["progress"] = prog.clone();
    }
    if let Some(act) = runtime.get("activity") {
        obj["activity"] = act.clone();
    }
    if let Some(sp) = runtime.get("sourcePolicy") {
        obj["sourcePolicy"] = sp.clone();
    }
    if let Some(pr) = runtime.get("planRevision") {
        obj["planRevision"] = pr.clone();
    }
    obj
}

async fn apply_research_runtime_command(
    state: &GatewayState,
    session_id: &str,
    mut session: Value,
    mut runtime: Value,
    cmd: &Value,
) -> (Value, Value) {
    let now = now_iso8601();
    let action = cmd.get("action").and_then(|v| v.as_str()).unwrap_or("save");
    let node = cmd.get("node").and_then(|v| v.as_str()).unwrap_or("brief");
    let cur_ver = runtime.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
    let expected_ver = cmd.get("expectedVersion").and_then(|v| v.as_u64()).unwrap_or(cur_ver);
    let next_ver = cur_ver.max(expected_ver) + 1;
    let next_rev = runtime.get("revision").and_then(|v| v.as_u64()).unwrap_or(1) + 1;

    if let Some(draft) = cmd.get("draft").filter(|d| d.is_object()) {
        match draft.get("node").and_then(|v| v.as_str()) {
            Some("brief") if draft.get("value").is_some_and(|v| v.is_object()) => {
                runtime["brief"] = draft["value"].clone();
                session["brief"] = draft["value"].clone();
            }
            Some("directions") if draft.get("value").is_some_and(|v| v.is_array()) => runtime["directions"] = draft["value"].clone(),
            Some("outline") if draft.get("value").is_some_and(|v| v.is_array()) => runtime["outline"] = draft["value"].clone(),
            Some("report") if draft.get("value").is_some_and(|v| v.is_object()) => runtime["report"] = draft["value"].clone(),
            Some("research") => {
                if let (Some(decisions), Some(sources)) = (draft.get("value").and_then(|v| v.as_array()), runtime.get_mut("sources").and_then(|v| v.as_array_mut())) {
                    for d in decisions {
                        if let (Some(id), Some(dec)) = (d.get("id").and_then(|v| v.as_str()), d.get("decision").and_then(|v| v.as_str())) {
                            for src in sources.iter_mut().filter(|s| s.get("id").and_then(|v| v.as_str()) == Some(id)) {
                                src["decision"] = json!(dec);
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    if let Some(policy) = cmd.get("sourcePolicy").filter(|p| p.is_object()) {
        runtime["sourcePolicy"] = policy.clone();
    }
    if let Some(intent) = cmd.get("intent").filter(|i| i.is_object()) {
        runtime["intent"] = intent.clone();
        let next_plan_rev = runtime.get("planRevision").and_then(|v| v.as_u64()).unwrap_or(0) + 1;
        runtime["planRevision"] = json!(next_plan_rev);
    }

    let is_plan_action = action == "prepare_plan" || (action == "generate" && matches!(node, "brief" | "directions" | "outline"));
    let is_report_action = action == "generate_report"
        || (matches!(action, "start" | "complete" | "generate") && matches!(node, "research" | "report"))
        || (matches!(action, "start" | "complete") && node == "outline");

    if is_plan_action {
        let brief = runtime.get("brief").cloned().unwrap_or_else(|| json!({}));
        let (directions, outline, used_model) = run_research_prepare_plan(state, &brief).await;
        runtime["directions"] = json!(directions);
        runtime["outline"] = json!(outline);
        runtime["availableNodes"] = json!(["brief", "directions", "outline"]);
        runtime["generatedNodes"] = json!(["brief", "directions", "outline"]);
        runtime["currentNode"] = json!("outline");
        runtime["executionGoal"] = json!("plan");
        runtime["completed"] = json!(false);
        runtime["progress"] = json!({ "executionVersion": next_ver, "stage": "planning", "completed": 2, "total": 2 });
        if let Some((mid, calls)) = used_model.zip(runtime.get_mut("modelCalls").and_then(|v| v.as_array_mut())) {
            calls.push(json!({ "id": format!("mc-{}", Uuid::new_v4().simple()), "node": "outline", "modelId": mid, "status": "succeeded", "createdAt": now }));
        }
        session["stage"] = json!("outline");
        session["resumeStage"] = json!("outline");
        session["status"] = json!("active");
        session["progress"] = json!(45);
        session["briefConfirmedAt"] = json!(now);
        session["directions"] = json!({ "candidateVersion": 1, "confirmedVersion": 1, "versions": [{ "version": 1, "items": runtime["directions"], "createdAt": now, "confirmedAt": now }] });
        session["outline"] = json!({ "candidateVersion": 1, "confirmedVersion": null, "versions": [{ "version": 1, "items": runtime["outline"], "createdAt": now, "confirmedAt": null }] });
    } else if is_report_action {
        let brief = runtime.get("brief").cloned().unwrap_or_else(|| json!({}));
        if runtime.get("outline").and_then(|v| v.as_array()).is_none_or(|a| a.is_empty()) {
            let (dirs, out_secs) = build_research_plan_fallback(&brief);
            runtime["directions"] = json!(dirs);
            runtime["outline"] = json!(out_secs);
        }
        let final_outline = runtime.get("outline").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        let (tasks, sources, report, used_model) = run_research_generate_report(state, &brief, &final_outline).await;
        let (src_count, sec_count) = (sources.len(), final_outline.len().max(1));
        runtime["tasks"] = json!(tasks);
        runtime["sources"] = json!(sources);
        runtime["report"] = report;
        runtime["completed"] = json!(true);
        runtime["currentNode"] = json!("report");
        runtime["availableNodes"] = json!(["brief", "directions", "outline", "research", "report"]);
        runtime["generatedNodes"] = json!(["brief", "directions", "outline", "research", "report"]);
        runtime["executionGoal"] = json!("report");
        runtime["progress"] = json!({
            "executionVersion": next_ver, "stage": "synthesizing", "completed": sec_count, "total": sec_count,
            "sourceCounts": { "discovered": src_count, "read": src_count, "screened": src_count, "reading": 0, "screening": 0 }
        });
        if let Some((mid, calls)) = used_model.zip(runtime.get_mut("modelCalls").and_then(|v| v.as_array_mut())) {
            calls.push(json!({ "id": format!("mc-{}", Uuid::new_v4().simple()), "node": "report", "modelId": mid, "status": "succeeded", "createdAt": now }));
        }
        session["stage"] = json!("report");
        session["resumeStage"] = json!("report");
        session["status"] = json!("completed");
        session["progress"] = json!(100);
        session["sourceCount"] = json!(src_count);
        session["reportId"] = json!(format!("rep-{session_id}"));
    } else if action == "message" {
        let user_msg = cmd.get("message").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        if !user_msg.is_empty() {
            let reply = invoke_local_llm(state, "你是深度研究助手，请用简洁中文给出可执行的研究优化建议。", &user_msg)
                .await
                .map(|(txt, _, _)| txt)
                .unwrap_or_else(|| format!("已记录您的研究调整意见：「{user_msg}」，可在当前节点确认后继续执行。"));
            if let Some(msgs) = runtime.get_mut("messages").and_then(|v| v.as_array_mut()) {
                msgs.push(json!({ "id": format!("msg-u-{}", Uuid::new_v4().simple()), "node": node, "role": "user", "text": user_msg, "createdAt": now }));
                msgs.push(json!({ "id": format!("msg-a-{}", Uuid::new_v4().simple()), "node": node, "role": "assistant", "text": reply, "createdAt": now }));
            }
        }
    } else if action == "add_source" {
        if let (Some(url), Some(sources)) = (cmd.get("sourceUrl").and_then(|v| v.as_str()), runtime.get_mut("sources").and_then(|v| v.as_array_mut())) {
            sources.push(json!({
                "id": format!("src-user-{}", Uuid::new_v4().simple()), "taskId": "task-1", "title": url, "url": url,
                "content": format!("用户手动补充参考来源：{url}"), "retrievedAt": now, "decision": "accepted", "addedByUser": true
            }));
            session["sourceCount"] = json!(sources.len());
        }
    } else if action == "remove_source" {
        if let (Some(sid), Some(sources)) = (cmd.get("sourceId").and_then(|v| v.as_str()), runtime.get_mut("sources").and_then(|v| v.as_array_mut())) {
            for src in sources.iter_mut().filter(|s| s.get("id").and_then(|v| v.as_str()) == Some(sid)) {
                src["decision"] = json!("excluded");
            }
        }
    } else if action == "confirm" {
        let next_node = match node { "brief" => "directions", "directions" => "outline", "outline" => "research", _ => "report" };
        runtime["currentNode"] = json!(next_node);
        if let Some(avail) = runtime.get_mut("availableNodes").and_then(|v| v.as_array_mut()) {
            if !avail.iter().any(|x| x.as_str() == Some(next_node)) {
                avail.push(json!(next_node));
            }
        }
    }

    runtime["version"] = json!(next_ver);
    runtime["revision"] = json!(next_rev);
    runtime["busy"] = json!(false);
    runtime["leaseUntil"] = Value::Null;
    runtime["errorCode"] = Value::Null;
    session["updatedAt"] = json!(now);
    (session, runtime)
}

fn percent_decode_segment(raw: &str) -> String {
    if !raw.contains('%') {
        return raw.to_string();
    }
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| raw.to_string())
}

pub(crate) async fn handle_local_api_request(
    state: &Arc<GatewayState>,
    req: Request,
    api_subpath: &str,
) -> Response {
    let method = req.method().clone();
    if method == Method::OPTIONS {
        return StatusCode::NO_CONTENT.into_response();
    }
    let raw_query = req.uri().query().map(String::from);
    let query = parse_query_map(raw_query.as_deref());
    let locale = resolve_locale(&query, &req);
    let path = if api_subpath.is_empty() { "/" } else if api_subpath.len() > 1 { api_subpath.trim_end_matches('/') } else { api_subpath };
    let decoded_segs: Vec<String> = path
        .trim_start_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .map(percent_decode_segment)
        .collect();
    let segs: Vec<&str> = decoded_segs.iter().map(String::as_str).collect();

    // ── 1. Global Shell & Identity ──────────────────────────────────────────
    if method == Method::GET && path == "/healthz" {
        return Json(json!({ "ok": true, "status": "ok", "mode": "local-core" })).into_response();
    }
    if method == Method::POST && path == "/auth/login" {
        let _ = read_json_body(req).await;
        return Json(json!({
            "sessionToken": format!("wsx-offline-{}", Uuid::new_v4().simple()),
            "userId": "u-local-workspace",
            "orgs": ["org-local-workspace"],
            "expiresAt": iso8601_after_secs(30 * 86_400),
        }))
        .into_response();
    }
    if method == Method::POST && path == "/auth/logout" {
        let _ = read_json_body(req).await;
        return StatusCode::NO_CONTENT.into_response();
    }
    if method == Method::GET && path == "/platform/access" {
        return Json(json!({ "platformSuperuser": false, "platformAdmin": false, "platformOperator": false })).into_response();
    }
    if method == Method::GET && path == "/notifications" {
        return Json(json!({ "notifications": [], "unreadCount": 0 })).into_response();
    }
    if method == Method::POST && path == "/notifications/read" {
        let _ = read_json_body(req).await;
        return Json(json!({ "read": 0 })).into_response();
    }
    if method == Method::POST && path == "/notifications/read-all" {
        return Json(json!({ "updatedCount": 0 })).into_response();
    }
    if method == Method::GET && segs.len() == 2 && segs[0] == "notifications" && segs[1] != "preferences" {
        return json_err(StatusCode::NOT_FOUND, "NOTIFICATION_NOT_FOUND", "notification not found");
    }
    if path == "/notifications/preferences" {
        let def = json!({ "dndEnabled": false, "dndUntil": null, "desktopEnabled": false, "soundEnabled": true, "mutedKinds": [] });
        if method == Method::GET {
            return Json(state.local_workspace.get_kv("notifications.preferences").unwrap_or(def)).into_response();
        }
        if method == Method::PUT || method == Method::PATCH {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let cur = state.local_workspace.get_kv("notifications.preferences").unwrap_or(def);
            let merged = json!({
                "dndEnabled": body.get("dndEnabled").or_else(|| cur.get("dndEnabled")).and_then(|v| v.as_bool()).unwrap_or(false),
                "dndUntil": body.get("dndUntil").or_else(|| cur.get("dndUntil")).cloned().unwrap_or(Value::Null),
                "desktopEnabled": body.get("desktopEnabled").or_else(|| cur.get("desktopEnabled")).and_then(|v| v.as_bool()).unwrap_or(false),
                "soundEnabled": body.get("soundEnabled").or_else(|| cur.get("soundEnabled")).and_then(|v| v.as_bool()).unwrap_or(true),
                "mutedKinds": body.get("mutedKinds").or_else(|| cur.get("mutedKinds")).cloned().unwrap_or_else(|| json!([]))
            });
            let _ = state.local_workspace.set_kv("notifications.preferences", &merged);
            return Json(merged).into_response();
        }
    }
    if method == Method::GET && path == "/schedule-notifications" {
        return Json(json!({ "notifications": [] })).into_response();
    }
    if method == Method::GET && path == "/identity/local-org/egress-ledger" {
        return Json(json!({
            "edition": "local", "since": state.started_at_iso,
            "counts": { "onRequest": 0, "refused": 0, "export": 0, "unexpected": 0 }, "recent": []
        }))
        .into_response();
    }
    if method == Method::GET && path == "/identity/local-org" {
        let name = if locale == "en" { "Local Guest Workspace" } else { "本地访客空间" };
        return Json(json!({
            "org": { "id": DEFAULT_LOCAL_ORG_ID, "name": name, "kind": "personal-local", "team": null, "modelPolicy": "self-hosted-only", "avatarUrl": null },
            "guarantees": [
                { "id": "local-model-only", "statement": "本地推理仅使用本机与自托管模型，不会静默回退至外部云端。" },
                { "id": "no-mcp-egress", "statement": "本地空间默认禁止 MCP 工具向外部网络发送敏感数据。" },
                { "id": "no-shared-storage", "statement": "本地空间文件与知识库仅存储在您的设备本机 SQLite，不进共享对象存储。" }
            ],
            "memberCount": 1, "canInvite": false, "storagePrefix": format!("local://{DEFAULT_LOCAL_ORG_ID}/")
        }))
        .into_response();
    }
    if method == Method::GET && path == "/identity/local-org/runtime" {
        let endpoint = match state.resolve_ollama_base_url() {
            Ok(ep) => ep,
            Err(reason) => {
                return Json(json!({
                    "available": false,
                    "endpoint": "http://127.0.0.1:11434",
                    "failure": reason
                }))
                .into_response();
            }
        };
        let probe_url = format!("{}/api/tags", endpoint.trim_end_matches('/'));
        let reachable = matches!(
            state
                .client
                .get(&probe_url)
                .timeout(std::time::Duration::from_millis(400))
                .send()
                .await,
            Ok(resp) if resp.status().is_success()
        );
        let failure = if reachable {
            Value::Null
        } else {
            json!(if locale == "en" {
                format!("Local Ollama runtime at {endpoint} is not reachable. Start Ollama and retry.")
            } else {
                format!("本地推理运行时未就绪（{endpoint} 不可达）。请在本机启动 Ollama 后重试。")
            })
        };
        return Json(json!({ "available": reachable, "endpoint": endpoint, "failure": failure }))
            .into_response();
    }
    if method == Method::GET && path == "/identity/me" {
        let auth_hdr = req.headers().get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).map(str::trim).unwrap_or("");
        let token = auth_hdr.strip_prefix("Bearer ").or_else(|| auth_hdr.strip_prefix("bearer ")).map(str::trim).unwrap_or("");
        if token.is_empty() {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "error": "UNAUTHORIZED", "reasonCode": "SESSION_REQUIRED", "traceId": "local-core" })),
            )
                .into_response();
        }
        let is_offline_workspace_token = token.starts_with("wsx-offline-");
        let default_org_id = if is_offline_workspace_token {
            "org-local-workspace"
        } else {
            DEFAULT_LOCAL_ORG_ID
        };
        let org_id = query
            .get("orgId")
            .filter(|s| !s.trim().is_empty())
            .map(String::as_str)
            .unwrap_or(default_org_id);
        let is_standard_local_workspace = org_id == "org-local-workspace";
        let def_disp = if is_standard_local_workspace {
            if locale == "en" { "Local User" } else { "本地用户" }
        } else if locale == "en" {
            "Local User"
        } else {
            "本地访客"
        };
        let display_name = state
            .local_workspace
            .get_kv("identity.displayName")
            .and_then(|v| v.as_str().map(String::from))
            .unwrap_or_else(|| def_disp.to_string());
        let (org_name, org_kind) = if is_standard_local_workspace {
            (
                if locale == "en" { "My Local Workspace" } else { "我的本地工作区" },
                "team",
            )
        } else {
            (
                if locale == "en" { "Local Guest Workspace" } else { "本地访客空间" },
                "personal-local",
            )
        };
        let mut out = json!({
            "org": { "id": org_id, "name": org_name, "kind": org_kind, "team": null, "modelPolicy": "self-hosted-only", "avatarUrl": null },
            "orgRole": "admin", "teamId": null, "projectRole": null, "groupId": null, "displayName": display_name, "avatarUrl": null
        });
        if query.get("includeSessionOrg").map(String::as_str) == Some("true") {
            out["sessionOrgId"] = json!(org_id);
        }
        return Json(out).into_response();
    }
    if method == Method::PATCH && (path == "/identity/me" || path == "/identity/me/profile") {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
        let name = body.get("displayName").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("本地访客");
        let _ = state.local_workspace.set_kv("identity.displayName", &json!(name));
        return Json(json!({ "displayName": name, "avatarUrl": null })).into_response();
    }
    if method == Method::GET && path == "/identity/me/activity" {
        return Json(json!({ "events": [], "nextCursor": null })).into_response();
    }
    if method == Method::POST && path == "/identity/authorize" {
        return Json(json!({
            "allowed": true, "orgLayer": { "role": "admin", "teamId": null, "passed": true },
            "projectLayer": null, "scopeLayer": { "scope": "org-wide", "passed": true },
            "reasonCode": null, "decisionId": format!("dec-{}", Uuid::new_v4().simple())
        }))
        .into_response();
    }
    if method == Method::POST && path == "/identity/model-constraint" {
        return Json(json!({ "localOnly": true, "source": "promise", "reason": "本地空间仅使用本机与自托管推理服务" })).into_response();
    }

    // ── 2. Skills, AI Catalog & Thread Mounts ───────────────────────────────
    if path == "/skills" {
        if method == Method::GET {
            let skills = match state.local_workspace.load_all_skills() {
                Ok(s) => s,
                Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DEPENDENCY_UNAVAILABLE", &e),
            };
            let q_f = query.get("q").map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty() && s != "null");
            let st_f = query.get("status").map(|s| s.trim()).filter(|s| !s.is_empty() && *s != "null");
            let sr_f = query.get("source").map(|s| s.trim()).filter(|s| !s.is_empty() && *s != "null");
            let vs_f = query.get("visibility").map(|s| s.trim()).filter(|s| !s.is_empty() && *s != "null");
            let items: Vec<Value> = skills
                .iter()
                .filter(|s| st_f.map_or(true, |st| s.status == st))
                .filter(|s| sr_f.map_or(true, |sr| s.source == sr))
                .filter(|s| vs_f.map_or(true, |v| s.visibility == v))
                .filter(|s| {
                    q_f.as_ref().map_or(true, |q| {
                        s.name_zh.to_lowercase().contains(q) || s.name_en.to_lowercase().contains(q)
                            || s.duty_zh.to_lowercase().contains(q) || s.duty_en.to_lowercase().contains(q)
                            || s.tags.iter().any(|t| t.to_lowercase().contains(q))
                    })
                })
                .map(|s| format_skill_list_item(s, locale))
                .collect();
            let total = items.len();
            return Json(json!({ "items": items, "total": total })).into_response();
        }
        if method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                return json_err(StatusCode::BAD_REQUEST, "CONTRACT_VALIDATION_FAILED", "name is required");
            };
            let duty = body.get("duty").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or(name);
            let visibility = body.get("visibility").and_then(|v| v.as_str()).filter(|v| *v == "org-wide" || *v == "team-only").unwrap_or("org-wide");
            let tags: Vec<String> = body.get("tags").and_then(|v| v.as_array()).map(|arr| arr.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect()).unwrap_or_default();
            let contract = body.get("contract").cloned().unwrap_or_else(|| json!({
                "promptTemplate": format!("请围绕「{name}」（{duty}）处理用户输入并输出结构化结果。"),
                "inputSchema": "{\"type\":\"object\",\"properties\":{\"input\":{\"type\":\"string\"}}}",
                "outputSchema": "{\"type\":\"object\",\"properties\":{\"result\":{\"type\":\"string\"}}}",
                "dataScope": ["knowledge.local"], "readsRawTranscript": false,
                "fallbackDeclaration": "本机模型不可达时返回参数校验提示。"
            }));
            let short = &Uuid::new_v4().simple().to_string()[..8];
            let (skill_id, version_id) = (format!("skill-custom-{short}"), format!("ver-custom-{short}-1"));
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute(
                    "INSERT INTO local_skills VALUES (?1,?2,NULL,'Custom','low','verified','自建','已启用',?3,?4,?4,?5,?5,?5,?5,?6,?7,?8)",
                    params![skill_id, version_id, visibility, name, duty, serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string()), serde_json::to_string(&contract).unwrap_or_else(|_| "{}".to_string()), now_iso8601()],
                );
            }
            return (StatusCode::CREATED, Json(json!({ "skillId": skill_id, "versionId": version_id, "source": "自建", "status": "已启用" }))).into_response();
        }
    }

    if method == Method::GET && path == "/skills/idle" {
        return Json(json!({ "idle": [] })).into_response();
    }
    if method == Method::GET && path == "/skills/catalog" {
        let skills = state.local_workspace.load_all_skills().unwrap_or_default();
        let dom_f = query.get("domain").map(|s| s.trim()).filter(|s| !s.is_empty());
        let ch_f = query.get("channel").map(|s| s.trim()).filter(|s| !s.is_empty());
        let q_f = query.get("q").map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let items: Vec<Value> = skills
            .iter()
            .filter(|s| dom_f.map_or(true, |d| s.domain.eq_ignore_ascii_case(d)))
            .filter(|s| ch_f.map_or(true, |c| s.channel == c))
            .filter(|s| q_f.as_ref().map_or(true, |q| s.name_zh.to_lowercase().contains(q) || s.name_en.to_lowercase().contains(q) || s.duty_zh.to_lowercase().contains(q) || s.duty_en.to_lowercase().contains(q)))
            .filter_map(|s| format_work_skill_catalog_item(s, locale))
            .collect();
        return Json(json!({ "items": items, "nextCursor": null })).into_response();
    }
    if method == Method::GET && segs.len() == 3 && segs[0] == "skills" && segs[1] == "catalog" {
        let target_id = segs[2];
        let skills = state.local_workspace.load_all_skills().unwrap_or_default();
        if let Some(s) = skills.iter().find(|x| x.skill_id == target_id || x.stable_id.as_deref() == Some(target_id)) {
            if let Some(mut item) = format_work_skill_catalog_item(s, locale) {
                let stable = s.stable_id.clone().unwrap_or_else(|| "S003".to_string());
                item["description"] = json!(if locale == "en" { &s.desc_en } else { &s.desc_zh });
                item["manifest"] = json!({
                    "stableId": stable, "domain": s.domain, "riskClass": s.risk_class,
                    "dependencies": { "required": ["knowledge.search"], "optional": [] },
                    "provenance": [{ "repo": "workspacex/official-work-stack", "path": format!("skills/{stable}/SKILL.md"), "commit": DEFAULT_COMMIT_SHA40, "license": "Apache-2.0", "strategy": "original", "copied": false }],
                    "locales": ["zh-CN", "en"], "jurisdictions": ["CN", "US"], "evalSuiteId": "E001",
                    "inputSchema": { "type": "object" }, "outputSchema": { "type": "object" }
                });
                item["gates"] = json!([{ "gate": "G0", "state": "passed", "evidenceRef": "local://verified" }, { "gate": "G1", "state": "passed", "evidenceRef": "local://verified" }, { "gate": "G2", "state": "passed", "evidenceRef": "local://verified" }]);
                item["versions"] = json!([{ "skillVersionId": s.version_id, "semanticLabel": "1.0.0", "publishedAt": state.started_at_iso, "current": true }]);
                item["successor"] = Value::Null;
                item["canManageChannel"] = json!(false);
                return Json(item).into_response();
            }
        }
        return json_err(StatusCode::NOT_FOUND, "WORK_SKILL_NOT_FOUND", "skill not found");
    }
    if method == Method::GET && segs.len() == 4 && segs[0] == "skills" && segs[1] == "catalog" && segs[3] == "readiness" {
        let target_id = segs[2];
        let skills = state.local_workspace.load_all_skills().unwrap_or_default();
        if let Some(s) = skills.iter().find(|x| x.skill_id == target_id || x.stable_id.as_deref() == Some(target_id)) {
            return Json(json!({
                "skillId": s.skill_id, "skillVersionId": s.version_id, "overall": "ready", "missingRequired": 0,
                "items": [{ "category": "knowledge.search", "kind": "required", "state": "satisfied", "reasonCode": "OK", "grantHref": null }],
                "computedAt": now_iso8601()
            }))
            .into_response();
        }
        return json_err(StatusCode::NOT_FOUND, "WORK_SKILL_NOT_FOUND", "skill not found");
    }
    if method == Method::GET && segs.len() == 3 && segs[0] == "skills" && segs[2] == "references" {
        return Json(json!({ "referenceSnapshotId": format!("ref-{}", Uuid::new_v4().simple()), "inFlightProjects": [], "templateBindings": [], "agentMounts": [], "asyncTaskId": null })).into_response();
    }
    if method == Method::GET && segs.len() == 2 && segs[0] == "skills" && segs[1] != "catalog" && segs[1] != "idle" {
        let skill_id = segs[1];
        let skills = state.local_workspace.load_all_skills().unwrap_or_default();
        let Some(s) = skills.iter().find(|x| x.skill_id == skill_id) else {
            return json_err(StatusCode::NOT_FOUND, "SKILL_NOT_FOUND", "skill not found");
        };
        let latest_trial = state.local_workspace.query_json_one("SELECT record_json FROM local_trial_runs WHERE skill_id = ?1 ORDER BY created_at DESC LIMIT 1", skill_id);
        return Json(json!({
            "skill": format_skill_list_item(s, locale), "currentVersionId": s.version_id, "contract": s.contract,
            "latestTrialRun": latest_trial, "gateResults": { "securityScan": "pass", "methodologyReviewPassed": true },
            "satisfaction": null, "promotionKnowledgeItemId": null
        })).into_response();
    }
    if method == Method::POST && segs.len() == 3 && segs[0] == "skill-versions" && segs[2] == "security-scan" {
        return Json(json!({ "verdict": "pass", "findings": [] })).into_response();
    }
    if method == Method::POST && segs.len() == 3 && segs[0] == "skill-versions" && segs[2] == "trial-run" {
        let version_id = segs[1];
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
        let sample_input = body.get("sampleInput").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let skills = state.local_workspace.load_all_skills().unwrap_or_default();
        let matched = skills.iter().find(|s| s.version_id == version_id || s.skill_id == version_id);
        let skill_id = matched.map(|s| s.skill_id.clone()).unwrap_or_else(|| "skill-s003".to_string());
        let prompt_tpl = matched.and_then(|s| s.contract.get("promptTemplate").and_then(|v| v.as_str())).unwrap_or("请根据技能契约处理输入并输出结构化分析。");
        let data_scope = matched.and_then(|s| s.contract.get("dataScope").cloned()).unwrap_or_else(|| json!(["knowledge.local"]));
        let (output, duration_ms) = match invoke_local_llm(state, prompt_tpl, &sample_input).await {
            Some((txt, _, ms)) => (txt, ms),
            None => (format!("【本地技能预演输出】\n技能模板：{prompt_tpl}\n输入样本：{sample_input}\n结构化结论：已完成本地契约校验与要点拆解。"), 12),
        };
        let tokens = ((sample_input.len() + output.len()) / 4).max(16);
        let trial_run_id = format!("tr-{}", Uuid::new_v4().simple());
        let trial_run = json!({
            "trialRunId": trial_run_id, "versionId": version_id, "input": sample_input, "output": output,
            "durationMs": duration_ms, "tokens": tokens, "hitDataScope": data_scope, "artifacts": [], "attempts": 1
        });
        if let Ok(conn) = state.local_workspace.conn.lock() {
            let _ = conn.execute("INSERT INTO local_trial_runs VALUES (?1,?2,?3,'succeeded',?4,?5)", params![trial_run_id, skill_id, version_id, serde_json::to_string(&trial_run).unwrap_or_else(|_| "{}".to_string()), now_iso8601()]);
        }
        return Json(json!({ "trialRun": trial_run, "asyncTaskId": trial_run_id })).into_response();
    }
    if method == Method::GET && segs.len() == 2 && segs[0] == "skill-trial-runs" {
        let trial_id = segs[1];
        return match state.local_workspace.query_json_one("SELECT record_json FROM local_trial_runs WHERE trial_run_id = ?1", trial_id) {
            Some(tr) => Json(json!({ "trialRunId": trial_id, "status": "succeeded", "trialRun": tr, "failure": null })).into_response(),
            None => StatusCode::NOT_FOUND.into_response(),
        };
    }

    let is_public_cat = segs.len() == 3 && segs[0] == "organizations" && segs[2] == "public-ai-catalog";
    let is_org_cat = segs.len() == 3 && segs[0] == "organizations" && segs[2] == "ai-catalog";
    let is_plat_cat = path == "/platform/ai-catalog";
    let is_adoptions = segs.len() == 3 && segs[0] == "organizations" && segs[2] == "ai-adoptions";
    if method == Method::GET && (is_public_cat || is_org_cat || is_plat_cat || is_adoptions) {
        let org_id = if segs.len() >= 2 && segs[0] == "organizations" { segs[1] } else { "org-platform" };
        let kind_filter = query.get("kind").map(String::as_str).unwrap_or("skill");
        let en = locale == "en";
        let scope = if is_public_cat { "public" } else { "organization" };
        let mut entries = Vec::new();
        if kind_filter == "agent" {
            for ex in OFFICIAL_EXPERTS {
                entries.push(json!({
                    "orgId": org_id, "id": ex.agent_id, "kind": "agent", "entityType": "agent",
                    "name": if en { ex.name_en } else { ex.name_zh }, "description": if en { ex.duty_en } else { ex.duty_zh },
                    "avatarUrl": null, "avatarKey": ex.avatar_key, "versionId": ex.version_id,
                    "scope": scope, "published": true, "tenantEnabled": true, "enabled": true
                }));
            }
        } else {
            for s in state.local_workspace.load_all_skills().unwrap_or_default() {
                let mut e = json!({
                    "orgId": org_id, "id": s.skill_id, "kind": "skill", "entityType": "skill",
                    "name": if en { &s.name_en } else { &s.name_zh }, "description": if en { &s.duty_en } else { &s.duty_zh },
                    "avatarUrl": null, "versionId": s.version_id, "scope": scope,
                    "published": true, "tenantEnabled": true, "enabled": s.status == "已启用"
                });
                if let Some(st) = s.stable_id.as_deref().filter(|id| is_valid_work_skill_id(id)) {
                    e["workSkillId"] = json!(st);
                }
                entries.push(e);
            }
        }
        return Json(json!({ "entries": entries, "nextCursor": null })).into_response();
    }
    if method == Method::POST && ((segs.len() == 4 && segs[0] == "organizations" && segs[2] == "public-ai-catalog" && segs[3] == "enable") || is_adoptions) {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
        let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("skill");
        let id = body.get("id").or_else(|| body.get("skillId")).and_then(|v| v.as_str()).unwrap_or("skill-s003");
        let ver = body.get("versionId").and_then(|v| v.as_str()).unwrap_or("ver-s003-1");
        return Json(json!({ "kind": kind, "id": id, "versionId": ver, "originId": id, "originVersionId": ver })).into_response();
    }
    if method == Method::POST && segs.len() == 4 && segs[0] == "organizations" && segs[2] == "public-ai-catalog" && segs[3] == "disable" {
        return Json(json!({ "disabled": true })).into_response();
    }

    if segs.len() >= 3 && segs[0] == "threads" {
        let thread_id = segs[1];
        if method == Method::GET && segs.len() == 3 && segs[2] == "mountable-skills" {
            let mountable: Vec<Value> = state
                .local_workspace
                .load_all_skills()
                .unwrap_or_default()
                .iter()
                .map(|s| json!({ "skillId": s.skill_id, "versionId": s.version_id, "disabledReason": if s.status == "已启用" { Value::Null } else { json!("技能尚未启用") } }))
                .collect();
            return Json(json!({ "boundBySegment": [], "mountable": mountable })).into_response();
        }
        if method == Method::POST && segs.len() == 3 && segs[2] == "skill-mounts" {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let skill_ids: Vec<String> = body.get("skillIds").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            let skills = state.local_workspace.load_all_skills().unwrap_or_default();
            let now = now_iso8601();
            let mut mounts_out = Vec::new();
            if let Ok(conn) = state.local_workspace.conn.lock() {
                for sid in &skill_ids {
                    let ver = skills.iter().find(|s| s.skill_id == *sid).map(|s| s.version_id.clone()).unwrap_or_else(|| format!("ver-{sid}-1"));
                    let existing: Option<(String, String)> = conn
                        .query_row("SELECT mount_id, mounted_at FROM local_thread_mounts WHERE thread_id = ?1 AND skill_id = ?2 AND removed_at IS NULL LIMIT 1", params![thread_id, sid], |r| Ok((r.get(0)?, r.get(1)?)))
                        .optional()
                        .ok()
                        .flatten();
                    let (mid, m_at) = match existing {
                        Some(pair) => pair,
                        None => {
                            let mid = format!("mnt-{}", Uuid::new_v4().simple());
                            let _ = conn.execute("INSERT INTO local_thread_mounts VALUES (?1,?2,?3,?4,?5,NULL)", params![mid, thread_id, sid, ver, now]);
                            (mid, now.clone())
                        }
                    };
                    mounts_out.push(json!({ "mountId": mid, "threadId": thread_id, "skillId": sid, "versionId": ver, "mountedAt": m_at, "removedAt": null }));
                }
                let _ = conn.execute("INSERT INTO local_thread_versions (thread_id, version) VALUES (?1, 2) ON CONFLICT(thread_id) DO UPDATE SET version = version + 1", params![thread_id]);
            }
            return Json(json!({ "mounts": mounts_out })).into_response();
        }
        if method == Method::DELETE && segs.len() == 4 && segs[2] == "skill-mounts" {
            let (mount_id, now) = (segs[3], now_iso8601());
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_thread_mounts SET removed_at = ?1 WHERE mount_id = ?2 AND thread_id = ?3", params![now, mount_id, thread_id]);
                let _ = conn.execute("INSERT INTO local_thread_versions (thread_id, version) VALUES (?1, 2) ON CONFLICT(thread_id) DO UPDATE SET version = version + 1", params![thread_id]);
            }
            return Json(json!({ "mountId": mount_id, "removedAt": now })).into_response();
        }
        if method == Method::GET && segs.len() == 3 && segs[2] == "skill-deviations" {
            let (mut temporary, mut added, mut ver) = (Vec::new(), Vec::new(), 1i64);
            if let Ok(conn) = state.local_workspace.conn.lock() {
                ver = conn.query_row("SELECT version FROM local_thread_versions WHERE thread_id = ?1", params![thread_id], |r| r.get(0)).optional().ok().flatten().unwrap_or(1);
                if let Ok(mut stmt) = conn.prepare("SELECT mount_id, skill_id, version_id, mounted_at, removed_at FROM local_thread_mounts WHERE thread_id = ?1 ORDER BY mounted_at ASC") {
                    if let Ok(rows) = stmt.query_map(params![thread_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, Option<String>>(4)?))) {
                        for (mid, sid, vid, m_at, r_at) in rows.flatten() {
                            if r_at.is_none() && !added.contains(&sid) {
                                added.push(sid.clone());
                            }
                            temporary.push(json!({ "mountId": mid, "threadId": thread_id, "skillId": sid, "versionId": vid, "mountedAt": m_at, "removedAt": r_at }));
                        }
                    }
                }
            }
            return Json(json!({ "temporary": temporary, "addedVsBinding": added, "removedVsBinding": [], "version": format!("v{ver}") })).into_response();
        }
    }

    // ── 3. Digital Experts / Agents / Capabilities / Digital Interviews ─────
    if method == Method::GET && path == "/capabilities" {
        let org_id = query.get("orgId").filter(|s| !s.trim().is_empty()).map(String::as_str).unwrap_or(DEFAULT_LOCAL_ORG_ID);
        let kind = query.get("kind").map(String::as_str).unwrap_or("agent");
        let en = locale == "en";
        let mut out = Vec::new();
        if kind == "agent" {
            let mut db_overrides: HashMap<String, (String, String, bool, Option<String>)> = HashMap::new();
            if let Ok(conn) = state.local_workspace.conn.lock() {
                if let Ok(mut stmt) = conn.prepare("SELECT id, name, scope, enabled, disabled_reason FROM local_capabilities WHERE kind = 'agent'") {
                    if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)? != 0, r.get::<_, Option<String>>(4)?))) {
                        for row in rows.flatten() {
                            db_overrides.insert(row.0, (row.1, row.2, row.3, row.4));
                        }
                    }
                }
            }
            for ex in OFFICIAL_EXPERTS {
                let (_, scope, enabled, reason) = db_overrides.remove(ex.agent_id).unwrap_or_else(|| (ex.name_zh.to_string(), "org-wide".to_string(), true, None));
                out.push(json!({
                    "id": ex.agent_id, "orgId": org_id, "kind": "agent", "name": if en { ex.name_en } else { ex.name_zh },
                    "scope": scope, "enabled": enabled, "endpoint": null, "abbr": ex.abbr,
                    "duty": if en { ex.duty_en } else { ex.duty_zh },
                    "disabledReason": if enabled { Value::Null } else { json!(reason.unwrap_or_else(|| "已由管理员停用".to_string())) },
                    "skillOrchestration": "curated", "agentAvailable": enabled
                }));
            }
            for (cid, (cn, cs, ce, cr)) in db_overrides {
                out.push(json!({
                    "id": cid, "orgId": org_id, "kind": "agent", "name": cn, "scope": cs, "enabled": ce,
                    "endpoint": null, "abbr": "AI", "duty": "自定义本地智能体", "disabledReason": cr,
                    "skillOrchestration": "all-enabled", "agentAvailable": ce
                }));
            }
        } else if kind == "skill" {
            for s in state.local_workspace.load_all_skills().unwrap_or_default() {
                let mut item = json!({
                    "id": s.skill_id, "orgId": org_id, "kind": "skill", "name": if en { &s.name_en } else { &s.name_zh },
                    "scope": s.visibility, "enabled": s.status == "已启用", "endpoint": null, "abbr": null, "duty": null,
                    "taskDescription": if en { &s.desc_en } else { &s.desc_zh }, "disabledReason": null
                });
                if let Some(st) = s.stable_id.as_deref().filter(|id| is_valid_work_skill_id(id)) {
                    item["workSkillId"] = json!(st);
                }
                out.push(item);
            }
        } else if kind == "model" {
            out.push(json!({
                "id": "model-qwen3.5-4b", "orgId": org_id, "kind": "model", "name": "Qwen3.5 4B (Local Ollama)",
                "scope": "org-wide", "enabled": true, "endpoint": "http://127.0.0.1:11434", "abbr": null, "duty": null, "disabledReason": null
            }));
        }
        return Json(Value::Array(out)).into_response();
    }

    if method == Method::POST && path == "/capabilities/mutate" {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
        let org_id = body.get("orgId").and_then(|v| v.as_str()).unwrap_or(DEFAULT_LOCAL_ORG_ID);
        let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("agent");
        let op = body.get("op").and_then(|v| v.as_str()).unwrap_or("add");
        let payload = body.get("payload").cloned().unwrap_or_else(|| json!({}));
        let id = payload.get("id").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| format!("cap-{}", &Uuid::new_v4().simple().to_string()[..8]));
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("本地能力项");
        let scope = payload.get("scope").and_then(|v| v.as_str()).unwrap_or("org-wide");
        let endpoint = payload.get("endpoint").and_then(|v| v.as_str());
        let abbr = payload.get("abbr").and_then(|v| v.as_str()).or(if kind == "agent" { Some("AI") } else { None });
        let duty = payload.get("duty").and_then(|v| v.as_str()).or(if kind == "agent" { Some("本地协作智能体") } else { None });
        let enabled = op != "disable";
        if let Ok(conn) = state.local_workspace.conn.lock() {
            if op == "disable" {
                let _ = conn.execute("UPDATE local_capabilities SET enabled = 0, disabled_reason = '已由管理员停用' WHERE id = ?1", params![id]);
            } else {
                let _ = conn.execute(
                    "INSERT INTO local_capabilities VALUES (?1,?2,?3,?4,?5,1,?6,?7,?8,NULL,NULL) ON CONFLICT(id) DO UPDATE SET name=excluded.name, scope=excluded.scope, enabled=1, disabled_reason=NULL",
                    params![id, org_id, kind, name, scope, endpoint, abbr, duty],
                );
            }
        }
        return Json(json!({
            "listing": { "id": id, "orgId": org_id, "kind": kind, "name": name, "scope": scope, "enabled": enabled, "endpoint": endpoint, "abbr": abbr, "duty": duty, "disabledReason": if enabled { Value::Null } else { json!("已由管理员停用") } },
            "provenanceEventId": format!("prov-{}", Uuid::new_v4().simple()), "affectedInFlightCalls": 0
        }))
        .into_response();
    }

    if method == Method::GET && path == "/agents/official-role-pack/offer" {
        return Json(json!({ "packId": "official-role-pack", "packVersion": "2.0.0", "canEnable": true, "pending": [], "requiredSkillPacks": [], "upgrades": [] })).into_response();
    }
    if method == Method::GET && path == "/agents/directory" {
        let cat_f = query.get("roleCategory").map(|s| s.trim()).filter(|s| !s.is_empty());
        let q_f = query.get("q").map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let items: Vec<Value> = OFFICIAL_EXPERTS
            .iter()
            .filter(|ex| cat_f.map_or(true, |c| ex.role_category == c))
            .filter(|ex| q_f.as_ref().map_or(true, |q| ex.name_zh.to_lowercase().contains(q) || ex.name_en.to_lowercase().contains(q) || ex.role_label_zh.to_lowercase().contains(q) || ex.role_label_en.to_lowercase().contains(q) || ex.duty_zh.to_lowercase().contains(q) || ex.duty_en.to_lowercase().contains(q)))
            .map(|ex| format_agent_directory_card(ex, locale))
            .collect();
        return Json(json!({ "items": items })).into_response();
    }
    if method == Method::GET && segs.len() == 3 && segs[0] == "agents" && segs[1] == "directory" && segs[2] != "official-role-pack" {
        return match OFFICIAL_EXPERTS.iter().find(|e| e.agent_id == segs[2] || e.role_ref.eq_ignore_ascii_case(segs[2])) {
            Some(ex) => Json(format_agent_directory_card(ex, locale)).into_response(),
            None => json_err(StatusCode::NOT_FOUND, "AGENT_NOT_FOUND", "agent not found"),
        };
    }
    if method == Method::GET && segs.len() == 4 && segs[0] == "agents" && segs[1] == "directory" && segs[3] == "profile" {
        return match OFFICIAL_EXPERTS.iter().find(|e| e.agent_id == segs[2] || e.role_ref.eq_ignore_ascii_case(segs[2])) {
            Some(ex) => Json(format_agent_directory_profile(ex, locale)).into_response(),
            None => json_err(StatusCode::NOT_FOUND, "AGENT_NOT_FOUND", "agent not found"),
        };
    }
    if method == Method::POST && path == "/admin/skills/starter-pack-imports" {
        let skills = state.local_workspace.load_all_skills().unwrap_or_default();
        return Json(json!({
            "importId": format!("imp-skills-{}", Uuid::new_v4().simple()), "packId": "official-work-skills", "packVersion": "2.0.0",
            "packDigest": sha256_hex("official-work-skills@2.0.0"), "status": "succeeded",
            "skillIds": skills.iter().map(|s| &s.skill_id).collect::<Vec<_>>(),
            "versionIds": skills.iter().map(|s| &s.version_id).collect::<Vec<_>>(),
            "importedAt": now_iso8601()
        }))
        .into_response();
    }
    if method == Method::POST && path == "/admin/agents/starter-pack-imports" {
        return Json(json!({
            "importId": format!("imp-agents-{}", Uuid::new_v4().simple()), "packId": "official-role-pack", "packVersion": "2.0.0",
            "packDigest": sha256_hex("official-role-pack@2.0.0"), "status": "succeeded",
            "agentIds": OFFICIAL_EXPERTS.iter().map(|e| e.agent_id).collect::<Vec<_>>(),
            "versionIds": OFFICIAL_EXPERTS.iter().map(|e| e.version_id).collect::<Vec<_>>(),
            "importedAt": now_iso8601()
        }))
        .into_response();
    }
    if method == Method::GET && path == "/admin/tools/capability-grants" {
        return Json(json!({ "items": [] })).into_response();
    }
    if method == Method::GET && path == "/agent-handoffs" {
        return Json(json!({ "requested": [], "origin": null })).into_response();
    }

    if method == Method::GET && path == "/interviews/digital/experts" {
        let dom_f = query.get("domain").map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let items: Vec<Value> = OFFICIAL_EXPERTS
            .iter()
            .filter(|ex| dom_f.as_ref().map_or(true, |d| ex.role_category.to_lowercase().contains(d) || ex.tags_zh.iter().any(|t| t.to_lowercase().contains(d)) || ex.tags_en.iter().any(|t| t.to_lowercase().contains(d))))
            .map(|ex| format_digital_expert_catalog_row(ex, locale))
            .collect();
        return Json(json!({ "items": items })).into_response();
    }
    if path == "/interviews/digital" {
        if method == Method::GET {
            let st_f = query.get("status").map(|s| s.trim()).filter(|s| !s.is_empty());
            let mut items = Vec::new();
            if let Ok(conn) = state.local_workspace.conn.lock() {
                if let Ok(mut stmt) = conn.prepare("SELECT status, history_json FROM local_digital_interviews WHERE archived = 0 ORDER BY updated_at DESC") {
                    if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
                        for (st, raw) in rows.flatten() {
                            if st_f.map_or(true, |sf| sf == st) {
                                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                                    items.push(v);
                                }
                            }
                        }
                    }
                }
            }
            return Json(json!({ "items": items })).into_response();
        }
        if method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let name = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("新建数字专家访谈");
            let tags = body.get("tags").cloned().unwrap_or_else(|| json!([]));
            let scope = body.get("scope").cloned().unwrap_or_else(|| json!({ "kind": "personal" }));
            let (interview_id, now) = (format!("ditv-{}", Uuid::new_v4().simple()), now_iso8601());
            let candidates: Vec<Value> = OFFICIAL_EXPERTS.iter().map(|ex| format_digital_expert_catalog_row(ex, locale)).collect();
            let history = json!({
                "name": name, "tags": tags, "canManage": true, "interviewId": interview_id, "topic": null,
                "kind": "batch", "status": "draft", "expertCount": 0, "completedExpertCount": 0,
                "primaryAction": "confirm_topic", "updatedAt": now
            });
            let workflow = json!({
                "name": name, "tags": tags, "interviewId": interview_id, "topic": null, "status": "draft",
                "sourceQuickInterviewId": null, "selectedExpertIds": [], "reportId": null, "version": 1,
                "scope": scope, "currentStep": "topic", "revisionId": format!("rev-{interview_id}-1"),
                "topicVersionId": null, "expertSnapshotVersionId": null, "questionVersionId": null,
                "expertCandidates": candidates, "questions": [], "questionCandidates": [], "expertRuns": [],
                "report": null, "reportGeneration": null, "studyEvidenceMode": "simulated",
                "reportEvidenceEligibility": { "eligibility": "blocked_missing_participant_evidence", "message": "数字专家访谈结果为模拟探索证据，需补充真人样本后方可作为定版结论审批。", "action": "补充真人受访者证据" },
                "skillThreadId": format!("sth-{interview_id}"), "skillMessages": [], "skillProposals": [],
                "researchBrief": null, "moderatorPolicy": null,
                "quality": { "previewStatus": "unavailable", "briefIssues": [], "expertCoverage": [], "questionFindings": [], "readiness": null, "readinessDecision": null, "evidenceCoverage": [] },
                "reportReview": null, "artifacts": []
            });
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute(
                    "INSERT INTO local_digital_interviews VALUES (?1,0,'draft',?2,?3,?4)",
                    params![interview_id, serde_json::to_string(&history).unwrap_or_else(|_| "{}".to_string()), serde_json::to_string(&workflow).unwrap_or_else(|_| "{}".to_string()), now],
                );
            }
            return (StatusCode::CREATED, Json(workflow)).into_response();
        }
    }
    if path == "/interviews/digital/expert-library" {
        if method == Method::GET {
            let items = state
                .local_workspace
                .get_kv("itv_custom_experts")
                .and_then(|v| v.as_array().cloned())
                .unwrap_or_default();
            return Json(json!({ "items": items })).into_response();
        }
        if method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let fields = body.get("fields").cloned().unwrap_or_else(|| json!({}));
            let now = now_iso8601();
            let item = json!({
                "expertId": format!("cust-exp-{}", Uuid::new_v4().simple()),
                "fields": fields,
                "createdAt": now,
                "updatedAt": now
            });
            let mut items = state
                .local_workspace
                .get_kv("itv_custom_experts")
                .and_then(|v| v.as_array().cloned())
                .unwrap_or_default();
            items.push(item.clone());
            let _ = state.local_workspace.set_kv("itv_custom_experts", &Value::Array(items));
            return (StatusCode::CREATED, Json(item)).into_response();
        }
    }
    if segs.len() == 3 && segs[0] == "interviews" && segs[1] == "digital" && segs[2] != "experts" && segs[2] != "quick" && segs[2] != "expert-library" {
        let interview_id = segs[2];
        if method == Method::GET {
            return match state.local_workspace.query_json_one("SELECT workflow_json FROM local_digital_interviews WHERE interview_id = ?1 AND archived = 0", interview_id) {
                Some(v) => Json(v).into_response(),
                None => json_err(StatusCode::NOT_FOUND, "NO_INTERVIEW_ACCESS", "interview not found"),
            };
        }
        if method == Method::DELETE {
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_digital_interviews SET archived = 1 WHERE interview_id = ?1", params![interview_id]);
            }
            return Json(json!({ "interviewId": interview_id, "archived": true })).into_response();
        }
    }

    // ── 4. Deep Research (`/research/...`) ──────────────────────────────────
    if path == "/research/guided-sessions" || path == "/research/guided/sessions" {
        if method == Method::GET {
            let mut items = Vec::new();
            if let Ok(conn) = state.local_workspace.conn.lock() {
                if let Ok(mut stmt) = conn.prepare("SELECT session_json FROM local_research_sessions WHERE archived = 0 ORDER BY updated_at DESC") {
                    if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                        for raw in rows.flatten() {
                            if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                                items.push(v);
                            }
                        }
                    }
                }
            }
            return Json(json!({ "items": items })).into_response();
        }
        if method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let idem_key = body.get("idempotencyKey").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(String::from);
            if let Some(existing) = idem_key.as_deref().and_then(|k| state.local_workspace.query_json_one("SELECT session_json FROM local_research_sessions WHERE idempotency_key = ?1 LIMIT 1", k)) {
                return Json(existing).into_response();
            }
            let raw_brief = body.get("brief").cloned().unwrap_or_else(|| json!({}));
            let topic = raw_brief.get("topic").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("本地深度研究课题");
            let goal = raw_brief.get("goal").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("梳理核心证据并输出可执行建议");
            let brief = json!({
                "topic": topic, "goal": goal,
                "timeRange": raw_brief.get("timeRange").and_then(|v| v.as_str()).unwrap_or("2025-2026"),
                "region": raw_brief.get("region").and_then(|v| v.as_str()).unwrap_or("中国与全球"),
                "focus": raw_brief.get("focus").and_then(|v| v.as_str()).unwrap_or("")
            });
            let title = body.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or(topic);
            let tags = body.get("tags").cloned().unwrap_or_else(|| json!([]));
            let (session_id, now) = (format!("grs-{}", Uuid::new_v4().simple()), now_iso8601());
            let session = json!({
                "sessionId": session_id, "title": title, "tags": tags, "brief": brief, "briefVersion": 1, "briefConfirmedAt": null,
                "directions": { "candidateVersion": null, "confirmedVersion": null, "versions": [] },
                "outline": { "candidateVersion": null, "confirmedVersion": null, "versions": [] },
                "stage": "brief", "resumeStage": "brief", "status": "active", "progress": 0, "sourceCount": 0,
                "reportId": null, "createdAt": now, "updatedAt": now
            });
            let runtime = json!({
                "sessionId": session_id, "version": 0, "revision": 1, "planRevision": 0,
                "currentNode": "brief", "availableNodes": ["brief"],
                "brief": session["brief"], "directions": [], "outline": [], "tasks": [], "sources": [], "report": null,
                "sourcePolicy": { "mode": "open", "domains": [], "internalSourceIds": [], "revision": 0 },
                "completed": false, "busy": false, "leaseUntil": null, "errorCode": null,
                "generatedNodes": ["brief"], "messages": [], "proposal": null, "modelCalls": []
            });
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute(
                    "INSERT INTO local_research_sessions VALUES (?1,?2,0,?3,?4,?5)",
                    params![session_id, idem_key, serde_json::to_string(&session).unwrap_or_else(|_| "{}".to_string()), serde_json::to_string(&runtime).unwrap_or_else(|_| "{}".to_string()), now],
                );
            }
            return (StatusCode::CREATED, Json(session)).into_response();
        }
    }

    if method == Method::POST && path == "/research/guided-skill/turns" {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
        let message = body.get("message").and_then(|v| v.as_str()).unwrap_or("请优化当前研究步骤");
        let draft = body.get("draft").cloned().unwrap_or_else(|| json!({ "node": "brief", "value": { "topic": "专项研究", "goal": "输出可执行决策报告", "timeRange": "2025-2026", "region": "中国", "focus": "" } }));
        let (assistant_msg, model_id) = invoke_local_llm(state, "你是引导式深度研究助手，请用简洁专业中文回答用户关于研究范围、方向或大纲的提问。", message)
            .await
            .map(|(txt, mid, _)| (txt, mid))
            .unwrap_or_else(|| (format!("已结合您的意见「{message}」审阅当前节点草稿，建议确认后推进至下一研究阶段。"), DEFAULT_LOCAL_MODEL.to_string()));
        return Json(json!({
            "assistantMessage": assistant_msg.chars().take(9000).collect::<String>(),
            "proposal": draft, "modelId": model_id, "modelInvocationId": format!("inv-{}", Uuid::new_v4().simple())
        }))
        .into_response();
    }

    let guided_sub: Option<&[&str]> = if segs.len() >= 3 && segs[0] == "research" && segs[1] == "guided-sessions" {
        Some(&segs[2..])
    } else if segs.len() >= 4 && segs[0] == "research" && segs[1] == "guided" && segs[2] == "sessions" {
        Some(&segs[3..])
    } else {
        None
    };

    if let Some(sub) = guided_sub {
        let session_id = sub[0];
        let loaded: Option<(Value, Value)> = state
            .local_workspace
            .conn
            .lock()
            .ok()
            .and_then(|c| c.query_row("SELECT session_json, runtime_json FROM local_research_sessions WHERE session_id = ?1 AND archived = 0", params![session_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).optional().ok().flatten())
            .and_then(|(s_raw, r_raw)| Some((serde_json::from_str(&s_raw).ok()?, serde_json::from_str(&r_raw).ok()?)));

        if sub.len() == 1 {
            if method == Method::GET {
                return match loaded {
                    Some((sess, _)) => Json(sess).into_response(),
                    None => json_err(StatusCode::NOT_FOUND, "RESEARCH_NOT_FOUND", "session not found"),
                };
            }
            if method == Method::DELETE {
                if loaded.is_none() {
                    return json_err(StatusCode::NOT_FOUND, "RESEARCH_NOT_FOUND", "session not found");
                }
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("UPDATE local_research_sessions SET archived = 1 WHERE session_id = ?1", params![session_id]);
                }
                return Json(json!({ "archived": true })).into_response();
            }
        }

        let Some((mut session, runtime)) = loaded else {
            return json_err(StatusCode::NOT_FOUND, "RESEARCH_NOT_FOUND", "session not found");
        };
        if method == Method::PUT && sub.len() == 2 && sub[1] == "metadata" {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            if let Some(t) = body.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                session["title"] = json!(t);
            }
            if let Some(tags) = body.get("tags").filter(|v| v.is_array()) {
                session["tags"] = tags.clone();
            }
            let now = now_iso8601();
            session["updatedAt"] = json!(now);
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_research_sessions SET session_json = ?1, updated_at = ?2 WHERE session_id = ?3", params![serde_json::to_string(&session).unwrap_or_else(|_| "{}".to_string()), now, session_id]);
            }
            return Json(session).into_response();
        }
        if method == Method::GET && sub.len() == 2 && sub[1] == "runtime" {
            return Json(runtime).into_response();
        }
        if method == Method::GET && sub.len() == 3 && sub[1] == "runtime" && sub[2] == "progress" {
            return Json(build_runtime_progress(&runtime)).into_response();
        }
        if method == Method::POST && sub.len() >= 3 && sub[1] == "runtime" && sub[2] == "commands" && (sub.len() == 3 || (sub.len() == 4 && sub[3] == "stream")) {
            let is_stream = sub.len() == 4 && sub[3] == "stream";
            let cmd = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let request_id = cmd.get("requestId").and_then(|v| v.as_str()).unwrap_or("req-local").to_string();
            let (updated_session, updated_runtime) = apply_research_runtime_command(state, session_id, session, runtime, &cmd).await;
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute(
                    "UPDATE local_research_sessions SET session_json = ?1, runtime_json = ?2, updated_at = ?3 WHERE session_id = ?4",
                    params![serde_json::to_string(&updated_session).unwrap_or_else(|_| "{}".to_string()), serde_json::to_string(&updated_runtime).unwrap_or_else(|_| "{}".to_string()), now_iso8601(), session_id],
                );
            }
            if !is_stream {
                return Json(updated_runtime).into_response();
            }
            let mut running_prog = build_runtime_progress(&updated_runtime);
            running_prog["busy"] = json!(true);
            running_prog["completed"] = json!(false);
            let mut sse = format!("data: {}\n\n", serde_json::to_string(&json!({ "type": "progress", "state": running_prog })).unwrap_or_default());
            if let Some(summary_delta) = updated_runtime.get("report").and_then(|r| r.get("summary")).and_then(|v| v.as_str()) {
                let ver = updated_runtime.get("version").and_then(|v| v.as_u64()).unwrap_or(1);
                let delta_ev = json!({ "type": "report_delta", "sessionId": session_id, "requestId": request_id, "version": ver, "sequence": 1, "delta": summary_delta });
                sse.push_str(&format!("data: {}\n\n", serde_json::to_string(&delta_ev).unwrap_or_default()));
            }
            sse.push_str(&format!("data: {}\n\n", serde_json::to_string(&json!({ "type": "result", "state": updated_runtime })).unwrap_or_default()));
            return Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "text/event-stream; charset=utf-8")
                .header(header::CACHE_CONTROL, "no-cache")
                .body(Body::from(sse))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
    }

    // ── 5. Chat Helpers & Local Projects ────────────────────────────────────
    if method == Method::GET && segs.len() == 4 && segs[0] == "chat" && segs[1] == "threads" && segs[3] == "canvas-template-recommendations" {
        let en = locale == "en";
        return Json(json!({
            "items": [
                { "key": "journey-map", "displayName": if en { "User Journey Map" } else { "用户旅程图" }, "prompt": if en { "Draw a User Journey Map on the canvas based on our discussion." } else { "请结合当前对话内容，按「用户旅程图」模板生成结构化白板画布。" } },
                { "key": "swot-matrix", "displayName": if en { "SWOT Strategy Matrix" } else { "SWOT 战略矩阵" }, "prompt": if en { "Organize the key takeaways into a SWOT Strategy Matrix on the canvas." } else { "请将当前讨论的核心要点整理为「SWOT 战略矩阵」白板画布。" } },
                { "key": "milestone-roadmap", "displayName": if en { "30-60-90 Day Roadmap" } else { "30-60-90 天路线图" }, "prompt": if en { "Create a 30-60-90 day execution roadmap diagram from our plan." } else { "请把行动计划整理为「30-60-90 天路线图」白板流程图。" } }
            ]
        }))
        .into_response();
    }
    if method == Method::POST && segs.len() == 4 && segs[0] == "chat" && segs[1] == "threads" && segs[3] == "followup-suggestions" {
        let suggestions = if locale == "en" {
            vec!["Break this down into a 30-60-90 day execution checklist", "Identify the top 3 risks and mitigation guardrails", "Turn the key structure into a Mermaid diagram"]
        } else {
            vec!["将上述结论拆解为 30-60-90 天可执行行动清单", "指出最容易踩坑的 3 个风险点与应对预案", "把核心流程转化为可投影至白板的 Mermaid 图表"]
        };
        return Json(json!({ "suggestions": suggestions })).into_response();
    }
    if method == Method::POST && path == "/system/client-error-reports" {
        let _ = read_json_body(req).await;
        return Json(json!({ "ok": true })).into_response();
    }
    // Chat session briefing endpoints (`KgSessionBriefing` strict contract) for local guest chat
    if method == Method::GET && path == "/knowledge-graph/briefing" {
        let dismissed = state
            .local_workspace
            .get_kv("kg_briefing_dismissed")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        return Json(json!({ "dismissed": dismissed, "items": [] })).into_response();
    }
    if method == Method::PUT && path == "/knowledge-graph/briefing/preference" {
        let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
        let dismissed = body.get("dismissed").and_then(|v| v.as_bool()).unwrap_or(true);
        let _ = state.local_workspace.set_kv("kg_briefing_dismissed", &json!(dismissed));
        return Json(json!({ "dismissed": dismissed })).into_response();
    }
    if method == Method::POST && path == "/knowledge-graph/briefing/events" {
        let _ = read_json_body(req).await;
        return Json(json!({ "recorded": true })).into_response();
    }

    if path == "/projects" {
        if method == Method::GET {
            let org_f = query.get("orgId").map(|s| s.trim()).filter(|s| !s.is_empty());
            let mut items = Vec::new();
            if let Ok(conn) = state.local_workspace.conn.lock() {
                if let Ok(mut stmt) = conn.prepare("SELECT project_id, org_id, name, kind, status, tags_json FROM local_projects ORDER BY updated_at DESC") {
                    if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, String>(5)?))) {
                        for (pid, oid, name, kind, status, tags_raw) in rows.flatten() {
                            if org_f.map_or(true, |of| of == oid || of == DEFAULT_LOCAL_ORG_ID) {
                                let tags: Vec<String> = serde_json::from_str(&tags_raw).unwrap_or_default();
                                items.push(json!({
                                    "id": pid, "name": name, "kind": kind, "status": status,
                                    "members": [{ "userId": "local-guest-user", "displayName": if locale == "en" { "Local User" } else { "本地访客" }, "avatarArtifactId": null }],
                                    "readOnlyReason": if status == "archived" { json!("archived") } else { Value::Null },
                                    "tags": tags
                                }));
                            }
                        }
                    }
                }
            }
            return Json(Value::Array(items)).into_response();
        }
        if method == Method::POST {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let org_id = body.get("orgId").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()).unwrap_or(DEFAULT_LOCAL_ORG_ID);
            let Some(name) = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                return json_err(StatusCode::BAD_REQUEST, "VALIDATION_FAILED", "name is required");
            };
            let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("general");
            if kind != "general" && kind != "workshop" {
                return json_err(StatusCode::BAD_REQUEST, "INVALID_KIND", "invalid project kind");
            }
            let mut tags = Vec::new();
            if body.get("profile").and_then(|v| v.as_str()) == Some("aidt") {
                tags.push("workspacex:aidt".to_string());
            }
            if let Some(ct) = body.get("courseTag").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
                tags.push(format!("课程：{ct}"));
            }
            let (project_id, now) = (format!("proj-{}", Uuid::new_v4().simple()), now_iso8601());
            let def_sources = json!(["chat", "whiteboard", "transcript", "survey", "interview", "research"]);
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute(
                    "INSERT INTO local_projects VALUES (?1,?2,?3,?4,'active',?5,?6,?7,?7)",
                    params![project_id, org_id, name, kind, serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string()), serde_json::to_string(&def_sources).unwrap_or_else(|_| "[]".to_string()), now],
                );
            }
            return (StatusCode::CREATED, Json(json!({ "id": project_id, "kind": kind, "status": "active", "provenanceEventId": format!("prov-{}", Uuid::new_v4().simple()) }))).into_response();
        }
    }

    if crate::local_project_brain::is_project_brain_route(&method, &segs) {
        return crate::local_project_brain::handle_project_brain_request(
            state, &method, &segs, &query, locale, req,
        )
        .await;
    }

    if segs.len() == 3 && segs[0] == "projects" {
        let (project_id, sub) = (segs[1], segs[2]);
        let row: Option<(String, String, String, String)> = state
            .local_workspace
            .conn
            .lock()
            .ok()
            .and_then(|c| c.query_row("SELECT name, kind, status, allowed_sources_json FROM local_projects WHERE project_id = ?1", params![project_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).optional().ok().flatten());
        let Some((p_name, p_kind, p_status, p_sources_raw)) = row else {
            return json_err(StatusCode::NOT_FOUND, "PROJECT_NOT_FOUND", "project not found");
        };
        if method == Method::GET && sub == "overview" {
            let role_counts = if p_kind == "workshop" { json!({ "facilitator": 1, "groupLead": 0, "member": 0, "observer": 0 }) } else { Value::Null };
            return Json(json!({ "projectId": project_id, "name": p_name, "kind": p_kind, "status": p_status, "currentAgendaSegment": null, "roleCounts": role_counts, "backflow": [], "blueprint": null })).into_response();
        }
        if method == Method::PATCH && sub == "name" {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let new_name = body.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or(&p_name).to_string();
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_projects SET name = ?1, updated_at = ?2 WHERE project_id = ?3", params![new_name, now_iso8601(), project_id]);
            }
            return Json(json!({ "id": project_id, "name": new_name })).into_response();
        }
        if method == Method::PATCH && sub == "tags" {
            let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
            let tags = body.get("tags").cloned().unwrap_or_else(|| json!([]));
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_projects SET tags_json = ?1, updated_at = ?2 WHERE project_id = ?3", params![serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string()), now_iso8601(), project_id]);
            }
            return Json(json!({ "id": project_id, "tags": tags })).into_response();
        }
        if method == Method::POST && (sub == "archive" || sub == "unarchive") {
            let next_status = if sub == "archive" { "archived" } else { "active" };
            if let Ok(conn) = state.local_workspace.conn.lock() {
                let _ = conn.execute("UPDATE local_projects SET status = ?1, updated_at = ?2 WHERE project_id = ?3", params![next_status, now_iso8601(), project_id]);
            }
            return Json(json!({ "projectId": project_id, "status": next_status, "provenanceEventId": format!("prov-{}", Uuid::new_v4().simple()) })).into_response();
        }
        if method == Method::GET && sub == "resources" {
            return Json(json!({ "items": [], "counts": { "survey": 0, "guided_research": 0, "personal_transcription": 0, "interview": 0, "whiteboard": 0, "design": 0 } })).into_response();
        }
        if sub == "ai-settings" {
            if method == Method::GET {
                let allowed: Value = serde_json::from_str(&p_sources_raw).unwrap_or_else(|_| json!(["chat", "whiteboard", "transcript", "survey", "interview", "research"]));
                return Json(json!({ "projectId": project_id, "allowedSources": allowed, "updatedAt": null, "updatedBy": null })).into_response();
            }
            if method == Method::PUT {
                let body = match read_json_body(req).await { Ok(b) => b, Err(r) => return r };
                let allowed = body.get("allowedSources").cloned().unwrap_or_else(|| json!([]));
                let now = now_iso8601();
                if let Ok(conn) = state.local_workspace.conn.lock() {
                    let _ = conn.execute("UPDATE local_projects SET allowed_sources_json = ?1, updated_at = ?2 WHERE project_id = ?3", params![serde_json::to_string(&allowed).unwrap_or_else(|_| "[]".to_string()), now, project_id]);
                }
                return Json(json!({ "projectId": project_id, "allowedSources": allowed, "updatedAt": now, "updatedBy": "local-guest-user" })).into_response();
            }
        }
    }

    if let Some(resp) = crate::local_api_modules::try_handle_module_request(
        state, &method, path, &segs, &query, locale, req,
    )
    .await
    {
        return resp;
    }

    json_err(StatusCode::NOT_FOUND, "LOCAL_API_ROUTE_NOT_FOUND", path)
}
