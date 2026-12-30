"use client";

import {
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  Check,
  FileText,
  Mic,
  MicOff,
  PhoneOff,
  Pin,
  Video,
  VideoOff,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { people, rooms } from "./home-model";
import { Face } from "./shared";
import "./communication.css";

type Props = {
  mode: "chat" | "meet";
  zone: number;
  messages: string[];
  onMessage: (text: string) => void;
  onRoute: (url: string, label: string) => void;
  onComplete: (summary: string) => void;
};

const topics = [
  {
    title: "移动白板在哪里停了下来？",
    trio: [0, 1, 3],
    opening: "我又听了一遍 Alex 的访谈。他说推起来很重，但只在一个地方停了。",
    questions: ["直走时也要停吗？", "转角发生了什么？"],
    second: /转角|转弯|门口|原因|为什么|怎么|重/,
    answers: [
      "我核过 03:20 那一段。Alex 的原话是“直走的时候，倒没有停下来。”",
      "他到教室门口才停下来调整方向。单看这段访谈，还不能断定是板子太重。",
    ],
    source: "E04 · Alex 访谈 02:14、03:20",
    evidence: "直走不停，到教室门口才停下来调整方向。",
    lines: ["先把直走和转弯分开看。", "我会固定白板重量，每次只改一个尺寸。", "试推时，记一下我在哪儿停、要调整几次。"],
    prompt: "先验证哪一个尺寸？",
    options: [
      ["扩大转角净宽", "保持轮架不变"],
      ["缩短轮架进深", "保持通道不变"],
    ],
    next: "试推时记录停顿次数",
  },
  {
    title: "客服试点覆盖哪些渠道？",
    trio: [2, 3, 0],
    opening: "我对照了会议记录和路线图。它们对第一阶段范围的描述不一样。",
    questions: ["会上怎么说？", "草稿写了什么？"],
    second: /草稿|路线图|全部|全渠道|所有|不同|差异/,
    answers: [
      "会议记录里说，先用售后工单试两周，观察重复分派率。",
      "草稿写的是覆盖所有客服渠道。范围大了，跨渠道的分派规则也得先对齐。",
    ],
    source: "范围核对 · 会议记录与路线图",
    evidence: "会议记录限定售后工单，路线图草稿覆盖所有客服渠道。",
    lines: [
      "会上定的是先试两周。",
      "全渠道能看到更多问题，但各渠道的分派规则不同。",
      "不管选哪种，先约定重复分派率怎么算。",
    ],
    prompt: "第一阶段覆盖哪里？",
    options: [
      ["仅售后工单", "统一口径，先试两周"],
      ["全部客服渠道", "分渠道建立基线"],
    ],
    next: "两周后复盘重复分派率",
  },
  {
    title: "会后怎样接着上次的工作？",
    trio: [4, 0, 1],
    opening: "我把六条访谈线索放在一起看。有些人能找到文档，还是不知道该从哪儿继续。",
    questions: ["大家在找什么？", "下一步怎么验证？"],
    second: /怎么|验证|测试|建议|下一步|方案/,
    answers: [
      "六条线索里，三条提到要重新查找上次的决定。这还不足以代表所有团队。",
      "下一次让成员回到中断的任务，观察他们多久能说对下一步。",
    ],
    source: "未来办公 · 访谈线索",
    evidence: "六条线索中三条提到重新查找上次的决定。",
    lines: [
      "找回文件之后，大家还要找上次的决定。",
      "可以试一版在原位置保留标记。",
      "再做一版交接摘要，比较哪一版更容易接手。",
    ],
    prompt: "先做哪种恢复方式？",
    options: [
      ["原位续接", "标出上次停留位置"],
      ["会后摘要", "突出决定和下一步"],
    ],
    next: "观察说对下一步需要多久",
  },
] as const;
type Topic = (typeof topics)[number];
type RoomProps = Props & { topic: Topic };

function Chat({ topic, messages, onMessage, onComplete }: RoomProps) {
  const [text, setText] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const reply = (question: string) => (topic.second.test(question) ? 1 : 0);
  useEffect(() => {
    const list = log.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);
  function submit(value: string) {
    if (!value.trim()) return;
    onMessage(value.trim());
    if (value === text) setText("");
    input.current?.focus();
  }
  function bubble(id: number, body: string) {
    return (
      <div className="wc-bubble">
        <Face id={id} />
        <div>
          <small>
            {people[id]![0]} · {people[id]![1]}
          </small>
          <div>{body}</div>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="wc-thread" role="log" aria-label="模拟聊天记录" ref={log}>
        {bubble(topic.trio[0], topic.opening)}
        {messages.map((item, i) => {
          const index = reply(item);
          return (
            <div key={i}>
              <div className="wc-own">{item}</div>
              {bubble(topic.trio[index], topic.answers[index])}
            </div>
          );
        })}
      </div>
      <div className="wc-prompts">
        {topic.questions.map((question, i) => (
          <button key={question} type="button" data-testid={`comms-question-${i}`} onClick={() => submit(question)}>
            {question}
          </button>
        ))}
      </div>
      <form
        className="wc-input"
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
      >
        <input
          ref={input}
          data-testid="comms-input"
          placeholder="问问团队…"
          value={text}
          aria-label="输入模拟消息"
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
        />
        <button data-testid="comms-send" type="submit" disabled={!text.trim()} aria-label="发送模拟消息">
          <ArrowUp size={18} />
        </button>
      </form>
      {messages.length > 0 && (
        <div className="wc-evidence">
          <div>
            <strong>
              <Pin size={13} />
              {topic.source}
            </strong>
            {topic.evidence}
          </div>
          <button
            className="wx-btn"
            type="button"
            data-testid="comms-adopt"
            onClick={() => onComplete(topic.source + " · " + topic.evidence)}
          >
            采纳为证据
          </button>
        </div>
      )}
    </>
  );
}

function Meeting({ topic, onComplete }: RoomProps) {
  const [camera, setCamera] = useState(false);
  const [mic, setMic] = useState(false);
  const [started, setStarted] = useState(false);
  const [transcript, showTranscript] = useState(false);
  const [selected, select] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!started) return;
    const origin = Date.now();
    const handle = window.setInterval(() => setElapsed(Math.floor((Date.now() - origin) / 1000)), 1000);
    return () => window.clearInterval(handle);
  }, [started]);
  const reading = Math.floor(elapsed / 5) % 3;
  const option = selected === null ? undefined : topic.options[selected];
  const timer = [Math.floor(elapsed / 60), elapsed % 60].map((n) => String(n).padStart(2, "0")).join(":");
  return (
    <>
      <div className="wc-stage">
        <div className="wc-strip">
          <span>
            <i className={started ? "wc-live" : ""} />
            {started ? timer : "会前预览"}
          </span>
          3 位同事 · 模拟画面
        </div>
        <div className="wc-grid">
          {topic.trio.map((person, i) => (
            <div key={person} className={started && i === reading ? "wc-speaker" : ""}>
              <Face id={person} />
              <span>
                {people[person][0]}
                {started && i === reading && <AudioLines size={14} />}
              </span>
            </div>
          ))}
        </div>
        <div className="wc-devices">
          <button
            type="button"
            data-testid="comms-mic"
            aria-label="模拟麦克风"
            aria-pressed={mic}
            onClick={() => setMic(!mic)}
          >
            {mic ? <Mic size={16} /> : <MicOff size={16} />} {mic ? "已开麦" : "已静音"}
          </button>
          <button
            type="button"
            data-testid="comms-camera"
            aria-label="模拟摄像头"
            aria-pressed={camera}
            onClick={() => setCamera(!camera)}
          >
            {camera ? <Video size={16} /> : <VideoOff size={16} />} {camera ? "镜头开" : "镜头关"}
          </button>
          {started && (
            <button
              type="button"
              data-testid="comms-transcript"
              aria-expanded={transcript}
              onClick={() => showTranscript(!transcript)}
            >
              <FileText size={16} />
              转录节选
            </button>
          )}
        </div>
      </div>
      {!started ? (
        <button type="button" className="wx-btn" data-testid="comms-join" onClick={() => setStarted(true)}>
          <Video size={16} />
          进入会议
        </button>
      ) : (
        <>
          {transcript && (
            <div className="wc-record">
              {topic.lines.map((line, i) => (
                <div key={line}>
                  <b>{people[topic.trio[i]!]![0]}</b>
                  <span>{line}</span>
                </div>
              ))}
            </div>
          )}
          <strong>{topic.prompt}</strong>
          <div className="wc-options">
            {topic.options.map(([label, detail], i) => (
              <button
                key={label}
                type="button"
                aria-pressed={selected === i}
                data-testid={`comms-option-${i}`}
                onClick={() => select(i)}
              >
                <strong>
                  {label}
                  {selected === i && <Check size={15} />}
                </strong>
                <small>{detail}</small>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="wx-btn"
            data-testid="comms-finish"
            disabled={!option}
            onClick={() => {
              if (option) onComplete(option[0] + " · " + topic.next);
            }}
          >
            <PhoneOff size={16} />
            结束并带回共识
          </button>
        </>
      )}
    </>
  );
}

export function Communication(props: Props) {
  const zone = rooms[props.zone] ? props.zone : 0;
  const topic = topics[zone]!;
  const meeting = props.mode === "meet";
  return (
    <div className="wx-comms" data-testid={meeting ? "comms-meet" : "comms-chat"}>
      <div className="wc-context">
        <strong>{topic.title}</strong>
        <small>
          {rooms[zone]!.name} · {meeting ? "模拟会议，不访问设备" : "模拟对话，消息仅本地可见"}
        </small>
      </div>
      {meeting ? <Meeting key={zone} {...props} topic={topic} /> : <Chat key={zone} {...props} topic={topic} />}
      <div className="wc-routes">
        {meeting ? (
          <>
            <button
              type="button"
              data-testid="comms-meetings"
              onClick={() => props.onRoute("/workspace/meetings", "会议中心")}
            >
              打开会议中心
              <ArrowUpRight size={14} />
            </button>
            <button type="button" data-testid="comms-rec" onClick={() => props.onRoute("/rec", "录音转写")}>
              录音转写
              <ArrowUpRight size={14} />
            </button>
          </>
        ) : (
          <button
            type="button"
            data-testid="comms-messages"
            onClick={() => props.onRoute("/workspace/messages", "团队消息")}
          >
            打开团队消息
            <ArrowUpRight size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
