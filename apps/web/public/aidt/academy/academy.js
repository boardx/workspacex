// Adapted from boardx/aidt, web/academy.ts
import { getSpeechLocale, isEn, t } from "./i18n.js";
import {
  DOUBLE_DIAMOND_SVG,
  FRAMEWORK_MAP_SVG,
  HISTORY_MILESTONES,
  METHOD_TOOLS,
  MICRO_VIDEOS,
  MINDSET_ITEMS
} from "./academyData.js";
const PROGRESS_KEY = "aidt_learn_progress_v1";
let currentTab = "all";
let toolStepFilter = "all";
let toolScenarioFilter = "all";
let toolSearchQuery = "";
let activeDiamondPhase = 0;
const DOUBLE_DIAMOND_PHASES = [
  {
    id: "discover",
    num: "01",
    label: { zh: "01 Discover \u53D1\u73B0 \xB7 \u53D1\u6563", en: "01 Discover \xB7 Diverge" },
    mode: { zh: "\u95EE\u9898\u7A7A\u95F4 \xB7 \u53D1\u6563\u63A2\u7D22 (Diverge)", en: "Problem Space \xB7 Diverge" },
    accent: "#b83a3a",
    goal: {
      zh: "\u6253\u7834\u9884\u8BBE\u504F\u89C1\uFF0C\u901A\u8FC7\u5B9E\u5730\u89C2\u5BDF\u4E0E\u540C\u7406\u5FC3\u8BBF\u8C08\u6536\u96C6\u4E00\u624B\u771F\u5B9E\u6545\u4E8B\u4E0E\u60C5\u7EEA\u75DB\u70B9\u3002",
      en: "Suspend assumptions and gather raw stories, behaviors, and emotional pain points through field research."
    },
    aidtStep: { zh: "Step 01 \u754C\u5B9A\u8BAE\u9898 \xB7 Step 02 \u540C\u7406\u8C03\u7814", en: "Step 01 Frame \xB7 Step 02 Empathize" },
    practiceStepIdx: 1,
    deliverable: {
      zh: "\u8BBF\u8C08\u5F55\u97F3\u8F6C\u5199\u3001\u73B0\u573A\u7167\u7247\u3001Say / Think / Do / Feel \u540C\u7406\u5FC3\u5730\u56FE",
      en: "Interview transcripts, field photos, Say / Think / Do / Feel Empathy Map"
    },
    tip: {
      zh: "\u591A\u95EE\u201C\u6700\u8FD1\u4E00\u6B21\u53D1\u751F\u65F6\u662F\u4EC0\u4E48\u60C5\u666F\uFF1F\u201D\uFF0C\u5C11\u95EE\u201C\u4F60\u559C\u4E0D\u559C\u6B22\u8FD9\u4E2A\u529F\u80FD\uFF1F\u201D\u3002",
      en: "Ask \u201CTell me about the last time\u2026\u201D instead of \u201CWould you like this feature?\u201D"
    }
  },
  {
    id: "define",
    num: "02",
    label: { zh: "02 Define \u754C\u5B9A \xB7 \u6536\u655B", en: "02 Define \xB7 Converge" },
    mode: { zh: "\u95EE\u9898\u7A7A\u95F4 \xB7 \u6536\u655B\u805A\u7126 (Converge)", en: "Problem Space \xB7 Converge" },
    accent: "#c2410c",
    goal: {
      zh: "\u4ECE\u6D77\u91CF\u8C03\u7814\u788E\u7247\u4E2D\u63D0\u70BC\u51FA\u6700\u6838\u5FC3\u7684\u4EBA\u7269\u753B\u50CF\u3001\u610F\u5916\u6D1E\u5BDF\u4E0E\u201C\u6211\u4EEC\u5982\u4F55\u80FD\u591F (HMW)\u201D\u95EE\u9898\u5B9A\u4E49\u3002",
      en: "Distill messy research notes into a grounded Persona, surprising insight, and sharp \u201CHow Might We\u201D challenge."
    },
    aidtStep: { zh: "Step 03 \u6D1E\u5BDF\u5B9A\u4E49", en: "Step 03 Define" },
    practiceStepIdx: 2,
    deliverable: {
      zh: "A1 \u6A2A\u7248\u6DF1\u5EA6\u4EBA\u7269\u753B\u50CF\u5361\u3001POV \u6D1E\u5BDF\u53E5\u30011\u20132 \u6761\u7CBE\u51C6 HMW \u95EE\u9898",
      en: "A1 User Persona, POV insight statement, 1\u20132 Goldilocks HMW questions"
    },
    tip: {
      zh: "\u8FD9\u662F\u53CC\u94BB\u7684\u201C\u4E2D\u70B9\u9600\u95E8\u201D\u2014\u2014\u5982\u679C\u95EE\u9898\u5B9A\u504F\u4E86\uFF0C\u540E\u9762\u505A\u5F97\u518D\u7CBE\u7F8E\u4E5F\u662F\u5357\u8F95\u5317\u8F99\u3002",
      en: "This is the Double Diamond pivot\u2014nailing the right problem matters more than rushing to build."
    }
  },
  {
    id: "develop",
    num: "03",
    label: { zh: "03 Develop \u6784\u601D \xB7 \u53D1\u6563", en: "03 Develop \xB7 Diverge" },
    mode: { zh: "\u65B9\u6848\u7A7A\u95F4 \xB7 \u53D1\u6563\u5171\u521B (Diverge)", en: "Solution Space \xB7 Diverge" },
    accent: "#0a7a61",
    goal: {
      zh: "\u56F4\u7ED5\u9501\u5B9A\u7684 HMW \u6682\u7F13\u8BC4\u5224\uFF0C\u7528\u75AF\u72C2\u516B\u5206\u949F\u3001SCAMPER \u4E0E\u4F4E\u4FDD\u771F\u8349\u56FE\u63A2\u7D22\u5C3D\u53EF\u80FD\u591A\u7684\u5DEE\u5F02\u5316\u65B9\u6848\u3002",
      en: "Defer judgment around your HMW and generate diverse concepts via Crazy 8s, SCAMPER, and rough sketches."
    },
    aidtStep: { zh: "Step 04 \u53D1\u6563\u6784\u601D \xB7 Step 05 \u5FEB\u901F\u539F\u578B", en: "Step 04 Ideate \xB7 Step 05 Prototype" },
    practiceStepIdx: 3,
    deliverable: {
      zh: "\u75AF\u72C2\u516B\u5206\u949F\u901F\u5199\u5899\u3001\u5706\u70B9\u6295\u7968 Top \u65B9\u6848\u30016 \u683C\u6545\u4E8B\u677F\u4E0E\u4F4E\u4FDD\u771F\u539F\u578B",
      en: "Crazy 8s sketch wall, dot-voted concept, 6-frame storyboard & low-fi prototype"
    },
    tip: {
      zh: "\u5148\u8FFD\u6C42\u201C\u6570\u91CF\u4E0E\u8DE8\u754C\u7EC4\u5408\u201D\uFF0C\u7528\u201C\u662F\u7684\uFF0C\u800C\u4E14\u2026\u2026\u201D\u63A5\u4F4F\u961F\u53CB\u7684\u75AF\u72C2\u70B9\u5B50\u3002",
      en: "Aim for volume and unexpected combinations\u2014build on teammates\u2019 wild ideas with \u201CYes, and\u2026\u201D"
    }
  },
  {
    id: "deliver",
    num: "04",
    label: { zh: "04 Deliver \u4EA4\u4ED8 \xB7 \u6536\u655B", en: "04 Deliver \xB7 Converge" },
    mode: { zh: "\u65B9\u6848\u7A7A\u95F4 \xB7 \u6536\u655B\u9A8C\u8BC1 (Converge)", en: "Solution Space \xB7 Converge" },
    accent: "#1d4ed8",
    goal: {
      zh: "\u628A\u7C97\u7CD9\u4F46\u53EF\u4F53\u9A8C\u7684\u539F\u578B\u4EA4\u5230\u771F\u5B9E\u7528\u6237\u624B\u4E2D\u6D4B\u8BD5\uFF0C\u6355\u83B7\u56DB\u8C61\u9650\u53CD\u9988\u5E76\u6C89\u6DC0\u4E3A\u4E0B\u4E00\u8F6E\u8FED\u4EE3\u6E05\u5355\u4E0E\u5B8C\u6574\u62A5\u544A\u3002",
      en: "Put rough, testable prototypes in front of real users, capture 4-quadrant feedback, and crystallize next-sprint iterations."
    },
    aidtStep: { zh: "Step 06 \u7528\u6237\u6D4B\u8BD5 \xB7 Step 07 \u62A5\u544A\u6C89\u6DC0", en: "Step 06 Test \xB7 Step 07 Report" },
    practiceStepIdx: 5,
    deliverable: {
      zh: "\u56DB\u8C61\u9650\u53CD\u9988\u7F51\u683C (+ / \u2212 / ? / \u2726)\u3001Top 3 \u5FC5\u6539\u9879\u3001\u56FE\u6587\u5DE5\u4F5C\u574A\u590D\u76D8\u62A5\u544A",
      en: "4-Quadrant Feedback Grid (+ / \u2212 / ? / \u2726), Top 3 blockers, illustrated workshop report"
    },
    tip: {
      zh: "\u6D4B\u8BD5\u65F6\u8BF7\u7BA1\u4F4F\u60F3\u89E3\u91CA\u7684\u5634\u2014\u2014\u7528\u6237\u5728\u54EA\u91CC\u72B9\u8C6B\u3001\u76B1\u7709\uFF0C\u90A3\u91CC\u5C31\u662F\u6700\u503C\u94B1\u7684\u8FED\u4EE3\u7EBF\u7D22\u3002",
      en: "Resist explaining your prototype\u2014every pause or frown from a user is pure iteration gold."
    }
  }
];
const SCENARIO_CHIPS = [
  {
    id: "kickoff",
    label: { zh: "\u{1F914} \u9898\u76EE\u592A\u6A21\u7CCA\uFF0C\u4E0D\u77E5\u4ECE\u4F55\u4E0B\u624B", en: "\u{1F914} Brief feels vague" },
    toolIds: ["tool-framing-canvas", "tool-5-whys"]
  },
  {
    id: "research",
    label: { zh: "\u{1F3A4} \u8BBF\u8C08\u6316\u4E0D\u51FA\u6DF1\u5C42\u75DB\u70B9", en: "\u{1F3A4} Surface-level interviews" },
    toolIds: ["tool-interview-guide", "tool-empathy-map"]
  },
  {
    id: "focus",
    label: { zh: "\u{1F3AF} \u8C03\u7814\u592A\u6742\uFF0C\u805A\u7126\u4E0D\u4E86\u95EE\u9898", en: "\u{1F3AF} Messy notes, hard to focus" },
    toolIds: ["tool-persona", "tool-hmw"]
  },
  {
    id: "ideate",
    label: { zh: "\u{1F4A1} \u70B9\u5B50\u592A\u5E38\u89C4 / \u56E2\u961F\u96BE\u51B3\u65AD", en: "\u{1F4A1} Bland ideas / team split" },
    toolIds: ["tool-crazy8s", "tool-scamper-dot"]
  },
  {
    id: "validate",
    label: { zh: "\u{1F9EA} \u60F3\u5FEB\u901F\u505A\u539F\u578B\u5E76\u6D4B\u771F\u5B9E\u53CD\u9988", en: "\u{1F9EA} Need fast mockup & test" },
    toolIds: ["tool-storyboard-proto", "tool-feedback-grid"]
  }
];
const PLAYBACK_SPEEDS = [
  { rate: 1, label: "1.0x" },
  { rate: 1.15, label: "1.15x" },
  { rate: 1.25, label: "1.25x" },
  { rate: 0.85, label: "0.85x" }
];
function bi(v) {
  return isEn() ? v.en : v.zh;
}
function esc(s) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
function copyTextToClipboard(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}
function fallbackCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
function buildFacilitationPrompt(tool) {
  if (isEn()) {
    const stepsText2 = tool.steps.map((s, i) => `${i + 1}. ${s.en}`).join("\n");
    return [
      `[AIDT Facilitation Guide \xB7 ${tool.name.en}]`,
      `\u23F1 Duration: ${tool.duration.en} | \u{1F465} Group: ${tool.groupSize?.en || "3\u20136 people"} | \u{1F3AF} Level: ${tool.difficulty?.en || "Beginner"}`,
      `Goal: ${tool.goal.en}`,
      `When to use: ${tool.whenToUse.en}`,
      `Steps:
${stepsText2}`,
      `\u26A0\uFE0F Pitfall to avoid: ${tool.pitfall.en}`
    ].join("\n");
  }
  const stepsText = tool.steps.map((s, i) => `${i + 1}. ${s.zh}`).join("\n");
  return [
    `\u3010AIDT \u5F15\u5BFC\u8BDD\u672F \xB7 ${tool.name.zh}\u3011`,
    `\u23F1 \u5EFA\u8BAE\u65F6\u957F\uFF1A${tool.duration.zh} \uFF5C \u{1F465} \u9002\u7528\u4EBA\u6570\uFF1A${tool.groupSize?.zh || "3\u20136 \u4EBA\u5C0F\u7EC4"} \uFF5C \u{1F3AF} \u96BE\u5EA6\uFF1A${tool.difficulty?.zh || "\u5165\u95E8"}`,
    `\u76EE\u6807\uFF1A${tool.goal.zh}`,
    `\u9002\u7528\u65F6\u673A\uFF1A${tool.whenToUse.zh}`,
    `\u64CD\u4F5C\u6B65\u9AA4\uFF1A
${stepsText}`,
    `\u26A0\uFE0F \u5F15\u5BFC\u907F\u5751\u63D0\u9192\uFF1A${tool.pitfall.zh}`
  ].join("\n");
}
function loadLearnProgress() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return /* @__PURE__ */ new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : []);
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function markLearned(id) {
  const set = loadLearnProgress();
  set.add(id);
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(Array.from(set)));
  } catch {
  }
  return set;
}
function getTotalCurriculumCount() {
  return HISTORY_MILESTONES.length + MINDSET_ITEMS.length + METHOD_TOOLS.length + MICRO_VIDEOS.length;
}
let activeAudio = null;
let activeTimer = null;
let activeProgressTimer = null;
function stopVideoNarration() {
  if (activeAudio) {
    try {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.ontimeupdate = null;
      activeAudio.pause();
      activeAudio.src = "";
    } catch {
    }
    activeAudio = null;
  }
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
  }
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (activeProgressTimer !== null) {
    clearInterval(activeProgressTimer);
    activeProgressTimer = null;
  }
}
function speakWithWebSpeech(text, rate, onEnd, isCancelled) {
  if (isCancelled()) return false;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = getSpeechLocale();
      utt.rate = rate;
      utt.onend = () => {
        if (!isCancelled()) onEnd();
      };
      utt.onerror = () => {
        if (!isCancelled()) onEnd();
      };
      window.speechSynthesis.speak(utt);
      return true;
    } catch {
    }
  }
  return false;
}
function openMicroVideoPlayer(videoId, onComplete, onGoPractice) {
  const video = MICRO_VIDEOS.find((v) => v.id === videoId);
  if (!video) return;
  stopVideoNarration();
  document.getElementById("dt-video-modal")?.remove();
  const curVidIdx = MICRO_VIDEOS.findIndex((v) => v.id === video.id);
  const nextVideo = curVidIdx >= 0 && curVidIdx < MICRO_VIDEOS.length - 1 ? MICRO_VIDEOS[curVidIdx + 1] : null;
  let sceneIdx = 0;
  let playing = true;
  let finished = false;
  let voiceOn = true;
  let bilingualSubs = false;
  let speedIdx = 0;
  let playbackSpeed = PLAYBACK_SPEEDS[0].rate;
  let cancelled = false;
  let sceneStartedAt = Date.now();
  const overlay = document.createElement("div");
  overlay.id = "dt-video-modal";
  overlay.className = "modal-backdrop dt-video-backdrop";
  overlay.innerHTML = `
    <div class="dt-video-dialog" role="dialog" aria-modal="true" aria-label="${esc(bi(video.title))}">
      <div class="dt-video-header">
        <div>
          <div class="dt-video-meta-row">
            <span class="dt-video-cat">${esc(bi(video.category))} \xB7 ${esc(bi(video.durationLabel))}</span>
            <span class="dt-voice-badge">
              \u{1F399}\uFE0F ${esc(bi(video.voiceLabel))}
              <span class="dt-eq-bars is-playing" id="dt-vid-eq" aria-hidden="true">
                <span></span><span></span><span></span><span></span>
              </span>
            </span>
          </div>
          <h3>${esc(bi(video.title))}</h3>
        </div>
        <div class="dt-video-head-actions">
          <button type="button" id="dt-vid-speed" class="dt-vid-pill-btn" title="${t("\u5207\u6362\u500D\u901F", "Playback Speed")}">${PLAYBACK_SPEEDS[0].label}</button>
          <button type="button" id="dt-vid-bilingual" class="dt-vid-pill-btn">${t("\u53CC\u8BED\u5B57\u5E55\uFF1A\u5173", "Bilingual Subs: OFF")}</button>
          <button type="button" id="dt-vid-voice" class="dt-vid-pill-btn">${t("\u{1F50A} \u65C1\u767D\uFF1A\u5F00", "\u{1F50A} Voice: ON")}</button>
          <button type="button" id="dt-vid-close" class="ghost" style="color:#fff;font-size:18px;padding:4px 10px" aria-label="${t("\u5173\u95ED", "Close")}">\u2715</button>
        </div>
      </div>

      <div class="dt-video-stage" id="dt-vid-stage"></div>

      <div class="dt-video-caption">
        <strong id="dt-vid-headline"></strong>
        <div id="dt-vid-subtitle" class="dt-vid-subtitle-wrap"></div>
      </div>

      <div class="dt-video-progress-track">
        <div class="dt-video-progress-fill" id="dt-vid-progress"></div>
      </div>

      <div class="dt-video-controls">
        <div class="dt-video-dots" id="dt-vid-dots">
          ${video.scenes.map(
    (_s, idx) => `<button type="button" class="dt-scene-dot" data-scene="${idx}">${t(`\u955C\u5934 ${idx + 1}`, `Scene ${idx + 1}`)}</button>`
  ).join("")}
        </div>
        <div class="dt-video-btns">
          <button type="button" id="dt-vid-prev">\u25C0 ${t("\u4E0A\u4E00\u955C", "Prev")}</button>
          <button type="button" id="dt-vid-play" class="accent">\u23F8 ${t("\u6682\u505C", "Pause")}</button>
          <button type="button" id="dt-vid-next">${t("\u4E0B\u4E00\u955C", "Next")} \u25B6</button>
        </div>
      </div>
      <div class="dt-video-shortcuts">
        ${t("\u5FEB\u6377\u952E\uFF1ASpace \u64AD\u653E/\u6682\u505C \xB7 \u2190 / \u2192 \u5207\u6362\u955C\u5934 \xB7 M \u5F00\u5173\u65C1\u767D \xB7 Esc \u5173\u95ED", "Shortcuts: Space Play/Pause \xB7 \u2190 / \u2192 Switch Scene \xB7 M Mute \xB7 Esc Close")}
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const stageEl = overlay.querySelector("#dt-vid-stage");
  const headlineEl = overlay.querySelector("#dt-vid-headline");
  const subtitleEl = overlay.querySelector("#dt-vid-subtitle");
  const progressEl = overlay.querySelector("#dt-vid-progress");
  const playBtn = overlay.querySelector("#dt-vid-play");
  const voiceBtn = overlay.querySelector("#dt-vid-voice");
  const speedBtn = overlay.querySelector("#dt-vid-speed");
  const bilingualBtn = overlay.querySelector("#dt-vid-bilingual");
  const eqEl = overlay.querySelector("#dt-vid-eq");
  const syncEqState = () => {
    eqEl.classList.toggle("is-playing", playing && voiceOn && !finished);
  };
  const renderSubtitle = () => {
    const sc = video.scenes[sceneIdx];
    if (!sc) return;
    if (bilingualSubs) {
      const primary = isEn() ? sc.subtitle.en : sc.subtitle.zh;
      const secondary = isEn() ? sc.subtitle.zh : sc.subtitle.en;
      subtitleEl.innerHTML = `<p class="dt-sub-primary">${esc(primary)}</p><p class="dt-sub-secondary">${esc(secondary)}</p>`;
    } else {
      subtitleEl.innerHTML = `<p class="dt-sub-primary">${esc(bi(sc.subtitle))}</p>`;
    }
  };
  const close = () => {
    cancelled = true;
    window.removeEventListener("keydown", onKeyDown);
    stopVideoNarration();
    overlay.remove();
  };
  const showCompletionOverlay = () => {
    finished = true;
    playing = false;
    progressEl.style.width = "100%";
    playBtn.textContent = t("\u21BA \u91CD\u64AD\u5FAE\u8BFE", "\u21BA Replay");
    syncEqState();
    markLearned(video.id);
    onComplete?.();
    stageEl.querySelector(".dt-vid-done-overlay")?.remove();
    const doneOverlay = document.createElement("div");
    doneOverlay.className = "dt-vid-done-overlay";
    doneOverlay.innerHTML = `
      <div class="dt-vid-done-card">
        <div class="dt-vid-done-emoji">\u{1F389}</div>
        <h4>${t("\u5FAE\u8BFE\u5B66\u4E60\u5B8C\u6210\uFF01", "Micro-Video Complete!")}</h4>
        <p>${esc(bi(video.title))}</p>
        <div class="dt-vid-done-actions">
          ${nextVideo ? `<button type="button" class="accent" id="dt-done-next">\u25B6 ${t("\u64AD\u653E\u4E0B\u4E00\u652F\u5FAE\u8BFE", "Next Micro-Video")}</button>` : ""}
          <button type="button" class="dt-vid-done-btn" id="dt-done-replay">\u21BA ${t("\u91CD\u64AD", "Replay")}</button>
          <button type="button" class="dt-vid-done-btn" id="dt-done-practice">\u{1F3AF} ${t("\u53BB\u5B9E\u8DF5", "Go Practice")}</button>
        </div>
        ${nextVideo ? `<div class="dt-vid-done-next-hint">${t("\u4E0B\u4E00\u652F\uFF1A", "Up Next: ")}${esc(bi(nextVideo.title))}</div>` : ""}
      </div>
    `;
    stageEl.appendChild(doneOverlay);
    doneOverlay.querySelector("#dt-done-next")?.addEventListener("click", () => {
      if (!nextVideo) return;
      close();
      openMicroVideoPlayer(nextVideo.id, onComplete, onGoPractice);
    });
    doneOverlay.querySelector("#dt-done-replay")?.addEventListener("click", () => {
      finished = false;
      playing = true;
      playBtn.textContent = t("\u23F8 \u6682\u505C", "\u23F8 Pause");
      renderScene(0, true);
    });
    doneOverlay.querySelector("#dt-done-practice")?.addEventListener("click", () => {
      close();
      onGoPractice?.();
    });
  };
  const renderScene = (idx, autoSpeak) => {
    stopVideoNarration();
    finished = false;
    sceneIdx = Math.max(0, Math.min(video.scenes.length - 1, idx));
    const sc = video.scenes[sceneIdx];
    stageEl.style.background = sc.bg;
    stageEl.innerHTML = `<div class="dt-stage-svg-wrap dt-scene-enter">${sc.visualSvg}</div>`;
    headlineEl.textContent = bi(sc.headline);
    renderSubtitle();
    overlay.querySelectorAll(".dt-scene-dot").forEach((btn, i) => {
      btn.classList.toggle("active", i === sceneIdx);
      btn.classList.toggle("done", i < sceneIdx);
    });
    if (sceneIdx === video.scenes.length - 1) {
      markLearned(video.id);
      onComplete?.();
    }
    syncEqState();
    if (!playing) {
      const basePct = sceneIdx / video.scenes.length * 100;
      progressEl.style.width = `${basePct}%`;
      return;
    }
    sceneStartedAt = Date.now();
    const durationMs = Math.max(5e3, Math.round(sc.durationSec * 1e3 / playbackSpeed));
    let advanced = false;
    const safeAdvance = () => {
      if (advanced || cancelled || !playing) return;
      advanced = true;
      if (sceneIdx < video.scenes.length - 1) {
        renderScene(sceneIdx + 1, true);
      } else {
        showCompletionOverlay();
      }
    };
    const startTimerFallback = (withSpeechFallback) => {
      if (cancelled || !playing) return;
      sceneStartedAt = Date.now();
      if (activeProgressTimer !== null) clearInterval(activeProgressTimer);
      activeProgressTimer = window.setInterval(() => {
        if (cancelled || !playing) return;
        const elapsed = Date.now() - sceneStartedAt;
        const frac = Math.min(1, elapsed / durationMs);
        const totalPct = (sceneIdx + frac) / video.scenes.length * 100;
        progressEl.style.width = `${totalPct}%`;
      }, 100);
      if (withSpeechFallback && voiceOn) {
        activeTimer = window.setTimeout(safeAdvance, durationMs + 4500);
        const spoke = speakWithWebSpeech(
          bi(sc.narration),
          playbackSpeed,
          () => {
            if (activeTimer !== null) clearTimeout(activeTimer);
            activeTimer = window.setTimeout(safeAdvance, 600);
          },
          () => cancelled || !playing
        );
        if (!spoke) {
          if (activeTimer !== null) clearTimeout(activeTimer);
          activeTimer = window.setTimeout(safeAdvance, durationMs);
        }
      } else {
        activeTimer = window.setTimeout(safeAdvance, durationMs);
      }
    };
    if (autoSpeak && voiceOn) {
      const langSuffix = isEn() ? "en" : "zh";
      const audioUrl = `./academy-audio/${video.id}-${sceneIdx}-${langSuffix}.m4a`;
      const audio = new Audio(audioUrl);
      audio.playbackRate = playbackSpeed;
      activeAudio = audio;
      let fellBack = false;
      const triggerFallback = () => {
        if (fellBack || cancelled || !playing || activeAudio !== audio) return;
        fellBack = true;
        try {
          audio.pause();
          audio.src = "";
        } catch {
        }
        activeAudio = null;
        startTimerFallback(true);
      };
      audio.ontimeupdate = () => {
        if (cancelled || !playing || activeAudio !== audio) return;
        if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
          const frac = Math.min(1, audio.currentTime / audio.duration);
          const totalPct = (sceneIdx + frac) / video.scenes.length * 100;
          progressEl.style.width = `${totalPct}%`;
        }
      };
      audio.onended = () => {
        if (cancelled || !playing || activeAudio !== audio) return;
        const totalPct = (sceneIdx + 1) / video.scenes.length * 100;
        progressEl.style.width = `${totalPct}%`;
        activeTimer = window.setTimeout(safeAdvance, 450);
      };
      audio.onerror = () => {
        triggerFallback();
      };
      audio.play().catch(() => {
        triggerFallback();
      });
    } else {
      startTimerFallback(false);
    }
  };
  const togglePlayPause = () => {
    if (finished) {
      finished = false;
      playing = true;
      playBtn.textContent = t("\u23F8 \u6682\u505C", "\u23F8 Pause");
      renderScene(0, true);
      return;
    }
    playing = !playing;
    playBtn.textContent = playing ? t("\u23F8 \u6682\u505C", "\u23F8 Pause") : t("\u25B6 \u7EE7\u7EED\u64AD\u653E", "\u25B6 Play");
    syncEqState();
    if (!playing) {
      if (activeAudio && !activeAudio.ended) {
        try {
          activeAudio.pause();
        } catch {
        }
      } else {
        stopVideoNarration();
      }
    } else {
      if (activeAudio && activeAudio.paused && !activeAudio.ended && voiceOn) {
        activeAudio.playbackRate = playbackSpeed;
        activeAudio.play().catch(() => renderScene(sceneIdx, true));
      } else {
        renderScene(sceneIdx, true);
      }
    }
  };
  const toggleVoice = () => {
    voiceOn = !voiceOn;
    voiceBtn.textContent = voiceOn ? t("\u{1F50A} \u65C1\u767D\uFF1A\u5F00", "\u{1F50A} Voice: ON") : t("\u{1F507} \u65C1\u767D\uFF1A\u5173", "\u{1F507} Voice: OFF");
    syncEqState();
    if (!finished) {
      if (!voiceOn) stopVideoNarration();
      renderScene(sceneIdx, voiceOn);
    }
  };
  const goPrev = () => {
    finished = false;
    playing = true;
    playBtn.textContent = t("\u23F8 \u6682\u505C", "\u23F8 Pause");
    renderScene(Math.max(0, sceneIdx - 1), true);
  };
  const goNext = () => {
    finished = false;
    playing = true;
    playBtn.textContent = t("\u23F8 \u6682\u505C", "\u23F8 Pause");
    renderScene(Math.min(video.scenes.length - 1, sceneIdx + 1), true);
  };
  const onKeyDown = (e) => {
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goPrev();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      goNext();
    } else if (e.key === "m" || e.key === "M") {
      e.preventDefault();
      toggleVoice();
    }
  };
  window.addEventListener("keydown", onKeyDown);
  overlay.querySelector("#dt-vid-close")?.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  voiceBtn.addEventListener("click", toggleVoice);
  playBtn.addEventListener("click", togglePlayPause);
  overlay.querySelector("#dt-vid-prev")?.addEventListener("click", goPrev);
  overlay.querySelector("#dt-vid-next")?.addEventListener("click", goNext);
  speedBtn.addEventListener("click", () => {
    speedIdx = (speedIdx + 1) % PLAYBACK_SPEEDS.length;
    playbackSpeed = PLAYBACK_SPEEDS[speedIdx].rate;
    speedBtn.textContent = PLAYBACK_SPEEDS[speedIdx].label;
    if (activeAudio) {
      activeAudio.playbackRate = playbackSpeed;
    }
  });
  bilingualBtn.addEventListener("click", () => {
    bilingualSubs = !bilingualSubs;
    bilingualBtn.textContent = bilingualSubs ? t("\u53CC\u8BED\u5B57\u5E55\uFF1A\u5F00", "Bilingual Subs: ON") : t("\u53CC\u8BED\u5B57\u5E55\uFF1A\u5173", "Bilingual Subs: OFF");
    bilingualBtn.classList.toggle("is-active", bilingualSubs);
    renderSubtitle();
  });
  overlay.querySelectorAll(".dt-scene-dot").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.scene || 0);
      finished = false;
      playing = true;
      playBtn.textContent = t("\u23F8 \u6682\u505C", "\u23F8 Pause");
      renderScene(idx, true);
    });
  });
  renderScene(0, true);
}
function openStepMethodModal(stepIndex, onOpenAcademy) {
  document.getElementById("dt-step-method-modal")?.remove();
  const tools = METHOD_TOOLS.filter((m) => m.stepIndex === stepIndex);
  const mindset = MINDSET_ITEMS[stepIndex % MINDSET_ITEMS.length];
  const matchedVideo = MICRO_VIDEOS.find((v) => v.stepIndex === stepIndex) || (tools.find((tItem) => tItem.videoId) ? MICRO_VIDEOS.find((v) => v.id === tools.find((tItem) => tItem.videoId).videoId) : MICRO_VIDEOS[1]);
  const overlay = document.createElement("div");
  overlay.id = "dt-step-method-modal";
  overlay.className = "modal-backdrop";
  overlay.innerHTML = `
    <div class="dt-method-modal" role="dialog" aria-modal="true">
      <div class="dt-method-modal-head">
        <div>
          <span class="hero-tag">${t(`\u7B2C 0${stepIndex + 1} \u6B65 \xB7 \u65B9\u6CD5\u5FAE\u8BFE\u4E0E\u7406\u8BBA\u6307\u5357`, `Step 0${stepIndex + 1} \xB7 Method & Theory Guide`)}</span>
          <h2 style="margin:6px 0 0">${t("\u8FB9\u505A\u8FB9\u5B66\uFF1A\u672C\u6B65\u4E3A\u4EC0\u4E48\u8FD9\u6837\u505A\uFF1F", "Learn as You Practice: Why & How")}</h2>
        </div>
        <button type="button" id="dt-mm-close" class="ghost" style="font-size:18px">\u2715</button>
      </div>

      <div class="dt-method-modal-body">
        <div class="dt-mm-mindset">
          <div class="dt-mm-icon" style="color:${mindset.color}">${mindset.iconSvg}</div>
          <div style="flex:1;min-width:0">
            <strong>${t("\u672C\u6B65\u63A8\u8350 Mindset\uFF1A", "Recommended Mindset: ")}${esc(bi(mindset.title))}</strong>
            ${mindset.metaphor ? `<div class="dt-metaphor-pill" style="margin-top:6px">\u2728 ${esc(bi(mindset.metaphor))}</div>` : ""}
            <p style="margin:6px 0 8px;font-size:13px;color:var(--muted)">${esc(bi(mindset.desc))}</p>
            ${mindset.badDialogue && mindset.goodDialogue ? `<div class="dt-dialogue-box" style="margin-bottom:8px">
                    <div class="dt-dialogue-bad"><span class="dt-dialogue-tag">\u2715 ${t("\u5E38\u89C1\u8BEF\u533A\u5BF9\u8BDD", "Avoid Saying")}</span><p>${esc(bi(mindset.badDialogue))}</p></div>
                    <div class="dt-dialogue-good"><span class="dt-dialogue-tag">\u2713 ${t("\u9AD8\u624B\u8FD9\u6837\u8BF4", "Try Saying")}</span><p>${esc(bi(mindset.goodDialogue))}</p></div>
                  </div>` : ""}
            <div class="dt-do-dont-inline">
              <span class="dt-do">\u2713 ${esc(bi(mindset.doTip))}</span>
              <span class="dt-dont">\u2715 ${esc(bi(mindset.dontTip))}</span>
            </div>
          </div>
        </div>

        ${tools.map(
    (tool) => `
          <article class="dt-tool-card" style="margin-top:12px">
            <div class="dt-tool-head">
              <div>
                <span class="dt-step-chip">${esc(bi(tool.stepBadge))}</span>
                <h4>${esc(bi(tool.name))}</h4>
              </div>
              <div class="dt-tool-badges">
                <span class="badge-muted">\u23F1 ${esc(bi(tool.duration))}</span>
                ${tool.difficulty ? `<span class="dt-meta-badge">${esc(bi(tool.difficulty))}</span>` : ""}
                ${tool.groupSize ? `<span class="dt-meta-badge">\u{1F465} ${esc(bi(tool.groupSize))}</span>` : ""}
              </div>
            </div>
            <p class="dt-tool-goal"><strong>${t("\u76EE\u6807\uFF1A", "Goal: ")}</strong>${esc(bi(tool.goal))}</p>
            <ol class="dt-tool-steps">
              ${tool.steps.map((s) => `<li>${esc(bi(s))}</li>`).join("")}
            </ol>
            <div class="dt-tool-pitfall">\u26A0\uFE0F <strong>${t("\u65B0\u624B\u907F\u5751\uFF1A", "Common Pitfall: ")}</strong>${esc(bi(tool.pitfall))}</div>
          </article>`
  ).join("")}
      </div>

      <div class="dt-method-modal-foot">
        ${matchedVideo ? `<button type="button" class="accent dt-mm-vid-btn" id="dt-mm-play-vid">
                <span>\u25B6 ${t("\u64AD\u653E 60 \u79D2\u52A8\u753B\u5FAE\u8BFE\uFF1A", "Play 60s Micro-Video: ")}${esc(bi(matchedVideo.title))}</span>
                <span class="dt-mm-voice-chip">\u{1F399}\uFE0F ${esc(bi(matchedVideo.voiceLabel))}</span>
              </button>` : ""}
        <button type="button" id="dt-mm-open-hub">${t("\u{1F4DA} \u6253\u5F00\u5B8C\u6574\u8BBE\u8BA1\u601D\u7EF4\u5B66\u4E60\u4E2D\u5FC3 \u2192", "\u{1F4DA} Open Full Learning Hub \u2192")}</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector("#dt-mm-close")?.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector("#dt-mm-play-vid")?.addEventListener("click", () => {
    close();
    if (matchedVideo) openMicroVideoPlayer(matchedVideo.id);
  });
  overlay.querySelector("#dt-mm-open-hub")?.addEventListener("click", () => {
    close();
    onOpenAcademy();
  });
}
function renderAcademyPage(container, opts) {
  const learned = loadLearnProgress();
  const totalItems = getTotalCurriculumCount();
  const learnedCount = learned.size;
  const pct = Math.min(100, Math.round(learnedCount / Math.max(1, totalItems) * 100));
  const en = isEn();
  const tabs = [
    { id: "all", label: t("\u2728 \u5168\u90E8\u8BFE\u7A0B", "\u2728 All Modules") },
    { id: "videos", label: t(`\u{1F3AC} \u52A8\u753B\u77ED\u89C6\u9891 (${MICRO_VIDEOS.length})`, `\u{1F3AC} Micro-Videos (${MICRO_VIDEOS.length})`) },
    { id: "history", label: t("\u{1F4DC} \u53D1\u5C55\u5386\u53F2", "\u{1F4DC} History") },
    { id: "mindset", label: t("\u{1F9E0} \u6838\u5FC3 Mindset", "\u{1F9E0} Mindsets") },
    { id: "framework", label: t("\u{1F48E} \u6846\u67B6\u4E0E\u6D41\u7A0B", "\u{1F48E} Frameworks") },
    { id: "tools", label: t(`\u{1F6E0}\uFE0F \u5DE5\u5177\u65B9\u6CD5\u5E93 (${METHOD_TOOLS.length})`, `\u{1F6E0}\uFE0F Methods (${METHOD_TOOLS.length})`) }
  ];
  const show = (tab) => currentTab === "all" || currentTab === tab;
  const getFilteredTools = () => {
    const scenarioToolIds = toolScenarioFilter === "all" ? null : new Set(SCENARIO_CHIPS.find((c) => c.id === toolScenarioFilter)?.toolIds || []);
    const q = toolSearchQuery.trim().toLowerCase();
    return METHOD_TOOLS.filter((tool) => {
      if (toolStepFilter !== "all" && tool.stepIndex !== toolStepFilter) return false;
      if (scenarioToolIds && !scenarioToolIds.has(tool.id)) return false;
      if (q) {
        const haystack = [
          tool.name.zh,
          tool.name.en,
          tool.goal.zh,
          tool.goal.en,
          tool.whenToUse.zh,
          tool.whenToUse.en,
          tool.scenarioTag?.zh || "",
          tool.scenarioTag?.en || "",
          tool.stepBadge.zh,
          tool.stepBadge.en,
          ...tool.steps.map((s) => `${s.zh} ${s.en}`)
        ].join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  };
  const renderToolCardsHtml = (tools, learnedSet) => {
    if (tools.length === 0) {
      return `<div class="dt-tools-empty">
        <p>${t("\u6CA1\u6709\u627E\u5230\u5339\u914D\u7684\u5DE5\u5177\u65B9\u6CD5\uFF0C\u8BD5\u8BD5\u5207\u6362\u573A\u666F\u6216\u6E05\u7A7A\u5173\u952E\u8BCD\u3002", "No matching methods found. Try another moment chip or clear the search.")}</p>
        <button type="button" id="dt-tools-reset">${t("\u91CD\u7F6E\u7B5B\u9009", "Reset Filters")}</button>
      </div>`;
    }
    return tools.map((tool) => {
      const done = learnedSet.has(tool.id);
      return `
          <article class="dt-tool-card ${done ? "is-done" : ""}" data-learn-id="${tool.id}">
            <div class="dt-tool-head">
              <div>
                <div class="dt-tool-chip-row">
                  <span class="dt-step-chip">${esc(bi(tool.stepBadge))}</span>
                  ${tool.scenarioTag ? `<span class="dt-scenario-tag">${esc(bi(tool.scenarioTag))}</span>` : ""}
                </div>
                <h4>${esc(bi(tool.name))}</h4>
              </div>
              <div class="dt-tool-badges">
                <span class="badge-muted">\u23F1 ${esc(bi(tool.duration))}</span>
                ${tool.difficulty ? `<span class="dt-meta-badge">${esc(bi(tool.difficulty))}</span>` : ""}
                ${tool.groupSize ? `<span class="dt-meta-badge">\u{1F465} ${esc(bi(tool.groupSize))}</span>` : ""}
              </div>
            </div>
            <p class="dt-tool-goal"><strong>${t("\u76EE\u6807\uFF1A", "Goal: ")}</strong>${esc(bi(tool.goal))}</p>
            <p class="dt-tool-when"><strong>${t("\u4F55\u65F6\u4F7F\u7528\uFF1A", "When: ")}</strong>${esc(bi(tool.whenToUse))}</p>
            <ol class="dt-tool-steps">
              ${tool.steps.map((s) => `<li>${esc(bi(s))}</li>`).join("")}
            </ol>
            <div class="dt-tool-pitfall">\u26A0\uFE0F <strong>${t("\u907F\u5751\u6307\u5357\uFF1A", "Pitfall: ")}</strong>${esc(bi(tool.pitfall))}</div>
            <div class="dt-tool-actions">
              <button type="button" class="primary" data-practice-step="${tool.stepIndex}">${t(`\u{1F3AF} \u53BB\u7B2C 0${tool.stepIndex + 1} \u6B65\u5B9E\u8DF5 \u2192`, `\u{1F3AF} Practice in Step 0${tool.stepIndex + 1} \u2192`)}</button>
              <button type="button" class="dt-copy-guide-btn" data-copy-tool="${tool.id}">\u{1F4CB} ${t("\u590D\u5236\u5F15\u5BFC\u8BDD\u672F", "Copy Guide")}</button>
              ${tool.videoId ? `<button type="button" data-play-video="${tool.videoId}">\u25B6 ${t("\u770B\u52A8\u753B\u5FAE\u8BFE", "Watch Micro-Video")}</button>` : ""}
            </div>
          </article>`;
    }).join("");
  };
  const renderDiamondDetailHtml = (phaseIdx) => {
    const p = DOUBLE_DIAMOND_PHASES[phaseIdx] || DOUBLE_DIAMOND_PHASES[0];
    return `
      <div class="dt-diamond-detail" style="--phase-accent:${p.accent}">
        <div class="dt-dd-detail-head">
          <div>
            <span class="dt-dd-mode-pill" style="background:${p.accent}18;color:${p.accent}">${esc(bi(p.mode))}</span>
            <h5>${esc(bi(p.label))}</h5>
          </div>
          <button type="button" class="primary" data-practice-step="${p.practiceStepIdx}">${t("\u53BB\u5BF9\u5E94\u6B65\u9AA4\u5B9E\u8DF5 \u2192", "Practice This Phase \u2192")}</button>
        </div>
        <div class="dt-dd-detail-grid">
          <div class="dt-dd-cell">
            <span class="dt-dd-k">${t("\u{1F3AF} \u6838\u5FC3\u76EE\u6807", "\u{1F3AF} Core Goal")}</span>
            <p>${esc(bi(p.goal))}</p>
          </div>
          <div class="dt-dd-cell">
            <span class="dt-dd-k">${t("\u{1F9ED} AIDT \u6B65\u9AA4\u6620\u5C04", "\u{1F9ED} AIDT Step Mapping")}</span>
            <p><strong>${esc(bi(p.aidtStep))}</strong></p>
          </div>
          <div class="dt-dd-cell">
            <span class="dt-dd-k">${t("\u{1F4E6} \u5173\u952E\u4EA7\u51FA\u7269", "\u{1F4E6} Key Deliverable")}</span>
            <p>${esc(bi(p.deliverable))}</p>
          </div>
          <div class="dt-dd-cell dt-dd-cell-tip">
            <span class="dt-dd-k">${t("\u{1F4A1} \u65B0\u624B\u907F\u5751\u8D34\u58EB", "\u{1F4A1} Beginner Tip")}</span>
            <p>${esc(bi(p.tip))}</p>
          </div>
        </div>
      </div>`;
  };
  const histVidDone = learned.has("vid-history");
  const mindsetDoneCount = MINDSET_ITEMS.filter((m) => learned.has(m.id)).length;
  container.className = "academy-wrap";
  container.innerHTML = `
    <div class="hero academy-hero">
      <div style="flex:1;min-width:280px">
        <span class="hero-tag">${t("\u8BBE\u8BA1\u601D\u7EF4\u5B66\u9662 \xB7 \u65B0\u624B\u81EA\u5B66\u4E0E\u5B9E\u8DF5\u4F34\u4FA3", "Design Thinking Academy \xB7 Beginner Self-Study Companion")}</span>
        <h1>${t("\u8BBE\u8BA1\u601D\u7EF4\u5B66\u4E60\u4E2D\u5FC3", "Design Thinking Learning Hub")}</h1>
        <p>${t("\u4E13\u4E3A\u8BBE\u8BA1\u601D\u7EF4\u521D\u5B66\u8005\u6253\u9020\uFF1A\u7528\u7B56\u5C55\u7EA7\u5386\u53F2\u65F6\u95F4\u8F74\u3001\u4E92\u52A8\u53CC\u94BB/\u6D41\u7A0B\u77E2\u91CF\u56FE\u89E3\u30016 \u5927 Mindset \u771F\u5B9E\u5BF9\u8BDD\u5BF9\u6BD4\u300110 \u5927\u5DE5\u5177\u65B9\u6CD5\u4E0E 5 \u652F\u7535\u5F71\u7EA7\u53CC\u8BED\u914D\u97F3\u52A8\u753B\u5FAE\u8BFE\uFF0C\u8FB9\u5B66\u8FB9\u5728\u5DE5\u4F5C\u574A\u4E2D\u76F4\u63A5\u5B9E\u8DF5\u3002", "Built for Design Thinking beginners: explore a museum-grade 55-year timeline, interactive Double Diamond explorer, 6 Mindset dialogue contrasts, 10 hands-on methods, and 5 studio-voiced micro-videos.")}</p>
        <div class="overview-progress-wrap">
          <div class="team-progress-bar"><div class="team-progress-fill" id="dt-hero-progress-fill" style="width:${pct}%"></div></div>
          <span class="team-progress-pct tabular-nums" id="dt-hero-progress-text">${learnedCount}/${totalItems} (${pct}%)</span>
        </div>
      </div>
      <div class="hero-actions">
        <button type="button" class="accent" id="btn-acad-quick-vid">\u25B6 ${t("60 \u79D2\u5165\u95E8\u52A8\u753B\u5FAE\u8BFE", "60s Intro Micro-Video")}</button>
        <button type="button" class="primary" id="btn-acad-practice">${t("\u8FDB\u5165\u5C0F\u7EC4\u5B9E\u8DF5 \u2192", "Go Practice \u2192")}</button>
      </div>
    </div>

    <div class="dt-beginner-path" aria-label="${t("\u65B0\u624B 3 \u5206\u949F\u63A8\u8350\u5B66\u4E60\u8DEF\u5F84", "3-Minute Beginner Path")}">
      <div class="dt-bp-title">
        <strong>\u{1F5FA}\uFE0F ${t("\u65B0\u624B 3 \u5206\u949F\u63A8\u8350\u5B66\u4E60\u8DEF\u5F84", "3-Minute Beginner Path")}</strong>
        <span>${t("\u7B2C\u4E00\u6B21\u53C2\u52A0\u5DE5\u4F5C\u574A\uFF1F\u6309\u8FD9 4 \u6B65\u5FEB\u901F\u70ED\u8EAB", "First workshop? Follow these 4 quick stops")}</span>
      </div>
      <div class="dt-bp-steps">
        <button type="button" class="dt-bp-step ${histVidDone ? "is-done" : ""}" data-bp-action="video">
          <span class="dt-bp-num">\u2460</span>
          <span class="dt-bp-text">
            <strong>${t("60\u79D2\u5386\u53F2\u5FAE\u8BFE", "60s History Video")}</strong>
            <small>${histVidDone ? t("\u2713 \u5DF2\u770B\u5B8C", "\u2713 Watched") : t("\u64AD\u97F3\u7EA7\u53CC\u8BED\u65C1\u767D", "Studio voiceover")}</small>
          </span>
        </button>
        <span class="dt-bp-arrow" aria-hidden="true">\u2192</span>
        <button type="button" class="dt-bp-step" data-bp-action="framework">
          <span class="dt-bp-num">\u2461</span>
          <span class="dt-bp-text">
            <strong>${t("\u53CC\u94BB\u6846\u67B6", "Double Diamond")}</strong>
            <small>${t("\u70B9\u51FB\u62C6\u89E3 4 \u9636\u6BB5", "Interactive 4 phases")}</small>
          </span>
        </button>
        <span class="dt-bp-arrow" aria-hidden="true">\u2192</span>
        <button type="button" class="dt-bp-step ${mindsetDoneCount === MINDSET_ITEMS.length ? "is-done" : ""}" data-bp-action="mindset">
          <span class="dt-bp-num">\u2462</span>
          <span class="dt-bp-text">
            <strong>${t("\u516D\u5927 Mindset", "6 Core Mindsets")}</strong>
            <small>${t(`\u5DF2\u8DF5\u884C ${mindsetDoneCount}/${MINDSET_ITEMS.length}`, `${mindsetDoneCount}/${MINDSET_ITEMS.length} practiced`)}</small>
          </span>
        </button>
        <span class="dt-bp-arrow" aria-hidden="true">\u2192</span>
        <button type="button" class="dt-bp-step dt-bp-step-cta" data-bp-action="practice">
          <span class="dt-bp-num">\u2463</span>
          <span class="dt-bp-text">
            <strong>${t("\u53BB\u5C0F\u7EC4\u5B9E\u6218", "Start Workshop")}</strong>
            <small>${t("\u6253\u5F00\u5DE5\u4F5C\u574A\u5927\u5385", "Enter team lobby")}</small>
          </span>
        </button>
      </div>
    </div>

    <nav class="academy-tabs" aria-label="${t("\u5B66\u4E60\u4E2D\u5FC3\u5206\u7C7B", "Learning Hub Categories")}">
      ${tabs.map(
    (tb) => `<button type="button" class="academy-tab ${currentTab === tb.id ? "active" : ""}" data-acad-tab="${tb.id}">${tb.label}</button>`
  ).join("")}
    </nav>

    ${show("videos") ? `<section class="academy-section" id="dt-sec-videos">
            <div class="academy-sec-head">
              <div>
                <h2>${t("\u{1F3AC} \u4E92\u52A8\u52A8\u753B\u77ED\u89C6\u9891\u5FAE\u8BFE\uFF08\u79BB\u7EBF\u53EF\u64AD \xB7 \u6F14\u64AD\u5BA4\u914D\u97F3\u65C1\u767D\uFF09", "\u{1F3AC} Animated Micro-Videos (Offline \xB7 Studio Voiceover)")}</h2>
                <p>${t("\u6BCF\u652F 40\u201360 \u79D2\uFF0C\u5185\u7F6E\u53CC\u8BED\u6F14\u64AD\u5BA4\u914D\u97F3\u3001\u500D\u901F\u8C03\u8282\u4E0E\u53CC\u8BED\u5B57\u5E55\u5207\u6362\uFF0C\u70B9\u51FB\u5373\u53EF\u5168\u5C4F\u64AD\u653E\u3002", "40\u201360s animated explainers with studio narration, speed control, and bilingual subtitles. Click any card to play.")}</p>
              </div>
            </div>
            <div class="dt-video-grid">
              ${MICRO_VIDEOS.map((v) => {
    const done = learned.has(v.id);
    return `
                  <article class="dt-video-card ${done ? "is-done" : ""}" data-play-video="${v.id}">
                    <div class="dt-video-thumb" style="background:${v.coverBg}">
                      ${v.coverSvg}
                      <span class="dt-play-badge">\u25B6</span>
                      <span class="dt-dur-badge">${esc(bi(v.durationLabel))}</span>
                    </div>
                    <div class="dt-video-info">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                        <span class="dt-step-chip">${esc(bi(v.category))}</span>
                        ${done ? `<span class="badge-ok">${t("\u2713 \u5DF2\u5B66", "\u2713 Done")}</span>` : ""}
                      </div>
                      <h4>${esc(bi(v.title))}</h4>
                      <div class="dt-video-voice-line">\u{1F399}\uFE0F ${esc(bi(v.voiceLabel))}</div>
                    </div>
                  </article>`;
  }).join("")}
            </div>
          </section>` : ""}

    ${show("history") ? `<section class="academy-section" id="dt-sec-history">
            <div class="academy-sec-head">
              <div>
                <h2>${t("\u{1F4DC} \u8BBE\u8BA1\u601D\u7EF4 55 \u5E74\u7B56\u5C55\u65F6\u95F4\u8F74\uFF081969 \u2014 2025+\uFF09", "\u{1F4DC} 55 Years of Design Thinking \u2014 Exhibition Timeline (1969 \u2014 2025+)")}</h2>
                <p>${t("\u50CF\u901B\u4E00\u573A\u8BBE\u8BA1\u535A\u7269\u9986\u7279\u5C55\uFF1A\u6CBF\u7740\u7F16\u5E74\u4E3B\u8F74\uFF0C\u8BFB\u61C2\u539F\u5178\u91D1\u53E5\u4E0E\u5B83\u4E3A\u4EC0\u4E48\u81F3\u4ECA\u4ECD\u5728\u5851\u9020\u6211\u4EEC\u7684\u5DE5\u4F5C\u574A\u3002\u70B9\u51FB\u5C55\u724C\u6807\u8BB0\u5DF2\u8BFB\u3002", "Walk through a curated design museum exhibition: classic pull-quotes and why each era still matters in your workshop today. Click any plaque to mark read.")}</p>
              </div>
            </div>
            <div class="dt-museum-timeline">
              ${HISTORY_MILESTONES.map((m) => {
    const done = learned.has(m.id);
    return `
                  <article class="dt-museum-item ${done ? "is-done" : ""}" data-learn-id="${m.id}" style="--era-accent:${m.accent}">
                    <div class="dt-museum-rail">
                      <div class="dt-museum-node" style="background:${m.accent};box-shadow:0 0 0 5px ${m.accent}24, 0 4px 14px ${m.accent}55">
                        <span class="tabular-nums">${esc(m.year)}</span>
                      </div>
                    </div>
                    <div class="dt-museum-card">
                      <div class="dt-museum-head">
                        <div>
                          <h4>${esc(bi(m.title))}</h4>
                          <span class="dt-museum-figure">${esc(bi(m.figure))}</span>
                        </div>
                        <span class="dt-read-pill ${done ? "is-done" : ""}">${done ? t("\u2713 \u5DF2\u8BFB", "\u2713 Read") : t("\u70B9\u51FB\u6807\u8BB0\u5DF2\u8BFB", "Mark Read")}</span>
                      </div>
                      <p class="dt-museum-summary">${esc(bi(m.summary))}</p>
                      ${m.quote ? `<blockquote class="dt-quote-box">${esc(bi(m.quote))}</blockquote>` : ""}
                      <div class="dt-museum-foot">
                        <div class="dt-tl-impact">\u2726 ${esc(bi(m.impact))}</div>
                        ${m.whyNow ? `<div class="dt-why-now"><strong>\u{1F4A1} ${t("\u4E3A\u4EC0\u4E48\u4ECA\u5929\u4ECD\u91CD\u8981\uFF1A", "Why it still matters: ")}</strong>${esc(bi(m.whyNow))}</div>` : ""}
                      </div>
                    </div>
                  </article>`;
  }).join("")}
            </div>
          </section>` : ""}

    ${show("mindset") ? `<section class="academy-section" id="dt-sec-mindset">
            <div class="academy-sec-head">
              <div>
                <h2>${t("\u{1F9E0} \u8BBE\u8BA1\u601D\u7EF4\u516D\u5927\u6838\u5FC3 Mindset\uFF08\u601D\u7EF4\u65B9\u5F0F\u4E0E\u771F\u5B9E\u5BF9\u8BDD\u5BF9\u7167\uFF09", "\u{1F9E0} Six Essential Design Thinking Mindsets & Dialogue Contrasts")}</h2>
                <p>${t("\u5DE5\u5177\u53EA\u662F\u62DB\u5F0F\uFF0CMindset \u624D\u662F\u5185\u529F\u3002\u5BF9\u6BD4\u5DE5\u4F5C\u574A\u91CC\u7684\u201C\u8E29\u5751\u8BDD\u672F\u201D\u4E0E\u201C\u9AD8\u624B\u8BDD\u672F\u201D\uFF0C\u4ECA\u5929\u5C31\u6311\u4E00\u6761\u5728\u5C0F\u7EC4\u91CC\u8DF5\u884C\u3002", "Tools are techniques; Mindsets are the craft. Compare real workshop dialogue contrasts and practice one today.")}</p>
              </div>
            </div>
            <div class="dt-mindset-grid">
              ${MINDSET_ITEMS.map((m) => {
    const done = learned.has(m.id);
    return `
                  <article class="dt-mindset-card ${done ? "is-done" : ""}" data-mindset-id="${m.id}">
                    <div class="dt-ms-top">
                      <div class="dt-ms-icon" style="color:${m.color}">${m.iconSvg}</div>
                      <span class="dt-ms-num tabular-nums">${m.num}</span>
                    </div>
                    <h4>${esc(bi(m.title))}</h4>
                    <div class="dt-ms-tag">${esc(bi(m.tagline))}</div>
                    ${m.metaphor ? `<div class="dt-metaphor-pill">\u2728 ${esc(bi(m.metaphor))}</div>` : ""}
                    <p>${esc(bi(m.desc))}</p>
                    ${m.badDialogue && m.goodDialogue ? `<div class="dt-dialogue-box">
                            <div class="dt-dialogue-bad">
                              <span class="dt-dialogue-tag">\u2715 ${t("\u5DE5\u4F5C\u574A\u5E38\u89C1\u8BEF\u533A", "What Blocks the Room")}</span>
                              <p>${esc(bi(m.badDialogue))}</p>
                            </div>
                            <div class="dt-dialogue-good">
                              <span class="dt-dialogue-tag">\u2713 ${t("\u8BBE\u8BA1\u601D\u7EF4\u9AD8\u624B\u8FD9\u6837\u8BF4", "What Opens Breakthroughs")}</span>
                              <p>${esc(bi(m.goodDialogue))}</p>
                            </div>
                          </div>` : ""}
                    <div class="dt-do-dont">
                      <div class="dt-do"><strong>\u2713 ${t("\u5EFA\u8BAE\u8FD9\u6837\u505A\uFF1A", "Do: ")}</strong>${esc(bi(m.doTip))}</div>
                      <div class="dt-dont"><strong>\u2715 ${t("\u907F\u514D\u8FD9\u6837\u505A\uFF1A", "Don\u2019t: ")}</strong>${esc(bi(m.dontTip))}</div>
                    </div>
                    <div class="dt-ms-footer">
                      <button type="button" class="dt-practice-mindset-btn ${done ? "is-done" : ""}" data-practice-mindset="${m.id}">
                        ${done ? t("\u2713 \u4ECA\u5929\u5DF2\u8DF5\u884C\u8FD9\u6761\u601D\u7EF4", "\u2713 Practiced Today") : t("\u2713 \u6211\u4ECA\u5929\u8DF5\u884C\u4E86\u8FD9\u6761\u601D\u7EF4", "\u2713 Practiced Today")}
                      </button>
                    </div>
                  </article>`;
  }).join("")}
            </div>
          </section>` : ""}

    ${show("framework") ? `<section class="academy-section" id="dt-sec-framework">
            <div class="academy-sec-head">
              <div>
                <h2>${t("\u{1F48E} \u7ECF\u5178\u7406\u8BBA\u6846\u67B6\u4E0E\u4E92\u52A8\u53CC\u94BB\u63A2\u7D22\u5668", "\u{1F48E} Classic Frameworks & Interactive Double Diamond Explorer")}</h2>
                <p>${t("\u70B9\u51FB\u53CC\u94BB\u4E0B\u65B9 4 \u4E2A\u9636\u6BB5\u6309\u94AE\uFF0C\u62C6\u89E3\u201C\u53D1\u6563 \u2192 \u6536\u655B\u201D\u7684\u5E95\u5C42\u8282\u62CD\u3001\u4EA7\u51FA\u7269\u4E0E AIDT \u4E03\u6B65\u6620\u5C04\u3002", "Click any of the 4 Double Diamond phases below to unpack its Diverge/Converge mode, deliverable, and AIDT mapping.")}</p>
              </div>
            </div>
            <div class="dt-diagram-card">
              <h4>${t("1. \u82F1\u56FD\u8BBE\u8BA1\u534F\u4F1A \xB7 \u53CC\u94BB\u6A21\u578B\uFF08Double Diamond\uFF09", "1. UK Design Council \xB7 The Double Diamond")}</h4>
              <div class="dt-svg-box">${DOUBLE_DIAMOND_SVG(en)}</div>
              <div class="dt-diamond-explorer">
                <div class="dt-diamond-tabs" role="tablist" aria-label="${t("\u53CC\u94BB\u56DB\u9636\u6BB5\u63A2\u7D22", "Double Diamond 4 Phases")}">
                  ${DOUBLE_DIAMOND_PHASES.map(
    (phase, idx) => `
                      <button
                        type="button"
                        role="tab"
                        aria-selected="${activeDiamondPhase === idx ? "true" : "false"}"
                        class="dt-diamond-tab ${activeDiamondPhase === idx ? "active" : ""}"
                        style="--phase-accent:${phase.accent}"
                        data-diamond-phase="${idx}"
                      >${esc(bi(phase.label))}</button>`
  ).join("")}
                </div>
                <div id="dt-diamond-detail-host">
                  ${renderDiamondDetailHtml(activeDiamondPhase)}
                </div>
              </div>
            </div>
            <div class="dt-diagram-card" style="margin-top:14px">
              <h4>${t("2. Stanford d.school \u4E94\u6B65\u6A21\u578B \u2192 AIDT \u4E03\u6B65\u5DE5\u4F5C\u574A\u5B8C\u6574\u6620\u5C04", "2. Stanford d.school 5 Stages \u2192 AIDT 7-Step Workshop Mapping")}</h4>
              <div class="dt-svg-box">${FRAMEWORK_MAP_SVG(en)}</div>
            </div>
          </section>` : ""}

    ${show("tools") ? `<section class="academy-section" id="dt-sec-tools">
            <div class="academy-sec-head">
              <div>
                <h2>${t("\u{1F6E0}\uFE0F \u5341\u5927\u6838\u5FC3\u5DE5\u5177\u65B9\u6CD5\u5E93\uFF08\u573A\u666F\u63A8\u8350 \xB7 \u5F15\u5BFC\u8BDD\u672F\u4E00\u952E\u590D\u5236\uFF09", "\u{1F6E0}\uFE0F 10 Core Design Thinking Methods (Scenario Recommender & Facilitation Prompts)")}</h2>
                <p>${t("\u4E0D\u786E\u5B9A\u7528\u54EA\u4E2A\u5DE5\u5177\uFF1F\u5148\u70B9\u9009\u4F60\u5F53\u4E0B\u7684\u5361\u70B9\u573A\u666F\uFF0C\u6216\u76F4\u63A5\u641C\u7D22\u5173\u952E\u8BCD\u5E76\u4E00\u952E\u590D\u5236\u73B0\u573A\u5F15\u5BFC\u8BDD\u672F\u3002", "Not sure which method fits? Pick where you are stuck, search by keyword, or copy a step-by-step facilitation guide.")}</p>
              </div>
              <div class="lobby-filter-pills">
                <button type="button" class="field-pill ${toolStepFilter === "all" ? "active" : ""}" data-tool-step="all">${t("\u5168\u90E8", "All")}</button>
                ${[0, 1, 2, 3, 4, 5].map(
    (idx) => `<button type="button" class="field-pill ${toolStepFilter === idx ? "active" : ""}" data-tool-step="${idx}">${t(`\u7B2C 0${idx + 1} \u6B65`, `Step 0${idx + 1}`)}</button>`
  ).join("")}
              </div>
            </div>

            <div class="dt-scenario-bar">
              <div class="dt-scenario-top">
                <span class="dt-scenario-label">\u{1F9ED} ${t("\u4F60\u73B0\u5728\u5361\u5728\u54EA\u91CC\uFF1F", "Stuck? Pick Your Moment")}</span>
                <div class="dt-tool-search-wrap">
                  <input
                    type="search"
                    id="dt-tool-search"
                    class="dt-tool-search-input"
                    value="${esc(toolSearchQuery)}"
                    placeholder="${t("\u{1F50D} \u641C\u7D22\u5DE5\u5177\u540D\u3001\u76EE\u6807\u6216\u6B65\u9AA4\u5173\u952E\u8BCD\u2026", "\u{1F50D} Search method, goal, or keyword\u2026")}"
                    aria-label="${t("\u641C\u7D22\u5DE5\u5177\u65B9\u6CD5", "Search methods")}"
                  />
                </div>
              </div>
              <div class="dt-scenario-chips">
                ${SCENARIO_CHIPS.map(
    (chip) => `
                    <button
                      type="button"
                      class="dt-scenario-chip ${toolScenarioFilter === chip.id ? "active" : ""}"
                      data-scenario-chip="${chip.id}"
                    >${esc(bi(chip.label))}</button>`
  ).join("")}
              </div>
            </div>

            <div class="dt-tools-grid" id="dt-tools-grid">
              ${renderToolCardsHtml(getFilteredTools(), learned)}
            </div>
          </section>` : ""}
  `;
  const syncHeroProgress = () => {
    const fresh = loadLearnProgress();
    const freshPct = Math.min(100, Math.round(fresh.size / Math.max(1, totalItems) * 100));
    const fillEl = container.querySelector("#dt-hero-progress-fill");
    const textEl = container.querySelector("#dt-hero-progress-text");
    if (fillEl) fillEl.style.width = `${freshPct}%`;
    if (textEl) textEl.textContent = `${fresh.size}/${totalItems} (${freshPct}%)`;
  };
  const bindToolGridEvents = (root) => {
    root.querySelectorAll("[data-practice-step]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.practiceStep || 0);
        opts.onPracticeStep(idx);
      });
    });
    root.querySelectorAll("[data-play-video]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const vid = el.dataset.playVideo;
        if (!vid) return;
        const videoObj = MICRO_VIDEOS.find((v) => v.id === vid);
        openMicroVideoPlayer(
          vid,
          () => renderAcademyPage(container, opts),
          () => {
            if (videoObj?.stepIndex !== void 0) opts.onPracticeStep(videoObj.stepIndex);
            else opts.onBackToLobby();
          }
        );
      });
    });
    root.querySelectorAll("[data-copy-tool]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const toolId = btn.dataset.copyTool;
        const tool = METHOD_TOOLS.find((m) => m.id === toolId);
        if (!tool) return;
        const prompt = buildFacilitationPrompt(tool);
        void copyTextToClipboard(prompt).then((ok) => {
          if (!ok) return;
          const orig = btn.textContent;
          btn.textContent = t("\u2713 \u5DF2\u590D\u5236", "\u2713 Copied");
          btn.classList.add("is-copied");
          window.setTimeout(() => {
            btn.textContent = orig || `\u{1F4CB} ${t("\u590D\u5236\u5F15\u5BFC\u8BDD\u672F", "Copy Guide")}`;
            btn.classList.remove("is-copied");
          }, 1800);
        });
      });
    });
    root.querySelectorAll("[data-learn-id]").forEach((card) => {
      card.addEventListener("click", () => {
        const id = card.dataset.learnId;
        if (!id) return;
        markLearned(id);
        card.classList.add("is-done");
        const readPill = card.querySelector(".dt-read-pill");
        if (readPill) {
          readPill.classList.add("is-done");
          readPill.textContent = t("\u2713 \u5DF2\u8BFB", "\u2713 Read");
        }
        syncHeroProgress();
      });
    });
    root.querySelector("#dt-tools-reset")?.addEventListener("click", () => {
      toolStepFilter = "all";
      toolScenarioFilter = "all";
      toolSearchQuery = "";
      renderAcademyPage(container, opts);
    });
  };
  container.querySelector("#btn-acad-quick-vid")?.addEventListener("click", () => {
    openMicroVideoPlayer(
      MICRO_VIDEOS[0].id,
      () => renderAcademyPage(container, opts),
      () => opts.onBackToLobby()
    );
  });
  container.querySelector("#btn-acad-practice")?.addEventListener("click", () => opts.onBackToLobby());
  container.querySelectorAll("[data-bp-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.bpAction;
      if (action === "video") {
        openMicroVideoPlayer(
          MICRO_VIDEOS[0].id,
          () => renderAcademyPage(container, opts),
          () => opts.onBackToLobby()
        );
      } else if (action === "framework") {
        currentTab = "framework";
        renderAcademyPage(container, opts);
        container.querySelector("#dt-sec-framework")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action === "mindset") {
        currentTab = "mindset";
        renderAcademyPage(container, opts);
        container.querySelector("#dt-sec-mindset")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action === "practice") {
        opts.onBackToLobby();
      }
    });
  });
  container.querySelectorAll("[data-acad-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentTab = btn.dataset.acadTab || "all";
      renderAcademyPage(container, opts);
    });
  });
  container.querySelectorAll("[data-practice-mindset]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.dataset.practiceMindset;
      if (!id) return;
      markLearned(id);
      renderAcademyPage(container, opts);
    });
  });
  const diamondHost = container.querySelector("#dt-diamond-detail-host");
  container.querySelectorAll("[data-diamond-phase]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeDiamondPhase = Number(btn.dataset.diamondPhase || 0);
      container.querySelectorAll("[data-diamond-phase]").forEach((b, i) => {
        const isActive = i === activeDiamondPhase;
        b.classList.toggle("active", isActive);
        b.setAttribute("aria-selected", isActive ? "true" : "false");
      });
      if (diamondHost) {
        diamondHost.innerHTML = renderDiamondDetailHtml(activeDiamondPhase);
        diamondHost.querySelectorAll("[data-practice-step]").forEach((pBtn) => {
          pBtn.addEventListener("click", () => {
            opts.onPracticeStep(Number(pBtn.dataset.practiceStep || 0));
          });
        });
      }
    });
  });
  container.querySelectorAll("[data-tool-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const raw = btn.dataset.toolStep || "all";
      toolStepFilter = raw === "all" ? "all" : Number(raw);
      renderAcademyPage(container, opts);
    });
  });
  container.querySelectorAll("[data-scenario-chip]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cid = btn.dataset.scenarioChip;
      if (!cid) return;
      toolScenarioFilter = toolScenarioFilter === cid ? "all" : cid;
      toolStepFilter = "all";
      renderAcademyPage(container, opts);
    });
  });
  const searchInput = container.querySelector("#dt-tool-search");
  const toolsGridEl = container.querySelector("#dt-tools-grid");
  if (searchInput && toolsGridEl) {
    searchInput.addEventListener("input", () => {
      toolSearchQuery = searchInput.value;
      toolsGridEl.innerHTML = renderToolCardsHtml(getFilteredTools(), loadLearnProgress());
      bindToolGridEvents(toolsGridEl);
    });
  }
  bindToolGridEvents(container);
}
export {
  getTotalCurriculumCount,
  loadLearnProgress,
  markLearned,
  openMicroVideoPlayer,
  openStepMethodModal,
  renderAcademyPage
};
