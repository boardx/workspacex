"use client";

import { useEffect, useState } from "react";
import { Volume2, Square } from "lucide-react";
import { WORKSHOP_TILES } from "./aidt-workshop-overview";
import styles from "./aidt-workshop.module.css";

export function WorkshopFacilitator({ stage }: { stage: number }) {
  const step = WORKSHOP_TILES[stage - 1]!;
  const task = step.task;
  const [enabled, setEnabled] = useState(false);
  const [attempt, replay] = useState(0);
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!enabled) return;
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setStatus("此浏览器无法播报，请阅读下方任务。");
      return;
    }
    const synth = window.speechSynthesis;
    const speech = new SpeechSynthesisUtterance(`第${stage}步，${step.title}。${step.summary}${task}`);
    speech.lang = "zh-CN";
    speech.onstart = () => setStatus("正在播报");
    speech.onend = () => setStatus("播报结束");
    speech.onerror = () => setStatus("播报未完成，可点击重播。");
    synth.speak(speech);
    return () => { speech.onstart = speech.onend = speech.onerror = null; synth.cancel(); };
  }, [enabled, attempt, stage, step, task]);
  useEffect(() => { try { setEnabled(sessionStorage.getItem("aidt-spoken-intro") === "on"); } catch {} }, []);
  function toggle(on: boolean) {
    setEnabled(on);
    setStatus("");
    try { sessionStorage.setItem("aidt-spoken-intro", on ? "on" : "off"); } catch {}
  }
  return <section className={styles.facilitator} aria-label="现场引导师">
    <div className={styles.voice}><strong>现场引导师</strong><span role="status">{status}</span>
      <button type="button" onClick={() => enabled ? replay(n => n + 1) : toggle(true)}><Volume2 size={15}/>{enabled ? "重播本步引导" : "开启语音引导"}</button>
      {enabled && <button type="button" onClick={() => toggle(false)}><Square size={13}/>关闭播报</button>}</div>
    <p><strong>本步目标</strong>　{step.summary}</p><p><strong>现场任务</strong>　{task}</p><details><summary>预期产出</summary><p>{step.outcome}</p></details>
  </section>;
}
