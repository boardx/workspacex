//! Offline report. Keep human statements, proposed designs and observed
//! outcomes separate. Legacy records may have only a flat feedback string.
use serde_json::Value;

fn field(ws: &Value, step: usize, key: &str) -> String {
    let raw = ws["steps"][step]["fields"][key]
        .as_str()
        .unwrap_or("")
        .trim();
    if matches!(key, "一句话点子" | "展示图说明") {
        if let Some((a, b)) = raw.split_once(['：', ':']) {
            if a.trim() == b.trim() {
                return a.trim().to_owned();
            }
        }
    }
    raw.to_owned()
}

fn testing(ws: &Value, en: bool) -> String {
    let grid = &ws["steps"][5]["feedbackGrid"];
    let mut lines = Vec::new();
    let labels = if en {
        ["What worked", "Friction points", "Questions", "New ideas"]
    } else {
        ["有效亮点", "操作卡点", "用户疑问", "新点子"]
    };
    for (key, label) in ["positive", "negative", "question", "newIdea"]
        .into_iter()
        .zip(labels)
    {
        if let Some(value) = grid[key].as_str().map(str::trim).filter(|s| !s.is_empty()) {
            lines.push(format!("- {label} · {value}"));
        }
    }
    if lines.is_empty() {
        let raw = field(ws, 5, "现场反馈");
        let raw = if raw.is_empty() {
            field(ws, 5, "测试发现")
        } else {
            raw
        };
        if !raw.is_empty() {
            lines.push(format!(
                "- {} · {raw}",
                if en { "Feedback" } else { "现场反馈" }
            ))
        }
    }
    for (key, en_label) in [
        ("测试计时", "Timing"),
        ("本轮改进", "Proposed improvement"),
        ("迭代分工", "Iteration plan"),
    ] {
        let v = field(ws, 5, key);
        let v = if key == "本轮改进" && v.is_empty() {
            field(ws, 5, "优先改进项")
        } else {
            v
        };
        for entry in v.lines().filter(|line| !line.trim().is_empty()) {
            lines.push(format!("- {} · {entry}", if en { en_label } else { key }))
        }
    }
    let goal = field(ws, 5, "测试目标");
    if !goal.is_empty() {
        lines.push(format!(
            "- {} · {goal}",
            if en { "Retest against" } else { "复测目标" }
        ))
    }
    if lines.is_empty() {
        if en {
            "TBD".into()
        } else {
            "待补".into()
        }
    } else {
        lines.join("\n")
    }
}

pub(super) fn build(ws: &Value, is_en: bool) -> String {
    let tbd = if is_en { "TBD" } else { "待补" };
    let get = |step, key: &str| field(ws, step, key);
    let get_or_tbd = |step, key: &str| {
        let v = get(step, key);
        if v.is_empty() {
            tbd.to_string()
        } else {
            v
        }
    };
    let fact = |key: &str| {
        ws["report"]["facts"][key]
            .as_str()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .unwrap_or(tbd)
            .to_owned()
    };
    let title = ws["title"]
        .as_str()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .unwrap_or(if is_en {
            "Design Thinking Workshop"
        } else {
            "设计思维工作坊"
        })
        .replace(['\r', '\n'], " ");
    let team = ws["teamName"].as_str().unwrap_or("");
    let members = ws["members"].as_str().unwrap_or("");
    let topic = ws["steps"][0]["chosen"].as_str().unwrap_or(tbd);
    let hmw = ws["steps"][2]["hmwChoice"].as_str().unwrap_or(tbd);
    // Exported Markdown can circulate independently of the project. Use an
    // immutable, date-based edition label, including the selected prototype.
    let stamp = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S UTC");
    let mut edition = if is_en {
        format!("Report version {stamp}")
    } else {
        format!("报告版本 {stamp}")
    };
    if !team.trim().is_empty() {
        edition = format!("{} · {edition}", team.trim().replace(['\r', '\n'], " "));
    }
    let prototype = &ws["steps"][4];
    if let Some(version) = prototype["prototypeGallery"]
        .as_array()
        .and_then(|versions| {
            versions.iter().find(|item| {
                item["id"].is_string() && item["id"] == prototype["selectedPrototypeId"]
            })
        })
        .and_then(|item| item["version"].as_u64())
    {
        edition.push_str(if is_en {
            " · Prototype V"
        } else {
            " · 原型 V"
        });
        edition.push_str(&version.to_string());
    }
    let goal = get_or_tbd(5, "测试目标");
    let desired = get(2, "期望结果");
    let outcome = if goal != tbd {
        goal.clone()
    } else if matches!(
        desired.as_str(),
        "" | "3步内轻松完成目标并获得安心感"
            | "Finish the task within 3 clear steps with confidence"
    ) {
        tbd.to_string()
    } else {
        desired
    };
    let behavior = match get(1, "观察到的行为") {
        value if !value.is_empty() => value,
        _ => tbd.to_owned(),
    };
    let feedback = testing(ws, is_en);
    // The desktop form collects members and roles together in 2.1. Older
    // workshops may have a separate roles answer in 2.2, which takes priority.
    let combined_roles = ws.pointer("/report/facts/2.2").is_none()
        && ws
            .pointer("/report/facts/2.1")
            .and_then(Value::as_str)
            .is_some_and(|s| !s.trim().is_empty() && !matches!(s.trim(), "待补" | "TBD"));
    let roles = || fact(if combined_roles { "2.1" } else { "2.2" });
    let roster = || {
        if !members.trim().is_empty() {
            if is_en {
                format!("Team Members: {members}")
            } else {
                format!("小组成员：{members}")
            }
        } else if !combined_roles {
            fact("2.1")
        } else if !team.trim().is_empty() {
            if is_en {
                format!("Team: {team}")
            } else {
                format!("小组：{team}")
            }
        } else if is_en {
            "See team roles below".to_string()
        } else {
            "成员信息见下方分工说明。".to_string()
        }
    };

    if is_en {
        let get_en = get_or_tbd;
        let topic_en = if topic.trim().is_empty() {
            "TBD"
        } else {
            topic
        };
        let hmw_en = if hmw.trim().is_empty() { "TBD" } else { hmw };
        let team_header = if team.trim().is_empty() {
            title.to_string()
        } else {
            format!("{team} · {title}")
        };
        let members_en = roster();
        format!(
                "# Student Design Thinking Project Report · {title}\n\n{edition}\n\n\
                ## 1. Project Background\n\n\
                ### 1.1 Project Origin & Motivation\n\
                Project: {team_header}. Design question: {topic_en}.\n\nReported challenge: \"{}\". Target users: {}. Context: {}.\n\n\
                ### 1.2 Project Goals & Expected Value\n\
                The intended outcome for {} is \"{}\". The proposed concept is \"{}\".\n\n\
                ### 1.3 Scope, Timeline & Collaboration\n\
                This report draws on the material entered in the AIDT workshop. The timeline and collaboration methods need confirmation from the team.\n\n\
                ## 2. User Empathy & Insights\n\n\
                ### 2.1 Target Users & Typical Context\n\
                Target users are {}, operating within the typical context of \"{}\".\n\n\
                ### 2.2 User Struggles & Existing Obstacles\n\
                Reported difficulty: \"{}\". Observed behavior: \"{behavior}\".\n\n\
                ### 2.3 Interview Evidence & Core Needs\n\
                Interview participant: {}. Recorded quote: \"{}\". Context: {}. Identified need: {}.\n\n\
                ## 3. Problem Definition (HMW)\n\n\
                ### 3.1 Synthesized User Persona\n\
                User persona in the workshop record: {}.\n\n\
                ### 3.2 How Might We (HMW) Challenge & Success Criteria\n\
                HMW statement: {hmw_en}. Validation goal: {}.\n\n\
                ## 4. Ideation & Concept Selection\n\n\
                ### 4.1 Proposed Concept\n\
                Concept recorded in the workshop: \"{}\".\n\n\
                ### 4.2 End-to-End User Flow\n\
                Step-by-step usage journey: {}.\n\n\
                ## 5. Prototype & Storyboard\n\n\
                ### 5.1 Prototype Purpose & Visual Structure\n\
                Prototype purpose: \"{}\". Visual description: \"{}\".\n\n\
                ### 5.2 Design, Implementation & Evidence\n\
                Proposed design: \"{}\". Implementation status: {}. Evidence of outcomes: {}.\n\n\
                ## 6. Testing Feedback & Team Reflection\n\n\
                ### 6.1 Testing Goal, Live Feedback & Iteration Plan\n\
                Testing goal: \"{goal}\"\n\n{feedback}\n\n\
                ### 6.2 Team Roles & Key Takeaways\n\
                {members_en}. Role allocation: {}. Question for the team: Would the proposed change address the main obstacle for the target users?\n\nObstacle: {}. Proposed change: {}. Target users: {}.",
                get_en(0, "遇到的问题"),
                get_en(0, "目标用户"),
                get_en(0, "具体场景"),
                get_en(0, "目标用户"),
                outcome,
                get_en(3, "一句话点子"),
                get_en(0, "目标用户"),
                get_en(0, "具体场景"),
                get_en(0, "遇到的问题"),
                get_en(1, "访谈对象"),
                get_en(1, "一句原话"),
                get_en(1, "当时情境"),
                get_en(2, "核心需求"),
                get_en(2, "画像名称"),
                get_en(5, "测试目标"),
                get_en(3, "一句话点子"),
                get_en(3, "使用过程"),
                get_en(4, "原型用途"),
                get_en(4, "展示图说明"),
                get_en(3, "一句话点子"),
                fact("4.6"),
                fact("5.2"),
                roles(),
                get_en(2, "核心阻碍"),
                get_en(5, "本轮改进"),
                get_en(0, "目标用户")
            )
    } else {
        let get = get_or_tbd;
        let role = get(0, "目标用户");
        let quote = get(1, "一句原话");
        let testimony = match (role == tbd, quote == tbd) {
            (_, true) => "访谈原话待补。".to_owned(),
            (true, false) => format!("受访者在访谈中提到「{quote}」。"),
            (false, false) => format!("受访者是{role}，在访谈中提到「{quote}」。"),
        };
        let background = if !combined_roles && fact("2.1") != tbd && !members.trim().is_empty() {
            fact("2.1")
        } else if !combined_roles && fact("2.1") != tbd {
            String::new()
        } else if members.trim().is_empty() {
            "成员名单及专业背景待补。".to_owned()
        } else {
            "专业背景待补。".to_owned()
        };
        let topic = if topic.trim().is_empty() {
            "待补"
        } else {
            topic
        };
        let hmw = if hmw.trim().is_empty() { "待补" } else { hmw };
        format!(
                "# 学生设计思维项目报告 · {title}\n\n{edition}\n\n\
                ## 一、项目背景\n\n\
                ### 1.1 项目缘起与选题动机\n\
                本轮命题为「{topic}」。\n\n\
                ### 1.2 项目目标与预期价值\n\
                本轮验证目标为「{outcome}」，拟议方案为「{}」。\n\n\
                ### 1.3 项目范围、周期与资源条件\n\
                本报告依据 AIDT 工作坊中已填写的材料整理。项目周期与资源条件待团队补充。\n\n\
                ## 二、团队介绍\n\n\
                ### 2.1 团队成员与专业背景\n\
                {}\n\n{background}\n\n\
                ### 2.2 成员分工与优势互补\n\
                {}\n\n\
                ### 2.3 团队协作方式与决策机制\n\
                协作方式与决策依据待团队补充。\n\n\
                ## 三、用户与问题\n\n\
                ### 3.1 目标用户与典型使用场景\n\
                目标用户为{}，典型场景发生在「{}」。\n\n\
                ### 3.2 用户面临的困难与现有应对方式\n\
                主要困难是「{}」。记录中的现有做法为「{behavior}」。\n\n\
                ### 3.3 调研证据与核心需求\n\
                访谈对象为「{}」。记录中的原话是「{}」，当时情境为「{}」。工作坊记录的核心需求是「{}」。\n\n\
                ### 3.4 核心设计问题与成功标准\n\
                本轮设计问题为「{hmw}」，验证目标为「{}」。\n\n\
                ## 四、项目过程\n\n\
                ### 4.1 共情与用户经历\n\
                访谈对象、原话及对应情境见第 3.3 节。\n\n\
                ### 4.2 定义：从调研发现中提炼设计挑战\n\
                {testimony}结合「{}」这一困难，小组提出的设计问题为「{hmw}」。\n\n\
                ### 4.3 构思与使用过程\n\
                方案构想为「{}」，使用过程为「{}」。\n\n\
                ### 4.4 原型：将关键想法转化为可体验的样稿或模型\n\
                原型用途为「{}」。展示图说明为「{}」。\n\n\
                ### 4.5 测试目标、反馈与改进项\n\
                测试目标为「{goal}」。\n\n{feedback}\n\n\
                ### 4.6 实施进展\n\
                {}\n\n\
                ## 五、成果与影响\n\n\
                ### 5.1 设计方案与使用方式\n\
                本轮记录的方案为「{}」，使用方式见第 4.3 节。\n\n\
                ### 5.2 目标达成情况与成效证据\n\
                {}\n\n\
                ### 5.3 对用户及相关参与者的实际影响\n\
                核对第 5.2 节的证据时，需关注{}面对「{}」时的体验是否发生变化。\n\n\
                ### 5.4 成果的适用范围与延续条件\n\
                适用范围与持续运行所需条件待团队确认。\n\n\
                ## 六、团队反思\n\n\
                ### 6.1 关键转折与团队认知的变化\n\
                团队如何理解「{}」这一阻碍？哪些材料支持这一判断？\n\n\
                ### 6.2 团队协作中的收获与不足\n\
                哪些分工有助于推进项目，哪些协作环节仍需调整？\n\n\
                ### 6.3 成员个人贡献与能力成长\n\
                待团队成员结合个人负责环节补录成长反思。\n\n\
                ### 6.4 再做一次时会保留的方法与改进的做法\n\
                本轮记录的改进项为「{}」。下一轮如何检验这项改进是否有效？",
                get(3, "一句话点子"),
                roster(), roles(),
                get(0, "目标用户"), get(0, "具体场景"), get(0, "遇到的问题"),
                get(1, "访谈对象"), get(1, "一句原话"), get(1, "当时情境"), get(2, "核心需求"),
                get(5, "测试目标"), get(0,"遇到的问题"), get(3, "一句话点子"), get(3, "使用过程"),
                get(4, "原型用途"), get(4, "展示图说明"), fact("4.6"), get(3, "一句话点子"), fact("5.2"),
                get(0, "目标用户"), get(0, "具体场景"), get(2, "核心阻碍"), get(5, "本轮改进")
            )
    }
}
