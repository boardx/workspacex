"use client";

import { useEffect, useId, useState } from "react";
import { Volume2, Square } from "lucide-react";
import { WORKSHOP_TILES } from "./aidt-workshop-overview";
import styles from "./aidt-workshop.module.css";

const fieldActivities = [
  "每人写三张便签，分别记录用户、场景和困难，再把相近的观察贴到一起。",
  "访谈前分好提问和记录角色。访谈后一起圈出一句原话，补上说这句话时的情境。",
  "把访谈中的痛点与期望放在一张纸上，尝试写出两到三个“我们如何能够……”的问题。",
  "把纸折成八格，每格画一个点子。展示草图，用贴纸投票，并记录选择理由。",
  "用纸或便签画出关键操作路径，让另一位组员按图走一遍。",
  "请测试者操作原型，把观察分别记入有效、不顺、疑问和新点子四栏。",
  "分工核对六章报告，每章指向本组已确认的产物，再一起审阅结论。",
] as const;

export function WorkshopFacilitator({ stage }: { stage: number }) {
  const step = WORKSHOP_TILES[stage - 1]!;
  const panelId = useId();
  const [collapsedStage, setCollapsedStage] = useState<number | null>(null);
  const expanded = collapsedStage !== stage;
  const task = step.task;
  const activity = fieldActivities[stage - 1];
  const [enabled, setEnabled] = useState(false);
  const [attempt, replay] = useState(0);
  const [status, setStatus] = useState("");
  const [playing, setPlaying] = useState(false);
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => { setSupported(Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance)); }, []);
  useEffect(() => {
    if (!enabled) return;
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setStatus("此浏览器无法播报，请阅读下方任务。");
      return;
    }
    const synth = window.speechSynthesis;
    const speech = new SpeechSynthesisUtterance(`第${stage}步，${step.title}。本步目标，${step.summary}现场任务，${activity}操作说明，${task}预期产出，${step.outcome}`);
    speech.lang = "zh-CN";
    setStatus("正在准备播报…");
    setPlaying(true);
    speech.onstart = () => setStatus("正在播报");
    speech.onend = () => { setPlaying(false); setStatus("播报结束"); };
    speech.onerror = event => {
      setPlaying(false);
      setStatus(["interrupted", "canceled"].includes(event.error) ? "本次播报已停止。" : "播报未完成，请阅读下方任务或重播。");
    };
    synth.speak(speech);
    return () => { speech.onstart = speech.onend = speech.onerror = null; synth.cancel(); };
  }, [enabled, attempt, stage, step, activity, task]);
  useEffect(() => { try { setEnabled(sessionStorage.getItem("aidt-spoken-intro") === "on"); } catch {} }, []);
  function toggle(on: boolean) {
    setEnabled(on);
    setPlaying(false);
    setStatus("");
    try { sessionStorage.setItem("aidt-spoken-intro", on ? "on" : "off"); } catch {}
  }
  return <section className={styles.facilitator} aria-label="现场引导师">
    <div className={styles.voice}><strong>现场引导师</strong><span role="status">{supported === false ? "此浏览器无法播报，请阅读下方任务。" : status}</span>
      <button type="button" disabled={supported !== true} onClick={() => enabled ? replay(n => n + 1) : toggle(true)}><Volume2 size={15}/>{enabled ? "重播本步引导" : "开启语音引导"}</button>
      {enabled && playing && <button type="button" onClick={() => {
        window.speechSynthesis.cancel(); setPlaying(false); setStatus("本次播报已停止。");
      }}>停止本次播报</button>}
      {enabled && <button type="button" onClick={() => toggle(false)}><Square size={13}/>关闭语音引导</button>}
      <button type="button" aria-controls={panelId} aria-expanded={expanded} onClick={() => setCollapsedStage(expanded ? stage : null)}>{expanded ? "收起任务说明" : "展开任务说明"}</button></div>
    <div id={panelId} hidden={!expanded}><p><strong>本步目标</strong>　{step.summary}</p><p><strong>现场任务</strong>　{activity}</p><details><summary>操作说明</summary><p>{task}</p></details><details><summary>预期产出</summary><p>{step.outcome}</p></details></div>
  </section>;
}
