//! Step 02 interview questions. All workshop entry points use the same scene
//! and research intent, including when a model is not selected.
use crate::ollama;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::OnceLock;

#[derive(Deserialize)]
struct Scenario {
    id: String,
    terms: Vec<String>,
    #[serde(flatten)]
    initial: Questions,
    alternate: Questions,
}

#[derive(Deserialize)]
struct Questions {
    zh: [String; 4],
    en: [String; 4],
}

impl Questions {
    fn localized(&self, en: bool) -> &[String; 4] {
        if en {
            &self.en
        } else {
            &self.zh
        }
    }
}

fn scenarios() -> &'static [Scenario] {
    static SCENARIOS: OnceLock<Vec<Scenario>> = OnceLock::new();
    SCENARIOS.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../apps/aidt-studio/public/assets/aidt-interview-scenarios.json"
        ))
        .expect("invalid AIDT interview scenarios")
    })
}

#[derive(Deserialize)]
struct Grammar {
    zh: Vec<Vec<String>>,
    en: Vec<Vec<String>>,
    assignments: Vec<String>,
}

fn grammar() -> &'static Grammar {
    static COMMANDS: OnceLock<Grammar> = OnceLock::new();
    COMMANDS.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../apps/aidt-studio/public/assets/aidt-interview-commands.json"
        ))
        .expect("invalid AIDT interview commands")
    })
}

// Match complete requests using the same ordered alternatives as Studio.
// A quote that contains an instruction must still be treated as interview data.
fn is_command(text: &str) -> bool {
    let compact = text
        .chars()
        .filter(|c| !c.is_whitespace() && !"。？！、，,.?!".contains(*c))
        .collect::<String>()
        .to_lowercase();
    [&grammar().zh, &grammar().en].into_iter().any(|parts| {
        let mut rest = compact.as_str();
        for options in parts {
            let Some(next) = options.iter().find_map(|word| rest.strip_prefix(word)) else {
                return false;
            };
            rest = next;
        }
        rest.is_empty()
    })
}

pub fn request(message: &str) -> Option<&str> {
    if is_command(message) {
        return Some("");
    }
    let (command, focus) = message.split_once(['，', ',', '：', ':'])?;
    if !is_command(command) {
        return None;
    }
    let focus = focus.trim();
    if message[command.len()..].starts_with(['，', ','])
        && grammar()
            .assignments
            .iter()
            .any(|prefix| focus.starts_with(prefix))
    {
        return None;
    }
    Some(focus)
}

struct Context<'a> {
    topic: &'a str,
    title: &'a str,
    audience: &'a str,
    scene: &'a str,
    pain: &'a str,
    person: &'a str,
    goal: &'a str,
    student: &'a str,
}

impl<'a> Context<'a> {
    fn from(ws: &'a Value) -> Self {
        let get = |path: &str| {
            ws.pointer(path)
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
        };
        let student = get("/steps/1/studentQuestion");
        Self {
            topic: get("/steps/0/chosen"),
            title: get("/title"),
            audience: get("/steps/0/fields/目标用户"),
            scene: get("/steps/0/fields/具体场景"),
            pain: get("/steps/0/fields/遇到的问题"),
            person: get("/steps/1/fields/访谈对象"),
            goal: match get("/steps/1/fields/想了解什么") {
                text if text == get("/steps/0/chosen") || text.contains("这一场景中，") => "",
                text => text,
            },
            student: if student.is_empty() {
                get("/steps/1/fields/想问的问题")
            } else {
                student
            },
        }
    }

    fn scenario(&self) -> Option<&'static Scenario> {
        // Match within each field first: the team's explicit study goal takes
        // precedence over incidental words in the longer project topic.
        let matches = [
            self.goal,
            self.topic,
            self.scene,
            self.pain,
            self.person,
            self.audience,
            self.title,
        ]
        .into_iter()
        .filter_map(|field| {
            let field = field.to_lowercase();
            scenarios()
                .iter()
                .rev()
                .map(|entry| {
                    let score = entry
                        .terms
                        .iter()
                        .filter(|term| field.contains(term.as_str()))
                        .count();
                    (entry, score)
                })
                .max_by_key(|(_, score)| *score)
                .filter(|(_, score)| *score > 0)
                .map(|(entry, _)| entry)
        });
        // Prefer a specific setting (produce depot, triage) over a generic queue.
        let best = matches.min_by_key(|row| row.id == "queue")?;
        let person = if self.person.is_empty() {
            self.audience
        } else {
            self.person
        }
        .to_lowercase();
        let seller = [
            "创业",
            "创始",
            "商家",
            "负责人",
            "sales",
            "销售",
            "团队",
            "founder",
            "seller",
            "entrepreneur",
        ]
        .iter()
        .any(|s| person.contains(s));
        if !seller
            && [
                "客户",
                "顾客",
                "买家",
                "用户",
                "消费者",
                "购买",
                "customer",
                "buyer",
                "consumer",
                "user",
            ]
            .iter()
            .any(|s| person.contains(s))
        {
            let consumer_view = match best.id.as_str() {
                "payment" => "buyer",
                "retention" => "returning-buyer",
                "activation" => "first-use",
                _ => return Some(best),
            };
            return scenarios().iter().find(|s| s.id == consumer_view);
        }
        Some(best)
    }

    fn prompt(&self, en: bool) -> String {
        let Self {
            topic,
            audience,
            scene,
            pain,
            person,
            goal,
            student,
            ..
        } = self;
        // Small models can conflate the founder and the buyer when both are
        // mentioned in the same goal. Keep one perspective through both columns.
        let role = match (self.scenario().map(|s| s.id.as_str()), en) {
            (Some("payment" | "retention"), true) => "You are interviewing the seller who quotes a price. Ask about customer actions they actually observed and how they checked whether there was a sale. Never address the seller as a buyer.",
            (Some("payment" | "retention"), false) => "受访者是向客户报价的卖方。所有问题中的“你”都是卖方，第三人称“客户”才是买方。只问你怎么报价、你观察到客户做了什么、你怎样核实是否成交。不要问你自己为何购买，不得预设成交。",
            (Some("buyer" | "returning-buyer" | "first-use"), true) => "You are interviewing the actual user. Ask about their own decisions, not the provider’s business goals.",
            (Some("buyer" | "returning-buyer" | "first-use"), false) => "受访者是顾客。请问对方亲身经历的实际选择，不问经营者的销售策略。",
            (_, true) => "Throughout both columns, 'you' means the interviewee. Ask only about what they did or observed.",
            (_, false) => "两栏中的“你”始终是访谈对象，只问本人做过或观察到的事。",
        };
        if en {
            format!(
                "Chosen topic: {topic}\nAudience: {audience}\nSpecific situation: {scene}\nReported problem: {pain}\nInterviewee: {person}\nInterview goal: {goal}\nStudent question: {student}\n{role}\n\
                Write questions addressed to this interviewee in English. Use concrete actions and objects from this particular situation in both columns. Start from a recent event, then probe what the person did, the alternatives or evidence they used, and the actual outcome. Ask the person for an example first. Use only facts in the brief. Never invent dates, names, events, decisions or outcomes. Don't repeat the topic or ask about hypothetical preferences."
            )
        } else {
            format!(
                "选定命题：{topic}\n目标用户：{audience}\n具体场景：{scene}\n遇到的问题：{pain}\n访谈对象：{person}\n想了解什么：{goal}\n学生拟题：{student}\n{role}\n\
                请用中文直接向这位受访者提问。两栏都要结合这个场景独有的动作和事物，围绕访谈目标，从最近一次具体经历问起，追问实际选择、判断依据和结果。先请对方举例，未给出的时间、名称、经历、决定和结果都要问，不能虚构或当作事实。请勿照抄命题、预设对方有困难、询问假想意愿或给出限定选项。"
            )
        }
    }

    fn offline(&self, en: bool, previous: Option<&str>) -> (Vec<String>, Vec<String>) {
        let who = [self.person, self.audience]
            .into_iter()
            .find(|s| !s.is_empty())
            .unwrap_or(if en { "participant" } else { "受访者" });
        let scene = if self.scene.is_empty() {
            who
        } else {
            self.scene
        };
        let chosen_detail = self
            .topic
            .split_once('「')
            .and_then(|(_, rest)| rest.split_once('」'))
            .map(|(detail, _)| detail)
            .unwrap_or("");
        let subject = [
            chosen_detail,
            self.pain,
            self.goal,
            self.topic,
            self.title,
            scene,
        ]
        .into_iter()
        .find(|s| !s.is_empty())
        .unwrap_or_default();
        let mut main = vec![];
        let mut follow = vec![];
        let use_alternate = |first: &str| previous.is_some_and(|old| !old.contains(first));
        let scenario = self.scenario();
        let other = if en {
            format!("Thinking about “{subject}”, what options did you consider last time?")
        } else {
            format!("上次遇到「{subject}」时，你考虑过哪些做法？")
        };
        if let Some(s) = scenario {
            let alternate = s.alternate.localized(en);
            let questions = if use_alternate(&alternate[0]) {
                alternate
            } else {
                s.initial.localized(en)
            };
            main.extend_from_slice(&questions[..2]);
            follow.extend_from_slice(&questions[2..]);
        } else if use_alternate(&other) {
            main.push(other);
            if en {
                main.push(format!(
                    "What happened in “{scene}” that made one option stand out?"
                ));
                follow.push(format!(
                    "Who else was involved in “{subject}”, and what did they do?"
                ));
                follow.push(format!(
                    "What did you check afterwards to see how your choice worked out in “{scene}”?"
                ));
            } else {
                main.push(format!(
                    "回到「{scene}」这个场景，哪个具体细节影响了你最后的选择？"
                ));
                follow.push(format!(
                    "处理「{subject}」的过程中，还有谁参与？对方当时做了什么？"
                ));
                follow.push(format!(
                    "结束后，你怎么判断这次在「{scene}」的做法是否合适？"
                ));
            }
        } else if en {
            main.push(format!(
                "Thinking of your last experience with “{scene}”, what did you set out to do?"
            ));
            main.push(format!(
                "What was the first sign of “{subject}”, if any, and what did you do next?"
            ));
            follow.push(format!(
                "What information or help did you use when dealing with “{subject}”?"
            ));
            follow.push(format!(
                "Think of another time involving “{scene}”. What changed your course of action?"
            ));
        } else {
            main.push(if self.scene.is_empty() {
                format!("作为{who}，上次面对「{subject}」时，你原本要完成什么？")
            } else {
                format!("回想最近一次「{scene}」的经历，作为{who}，当时你打算完成什么？")
            });
            main.push(format!(
                "你最早从哪个细节注意到「{subject}」？当时你接着做了什么？"
            ));
            follow.push(format!(
                "处理「{subject}」时，你参考了哪些信息？其中哪一条改变了你的做法？"
            ));
            follow.push(format!(
                "另一次遇到「{subject}」时，你的做法有什么不同？是什么促成了这个变化？"
            ));
        }
        // Different hypotheses in the same workshop need different evidence.
        let chosen = self.topic.to_lowercase();
        let has = |terms: &[&str]| terms.iter().any(|s| chosen.contains(s));
        if has(&[
            "比较现有做法",
            "哪些取舍",
            "哪些信息",
            "选择依据",
            "make decisions about",
            "cues and information",
        ]) {
            main[1] = if en {
                "Which options did you compare in that moment, and what tipped the balance?"
            } else {
                "你当时实际比较了哪些选项？最后依据哪条信息做了决定？"
            }
            .into();
            follow[0] = if en {
                "What led you to rule out the next best option?"
            } else {
                "你放弃了哪个选项？当时有什么顾虑？"
            }
            .into();
        } else if has(&["临时替代", "额外成本", "替代做法", "workaround"]) {
            main[1] = if en {
                "What did you try when your usual approach was unavailable?"
            } else {
                "当时你试过哪些平常不会用的替代办法？"
            }
            .into();
            follow[0] = if en {
                "What extra time, money or help did that take?"
            } else {
                "那次做法额外用掉了多少时间、费用或人手？后来还用过吗？"
            }
            .into();
        } else if has(&["协调各方", "先处理什么", "coordinate decisions"]) {
            main[1] = if en {
                "Who did you involve and how did you agree on what to do first?"
            } else {
                "当时你先找了谁商量？大家怎样决定先做哪件事？"
            }
            .into();
            follow[0] = if en {
                "What did each person do after that decision?"
            } else {
                "确定顺序后，每个人具体做了什么？"
            }
            .into();
        }
        if !en && chosen_detail.is_empty() && !chosen.contains("这一场景中") {
            if let Some((setting, action)) =
                custom_action(self.topic, who).filter(|(_, action)| !self.goal.contains(*action))
            {
                let question = format!("回想上一次，{setting}你是怎么{action}的？");
                main.push(question);
                follow.push(format!(
                    "回到「{action}」这一步，哪些具体线索影响了你的判断？"
                ));
            }
        }
        let mut goal = feedback_questions(self.goal, en).into_iter();
        if let Some(target) = goal.next() {
            main.push(target);
            follow.extend(goal);
        }
        (main, follow)
    }
}

// Retain the action in user-authored questions beyond the scenario library.
// A team's design objective is not an action the participant took.
fn custom_action<'a>(topic: &'a str, who: &str) -> Option<(String, &'a str)> {
    let (prefix, rest) = ["如何", "怎么", "怎样"]
        .iter()
        .find_map(|word| topic.split_once(word))?;
    let action = rest
        .split(['，', '。', '？', '?'])
        .next()?
        .trim_end_matches(['的', '呢']);
    let setting = prefix
        .split_once('在')
        .map(|(_, s)| s.trim_end_matches(['时', '中']));
    if [
        "帮助", "让", "解决", "提升", "改善", "留下", "吸引", "优化", "设计", "支持", "促进",
        "提高", "减少", "降低",
    ]
    .iter()
    .any(|word| action.starts_with(word))
        || (!who.is_empty() && action.contains(who) && !prefix.contains(who))
        || !(if setting.is_some() { 2 } else { 3 }..=45).contains(&action.chars().count())
    {
        return None;
    }
    Some((
        setting.map(|s| format!("在{s}时，")).unwrap_or_default(),
        action,
    ))
}

fn probe(raw: &str, en: bool, followup: bool) -> String {
    let detail = raw.trim().trim_end_matches(['。', '.']).trim();
    if detail.ends_with(['?', '？']) {
        return detail.to_owned();
    }
    if en {
        if ["what ", "how ", "when ", "why ", "which ", "who "]
            .iter()
            .any(|w| detail.to_ascii_lowercase().starts_with(w))
        {
            return format!("{detail}?");
        }
        if followup {
            return format!("Thinking about “{detail}”, what information influenced your decision?");
        }
        return format!("Thinking about “{detail}”, what did you actually do that time?");
    }
    if let Some(action) = detail
        .strip_prefix("如何")
        .or_else(|| detail.strip_prefix("怎么"))
    {
        return format!("你上次是怎么{}的？", action.trim_end_matches('的'));
    }
    if let Some(reason) = detail
        .strip_prefix("为什么")
        .or_else(|| detail.strip_prefix("为何"))
    {
        return format!("上一次，是什么让你{}？", reason.trim_start_matches('会'));
    }
    if [
        "怎么", "如何", "什么", "谁", "哪些", "几点", "多久", "多长", "哪一", "多少", "何时",
        "为何",
    ]
    .iter()
    .any(|s| detail.contains(s))
    {
        format!("回到那一次，{detail}？")
    } else if followup {
        format!("关于「{detail}」，当时哪些信息影响了你的决定？")
    } else {
        format!("说到「{detail}」，能讲讲你当时具体做了什么、结果怎样吗？")
    }
}

fn feedback_questions(feedback: &str, en: bool) -> Vec<String> {
    feedback
        .split(['\n', '、', '，', ',', '；', ';', '。'])
        .filter_map(|raw| {
            let mut text = raw.trim();
            for prefix in [
                "请",
                "帮我",
                "想",
                "希望",
                "进一步",
                "再",
                "重点",
                "追加",
                "增加",
                "补充",
                "追问",
                "询问",
                "聚焦",
                "围绕",
                "了解",
                "问问",
                "问",
                "Please ask about ",
                "Ask about ",
                "Focus on ",
                "Follow up:",
                "Ask:",
            ] {
                if let Some(rest) = text.strip_prefix(prefix) {
                    text = rest.trim_start_matches(['：', ':', ' ']);
                }
            }
            if !(2..=64).contains(&text.chars().count())
                || [
                    "不要", "先不", "别问", "不问", "不用", "避免", "don't", "do not",
                ]
                .iter()
                .any(|s| text.to_lowercase().starts_with(s))
            {
                return None;
            }
            Some(text)
        })
        .take(4)
        .enumerate()
        .map(|(n, text)| probe(text, en, n > 0))
        .collect()
}

fn guide(mut main: Vec<String>, mut follow: Vec<String>, student: &str) -> Value {
    // Smaller models occasionally repeat the entire second column at the end
    // of the first, or return the supplied student question in both columns.
    let mut seen = std::collections::HashSet::new();
    let mut unique = |q: &String| seen.insert(q.trim_end_matches(['？', '?']).to_string());
    if !student.is_empty() {
        main.insert(0, student.to_string());
    }
    main.retain(&mut unique);
    if main.iter().filter(|q| !follow.contains(q)).count() >= 2 {
        main.retain(|q| q == student || !follow.contains(q));
    }
    seen.clear();
    seen.extend(
        main.iter()
            .map(|q| q.trim_end_matches(['？', '?']).to_string()),
    );
    follow.retain(|q| seen.insert(q.trim_end_matches(['？', '?']).to_string()));
    json!({ "主要问题": main.join("\n"), "扩展问题": follow.join("\n") })
}

pub fn store(step: &mut Value, draft: Value) -> u64 {
    let mut version = step["guideVersion"]
        .as_u64()
        .unwrap_or(0)
        .max(u64::from(!step["guideDraft"].is_null()));
    if draft != step["guideDraft"] {
        version += 1;
    }
    for key in ["主要问题", "扩展问题"] {
        step["fields"][key] = draft[key].clone();
    }
    step["guideDraft"] = draft;
    step["guideVersion"] = json!(version);
    version
}

// Compare the visible questions, ignoring browser-supplied list numbering.
fn same_guide(previous: &Value, next: &Value) -> bool {
    fn normalized(value: &Value) -> String {
        value
            .as_str()
            .unwrap_or("")
            .lines()
            .map(|line| {
                let line = line.trim();
                let rest = line.trim_start_matches(|c: char| c.is_ascii_digit());
                if rest.len() < line.len() {
                    if let Some(body) = rest.strip_prefix(['.', '、', '．', ')', '）']) {
                        return body;
                    }
                }
                line
            })
            .flat_map(str::chars)
            .filter(|c| !c.is_whitespace())
            .collect()
    }
    ["主要问题", "扩展问题"]
        .iter()
        .all(|&key| normalized(&previous[key]) == normalized(&next[key]))
}

// Button and chat requests both return to guide review. Leave the roster, the
// active interview and discovery evidence in place for the next confirmation.
pub async fn regenerate(
    ws: &mut Value,
    model: &str,
    port: u16,
    en: bool,
    feedback: &str,
) -> Result<(String, bool), String> {
    if ws["steps"][1]["confirmed"] == true {
        return Err(if en {
            "This step is confirmed. You can edit the guide on the right."
        } else {
            "本步成果已确认，未更改访谈提纲。可在右侧编辑提纲。"
        }
        .into());
    }
    for (key, source) in [
        ("访谈对象", "/steps/0/fields/目标用户"),
        ("想了解什么", "/steps/0/chosen"),
    ] {
        let current = ws["steps"][1]["fields"][key].as_str().unwrap_or("").trim();
        if current.is_empty() || request(current).is_some() {
            ws["steps"][1]["fields"][key] =
                json!(ws.pointer(source).and_then(Value::as_str).unwrap_or(""));
        }
    }
    let (draft, ai) = generate(ws, model, port, en, Some(feedback)).await;
    if let Some(error) = crate::cloud_llm::active_block_error() {
        return Err(error);
    }
    let step = &mut ws["steps"][1];
    if same_guide(&step["guideDraft"], &draft) {
        return Err(if en {
            "The guide already covers this focus. Try a different one."
        } else {
            "当前提纲已包含这条提示，请补充新的追问方向。"
        }
        .into());
    }
    step["ready"] = json!(false);
    step["canConfirm"] = json!(false);
    let version = store(step, draft);
    let reply = if en {
        format!("Review the new interview questions (V{version}) before confirming.")
    } else {
        format!("已生成访谈问题（V{version}），请核对主要问题和扩展问题后确认提纲。")
    };
    Ok((reply, ai))
}

pub async fn generate(
    ws: &Value,
    model: &str,
    port: u16,
    en: bool,
    revision: Option<&str>,
) -> (Value, bool) {
    let context = Context::from(ws);
    let step = &ws["steps"][1];
    let current = |key: &str| {
        step["guideDraft"][key]
            .as_str()
            .or_else(|| step["fields"][key].as_str())
            .unwrap_or("")
            .trim()
    };
    let main = current("主要问题");
    let follow = current("扩展问题");
    let feedback = revision.unwrap_or_default().trim();
    let revising = revision.is_some() && (!main.is_empty() || !follow.is_empty());
    let fresh = revising && feedback.is_empty();
    if !model.trim().is_empty() {
        let schema = json!({
            "type": "object",
            "required": ["main_questions", "followup_questions"],
            "additionalProperties": false,
            "properties": {
                "main_questions": { "type": "array", "items": { "type": "string" } },
                "followup_questions": { "type": "array", "items": { "type": "string" } }
            }
        });
        let system = if en {
            "Design open-ended interview questions for a specific research situation. Output only main_questions and followup_questions as arrays of unnumbered questions. Do not repeat the student question, which will be inserted separately."
        } else {
            "为具体场景设计开放式访谈问题。只输出主要问题 main_questions 和深入追问 followup_questions 两个字符串数组，每条一个问题，不编号。学生拟题将自动放在开头，请勿重复。"
        };
        let brief = context.prompt(en);
        let prompt = match (en, revising) {
            (true, true) if fresh => format!("{brief}\nPrevious main questions:\n{main}\nPrevious follow-ups:\n{follow}\nUse a different angle for this same topic. Write 3 new main questions and 3 new follow-ups, without repeating the previous ones."),
            (false, true) if fresh => format!("{brief}\n现有主要问题：\n{main}\n现有扩展问题：\n{follow}\n围绕同一命题换个角度，重新设计 3 条主要问题、3 条深入追问，避免复用已有问题。"),
            (true, true) => format!("{brief}\nCurrent main questions:\n{main}\nCurrent follow-ups:\n{follow}\nRevision: {feedback}\nReturn the complete revised guide. Keep any untouched column unchanged and respect requests to add or remove questions."),
            (false, true) => format!("{brief}\n现有主要问题：\n{main}\n现有扩展问题：\n{follow}\n本次修改要求：{feedback}\n按要求增删或调整问题，返回完整修订后的提纲，未要求修改的一栏保持原样。"),
            (true, false) => format!("{brief}\nWrite 3 main questions and 3 follow-ups. Additional focus: {feedback}"),
            (false, false) => format!("{brief}\n给出 3 条主要问题、3 条深入追问。补充关注点：{feedback}"),
        };
        let budget = if revising { 1100 } else { 600 };
        if let Ok(res) =
            ollama::generate_json(model, port, system, &prompt, schema, 0.35, budget).await
        {
            let lines = |key: &str| -> Vec<String> {
                res[key]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .collect()
            };
            let mut core = lines("main_questions");
            let mut probes = lines("followup_questions");
            if revising && !fresh && (!core.is_empty() || !probes.is_empty()) {
                if core.is_empty() {
                    core.extend(main.lines().map(str::to_string));
                }
                if probes.is_empty() {
                    probes.extend(follow.lines().map(str::to_string));
                }
            }
            if (revising && !fresh && !core.is_empty() && !probes.is_empty())
                || (core.len() >= 2 && probes.len() >= 2)
            {
                let draft = guide(core, probes, context.student);
                if draft["扩展问题"].as_str().is_some_and(|s| !s.is_empty())
                    && !(fresh && same_guide(&step["guideDraft"], &draft))
                {
                    return (draft, true);
                }
            }
        }
        if let Some(ctx) = crate::cloud_llm::active_context() {
            ctx.record_block("cloud_execution_blocked: CLOUD_STRUCTURED_ANSWER_INVALID");
        }
    }
    let (mut core, mut probes) = context.offline(en, fresh.then_some(main));
    let append = revising
        && ["追问", "追加", "增加", "补充", "Add ", "Follow up:"]
            .iter()
            .any(|prefix| feedback.starts_with(prefix));
    if append {
        core = main.lines().map(str::to_string).collect();
        probes = follow.lines().map(str::to_string).collect();
    }
    for (n, q) in feedback_questions(feedback, en).into_iter().enumerate() {
        if probes.contains(&q) || core.contains(&q) {
            continue;
        }
        if n == 0 && !append {
            core.insert(1, q);
        } else {
            probes.push(q);
        }
    }
    (guide(core, probes, context.student), false)
}

#[cfg(test)]
mod tests;
