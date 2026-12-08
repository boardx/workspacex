// Adapted from boardx/aidt, web/i18n.ts
const STORAGE_KEY = "aidt_lang_v1";
function detectInitialLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "zh" || saved === "en") return saved;
  } catch {
  }
  try {
    const nav = (navigator.language || navigator.languages && navigator.languages[0] || "zh-CN").toLowerCase();
    return nav.startsWith("zh") ? "zh" : "en";
  } catch {
    return "zh";
  }
}
let currentLang = detectInitialLang();
function getLang() {
  return currentLang;
}
function isEn() {
  return currentLang === "en";
}
function getSpeechLocale() {
  return currentLang === "en" ? "en-US" : "zh-CN";
}
function setLang(lang) {
  currentLang = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    document.title = lang === "en" ? "AIDT 7-Step Design Thinking Workshop \xB7 Powered by WorkspaceX" : "AIDT \u4E03\u6B65\u5DE5\u4F5C\u574A \xB7 \u4E2D\u56FD\u4F20\u5A92\u5927\u5B66\u8BBE\u8BA1\u601D\u7EF4\u5B66\u9662";
  }
}
setLang(currentLang);
function t(zh, en) {
  return currentLang === "en" ? en : zh;
}
const STEP_META_EN = [
  {
    title: "Understand & Frame the Problem",
    subtitle: "Pick a real-world research direction from three candidate propositions.",
    prompt: "Share your team\u2019s Target User, Specific Context, and Core Problem \u2014 or speak directly to the facilitator.",
    tableAction: "\u{1F4CC} Tabletop Activity: Each member writes Target User, Context, and Problem on 3 sticky notes, clusters them on the whiteboard, then shares with the facilitator."
  },
  {
    title: "Empathize with Users",
    subtitle: "Design a two-column interview guide, record real interviews, and build a Participant Discovery Card.",
    prompt: "First define your Interviewee and Interview Goal to generate the guide, then record the interview and select the strongest user quote.",
    tableAction: "\u{1F4CC} Tabletop Activity: Finalize your interview guide on the whiteboard, conduct & record the real interview, then highlight the most striking user quote."
  },
  {
    title: "Synthesize & Define",
    subtitle: "Distill interview evidence into an A1 Landscape User Persona and an open-ended HMW statement.",
    prompt: "Review the core persona fields, choose a persona focus, then share your How Might We (HMW) draft.",
    tableAction: "\u{1F4CC} Tabletop Activity: Sketch user needs and obstacles together on the whiteboard and co-write 2\u20133 open-ended HMW questions."
  },
  {
    title: "Ideate Solutions",
    subtitle: "Diverge with Crazy 8s, refine with SCAMPER, and vote as a team on one winning concept.",
    prompt: "Share your sketch ideas below (or start the 8-minute Crazy 8s timer), then evolve the seed idea with SCAMPER and vote.",
    tableAction: "\u{1F4CC} Tabletop Activity: Fold an A4 sheet into 8 panels for 8-minute rapid sketching, post on the whiteboard, and dot-vote for 1 winning idea."
  },
  {
    title: "Prototype",
    subtitle: "Turn the chosen idea into a testable visual prototype or 9-panel storyboard.",
    prompt: "Describe the prototype purpose and key visual elements, then choose a prototype format or generate visuals locally.",
    tableAction: "\u{1F4CC} Tabletop Activity: Draw a low-fidelity UI sketch or 9-panel storyboard on the whiteboard/paper and upload a photo."
  },
  {
    title: "Test & Iterate",
    subtitle: "Test with a clear goal and turn live feedback into prioritized improvements.",
    prompt: "Confirm your testing goal, run the test with real users, then share live feedback and this round\u2019s top improvements.",
    tableAction: "\u{1F4CC} Tabletop Activity: Walk testers through the prototype and sort sticky notes into the 4-quadrant Feedback Grid (+, \u2212, ?, \u2726)."
  }
];
const ACTIVITY_SPEC_EN = [
  {
    title: "5-Min Problem Framing & Sticky-Note Clustering",
    guideTip: "Each member writes Target User, Context, and Problem on 3 sticky notes and clusters them on the whiteboard.",
    photoPrompt: "Take a photo of your clustered Problem sticky notes on the whiteboard and upload it here."
  },
  {
    title: "8-Min Field Interview & Quote Debrief",
    guideTip: "Conduct or debrief your real interview and capture striking user quotes and observed behaviors.",
    photoPrompt: "Upload a photo of your interview scene or handwritten interview sticky-note wall."
  },
  {
    title: "6-Min Persona & HMW Co-Creation",
    guideTip: "Map key user pains and goals on the whiteboard and draft 2\u20133 open-ended HMW statements.",
    photoPrompt: "Upload a photo of your team\u2019s Persona & HMW whiteboard."
  },
  {
    title: "8-Min Crazy 8s Brainstorm & Dot-Voting",
    guideTip: "Sketch 8 rapid ideas on folded A4 paper, pin them to the whiteboard, and dot-vote on 1 winning concept.",
    photoPrompt: "Upload photos of your Crazy 8s sketches and whiteboard voting results."
  },
  {
    title: "10-Min Low-Fidelity Prototype Co-Creation",
    guideTip: "Sketch a testable interface or 9-panel storyboard showing the key user flow.",
    photoPrompt: "Upload photos of your hand-drawn prototype or storyboard."
  },
  {
    title: "6-Min User Testing & 4-Quadrant Feedback Grid",
    guideTip: "Observe testers using your prototype and sort feedback into +, \u2212, ?, and \u2726 sticky notes.",
    photoPrompt: "Upload a photo of your 4-quadrant Feedback Grid whiteboard."
  }
];
const FIELD_LABELS_EN = {
  // Step 1: Problem Framing
  \u76EE\u6807\u7528\u6237: "Target User",
  \u5177\u4F53\u573A\u666F: "Specific Context",
  \u9047\u5230\u7684\u95EE\u9898: "Core Problem",
  \u6838\u5FC3\u95EE\u9898: "Core Problem",
  \u672C\u8F6E\u547D\u9898: "Chosen Proposition",
  \u4E3A\u4EC0\u4E48\u503C\u5F97\u7814\u7A76: "Why It Matters",
  \u4ECD\u9700\u4E86\u89E3\u4EC0\u4E48: "Still Need to Learn",
  // Step 2: Empathize
  \u8BBF\u8C08\u5BF9\u8C61: "Interviewee",
  \u60F3\u4E86\u89E3\u4EC0\u4E48: "Interview Goal",
  \u8BBF\u8C08\u76EE\u7684: "Interview Goal",
  \u4E3B\u8981\u95EE\u9898: "Core Questions",
  \u6269\u5C55\u95EE\u9898: "Follow-up Questions",
  \u4E00\u53E5\u539F\u8BDD: "Key User Quote",
  \u7528\u6237\u539F\u8BDD: "Key User Quote",
  \u5B66\u751F\u9009\u51FA\u7684\u4E00\u53E5\u539F\u8BDD: "Selected User Quote",
  \u5F53\u65F6\u60C5\u5883: "What Happened",
  \u5F53\u65F6\u53D1\u751F\u4E86\u4EC0\u4E48: "What Happened",
  \u89C2\u5BDF\u5230\u7684\u884C\u4E3A: "Observed Behavior",
  \u4E3B\u8981\u884C\u4E3A: "Key Behaviors",
  \u6838\u5FC3\u75DB\u70B9: "Core Pain Points",
  \u73B0\u573A\u7167\u7247\u6216\u60C5\u5883\u56FE: "Field Photo or Context Sketch",
  // Step 3: Synthesize & Define
  \u753B\u50CF\u540D\u79F0: "Persona Name",
  \u4EBA\u7269\u59D3\u540D\u4E0E\u80CC\u666F: "Persona Name & Background",
  \u6838\u5FC3\u9700\u6C42: "Core Needs",
  \u6838\u5FC3\u963B\u788D: "Core Obstacles",
  \u4E3B\u8981\u969C\u788D: "Main Obstacles",
  \u671F\u671B\u7ED3\u679C: "Desired Outcome",
  HMW\u95EE\u9898: "HMW Question",
  "HMW \u95EE\u9898": "HMW Question",
  \u59D3\u540D: "Name",
  \u6027\u522B: "Gender",
  \u5E74\u9F84: "Age",
  \u804C\u4F4D: "Role / Occupation",
  \u884C\u4E1A: "Industry",
  \u533A\u57DF: "Region",
  \u6559\u80B2\u6C34\u5E73: "Education",
  \u5BB6\u5EAD\u60C5\u51B5: "Family",
  \u6536\u5165\u6C34\u5E73: "Income",
  \u7528\u6237\u63CF\u8FF0: "User Bio",
  \u76EE\u6807\u548C\u9700\u6C42: "Goals & Needs",
  \u884C\u4E3A\u4E0E\u504F\u597D: "Behaviors & Preferences",
  \u75DB\u70B9\u548C\u6311\u6218: "Pains & Challenges",
  \u52A8\u673A: "Motivations",
  \u5F71\u54CD\u56E0\u7D20: "Influences",
  "\u76EE\u6807\u7528\u6237 / \u5BF9\u8C61": "Target User",
  "\u5177\u4F53\u573A\u666F / \u5173\u952E\u65F6\u523B": "Specific Context / Key Moment",
  "\u6838\u5FC3\u75DB\u70B9 / \u963B\u788D": "Core Pain / Obstacle",
  "\u671F\u671B\u7ED3\u679C / \u521B\u9020\u4EF7\u503C": "Desired Outcome / Value",
  // Step 4: Ideate
  \u4E00\u53E5\u8BDD\u70B9\u5B50: "One-Line Idea",
  \u6838\u5FC3\u7279\u70B9: "Key Features",
  \u4F7F\u7528\u8FC7\u7A0B: "User Flow",
  \u7528\u6237\u4F1A\u600E\u6837\u4F7F\u7528: "How Users Will Use It",
  "\u5982\u4F55\u56DE\u5E94\u672C\u8F6E HMW": "How It Answers HMW",
  \u6700\u60F3\u9A8C\u8BC1\u4EC0\u4E48: "Key Hypothesis to Test",
  \u8D34\u7EB8\u7167\u7247\u6216\u8349\u56FE: "Sticky-Note Photo or Sketch",
  // Step 5: Prototype
  \u539F\u578B\u7528\u9014: "Prototype Purpose",
  \u5C55\u793A\u56FE\u8BF4\u660E: "Visual Explanation",
  // Step 6: Test & Iterate
  \u6D4B\u8BD5\u76EE\u6807: "Testing Goal",
  \u6D4B\u8BD5\u76EE\u7684: "Testing Goal",
  \u672C\u8F6E\u552F\u4E00\u6D4B\u8BD5\u76EE\u6807: "Single Testing Goal for This Round",
  \u4F7F\u7528\u7684\u539F\u578B\u7248\u672C: "Prototype Version Used",
  \u8981\u8BF7\u53C2\u4E0E\u8005\u505A\u4EC0\u4E48: "Tasks for Participants",
  \u8981\u95EE\u7684\u95EE\u9898: "Questions to Ask",
  \u73B0\u573A\u89C2\u5BDF\u91CD\u70B9: "Key Observation Focus",
  \u73B0\u573A\u53CD\u9988: "Live Feedback",
  \u6D4B\u8BD5\u53CD\u9988: "Test Feedback",
  \u672C\u8F6E\u6539\u8FDB: "Key Improvements",
  \u6539\u8FDB\u8981\u70B9: "Key Improvements",
  "\uFF0B \u6709\u6548\u7684\u5730\u65B9": "+ What Worked",
  "\u2212 \u4E0D\u987A\u7684\u5730\u65B9": "\u2212 What Struggled",
  "\uFF1F \u7591\u95EE": "? Questions",
  "\u2726 \u65B0\u70B9\u5B50": "\u2726 New Ideas",
  \u6D4B\u8BD5\u53D1\u73B0\u4E0E\u8BC1\u636E: "Test Findings & Evidence",
  \u5F53\u524D\u8981\u6539\u8FDB\u7684\u5217\u8868: "Priority Improvements List"
};
function tField(zhKey) {
  if (!isEn()) return zhKey;
  return FIELD_LABELS_EN[zhKey] || zhKey;
}
const ARTIFACT_TITLES_EN = {
  \u95EE\u9898\u65B9\u5411\u5361: "Problem Direction Card",
  \u95EE\u9898\u5B9A\u4E49\u5361: "Problem Definition Card",
  \u8BBF\u8C08\u63D0\u7EB2: "Interview Guide",
  \u8BBF\u8C08\u6307\u5357: "Interview Guide",
  \u4EBA\u7269\u53D1\u73B0\u5361: "Participant Discovery Card",
  \u7528\u6237\u753B\u50CF\u5361: "User Persona Card",
  \u4EBA\u7269\u753B\u50CF\u5361: "User Persona Card",
  "HMW \u95EE\u9898\u5B9A\u4E49\u5361": "HMW Question Card",
  HMW\u95EE\u9898\u5361: "HMW Question Card",
  \u70B9\u5B50\u63CF\u8FF0\u5355: "Idea Concept Card",
  \u75AF\u72C2\u516B\u5206\u949F\u4E0E\u70B9\u5B50\u65B9\u6848\u5361: "Crazy 8s & Idea Concept Card",
  \u539F\u578B\u5C55\u793A\u677F: "Prototype Board",
  \u6D4B\u8BD5\u95EE\u9898\u6E05\u5355: "Test Checklist",
  \u56DB\u683C\u53CD\u9988\u8868: "Feedback Capture Grid",
  \u8FED\u4EE3\u8BB0\u5F55\u5361: "Iteration Record Card",
  \u6D4B\u8BD5\u53CD\u9988\u4E0E\u8FED\u4EE3\u5361: "Test Feedback & Iteration Card",
  \u9879\u76EE\u603B\u7ED3\u6D77\u62A5: "Project Summary Poster"
};
function tArtifactTitle(zhTitle) {
  if (!isEn()) return zhTitle;
  return ARTIFACT_TITLES_EN[zhTitle] || zhTitle;
}
const SCAMPER_METHODS_EN = {
  "S \xB7 \u66FF\u6362": "S \xB7 Substitute",
  "C \xB7 \u7EC4\u5408": "C \xB7 Combine",
  "A \xB7 \u501F\u9274": "A \xB7 Adapt",
  "M \xB7 \u8C03\u6574": "M \xB7 Modify",
  "P \xB7 \u8F6C\u4F5C\u4ED6\u7528": "P \xB7 Put to Another Use",
  "E \xB7 \u53BB\u9664": "E \xB7 Eliminate",
  "R \xB7 \u53CD\u8F6C\u6216\u91CD\u6392": "R \xB7 Reverse / Rearrange"
};
function tScamper(zhMethod) {
  if (!isEn()) return zhMethod;
  return SCAMPER_METHODS_EN[zhMethod] || zhMethod;
}
export {
  ACTIVITY_SPEC_EN,
  ARTIFACT_TITLES_EN,
  FIELD_LABELS_EN,
  SCAMPER_METHODS_EN,
  STEP_META_EN,
  getLang,
  getSpeechLocale,
  isEn,
  setLang,
  t,
  tArtifactTitle,
  tField,
  tScamper
};
