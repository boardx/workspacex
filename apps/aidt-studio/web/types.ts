export interface StepNote {
  value: string;
  reply: string;
  guideOnly?: boolean;
  aiPowered?: boolean;
  timestamp?: string;
}

export interface IdeasFlow {
  requiresVoteNotes?: boolean;
  phase: 'start' | 'sketch' | 'scamper' | 'vote' | 'usage' | 'test' | 'ready';
  sketches: string[];
  seed: string;
  method: string;
  scamperQuestion: string;
  variants: Array<{ method: string; detail: string }>;
  votes: Record<string, number>;
}

export interface StoryboardPanel {
  title: string;
  desc: string;
}

export interface StoryboardFrame {
  iterationNote?: string;
  index: number;
  title: string;
  desc: string;
  imagePrompt?: string;
  dataUrl?: string;
  englishPrompt?: string;
  elapsedMs?: number;
  model?: string;
}

export interface StoryboardDeck {
  id: string;
  version: number;
  title: string;
  style?: string;
  anchor?: string;
  frames: StoryboardFrame[];
  createdAt?: string;
}

export interface PptSlide {
  index: number;
  title: string;
  bullets: string[];
  speakerNotes?: string;
  layout?: string;
  imagePrompt?: string;
  dataUrl?: string;
  englishPrompt?: string;
  elapsedMs?: number;
  model?: string;
}

export interface PptDeck {
  id: string;
  version: number;
  title: string;
  subtitle?: string;
  style?: string;
  slides: PptSlide[];
  createdAt?: string;
}

export interface Forma3dOption {
  id: string;
  name: string;
  category: string;
  description: string;
  dimensions?: string;
}

export interface FormaModel3D {
  id: string;
  version: number;
  templateId?: string;
  note?: string;
  script: string;
  previewDataUrl: string;
  glbFile?: string;
  stlFile?: string;
  blueprintFile?: string;
  elapsedMs?: number;
  repaired?: boolean;
  createdAt?: string;
}

export interface BoardPhoto {
  id: string;
  dataUrl: string;
  name: string;
  caption?: string;
  uploadedAt?: string;
}

export interface ActivityLog {
  photoIds?: string[];
  id: string;
  title: string;
  durationSeconds: number;
  transcript: string;
  summary: string;
  aiPowered?: boolean;
  timestamp?: string;
}

export interface PrototypeVersion {
  id: string;
  version: number;
  dataUrl: string;
  englishPrompt?: string;
  scenario?: string;
  style?: string;
  note?: string;
  elapsedMs?: number;
  createdAt?: string;
}

export interface InterviewRecord {
  id: string;
  index: number;
  interviewee: string;
  transcript: string;
  quoteOptions: string[];
  selectedQuote: string;
  context: string;
  behavior?: string;
  photoDataUrl?: string;
  createdAt?: string;
}

export interface PersonaCandidate {
  id: string;
  sourceQuote?: string;
  sourceObservation?: string;
  name: string;
  role: string;
  summary: string;
  coreNeed: string;
  scene: string;
  barrier: string;
  outcome: string;
  details?: Record<string, string | string[]>;
  discussionNotes?: string;
  photoDataUrl?: string;
  version?: number;
}

export interface Crazy8Sheet {
  id: string;
  name: string;
  dataUrl: string;
  ideas: string[];
  uploadedAt: string;
}

export interface TopIdeaCard {
  id: string;
  rank: number;
  photoDataUrl?: string;
  photoName?: string;
  rawInput?: string;
  title: string;
  source: string;
  description: string;
  usageScenario: string;
  hmwFit: string;
  validationGoal: string;
}

export interface StepState {
  confirmed: boolean;
  needsReview: boolean;
  ready: boolean;
  canConfirm: boolean;
  fields: Record<string, string>;
  notes: StepNote[];
  candidates: string[] | null;
  chosen: string | null;
  studentQuestion: string;
  guideDraft: { 主要问题: string; 扩展问题: string } | null;
  guideVersion: number;
  discoveryPhoto: string | null;
  interviews?: InterviewRecord[];
  activeInterviewId?: string;
  interviewTranscript?: string;
  interviewQuotes?: string[];
  personaChosen: string | null;
  personaDetails: Record<string, string | string[]> | null;
  personaPhoto?: string | null;
  personaConfirmed?: boolean;
  personaCandidates?: PersonaCandidate[];
  activePersonaId?: string;
  hmwOriginal: string | null;
  hmwRewrites: string[];
  hmwChoice: string | null;
  ideas: IdeasFlow;
  ideaProposals?: string[];
  crazy8Sheets?: Crazy8Sheet[];
  top3Cards?: TopIdeaCard[];
  selectedTop3Id?: string;
  prototypeImage: number | null;
  customPrototypeImage: string | null;
  prototypeScenario?: string;
  prototypeStyle?: string;
  prototypeGallery?: PrototypeVersion[];
  selectedPrototypeId?: string;
  generatedPrompt?: string;
  storyboardPanels: StoryboardPanel[];
  storyboardFrames?: StoryboardFrame[];
  storyboardGallery?: StoryboardDeck[];
  activeStoryboardId?: string;
  storyboardAnchor?: string;
  pptTitle?: string;
  pptSubtitle?: string;
  pptStyle?: string;
  pptSlides?: PptSlide[];
  pptGallery?: PptDeck[];
  activePptId?: string;
  forma3dOptions?: Forma3dOption[];
  forma3dGallery?: FormaModel3D[];
  selectedForma3dId?: string;
  storyApproved: boolean;
  feedbackGrid: {
    positive: string;
    negative: string;
    question: string;
    newIdea: string;
  } | null;
  testChecklist: Record<string, string> | null;
  boardPhotos?: BoardPhoto[];
  activityLogs?: ActivityLog[];
  liveTranscript?: string;
  liveTranscriptUpdatedAt?: string;
}

export interface WorkshopReport {
  markdown: string | null;
  confirmed: boolean;
  /** Older confirmed reports used one combined confirm-and-archive operation. */
  archived?: boolean;
  needsReview?: boolean;
  facts: Record<string, string>;
  source?: 'local-llm' | 'cloud-llm' | 'template-fast' | 'template-fallback' | string;
  fallbackReason?: string | null;
  model?: string | null;
  generatedAt?: string | null;
  confirmedAt?: string | null;
  userEdited?: boolean;
}

export interface Workshop {
  localGroupDetails?: { description?: string };
  id: string;
  title: string;
  teamName?: string;
  members?: string;
  tags?: string[];
  coverVersion?: string;
  createdAt: string;
  updatedAt: string;
  engine: {
    port: number;
    model: string;
    lang?: string;
  };
  steps: StepState[];
  artifacts: {
    drafts: Array<string | null>;
    saved: Array<string | null>;
  };
  report: WorkshopReport;
}

export interface WorkshopSummary {
  id: string;
  title: string;
  teamName?: string;
  members?: string;
  updatedAt: string;
  confirmedCount: number;
  reportConfirmed: boolean;
  tags?: string[];
  coverUrl?: string;
}

export interface LocalModelInfo {
  name: string;
  size: number;
  digest: string;
  modified_at: string;
}

export interface EngineStatus {
  mode?: string;
  ok: boolean;
  installed?: boolean;
  port: number;
  models: LocalModelInfo[];
  activeModel: string;
  vision?: boolean;
  maxImages?: number;
  message: string;
}

export interface ImageEngineStatus {
  ok: boolean;
  installing?: boolean;
  loadError?: string;
  port: number;
  model: string;
  device: string;
  message: string;
}

export interface SdParams {
  steps: number;
  guidanceScale: number;
  sizePreset: 'auto' | '768x512' | '512x768' | '768x768' | '512x512';
  aspectRatio?: '16:9' | '4:3' | '3:2' | '1:1' | '9:16';
  outputMegapixels?: '0.25' | '0.5' | '1';
  outputFormat?: 'png';
  goFast?: boolean;
  seed: number | null;
  promptPrefix: string;
  negativePrompt: string;
}
