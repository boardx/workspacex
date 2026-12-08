"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useAidtVoiceInterrupt } from "./use-aidt-voice-interrupt";
import { Volume2 } from "lucide-react";
import { WORKSHOP_TILES } from "./aidt-workshop-overview";
import { AidtMethodLesson } from "./aidt-method-lesson";
import mac from "./aidt-mac-workspace.module.css";
import styles from "./aidt-workshop.module.css";

const fieldActivities = [
  { activity: "每人拿 3 张便利贴，分别写下「目标用户」「具体场景」「遇到的问题」，贴到白板左侧归类讨论后，对着电脑说给引导师听！", introduction: "大家好，欢迎来到第一步，理解与提出问题。请每人拿起桌上的便利贴，先写下你们想研究的目标用户、具体场景和遇到的问题，贴到大白板上讨论一下。准备好了就直接告诉我目标用户是谁吧！" },
  { activity: "把访谈提纲抄在白板或打印出来带去采访；访谈回来后，把最打动你的一句原话写在红色便利贴上贴白板，再念给引导师听。", introduction: "现在进入第二步，共情用户。我们先一起把访谈提纲定下来。请大家在白板上讨论一下，你们打算采访哪位对象，最想了解他哪方面的真实经历？直接说给我听就好。" },
  { activity: "把所有访谈发现便利贴在白板上聚类分组，给典型用户起个名字，再用便签拼出「我们如何能够……」的 HMW 句式。", introduction: "欢迎来到第三步，综合与定义。请大家站到白板前，把刚才的访谈便利贴归类一下，看看哪些行为和痛点反复出现。先给这位典型用户起个名字，并告诉我他的核心需求吧！" },
  { activity: "每人把桌上的纸折成 8 格（Crazy 8s），跟随 8 分钟倒计时每分钟画 1 格！画完贴满大白板，用圆点贴投票选出改造起点。", introduction: "现在是最好玩的第四步，创意发散！请每人拿一张纸折成八格，点击开始八分钟倒计时，每分钟画一个点子，先追求数量不评判好坏。画完后把便利贴贴到白板上，我们逐个分享！" },
  { activity: "用桌面卡纸、便利贴或白板快速画出界面草图或九宫格故事板，拍张照片上传，或直接口述画面让引导师帮你生成展示板。", introduction: "进入第五步，制作原型！请大家利用桌上的纸笔、便利贴或白板，把刚才投票选出的点子画成别人一眼能看懂的草图。先告诉我这个原型准备给谁看、希望对方理解什么？" },
  { activity: "在白板上画一个大「田」字（＋有效 / −不顺 / ？疑问 / ✦新点子），测试时边听边把反馈写便利贴贴进四格，最后口述给引导师汇总！", introduction: "欢迎来到第六步，测试与迭代。请先在白板上画一个大田字格作为四格反馈表，并告诉我你们这一轮最想验证的唯一测试目标是什么。确认后我们可以先导出测试问题清单！" },
  { activity: "请小组一起回顾白板上的全部成果便利贴，补充团队分工、实施进展或成效证据，由引导师整合成六章项目报告并导出 PDF。", introduction: "请一起回顾本组的工作成果，核对报告引用的资料。" },
] as const;

export function WorkshopFacilitator({ stage, photoSlot }: { stage: number; photoSlot?: (node: HTMLSpanElement | null) => void }) {
  const step = WORKSHOP_TILES[stage - 1]!;
  const panelId = useId();
  const [collapsedStage, setCollapsedStage] = useState<number | null>(null);
  const expanded = collapsedStage !== stage;
  const task = step.task;
  const { activity, introduction } = fieldActivities[stage - 1]!;
  const [enabled, setEnabled] = useState(false);
  const rateRef = useRef(0.92);
  const [status, setStatus] = useState("");
  const [rate, setRate] = useState(0.92);
  const [playing, setPlaying] = useState(false);
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => { setSupported(Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance)); }, []);
  const play = useCallback(() => {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setStatus("此浏览器无法播报，请阅读下方任务。");
      return;
    }
    const synth = window.speechSynthesis;
    const speech = new SpeechSynthesisUtterance(introduction);
    synth.cancel();
    speech.rate = rateRef.current;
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
    return () => { speech.onstart = speech.onend = speech.onerror = null; };
  }, [introduction]);
  const detach = useRef<(() => void) | undefined>(undefined);
  const replay = useCallback(() => {
    detach.current?.();
    detach.current = play();
  }, [play]);
  useEffect(() => {
    setPlaying(false);
    setStatus("");
    if (enabled) replay();
    return () => {
      if (detach.current) {
        detach.current();
        detach.current = undefined;
        window.speechSynthesis?.cancel();
      }
    };
  }, [enabled, replay]);
  useEffect(() => { try { setEnabled(sessionStorage.getItem("aidt-spoken-intro") !== "off"); } catch { setEnabled(true); } }, []);
  const [voiceInterrupt, setVoiceInterrupt] = useState(false);
  const stopSpeech = useCallback(() => {
    detach.current?.();
    detach.current = undefined;
    window.speechSynthesis.cancel();
    setPlaying(false);
    setStatus("本次播报已停止。");
  }, []);
  const microphoneUnavailable = useCallback(() => {
    setVoiceInterrupt(false);
    setStatus("无法使用麦克风，可点「静音打断」停止播报。");
  }, []);
  useAidtVoiceInterrupt(voiceInterrupt && playing, stopSpeech, microphoneUnavailable);
  function toggle(on: boolean) {
    setEnabled(on);
    setPlaying(false);
    setStatus("");
    try { sessionStorage.setItem("aidt-spoken-intro", on ? "on" : "off"); } catch {}
  }
  return <section className={styles.facilitator} aria-label="现场引导师">
    <div className={`${mac["facilitator-bar"]} ${expanded ? "" : mac["is-compact"]}`}><div className={mac["facilitator-top"]}><div className={mac["facilitator-status"]}><div aria-hidden className={mac["voice-meter"]}>{[0,1,2,3,4].map(i => <span key={i}/>)}</div><div><strong>现场引导师 · 浏览器语音</strong><div hidden={!expanded} role="status">{supported === false ? "此浏览器无法播报，请阅读下方任务。" : status || "可播放本步引导"}</div></div></div><div className={mac["facilitator-controls"]}>
      <button type="button" disabled={!supported} onClick={replay}><Volume2 size={15}/>重播本步引导</button>
      <button type="button" disabled={!supported} aria-pressed={enabled} onClick={() => toggle(!enabled)}>自动开场：{enabled ? "开" : "关"}</button>
      {expanded && <button type="button" disabled={!supported} onClick={() => {
        rateRef.current = rate === 0.92 ? 1 : rate === 1 ? 1.15 : 0.92;
        setRate(rateRef.current);
      }}>语速：{rate === 0.92 ? "从容" : rate === 1 ? "标准" : "轻快"}</button>}
      <button type="button" disabled={!supported} aria-pressed={voiceInterrupt}
        onClick={() => setVoiceInterrupt(value => !value)}>开口打断：{voiceInterrupt ? "开" : "关"}</button>
      <button type="button" disabled={!playing} onClick={stopSpeech}>静音打断</button>
      <button type="button" aria-controls={panelId} aria-expanded={expanded} onClick={() => setCollapsedStage(expanded ? stage : null)}>{expanded ? "收起任务说明" : "展开任务说明"}</button></div></div></div>
    <div id={panelId} hidden={!expanded} className={mac["table-action-card"]}><p><strong>桌面白板动作</strong>　{activity}</p><span ref={photoSlot} /> <AidtMethodLesson key={stage} stage={stage} /><details><summary>操作说明</summary><p>{step.summary}</p><p>{task}</p></details><details><summary>预期产出</summary><p>{step.outcome}</p></details></div>
  </section>;
}
