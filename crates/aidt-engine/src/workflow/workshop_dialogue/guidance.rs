//! A single, stage-specific prompt for coaching and after a verified edit.
use super::{has_grid, is_draft, persona_ready, starts, text, topic_guide, Value};

pub(super) fn next(step: &Value, index: usize, en: bool) -> &'static str {
    let missing = |key: &str| text(&step["fields"][key]).is_empty();
    let (zh, english) = match index {
        1 if step["ready"] == true && missing("一句原话") => {
            ("受访者当时具体说了哪句话？", "What exactly did the participant say?")
        }
        1 if step["ready"] == true && (!missing("观察到的行为") || !missing("当时情境")) => (
            "原话和观察都来自这位受访者吗？请核对发现卡。",
            "Are the quote and observation from this participant? Check the discovery card.",
        ),
        1 if step["ready"] == true => ("说这句话时，你观察到对方做了什么？", "What did you observe as they said it?"),
        1 if missing("访谈对象") => {
            ("谁亲身经历过这个问题？可以发「访谈对象：…」。", "Who experienced this problem? Try “Interviewee: …”.")
        }
        1 if missing("想了解什么") => (
            "你最想了解对方上次经历中的哪个细节？可以发「访谈目标：…」。",
            "What detail of their last experience matters most? Try “Interview Goal: …”.",
        ),
        1 if step["guideDraft"].is_null() => (
            "请先核对第一步的命题。你想用哪句话开始访谈？",
            "Check the Step 01 question. How would you start the interview?",
        ),
        1 => (
            "哪一题能让对方讲出最近一次的真实经历？核对后再确认访谈提纲。",
            "Which question invites a recent experience? Review the guide before confirming it.",
        ),
        2 if !persona_ready(step) => (
            "哪句访谈原话能说明这项需求？请对照证据选择画像。",
            "Which interview quote supports the need? Check the evidence and select a persona.",
        ),
        2 if !text(&step["hmwChoice"]).is_empty() => {
            ("选定的设计问题能容纳不同解法吗？", "Does the chosen question allow different solutions?")
        }
        2 if !text(&step["hmwOriginal"]).is_empty() => (
            "原稿和改写哪一句更贴近画像的需求？请选定本轮设计问题。",
            "Which version best fits the persona? Choose the draft or a rewrite.",
        ),
        2 => (
            "我们如何帮助这位用户克服眼前的困难？把它写成一个开放的设计问题。",
            "How might we help this person overcome the obstacle? Write an open design question.",
        ),
        3 if !text(&step["selectedTop3Id"]).is_empty() => (
            "选定的点子回应了哪项需求？请核对点子描述单。",
            "Which need does the chosen idea address? Review the concept card.",
        ),
        3 if step["top3Cards"].as_array().is_some_and(|a| !a.is_empty()) => {
            ("三个点子里，哪个最值得做成原型？", "Which of the three ideas is worth prototyping?")
        }
        3 => match text(&step["ideas"]["phase"]) {
            "scamper" => {
                ("再去掉一个操作，用户还能完成任务吗？", "Could users still finish the task if you removed a step?")
            }
            "vote" => {
                ("小组最想验证哪几个点子？请在卡片上投票。", "Which ideas should the team try? Vote on the cards.")
            }
            "usage" => ("用户先做什么，接着会看到什么？", "What do users do first, and what happens next?"),
            "test" => ("最想让真实用户验证哪个假设？", "Which assumption should a real user test?"),
            "ready" => ("选中的点子回应了用户的哪项需求？", "Which need does the winning idea address?"),
            _ => ("还有什么不同的做法能让用户少走一步？", "What other approach could save users a step?"),
        },
        4 if missing("原型用途") => {
            ("你想让用户用这个原型完成哪个动作？", "What should someone try to do with this prototype?")
        }
        4 if missing("展示图说明") => {
            ("第一张画面里，用户会看到什么提示、做什么操作？", "What cue and action should the first screen show?")
        }
        4 => (
            "哪张草图能演示这个动作？请上传或核对要试用的原型。",
            "Which sketch demonstrates this action? Upload or review the prototype to test.",
        ),
        5 if missing("测试目标") => {
            ("看到什么动作，就说明测试成功了？", "Which observable action would count as success?")
        }
        5 if missing("现场反馈") && !has_grid(step) => (
            "请核对测试目标。试用时，你实际看到或听到了什么？",
            "Review the goal. What did you actually see or hear during the test?",
        ),
        5 if !has_grid(step) => (
            "这条观察属于亮点、问题、疑问还是新点子？直接回复分类名称就能放入四格反馈表，原始反馈会保留。",
            "Reply with “positive”, “negative”, “question” or “new idea” to classify this observation. The original feedback stays on file.",
        ),
        5 if missing("本轮改进") && missing("优先改进项") => {
            ("根据这条现场反馈，下一版最先改哪一处？", "What should change first based on this observation?")
        }
        _ => (
            "这项改进对应哪条观察？请核对四格反馈表后再确认。",
            "Which observation supports the change? Review the feedback grid before confirming.",
        ),
    };
    if en {
        english
    } else {
        zh
    }
}

fn example(index: usize, en: bool) -> &'static str {
    match (index, en) {
        (1, false) => "提问示例：请从到达车站说起，讲讲你上次等车的经历。",
        (1, true) => "Example only: Walk me through your last trip, starting at the bus stop.",
        (2, false) => "设计问题示例：我们如何帮助赶时间的乘客判断是否继续等车？",
        (2, true) => "Example only: How might we help riders decide whether to keep waiting?",
        (3, false) => "点子示例：把时刻表和车辆位置合成一块倒计时牌。",
        (3, true) => "Example only: Combine the timetable and bus location in a countdown display.",
        (4, false) => "原型示例：画一张站牌，让乘客指出下一班车还要等几分钟。",
        (4, true) => "Example only: Draw a sign and ask a rider to find the wait time.",
        (_, false) => "假设示例：乘客反复查看时间戳，下一版把更新时间放在倒计时旁边。",
        (_, true) => "Hypothetical example: A rider checks the timestamp repeatedly. Move it beside the countdown.",
    }
}

pub(super) fn help(index: usize, input: &str, en: bool) -> Option<&'static str> {
    let lower = input.to_ascii_lowercase();
    let normalized = lower.trim_end_matches(['。', '.', '！', '!', '？', '?']);
    // Real quotes, interview question edits and design challenges can all
    // contain questions or instructions intended for another person.
    if starts(
        &lower,
        &[
            "一句原话：",
            "一句原话:",
            "用户说",
            "用户问",
            "受访者说",
            "受访者问",
            "客户说",
            "我们观察到",
            "“",
            "「",
            "\"",
            "修改主要问题",
            "修改扩展问题",
            "追问",
            "追加追问",
            "补充追问",
            "modify core questions:",
            "edit core questions:",
            "modify follow-up questions:",
            "edit follow-up questions:",
            "follow up:",
            "add ",
        ],
    ) || lower
        .split_once([':', '：'])
        .is_some_and(|(label, _)| label.len() < 60 && !label.contains(['，', '。', ',']))
        || (index == 2 && is_draft(&lower))
    {
        return None;
    }
    if matches!(
        normalized,
        "第一个"
            | "第二个"
            | "第三个"
            | "第一个吧"
            | "第1个"
            | "第2个"
            | "第3个"
            | "选第一个"
            | "选第二个"
            | "选第三个"
            | "1"
            | "2"
            | "3"
            | "确认"
            | "请确认"
            | "确认提纲"
            | "请确认提纲"
            | "确认访谈提纲"
            | "确认本步"
            | "确认本步成果"
            | "请确认访谈提纲"
            | "confirm"
            | "confirm guide"
            | "first"
            | "second"
            | "third"
    ) {
        return Some(if en {
            "Use the card controls to select or confirm your choice."
        } else {
            "请在对应卡片上点击选择或确认，聊天不会代替这一步操作。"
        });
    }
    let intent = topic_guide::conversational_intent(input);
    if intent == Some("example")
        || starts(normalized, &["示例", "举例", "给个例子", "给个示例", "来个示例", "show me an example"])
        || normalized.contains("举个例子")
        || normalized.contains("个例子")
        || normalized.contains("个示例")
    {
        return Some(example(index, en));
    }
    if starts(
        normalized,
        &[
            "不对",
            "不太对",
            "改成",
            "改为",
            "换成",
            "更正为",
            "想改一下",
            "我想改一下",
            "重新来",
            "能改吗",
            "可以改吗",
            "能帮我改一下吗",
            "not quite",
            "不是这样",
            "不准确",
            "错了",
            "说错了",
            "我说错了",
            "改一下",
            "换一个",
            "要修改",
            "想修改",
            "怎么修改",
            "怎么改",
            "如何修改",
            "修改一下",
            "that's wrong",
            "not right",
            "how do i change",
            "how do i edit",
        ],
    ) || normalized.contains("不对")
        || normalized.contains("怎么改")
        || normalized.contains("如何修改")
        || normalized.contains("如何改")
        || normalized.contains("怎么修改")
    {
        return Some(if en {
            "Nothing changed. Name the field followed by a colon and its replacement."
        } else if index == 3 {
            "还没改动点子。可以发「上一个点子改为…」。"
        } else {
            "还没改动材料。可以发「字段名改为新内容」，一次修改一项。"
        });
    }
    if intent.is_some()
        || topic_guide::is_question(input)
        || ["可以吗", "行吗", "能改吗"].iter().any(|q| normalized.ends_with(q))
        || starts(
            normalized,
            &[
                "怎么",
                "我们怎么",
                "我们怎样",
                "我们如何",
                "什么是",
                "什么叫",
                "给我",
                "请解释",
                "怎样",
                "如何",
                "请问",
                "请教",
                "帮我",
                "请帮",
                "我该",
                "我不知道",
                "我不会",
                "能不能帮",
                "求助",
                "这个怎么",
                "能帮",
                "what is ",
                "how do i ",
                "can you ",
                "could you ",
                "help me ",
            ],
        )
        || [
            "怎么写",
            "如何写",
            "怎么做",
            "怎么填",
            "是什么",
            "什么意思",
            "如何使用",
            "下一步怎么",
            "要怎么",
            "怎样修改",
        ]
        .iter()
        .any(|s| normalized.contains(s))
    {
        return Some(match (index, en) {
            (1, false) => "先请受访者回忆最近一次经历，把原话和观察分开记录。",
            (1, true) => "Ask about a recent experience. Keep quotes and observations separate.",
            (2, false) => "画像要有访谈依据。HMW 指“我们如何能够”，把需求写成有多种解法的问题。",
            (2, true) => {
                "Ground the persona in interviews. HMW means “How might we”. Leave room for different solutions."
            }
            (3, false) => "先想几种不同做法，再投票。可以用 SCAMPER 替换、组合或删减已有点子。",
            (3, true) => "Explore different ideas before voting. Try adapting one with SCAMPER.",
            (4, false) => "用草图或故事板演示一个关键动作，画出起点、操作和结果。",
            (4, true) => "Sketch one key action, including the starting point and result.",
            (_, false) => "让用户独立试用，只记录实际动作和原话，没观察到的反馈格可以留空。",
            (_, true) => "Let someone try the prototype independently. Record only what you observe.",
        });
    }
    None
}
