"use client";
import * as React from "react";
import { displaySurveyDiagnostic } from "@/lib/survey/display-diagnostic";
import { revealQuestion, visibleQuestion } from "./designer-viewport";
import { QuestionOutline } from "./question-outline";
import { editedQuestion, keepsChoiceOptions, moveQuestion, planQuestionRemoval } from "./question-operations";
import { DevicePicker, SurveyTrial } from "./survey-trial";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { createDisplaySurveyQuestion, surveyQuestionTypeLabel, surveyQuestionTypeDescription, type DisplayType } from "@/lib/survey/question-display";
import { ArrowDown, ArrowUp, Eye, Search, Copy, Columns2, CornerDownRight, GitBranch, Plus, Redo2, Square, Trash2, Undo2 } from "lucide-react";
import { libraryTypes, matchesQuestionType, questionTypeIcons, QuestionLibrary } from "./question-library";
import { DesignerSidebar } from "./question-sidebar";
import type { SurveyAppearance } from "@repo/contracts/survey-runtime";
import type { survey } from "@repo/contracts";
import { AppearanceDialog } from "./appearance-dialog";
import { CoverBody, SurveyLogo, appearanceStyle, initialAppearance, coverBackground } from "./survey-appearance";
import { cn } from "@/lib/utils";
import {
  SURVEY_QUESTION_TYPES,
  SURVEY_QUESTION_PRESETS,
  surveyChoices,
  validateSurveyQuestion,
  validateSurveyQuestionLogic,
  visibleSurveyQuestions,
  type SurveyWorkflowQuestion,
  type SurveyAnswerValue,
} from "@repo/contracts/survey-question-types";
import { surveyQuestionsContentSignature } from "@repo/contracts/survey-source";
import { SurveyDraftInputSchema } from "@repo/contracts/survey-runtime";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SurveyQuestionSettings } from "./question-settings";
import { SurveyQuestionRenderer } from "./question-renderer";
import { narrowDesigner, ResponsiveDesignerPanel } from "./responsive-designer-panel";
import { InlineQuestionText, InlineEditContext } from "./inline-question-text";
import { choiceChangePlan } from "./question-choice-edit";
import { ChoiceChangeConfirmation } from "./choice-edit-tools";
const questionLimit = SurveyDraftInputSchema.shape.questions._def.maxLength?.value;
const templateTypes = SURVEY_QUESTION_TYPES.flatMap(({ type, category }) => [
  { type, category },
  ...Object.entries(SURVEY_QUESTION_PRESETS).filter(([, base]) => base === type)
    .map(([preset]) => ({ type: preset as DisplayType, category })),
]);

export function SurveyQuestionEditor({
  questions,
  onChange,
  locked = false,
  overviewFirst = false,
  selectedQuestionId,
  studioLayout = false,
  disabled = false,
  surveyTitle, appearance, onAppearanceChange, anonymity,
  singleStepTrial = false,
  onTitleChange,
}: {
  questions: SurveyWorkflowQuestion[];
  onChange: (questions: SurveyWorkflowQuestion[]) => void;
  locked?: boolean;
  overviewFirst?: boolean;
  selectedQuestionId?: string | null;
  studioLayout?: boolean;
  disabled?: boolean;
  surveyTitle?: string;
  appearance?: SurveyAppearance;
  anonymity?: survey.SurveyAnonymity;
  onAppearanceChange?: (value: SurveyAppearance) => void;
  singleStepTrial?: boolean;
  onTitleChange?: (title: string) => void;
}) {
  const { t, locale } = useI18n();
  const cover = appearance ?? initialAppearance(surveyTitle);
  const createQuestion = (type: DisplayType, id: string, order: number) => createDisplaySurveyQuestion(type, id, order, locale, t);
  const typeLabel = (type: DisplayType) => surveyQuestionTypeLabel(type, t);
  const typeDescription = (type: DisplayType) => surveyQuestionTypeDescription(type, t);
  const categoryKeys: Record<string, MessageKey> = {"全部": "survey.design.categoryAll", "选择": "survey.design.categoryChoice", "输入": "survey.design.categoryInput", "评分": "survey.design.categoryRating", "矩阵": "survey.design.categoryMatrix", "比较": "survey.design.categoryComparison", "材料": "survey.design.categoryMaterial", "页面元素": "survey.design.categoryPage"};
  const [id, setId] = React.useState(questions[0]?.id);
  const [picking, setPicking] = React.useState(false);
  const libraryTrigger = React.useRef<HTMLElement | null>(null);
  const libraryInsertion = React.useRef<string | null>(null);
  const [logicTab, setLogicTab] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [outlineOpen, setOutlineOpen] = React.useState(false);
  const outlineSelection = React.useRef<string | null>(null);
  const toolbarRef = React.useRef<HTMLDivElement>(null);
  const settingsRef = React.useRef<HTMLElement>(null);
  const canvasRef = React.useRef<HTMLElement>(null);
  const revealInCanvas = React.useRef<string | null>(null);
  const [outlineSearch, setOutlineSearch] = React.useState("");
  const [undoStack, setUndoStack] = React.useState<SurveyWorkflowQuestion[][]>([]);
  const full = questionLimit !== undefined && questions.length >= questionLimit;
  const capacity = full && !locked && <span className="text-12 text-warning" role="status">
    {locale === "en" ? `Limit of ${questionLimit} items reached` : `已达 ${questionLimit} 项上限`}
  </span>;
  const [redoStack, setRedoStack] = React.useState<SurveyWorkflowQuestion[][]>([]);
  const [category, setCategory] = React.useState("全部");
  const typeControl = React.useRef<HTMLSelectElement>(null);
  const cancelType = React.useRef<HTMLButtonElement>(null);
  const [pendingType, setPendingType] = React.useState<DisplayType>();
  const [pendingChoice, setPendingChoice] = React.useState<ReturnType<typeof choiceChangePlan>>();
  const inlineBefore = React.useRef<{
    recorded?: boolean;
    original: SurveyWorkflowQuestion[];
    undo: SurveyWorkflowQuestion[][];
    redo: SurveyWorkflowQuestion[][];
  }>();
  const [deleted, setDeleted] = React.useState<SurveyWorkflowQuestion>();
  const [removing, setRemoving] = React.useState<string>();
  const [moveBlocked, setMoveBlocked] = React.useState<"canvas" | "settings" | false>(false);
  const [dropIndex, setDropIndex] = React.useState<number>();
  const undoDeletion = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (deleted && document.activeElement === document.body) undoDeletion.current?.focus();
  }, [deleted]);
  const [preview, setPreview] = React.useState(studioLayout);
  const [trialMode, setTrialMode] = React.useState(false);
  const trialTrigger = React.useRef<HTMLButtonElement>(null);
  const restoreTrialFocus = React.useRef(false);
  React.useEffect(() => {
    if (!trialMode && restoreTrialFocus.current) {
      restoreTrialFocus.current = false;
      trialTrigger.current?.focus({ preventScroll: true });
    }
  }, [trialMode]);
  const [editing, setEditing] = React.useState(!overviewFirst);
  const focusAfterModeChange = React.useRef(false);
  const modeAction = React.useRef<HTMLButtonElement>(null);
  const overviewAdd = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (focusAfterModeChange.current) {
      (modeAction.current ?? overviewAdd.current)?.focus();
      focusAfterModeChange.current = false;
    }
  }, [editing]);
  const [previewDevice, setPreviewDevice] = React.useState<"desktop" | "tablet" | "mobile">("desktop");
  const [answers, setAnswers] = React.useState<
    Record<string, SurveyAnswerValue>
  >({});
  const [draggingType, setDraggingType] = React.useState<DisplayType | null>(null);
  const lastEmittedSignature = React.useRef<string | null>(null);
  const appliedRepairTarget = React.useRef<string | null>(null);
  const questionsSignature = surveyQuestionsContentSignature(questions);
  React.useEffect(() => {
    if (lastEmittedSignature.current === questionsSignature) {
      lastEmittedSignature.current = null;
      return;
    }
    setUndoStack([]);
    setRedoStack([]);
    setDeleted(undefined);
    setRemoving(undefined);
    setPendingChoice(undefined);
    setPendingType(undefined);
    if (studioLayout) setPicking(false);
    inlineBefore.current = undefined;
    setMoveBlocked(false);
  }, [questionsSignature, studioLayout]);
  React.useLayoutEffect(() => {
    if (!selectedQuestionId) {
      appliedRepairTarget.current = null;
      return;
    }
    if (appliedRepairTarget.current === selectedQuestionId) return;
    if (questions.some((q) => q.id === selectedQuestionId)) {
      appliedRepairTarget.current = selectedQuestionId;
      revealInCanvas.current = selectedQuestionId;
      setId(selectedQuestionId);
    }
  }, [questions, selectedQuestionId]);
  function selectAndReveal(nextId?: string) {
    if (studioLayout) revealInCanvas.current = nextId ?? null;
    setId(nextId);
  }
  function returnFromPanel(event: Event) {
    const pending = revealInCanvas.current;
    if (pending && revealQuestion(canvasRef.current, pending)) {
      revealInCanvas.current = null;
      event.preventDefault();
    }
  }
  React.useLayoutEffect(() => {
    if (!studioLayout || !id || revealInCanvas.current !== id || outlineOpen) return;
    // A portaled panel will hand focus back once its focus trap has closed.
    if (document.activeElement?.closest('[data-survey-panel]')) return;
    const focus = !restoreTrialFocus.current && !toolbarRef.current?.contains(document.activeElement);
    if (revealQuestion(canvasRef.current, id, focus)) revealInCanvas.current = null;
  }, [id, studioLayout, questions, selectedQuestionId, trialMode, outlineOpen, previewDevice]);
  React.useEffect(() => {
    if (!studioLayout || trialMode || !id || !window.matchMedia) return;
    const media = window.matchMedia(narrowDesigner);
    let frame = 0;
    const reposition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const canvas = canvasRef.current;
        if (canvas && canvas.querySelector<HTMLElement>("[data-survey-question-id]")?.dataset.surveyQuestionId !== id) {
          revealQuestion(canvas, id, false);
        }
      });
    };
    media.addEventListener("change", reposition);
    return () => {
      media.removeEventListener("change", reposition);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [studioLayout, trialMode, id]);
  React.useLayoutEffect(() => {
    if (studioLayout && settingsRef.current) settingsRef.current.scrollTop = 0;
  }, [studioLayout, id]);
  function followCanvas(event: React.UIEvent<HTMLElement>) {
    if (outlineOpen || picking || draggingType || pendingType || pendingChoice || removing) return;
    const focused = document.activeElement;
    if (focused?.matches("input, textarea, select, [contenteditable=true]") &&
      (settingsRef.current?.contains(focused) || event.currentTarget.contains(focused))) return;
    const visible = visibleQuestion(event.currentTarget);
    if (visible) setId(visible);
  }
  React.useEffect(() => setMoveBlocked(false), [id]);
  const question = questions.find((q) => q.id === id) ?? questions[0];
  const index = questions.findIndex((q) => q.id === question?.id);
  const currentType = question && (question.config?.preset ?? question.type);
  const columns = question?.config?.optionColumns ?? (question?.type.startsWith("image_") ? 2 : 1);
  const normalize = (all: SurveyWorkflowQuestion[]) =>
    all.map((q, i) => ({ ...q, order: i + 1 }));
  const snapshot = (all: SurveyWorkflowQuestion[]) => structuredClone(all);
  const emit = (all: SurveyWorkflowQuestion[]) => {
    lastEmittedSignature.current = surveyQuestionsContentSignature(all);
    onChange(all);
  };
  const change = (all: SurveyWorkflowQuestion[], recordHistory = true) => {
    if (locked || disabled) return;
    const next = normalize(all);
    if (JSON.stringify(next) === JSON.stringify(questions)) return;
    setDeleted(undefined);
    setPendingChoice(undefined);
    setMoveBlocked(false);
    if (recordHistory && !inlineBefore.current?.recorded) {
      if (inlineBefore.current) inlineBefore.current.recorded = true;
      setUndoStack((stack) => [...stack, snapshot(questions)].slice(-50));
      setRedoStack([]);
    }
    emit(next);
  };
  const restoreSelection = (all: SurveyWorkflowQuestion[]) => {
    const previousIndex = questions.findIndex(item => item.id === id);
    const currentIndex = all.findIndex(item => item.id === id);
    if (currentIndex < 0) selectAndReveal(all[previousIndex]?.id ?? all.at(-1)?.id);
    else if (currentIndex !== previousIndex) selectAndReveal(id);
  };
  const undo = () => {
    inlineBefore.current = undefined;
    const previous = undoStack.at(-1);
    if (!previous || locked || disabled) return;
    setDeleted(undefined);
    setPendingChoice(undefined);
    setMoveBlocked(false);
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) => [...stack, snapshot(questions)].slice(-50));
    const next = normalize(previous);
    restoreSelection(next);
    emit(next);
  };
  const redo = () => {
    inlineBefore.current = undefined;
    const nextSnapshot = redoStack.at(-1);
    if (!nextSnapshot || locked || disabled) return;
    setDeleted(undefined);
    setPendingChoice(undefined);
    setMoveBlocked(false);
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack, snapshot(questions)].slice(-50));
    const next = normalize(nextSnapshot);
    restoreSelection(next);
    emit(next);
  };
  const inlineEdit = (action: "start" | "finish" | "cancel") => {
    if (action === "start") {
      inlineBefore.current = { original: questions, undo: undoStack, redo: redoStack };
      return;
    }
    const before = inlineBefore.current;
    inlineBefore.current = undefined;
    if (!before || disabled || locked) return;
    if (action !== "cancel" && surveyQuestionsContentSignature(before.original) !== questionsSignature) return;
    setUndoStack(before.undo);
    setRedoStack(before.redo);
    if (surveyQuestionsContentSignature(before.original) !== questionsSignature) emit(before.original);
  };
  function historyKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!studioLayout || locked || disabled || event.defaultPrevented || event.altKey ||
      event.nativeEvent.isComposing || event.keyCode === 229 || !(event.ctrlKey || event.metaKey) ||
      !(event.target instanceof HTMLElement) || !event.currentTarget.contains(event.target) ||
      event.target.closest('input, textarea, select, [contenteditable], [role="dialog"], [role="alertdialog"]')) return;
    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey && undoStack.length) {
      event.preventDefault();
      undo();
    } else if (((key === "z" && event.shiftKey) || (key === "y" && event.ctrlKey && !event.shiftKey)) && redoStack.length) {
      event.preventDefault();
      redo();
    }
  }
  const update = (next: SurveyWorkflowQuestion) => {
    if (locked || disabled) return;
    const current = questions.find(item => item.id === next.id);
    if (!current || JSON.stringify(next) === JSON.stringify(current)) return;
    if (current.type === next.type && (current.options !== next.options || current.config?.other !== next.config?.other)) {
      const plan = choiceChangePlan(questions, current, next);
      if (plan.needsConfirmation) setPendingChoice(plan);
      else change(plan.updated);
      return;
    }
    change(questions.map(q => q.id === next.id ? editedQuestion(next) : q));
  };
  const removal = removing ? planQuestionRemoval(questions, removing) : null;
  function remove(targetId: string, confirmed = false) {
    const item = questions.find(q => q.id === targetId);
    if (!item || locked || disabled) return;
    const { affected, next } = planQuestionRemoval(questions, targetId);
    if (!confirmed && affected.length) {
      setRemoving(targetId);
      return;
    }
    change(next);
    setRemoving(undefined);
    setDeleted(item);
    selectAndReveal((next[questions.indexOf(item)] ?? next.at(-1))?.id);
  }
  function move(from: number, to: number) {
    if (locked || disabled) return false;
    const next = moveQuestion(questions, from, to);
    if (!next) return false;
    selectAndReveal(questions[from]!.id);
    change(next);
    return true;
  }
  function add(type: DisplayType, position = questions.length, chapterId?: string) {
    if (locked || disabled || full) return;
    setLogicTab(false);
    const next = createQuestion(type, crypto.randomUUID(), position + 1);
    if (chapterId) next.chapterId = chapterId;
    const items = [...questions];
    items.splice(position, 0, next);
    change(items);
    if (studioLayout && picking) {
      // Radix still owns focus until the palette has finished closing.
      libraryInsertion.current = next.id;
      setId(next.id);
    } else selectAndReveal(next.id);
    setPicking(false);
  }
  function duplicate(item: SurveyWorkflowQuestion, position: number, rename = false) {
    if (disabled || locked || full) return;
    const copy = {
      ...structuredClone(item),
      id: crypto.randomUUID(),
      title: rename ? t("survey.design.copyTitle", { title: item.title }) : item.title,
      provenance: item.provenance ? { ...item.provenance, certifiedAt: undefined } : undefined,
    };
    const next = [...questions];
    next.splice(position, 0, copy);
    change(next);
    selectAndReveal(copy.id);
  }
  function dropTarget(event: React.DragEvent) {
    const card = (event.target as Element).closest<HTMLElement>("[data-survey-question-id]");
    const index = questions.findIndex(item => item.id === card?.dataset.surveyQuestionId);
    if (!card || index < 0) return { position: questions.length, chapterId: undefined };
    const rect = card.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    return { position: index + Number(after), chapterId: questions[index]!.chapterId };
  }
  function handleToolDragStart(event: React.DragEvent<HTMLButtonElement>, type: DisplayType) {
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("application/x-survey-question-type", type);
    setDraggingType(type);
  }
  function changeType(type: DisplayType) {
    if (!question) return;
    if ((type === "single" || type === "dropdown") && keepsChoiceOptions(question.config?.preset ?? question.type, type)) {
      update({ ...question, type });
      setPendingType(undefined);
      return;
    }
    const next = createQuestion(type, question.id, question.order);
    update({
      ...next,
      title: question.title,
      chapterId: question.chapterId,
      required: ["description", "page_break"].includes(type)
        ? false
        : question.required,
      config: { ...next.config, description: question.config?.description },
      provenance: question.provenance,
    });
    setPendingType(undefined);
  }
  const issues = question ? [
    ...validateSurveyQuestion(question),
    ...validateSurveyQuestionLogic(question, index, questions),
  ] : [];
  if (studioLayout && trialMode) {
    return <SurveyTrial appearance={appearance} key={questionsSignature} questions={questions} surveyTitle={surveyTitle} singleStep={singleStepTrial}
      device={previewDevice} onDevice={setPreviewDevice} onExit={target => {
        restoreTrialFocus.current = !target;
        selectAndReveal(target ?? question?.id);
        setTrialMode(false);
      }} />;
  }
  const openPicker = (target?: SurveyWorkflowQuestion) => {
    if (locked || disabled || full) return;
    if (target) setId(target.id);
    libraryTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSearch("");
    setCategory("全部");
    setPicking(true);
  };
  if (overviewFirst && !editing) {
    const answerQuestions = questions.filter(
      (item) => !["description", "page_break"].includes(item.type),
    );
    const answerOrdinalById = new Map(
      answerQuestions.map((item, answerIndex) => [item.id, answerIndex + 1]),
    );
    return (
      <div className="mx-auto w-full max-w-4xl space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div>
            <h2 className="text-18 font-semibold">{t("survey.design.overview")}</h2>
            <p className="mt-1 text-12 text-muted-foreground">
              {t("survey.design.questionCount", { count: answerQuestions.length })}
              {capacity}
            </p>
          </div>
          {!locked && (
            <Button
              type="button"
              ref={overviewAdd}
              disabled={disabled || full}
              onClick={() => {
                openPicker();
                setEditing(true);
              }}
            >
              {t("survey.design.addQuestion")}
            </Button>
          )}
        </div>
        {questions.length ? (
          <ol className="space-y-4" aria-label={t("survey.design.allQuestions")}>
            {questions.map((item) => {
              const answerOrdinal = answerOrdinalById.get(item.id);
              const itemLabel = answerOrdinal
                ? t("survey.design.questionOrdinal", { index: answerOrdinal })
                : item.type === "page_break"
                  ? t("survey.design.section")
                  : t("survey.design.explanation");
              return (
                <li
                  key={item.id}
                  className="rounded-lg border border-border bg-card p-4 sm:p-5"
                >
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <span className="text-12 font-medium text-muted-foreground">
                      {itemLabel}
                    </span>
                    {!locked && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-11 sm:min-h-0"
                        ref={item.id === id ? modeAction : undefined}
                        aria-label={answerOrdinal ? t("survey.design.editQuestion", { index: answerOrdinal }) : t("survey.design.editItem", { item: itemLabel })}
                        onClick={() => {
                          focusAfterModeChange.current = true;
                          setId(item.id);
                          setPendingType(undefined);
                          setEditing(true);
                        }}
                      >
                        {t("survey.design.edit")}
                      </Button>
                    )}
                  </div>
                  <SurveyQuestionRenderer
                    question={item}
                    value={answers[item.id]}
                    showDescription={false}
                    onChange={(value) =>
                      setAnswers((current) => ({
                        ...current,
                        [item.id]: value,
                      }))
                    }
                  />
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="rounded-lg border border-dashed border-border py-16 text-center">
            <p className="text-13 text-muted-foreground">
              {t("survey.design.emptyDesign")}
            </p>
          </div>
        )}
      </div>
    );
  }
  const visibleTypes = picking && !studioLayout ? templateTypes.filter(item =>
    (category === "全部" || item.category === category) && matchesQuestionType(item.type, search),
  ) : [];
  const insertHere = (type: DisplayType) => add(type, index + 1, question?.chapterId);
  const selectQuestion = (q: SurveyWorkflowQuestion) => {
    setId(q.id);
    setPendingType(undefined);
    if (studioLayout && outlineOpen) {
      outlineSelection.current = q.id;
      setOutlineOpen(false);
    } else if (studioLayout) {
      revealQuestion(canvasRef.current, q.id);
    }
  };
  const devicePicker = <DevicePicker compact={studioLayout} device={previewDevice} onDevice={device => {
    if (studioLayout && device !== previewDevice) revealInCanvas.current = question?.id ?? null;
    setPreviewDevice(device);
  }} />;
  const outlineContent = <QuestionOutline questions={questions} search={outlineSearch} onSearch={setOutlineSearch}
    activeId={question?.id} studio={studioLayout} editable={studioLayout && !locked && !disabled}
    onChange={change} onMove={move} onSelect={selectQuestion} />;
  const outlineTrigger = (
    <Dialog open={outlineOpen} onOpenChange={setOutlineOpen}>
      <DialogTrigger asChild>
        <button type="button" disabled={disabled} aria-expanded={outlineOpen} title={t("survey.design.searchQuestions")} aria-label={t("survey.design.outline")}
          className="flex h-full min-h-10 w-full min-w-0 shrink-0 items-center justify-center gap-2 rounded-control border border-border px-2 text-13 font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:h-16 lg:justify-start lg:rounded-none lg:border-0 lg:px-5 lg:text-16 lg:font-semibold">
          {t("survey.design.outline")}
          <span className="rounded-control bg-muted px-1.5 py-0.5 text-11 font-normal tabular-nums text-muted-foreground">{questions.length}</span>
          <Search aria-hidden className="hidden size-4 shrink-0 text-muted-foreground lg:ml-auto lg:block" />
        </button>
      </DialogTrigger>
      <DialogContent className="survey-scrollbar max-h-[80dvh] max-w-lg overflow-y-auto" onCloseAutoFocus={event => {
        const selected = outlineSelection.current;
        outlineSelection.current = null;
        if (selected && revealQuestion(canvasRef.current, selected)) event.preventDefault();
      }}>
        <DialogTitle>{t("survey.design.outline")}</DialogTitle>
        <DialogDescription>{t("survey.design.panelHint")}</DialogDescription>
        <fieldset disabled={disabled} className="min-w-0">{outlineContent}</fieldset>
      </DialogContent>
    </Dialog>
  );
  const chapters = questions.filter((q, i) => i === 0 || questions[i - 1]?.chapterId !== q.chapterId);
  const toolbar = studioLayout && (
    <div ref={toolbarRef} className="mx-auto flex min-h-12 w-full max-w-4xl shrink-0 flex-wrap items-center gap-1.5 lg:min-h-14">
      {!locked && <>
        <Button type="button" variant="ghost" size="icon" title={t("survey.design.undoLabel")} aria-keyshortcuts="Control+z Meta+z"
          aria-label={t("survey.design.undoLabel")} disabled={disabled || !undoStack.length} onClick={undo}>
          <Undo2 aria-hidden className="size-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" title={t("survey.design.redoLabel")} aria-keyshortcuts="Control+Shift+z Meta+Shift+z Control+y"
          aria-label={t("survey.design.redoLabel")} disabled={disabled || !redoStack.length} onClick={redo}>
          <Redo2 aria-hidden className="size-4" />
        </Button>
      </>}
      <span className="ml-1 hidden border-l border-border pl-3 text-12 tabular-nums text-muted-foreground sm:block">
        {locale === "en" ? `${chapters.length} sections · ${questions.length} questions` : `${chapters.length} 个章节 · ${questions.length} 道题`}
      </span>
      {capacity}
      <div className="ml-auto">{devicePicker}</div>
      {!locked && onAppearanceChange && (
        <AppearanceDialog appearance={appearance} disabled={disabled} onApply={onAppearanceChange}
          questions={questions} title={surveyTitle || t("survey.design.untitledSurvey")} anonymity={anonymity} />
      )}
      <Button ref={trialTrigger} type="button" variant="outline" size="sm" className="h-8" aria-label={t("survey.design.trySurvey")}
          disabled={disabled} onClick={() => setTrialMode(true)}>
        <Eye aria-hidden className="size-4" />{locale === "en" ? "Trial" : "试填"}
      </Button>
      {!locked && (
        <Button type="button" size="icon" variant="outline" className="text-accent-foreground lg:hidden"
          aria-label={locale === "en" ? "Insert question" : "插入题目"} disabled={disabled || full} onClick={() => openPicker()}>
          <Plus aria-hidden className="size-4" />
        </Button>
      )}
    </div>
  );
  return (
    <InlineEditContext.Provider value={inlineEdit}>
    <div onKeyDown={historyKey} className={studioLayout ? "relative flex min-h-0 flex-col gap-2 bg-muted/30 p-2 lg:h-full lg:gap-0 lg:overflow-hidden lg:p-0" : "space-y-5 p-5"}>
      {!studioLayout && capacity}
      {studioLayout && !locked && <QuestionLibrary open={picking} onOpenChange={setPicking}
        used={picking ? new Set(questions.map(q => q.config?.preset ?? q.type)) : undefined}
        disabled={disabled || full} after={question} onInsert={insertHere} onCloseFocus={() => {
          const pending = libraryInsertion.current;
          libraryInsertion.current = null;
          if (!pending || !revealQuestion(canvasRef.current, pending)) libraryTrigger.current?.focus({ preventScroll: true });
          libraryTrigger.current = null;
        }} />}
      {!studioLayout && <div className="flex flex-wrap items-center justify-between gap-3">
          {overviewFirst && (
            <Button
              type="button"
              variant="outline"
              ref={modeAction}
              onClick={() => {
                focusAfterModeChange.current = true;
                setPicking(false);
                setEditing(false);
              }}
            >
              {t("survey.design.finishEditing")}
            </Button>
          )}
          {!overviewFirst && !studioLayout && (
            <Button
              type="button"
              variant="outline"
              aria-expanded={preview}
              onClick={() => setPreview(!preview)}
            >
              {preview ? t("survey.design.collapsePreview") : t("survey.design.expandPreview")}
            </Button>
          )}
      </div>}
      <ChoiceChangeConfirmation plan={pendingChoice} disabled={disabled || locked}
        onCancel={() => setPendingChoice(undefined)} onConfirm={() => {
          if (pendingChoice && !disabled && !locked) change(pendingChoice.updated);
        }} />
      <Dialog open={!!removal} onOpenChange={open => { if (!open) setRemoving(undefined); }}>
        <DialogContent role="alertdialog" hideClose className="max-h-[80dvh] overflow-y-auto">
          <DialogTitle>{t("survey.design.removeLinked", {
            title: questions.find(item => item.id === removing)?.title || t("survey.design.untitledQuestion"),
          })}</DialogTitle>
          <DialogDescription>{t("survey.design.removeImpact")}</DialogDescription>
          <ul className="space-y-2 text-13">
            {removal?.affected.map(({ item, conditions, jumps }) => (
              <li key={item.id} className="break-words">
                {item.order}. {item.title || t("survey.design.untitledQuestion")}
                <div className="text-12 text-muted-foreground">{t("survey.design.removeRules", { conditions, jumps })}</div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRemoving(undefined)}>{t("common.cancel")}</Button>
            <Button type="button" disabled={locked || disabled} onClick={() => { if (removing) remove(removing, true); }}>
              {t("survey.design.removeConfirm")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {moveBlocked === "canvas" && <p role="alert" className="text-13 text-destructive">{t("survey.design.moveBlocked")}</p>}
      {deleted && !locked && undoStack.length > 0 && !questions.some(item => item.id === deleted.id) && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-12">
          {t("survey.design.deletedQuestion", { title: deleted.title })}
          <Button ref={undoDeletion} type="button" variant="outline" disabled={disabled} onClick={() => {
            undo();
            selectAndReveal(deleted.id);
          }}>{t("survey.design.undoDelete")}</Button>
        </div>
      )}
      <div
        data-testid={studioLayout ? "survey-designer-grid" : undefined}
        className={`grid min-w-0 ${studioLayout && preview ? "grid-cols-2 gap-2 lg:gap-0 lg:h-full lg:min-h-0 lg:flex-1 lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[14rem_minmax(0,1fr)_17rem] lg:overflow-hidden xl:grid-cols-[18rem_minmax(0,1fr)_19rem]" : preview ? "gap-4 xl:grid-cols-[16rem_minmax(0,1fr)_minmax(0,1fr)]" : "gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]"}`}
      >
        {studioLayout ? (
          <DesignerSidebar questions={questions} selected={question?.id} locked={locked} disabled={disabled} full={full}
            outlineTrigger={outlineTrigger} onSelect={selectQuestion} onPick={() => openPicker()} onAdd={insertHere}
            onDragStart={handleToolDragStart} onDragEnd={() => { setDraggingType(null); setDropIndex(undefined); }} />
        ) : (
          <aside aria-label={t("survey.design.outline")} className="survey-scrollbar min-w-0 space-y-5 rounded-lg border border-border bg-card p-3 lg:h-full lg:overflow-y-auto">
            {outlineContent}
            {!locked && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" disabled={disabled || (full && !picking)} aria-expanded={picking} onClick={() => picking ? setPicking(false) : openPicker()}>
                {t("survey.design.addQuestion")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={disabled || full} onClick={() => add("page_break")}
              >
                {t("survey.design.addSection")}
              </Button>
            </div>
          )}

          </aside>
        )}
        <ResponsiveDesignerPanel title={t("survey.design.settings")} enabled={studioLayout} disabled={disabled} onCloseAutoFocus={returnFromPanel}>
        <section ref={settingsRef} data-testid={studioLayout ? "survey-designer-settings" : undefined} aria-label={t("survey.design.settings")} className={`min-w-0 space-y-4 ${studioLayout && preview ? 'relative lg:order-3 lg:h-full lg:overflow-y-auto lg:overscroll-y-contain lg:border-l lg:border-border lg:bg-card survey-scrollbar' : ''}`}>
          {locked && (
            <p className="m-3 rounded-control bg-muted p-3 text-12 leading-relaxed text-muted-foreground">
              {t("survey.design.publishedLocked")}
            </p>
          )}
          {picking && !locked && !studioLayout && (
            <div
              className="space-y-3 rounded-lg border border-border p-4"
              aria-label={t("survey.design.typePicker")}
            >
              <Input
                aria-label={t("survey.design.searchTypes")}
                placeholder={t("survey.design.searchTypesHint")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                {[
                  "全部",
                  ...new Set(
                    SURVEY_QUESTION_TYPES.map((item) => item.category),
                  ),
                ].map((item) => (
                  <Button
                    key={item}
                    type="button"
                    size="sm"
                    variant={category === item ? "primary" : "outline"}
                    aria-pressed={category === item}
                    onClick={() => setCategory(item)}
                  >
                    {t(categoryKeys[item]!)}
                  </Button>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {visibleTypes.length === 0 && <p role="status" className="py-3 text-13 text-muted-foreground">{t("survey.design.noMatchingTypes")}</p>}
                {visibleTypes.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    data-testid={`add-question-${item.type}`}
                    disabled={disabled || full} onClick={() => add(item.type)}
                    className="rounded-md border border-border p-3 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="block text-13 font-medium">
                      {typeLabel(item.type)}
                    </span>
                    <span className="text-12 text-muted-foreground">
                      {typeDescription(item.type)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {question ? (
            <div className={studioLayout ? "min-w-0 p-0 lg:p-5" : "min-w-0 rounded-lg border border-border bg-card p-4"}>
              {studioLayout && <div className="space-y-4 border-b border-border">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-16 font-semibold">{t("survey.design.settings")}</h2>
                  <span className="rounded-control bg-accent px-2 py-1 text-12 font-medium tabular-nums text-accent-foreground">Q{String(index + 1).padStart(2, "0")}</span>
                </div>
                <div className="flex items-center gap-6">
                  {[false, true].map(logic => (
                    <button type="button" key={String(logic)} disabled={disabled} aria-pressed={logic === logicTab}
                      onClick={() => setLogicTab(logic)}
                      className="border-b-2 border-transparent py-2.5 text-13 font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-accent-foreground aria-pressed:text-accent-foreground">
                      {logic ? (locale === "en" ? "Logic" : "跳转逻辑") : (locale === "en" ? "Properties" : "题目属性")}
                    </button>
                  ))}
                </div>
              </div>}
              <fieldset disabled={locked || disabled} className={studioLayout ? "mt-5 min-w-0 space-y-5" : "min-w-0 space-y-4"}>
              {studioLayout && logicTab ? <>
                <p className="line-clamp-3 break-words text-13 text-muted-foreground" title={question.title}>
                  {question.title || t("survey.design.untitledQuestion")}
                </p>
                <SurveyQuestionSettings key={question.id} question={question} questions={questions}
                  mode="logic" onChange={update} />
              </> : <>
              {question.provenance && (
                <p data-testid="question-provenance" className="text-12 text-muted-foreground">
                  {question.provenance.source === "question-library" ? t("survey.design.sourceLibrary") : question.provenance.source === "template" ? t("survey.design.sourceTemplate") : t("survey.design.sourceManual")}
                  {t("survey.design.certification")}{question.provenance.certifiedAt ? t("survey.design.certified") : t("survey.design.uncertified")}
                </p>
              )}
              {!studioLayout && <label className="block text-12">
                {t("survey.design.content")}
                <Textarea
                  aria-label={t("survey.design.content")}
                  value={question.title}
                  onChange={(event) =>
                    update({ ...question, title: event.target.value })
                  }
                />
              </label>}
              <div className={studioLayout ? "grid gap-4" : "grid gap-4 sm:grid-cols-2"}>
                <label className="text-12">
                  {t("survey.design.questionType")}
                  <select
                    ref={typeControl}
                    aria-label={t("survey.design.questionType")}
                    className="mt-1 w-full rounded-md border border-border bg-background p-2"
                    value={currentType}
                    onChange={(event) => {
                      const type = event.target.value as DisplayType;
                      if (type !== currentType) setPendingType(type);
                    }}
                  >
                    {libraryTypes.map(type => <option key={type} value={type}>{typeLabel(type)}</option>)}
                  </select>
                </label>
                <label className="flex min-h-8 items-center justify-between gap-2 text-13">
                  {t("survey.design.required")}
                  <input
                    type="checkbox"
                    className="h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-muted-foreground/40 p-0.5 before:block before:size-4 before:rounded-full before:bg-card before:transition-transform checked:bg-accent-foreground checked:before:translate-x-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-default"
                    disabled={["description", "page_break"].includes(
                      question.type,
                    )}
                    checked={question.required}
                    onChange={(event) =>
                      update({ ...question, required: event.target.checked })
                    }
                  />
                </label>
              </div>
              {studioLayout && ["single", "multi", "image_single", "image_multi"].includes(question.type) && (
                <div className="space-y-2 border-y border-border py-4">
                  <span className="text-12">{locale === "en" ? "Option layout" : "选项布局"}</span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                    {([1, 2] as const).map(count => {
                      const Icon = count === 1 ? Square : Columns2;
                      return <Button key={count} type="button" size="sm" variant="ghost"
                        className="h-8 whitespace-normal px-1 aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
                        aria-pressed={columns === count}
                        onClick={() => update({ ...question, config: { ...question.config, optionColumns: count } })}>
                        <Icon aria-hidden className="size-3.5 shrink-0" />
                        {locale === "en" ? (count === 1 ? "1 column" : "2 columns") : (count === 1 ? "单列" : "双列")}
                      </Button>;
                    })}
                  </div>
                </div>
              )}
              <label className="block text-12">
                {t("survey.design.chapter")}
                <Input
                  aria-label={t("survey.design.chapter")}
                  placeholder={t("survey.design.ungrouped")}
                  value={question.chapterId === "general" ? "" : question.chapterId}
                  onChange={(event) =>
                    update({ ...question, chapterId: event.target.value || "general" })
                  }
                />
              </label>
              {studioLayout && !locked && questions.length > 1 && (
                <label className="block text-12">
                  {t("survey.design.moveTo")}
                  <select aria-label={t("survey.design.moveTo")} value={index + 1}
                    className="mt-1 w-full rounded-md border border-border bg-background p-2"
                    onChange={event => setMoveBlocked(move(index, Number(event.target.value) - 1) ? false : "settings")}>
                    {questions.map((item, i) => (
                      <option key={item.id} value={i + 1}>{i === index ? t("survey.design.questionOrdinal", { index: i + 1 }) : `${i + 1}. ${item.title || t("survey.design.untitledQuestion")}`}</option>
                    ))}
                  </select>
                </label>
              )}
              {moveBlocked === "settings" && (
                <p role="alert" className="text-13 text-destructive">{t("survey.design.moveBlocked")}</p>
              )}
              <Dialog open={!!pendingType} onOpenChange={open => { if (!open) setPendingType(undefined); }}>
                <DialogContent role="alertdialog" hideClose
                  onOpenAutoFocus={event => { event.preventDefault(); cancelType.current?.focus(); }}
                  onCloseAutoFocus={event => { event.preventDefault(); typeControl.current?.focus(); }}>
                  <DialogTitle>{t("survey.design.confirmTypeTitle")}</DialogTitle>
                  <DialogDescription>
                    {pendingType && (keepsChoiceOptions(question.config?.preset ?? question.type, pendingType)
                      ? t("survey.design.keepChoices", { type: typeLabel(pendingType) })
                      : t("survey.design.confirmTypeHint", { type: typeLabel(pendingType), options: question.options.length, rows: question.config?.rows?.length ?? 0 }))}
                  </DialogDescription>
                  <div className="flex gap-2">
                    <Button type="button" ref={cancelType} variant="outline" onClick={() => setPendingType(undefined)}>
                      {t("survey.design.cancelType")}
                    </Button>
                    <Button variant="primary" type="button" disabled={disabled || locked} onClick={() => { if (pendingType && !disabled && !locked) changeType(pendingType); }}>
                      {t("survey.design.confirmType")}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
              <SurveyQuestionSettings
                key={question.id}
                question={question}
                questions={questions}
                onChange={update}
                mode={studioLayout ? "advanced" : "all"}
              />
              </>}
              {issues.length > 0 && (
                <ul className="text-12 text-destructive" aria-label={t("survey.design.configCheck")}>
                  {issues.map((message, issueIndex) => (
                    <li key={`${issueIndex}:${message}`}>{displaySurveyDiagnostic(message, t)}</li>
                  ))}
                </ul>
              )}
              {(!studioLayout || (!locked && !logicTab)) && <div className="grid grid-cols-2 gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:whitespace-normal [&>button]:px-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={index === 0}
                  onClick={() => setMoveBlocked(move(index, index - 1) ? false : "settings")}
                >
                  {t("survey.design.moveUp")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={index === questions.length - 1}
                  onClick={() => setMoveBlocked(move(index, index + 1) ? false : "settings")}
                >
                  {t("survey.design.moveDown")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={full} onClick={() => duplicate(question, index + 1, true)}
                >
                  {t("survey.design.copyQuestion")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => remove(question.id)}
                >
                  {t("survey.design.deleteQuestion")}
                </Button>
              </div>}
              </fieldset>
            </div>
          ) : (
            <div className="space-y-8 p-5">
              {studioLayout && <h2 className="text-16 font-semibold">{t("survey.design.settings")}</h2>}
              <p className="text-13 text-muted-foreground">{studioLayout
                ? locale === "en" ? "Add a question to edit its properties." : "添加题目后在此设置属性。"
                : t("survey.design.emptyDesign")}</p>
            </div>
          )}
        </section>
        </ResponsiveDesignerPanel>
        {preview && !overviewFirst && (
          <div style={studioLayout ? appearanceStyle(appearance) : undefined} data-survey-theme={studioLayout ? cover.theme : undefined}
            className={studioLayout ? cn("relative col-span-full flex min-h-0 min-w-0 flex-col lg:order-2 lg:col-span-1 lg:h-full lg:px-4 xl:px-7",
              appearance && "wx-light text-card-foreground") : "min-w-0"}>
          {toolbar}
          <aside ref={canvasRef} onScroll={studioLayout ? followCanvas : undefined} data-testid={studioLayout ? "survey-designer-canvas-scroll" : undefined}
            aria-label={t("survey.design.livePreview")} className={studioLayout
              ? "survey-scrollbar min-h-0 min-w-0 px-1 pb-8 lg:h-full lg:overflow-y-auto lg:overscroll-y-contain"
              : "min-w-0 space-y-4 rounded-lg border border-border bg-card p-4"}>
            <div role="region" aria-label={t("survey.design.designCanvas")} className={studioLayout ? undefined : "space-y-4"}>
            {studioLayout && <h2 className="sr-only">{t("survey.design.designCanvas")}</h2>}
            {!studioLayout && <div className="sticky top-0 z-10 border-b border-border bg-card py-1.5">{devicePicker}</div>}
            <div
              data-testid="survey-question-drop-zone"
              onDragOver={(event) => {
                if (draggingType && !disabled && !locked) {
                  setDropIndex(dropTarget(event).position);
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                const type = event.dataTransfer.getData("application/x-survey-question-type") as DisplayType;
                if (type && type === draggingType) {
                  const target = dropTarget(event);
                  add(type, target.position, target.chapterId);
                }
                setDropIndex(undefined);
                setDraggingType(null);
              }}
              className={`mx-auto min-h-80 pb-5 ${studioLayout ? "space-y-4" : "space-y-2 rounded-lg border border-border bg-card shadow-sm"} ${draggingType ? "ring-2 ring-ring" : ""} ${previewDevice === "mobile" ? "max-w-sm" : previewDevice === "tablet" ? "max-w-2xl" : "w-full max-w-4xl"}`}
            >
              {studioLayout && <section aria-label={t("survey.design.cover")}
                className={cn("relative overflow-hidden rounded-xl border border-border px-5 py-5 sm:px-9 sm:py-6", coverBackground(cover))}>
                <SurveyLogo logo={cover.logo} />
                <CoverBody appearance={cover}>
                  <h2 className="w-full min-w-0 break-words text-20 font-semibold tracking-tight sm:text-24">
                    {onTitleChange && !locked ? <InlineEditContext.Provider value={null}>
                      <InlineQuestionText value={surveyTitle ?? ""} onChange={onTitleChange}
                        label={locale === "en" ? "Survey cover title" : "问卷封面标题"} placeholder={t("survey.design.untitledSurvey")}
                        className="text-20 font-semibold sm:text-24" disabled={disabled} />
                    </InlineEditContext.Provider> : surveyTitle || t("survey.design.untitledSurvey")}
                  </h2>
                </CoverBody>
              </section>}
              {studioLayout && !locked && questions.length === 0 && (
                <div className="rounded-xl border border-border bg-card px-4 py-9 text-center">
                  <p className="text-16 font-semibold">{locale === "en" ? "Add the first question" : "添加第一道题目"}</p>
                  <Button type="button" className="mt-4" variant="primary" disabled={disabled} onClick={() => openPicker()}>
                    <Plus aria-hidden className="size-4" />{locale === "en" ? "Choose a question type" : "选择题型"}
                  </Button>
                  <div className="mt-4 flex flex-wrap justify-center gap-1">
                    {(["single", "multi", "short", "rating"] as const).map(type => {
                      const Icon = questionTypeIcons[type];
                      return <Button type="button" key={type} data-testid={`quick-add-${type}`} variant="ghost" size="sm"
                        disabled={disabled} onClick={() => add(type)}>
                        <Icon aria-hidden className="size-4" />{t("survey.design.quickAdd", { type: typeLabel(type) })}
                      </Button>;
                    })}
                  </div>
                </div>
              )}
              {(studioLayout ? questions : visibleSurveyQuestions(questions, answers)).map((q, questionIndex) => {
                const kind = q.config?.preset ?? q.type;
                const Icon = questionTypeIcons[kind];
                const active = q.id === question?.id;
                const chapter = chapters.indexOf(q);
                return <React.Fragment key={`${q.id}-${kind}`}>
                  {studioLayout && chapter >= 0 && (q.chapterId !== "general" || questionIndex > 0) &&
                    <div className="flex min-w-0 items-center gap-2 px-0.5 pt-2">
                      <span className="shrink-0 text-12 font-semibold tabular-nums text-accent-foreground">{String(chapter + 1).padStart(2, "0")}</span>
                      <h3 className="min-w-0 break-words text-13 font-medium">{q.chapterId && q.chapterId !== "general" ? q.chapterId : t("survey.design.ungrouped")}</h3>
                      <span className="min-w-6 flex-1 border-b border-border" />
                    </div>}
                  <section data-survey-question-id={studioLayout ? q.id : undefined} tabIndex={studioLayout ? -1 : undefined}
                    aria-current={studioLayout && q.id === question?.id ? "true" : undefined}
                    onKeyUp={studioLayout ? event => { if (event.key === "Tab") setId(q.id); } : undefined}
                    onClick={studioLayout ? () => { setId(q.id); setPendingType(undefined); } : undefined}
                    className={studioLayout ? `group min-w-0 scroll-mt-24 rounded-xl border bg-card p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-6 sm:py-4 ${dropIndex === questionIndex ? "border-t-2 border-t-primary" : dropIndex === questions.length && questionIndex === questions.length - 1 ? "border-b-2 border-b-primary" : ""} ${active ? "border-accent-foreground/75 shadow-sm ring-2 ring-accent" : "border-border hover:border-accent-foreground/50"}` : ""}>
                    {studioLayout && <div className="mb-1 flex min-h-8 flex-wrap items-center gap-1.5 text-12 text-muted-foreground">
                      <Icon aria-hidden className="size-3.5 shrink-0" />
                      {typeLabel(kind)}
                      {q.required && <span className="rounded-control bg-accent px-1.5 py-0.5 text-11 text-accent-foreground">{t("survey.design.required")}</span>}
                      {!!(q.config?.jumpTo?.length || q.config?.visibleWhen?.length) && (
                        <GitBranch aria-label={t("survey.design.filterLogic")} className="size-3.5 text-accent-foreground" />
                      )}
                      {!locked && (
                        <div aria-label={t("survey.design.questionActions", { index: questionIndex + 1 })}
                          className={`ml-auto flex flex-wrap items-center justify-end ${active ? "" : "invisible transition-colors group-hover:visible group-focus-within:visible"}`}>
                          {([
                            { key: "addAfter", icon: Plus, blocked: full, run: () => openPicker(q) },
                            { key: "moveUpOrdinal", icon: ArrowUp, blocked: !questionIndex,
                              run: () => setMoveBlocked(move(questionIndex, questionIndex - 1) ? false : "canvas") },
                            { key: "moveDownOrdinal", icon: ArrowDown, blocked: questionIndex === questions.length - 1,
                              run: () => setMoveBlocked(move(questionIndex, questionIndex + 1) ? false : "canvas") },
                            { key: "copyOrdinal", icon: Copy, blocked: full, run: () => duplicate(q, questionIndex + 1) },
                            { key: "deleteOrdinal", icon: Trash2, run: () => remove(q.id) },
                          ] as const).map(action => {
                            const label = t(`survey.design.${action.key}`, { index: questionIndex + 1 });
                            return <Button key={action.key} type="button" size="icon" variant="ghost"
                              title={label} aria-label={label} disabled={disabled || ("blocked" in action && action.blocked)}
                              onClick={event => { event.stopPropagation(); action.run(); }}>
                              <action.icon aria-hidden className="size-4" />
                            </Button>;
                          })}
                        </div>
                      )}
                    </div>}
                    {studioLayout && <div className="flex items-start gap-1">
                      <span className="shrink-0 whitespace-nowrap pt-2 text-13 font-semibold tabular-nums text-accent-foreground">Q{String(questionIndex + 1).padStart(2, "0")}</span>
                      <InlineQuestionText key={`${q.id}-title`} label={t("survey.design.content")} editLabel={t("survey.design.editQuestionTitle", { index: questionIndex + 1, title: q.title || t("survey.design.untitledQuestion") })} multiline disabled={locked || disabled}
                        className="min-w-0 flex-1 text-16 font-semibold" value={q.title} onSelect={() => { setId(q.id); setPendingType(undefined); }} onChange={(title) => update({ ...q, title })} />
                    </div>}
                    {studioLayout && ["single", "multi", "dropdown"].includes(q.type) ? (
                      <fieldset disabled={locked || disabled} className="min-w-0 text-13" aria-label={t("survey.design.editQuestion", { index: questionIndex + 1 })}>
                        <SurveyQuestionSettings
                          key={`${q.id}-inline-content`}
                          question={q}
                          questions={questions}
                          onChange={update}
                          mode="content"
                          showDescription={!!q.config?.description || (active && !locked)}
                          showTools={active && !locked}
                          inline
                        />
                      </fieldset>
                    ) : (
                      <div className={studioLayout ? "min-w-0 space-y-2" : ""}>
                      {studioLayout && (!!q.config?.description || (active && !locked)) && <InlineQuestionText key={`${q.id}-description`} label={t("survey.design.description")} placeholder={t("survey.design.addDescription")} multiline disabled={locked || disabled}
                        className="min-h-7 text-12 text-muted-foreground" value={q.config?.description ?? ""} onChange={(description) => update({ ...q, config: { ...q.config, description } })} />}
                      <SurveyQuestionRenderer
                        question={q}
                        showTitle={!studioLayout}
                        showDescription={!studioLayout}
                        value={answers[q.id]}
                        onChange={(value) => setAnswers((current) => ({ ...current, [q.id]: value }))}
                      />
                      {studioLayout && q.id === question?.id && !locked && <details className="text-12 text-muted-foreground"><summary className="cursor-pointer py-2">{t("survey.design.editContent")}</summary>
                        <SurveyQuestionSettings question={q} questions={questions} onChange={update} mode="content" inline showDescription={false} />
                      </details>}
                      </div>
                    )}
                    {studioLayout && !!q.config?.jumpTo?.length && (
                      <div className="mt-3 flex min-w-0 flex-wrap gap-2">
                        {q.config.jumpTo.map((rule, i) => {
                          const option = surveyChoices(q).find(choice => choice.id === rule.optionId);
                          const target = questions.find(item => item.id === rule.targetId);
                          if (!option || !target) return null;
                          const ordinal = `Q${String(target.order).padStart(2, "0")}`;
                          return <button type="button" key={i} disabled={disabled}
                            className="flex min-h-8 min-w-0 max-w-full items-center gap-1 rounded-control bg-accent px-2 text-12 text-accent-foreground transition-colors hover:underline"
                            title={target.title} onClick={event => { event.stopPropagation(); selectQuestion(target); }}>
                            <CornerDownRight aria-hidden className="size-3.5 shrink-0" />
                            <span className="truncate">{locale === "en" ? `“${option.label}” → ${ordinal}` : `选择「${option.label}」跳至 ${ordinal}`}</span>
                          </button>;
                        })}
                      </div>
                    )}
                  </section>
                </React.Fragment>;
              })}
              {studioLayout && !locked && questions.length > 0 && (
                <Button type="button" variant="outline" className="w-full border-dashed text-accent-foreground"
                  disabled={disabled || full} onClick={() => openPicker(questions.at(-1))}>
                  <Plus aria-hidden className="size-4" />{locale === "en" ? "Append a question" : "在末尾添加题目"}
                </Button>
              )}
            </div>
            </div>
          </aside>
          </div>
        )}
      </div>
    </div>
    </InlineEditContext.Provider>
  );
}
