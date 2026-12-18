"use client";
import * as React from "react";
import { displaySurveyDiagnostic } from "@/lib/survey/display-diagnostic";
import { revealQuestion, visibleQuestion } from "./designer-viewport";
import { QuestionOutline } from "./question-outline";
import { editedQuestion, keepsChoiceOptions, moveQuestion, planQuestionRemoval } from "./question-operations";
import { DevicePicker, SurveyTrial } from "./survey-trial";
import { useI18n } from "@/lib/i18n/provider";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import { createDisplaySurveyQuestion, surveyQuestionTypeLabel, surveyQuestionTypeDescription } from "@/lib/survey/question-display";
import { ArrowDown, ArrowUp, CalendarDays, Eye, Search, CircleDot, Copy, FileText, Grid2X2, Hash, ImageIcon, ListOrdered, Mail, MapPin, Phone, Plus, Redo2, SquareCheck, Star, Trash2, Undo2, Upload } from "lucide-react";
import {
  SURVEY_QUESTION_TYPES,
  validateSurveyQuestion,
  validateSurveyQuestionLogic,
  visibleSurveyQuestions,
  type SurveyQuestionType,
  type SurveyWorkflowQuestion,
  type SurveyAnswerValue,
} from "@repo/contracts/survey-question-types";
import { surveyQuestionsContentSignature } from "@repo/contracts/survey-source";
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
const questionTypeIcons: Partial<Record<SurveyQuestionType, typeof CircleDot>> = {
  single: CircleDot,
  multi: SquareCheck,
  dropdown: ListOrdered,
  image_single: ImageIcon,
  image_multi: ImageIcon,
  short: FileText,
  open: FileText,
  multiple_text: FileText,
  number: Hash,
  date: CalendarDays,
  email: Mail,
  phone: Phone,
  address: MapPin,
  rating: Star,
  matrix_single: Grid2X2,
  matrix_multi: Grid2X2,
  ranking: ListOrdered,
  file: Upload,
};
export function SurveyQuestionEditor({
  questions,
  onChange,
  locked = false,
  overviewFirst = false,
  selectedQuestionId,
  studioLayout = false,
  disabled = false,
  surveyTitle,
}: {
  questions: SurveyWorkflowQuestion[];
  onChange: (questions: SurveyWorkflowQuestion[]) => void;
  locked?: boolean;
  overviewFirst?: boolean;
  selectedQuestionId?: string | null;
  studioLayout?: boolean;
  disabled?: boolean;
  surveyTitle?: string;
}) {
  const { t, locale } = useI18n();
  const createQuestion = (type: SurveyQuestionType, id: string, order: number) => createDisplaySurveyQuestion(type, id, order, locale, t);
  const typeLabel = (type: SurveyQuestionType) => surveyQuestionTypeLabel(type, t);
  const typeDescription = (type: SurveyQuestionType) => surveyQuestionTypeDescription(type, t);
  const categoryKeys: Record<string, MessageKey> = {"全部": "survey.design.categoryAll", "选择": "survey.design.categoryChoice", "输入": "survey.design.categoryInput", "评分": "survey.design.categoryRating", "矩阵": "survey.design.categoryMatrix", "比较": "survey.design.categoryComparison", "材料": "survey.design.categoryMaterial", "页面元素": "survey.design.categoryPage"};
  const [id, setId] = React.useState(questions[0]?.id);
  const [picking, setPicking] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [outlineOpen, setOutlineOpen] = React.useState(false);
  const outlineSelection = React.useRef<string | null>(null);
  const toolbarRef = React.useRef<HTMLDivElement>(null);
  const settingsRef = React.useRef<HTMLElement>(null);
  const canvasRef = React.useRef<HTMLElement>(null);
  const revealInCanvas = React.useRef<string | null>(null);
  const [outlineSearch, setOutlineSearch] = React.useState("");
  const [undoStack, setUndoStack] = React.useState<SurveyWorkflowQuestion[][]>([]);
  const [redoStack, setRedoStack] = React.useState<SurveyWorkflowQuestion[][]>([]);
  const [category, setCategory] = React.useState("全部");
  const typeControl = React.useRef<HTMLSelectElement>(null);
  const cancelType = React.useRef<HTMLButtonElement>(null);
  const [pendingType, setPendingType] = React.useState<SurveyQuestionType>();
  const [pendingChoice, setPendingChoice] = React.useState<ReturnType<typeof choiceChangePlan>>();
  const inlineBefore = React.useRef<{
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
  const [draggingType, setDraggingType] = React.useState<SurveyQuestionType | null>(null);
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
    inlineBefore.current = undefined;
    setMoveBlocked(false);
  }, [questionsSignature]);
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
    if (outlineOpen || draggingType || pendingType || pendingChoice || removing) return;
    const focused = document.activeElement;
    if (focused?.matches("input, textarea, select, [contenteditable=true]") &&
      (settingsRef.current?.contains(focused) || event.currentTarget.contains(focused))) return;
    const visible = visibleQuestion(event.currentTarget);
    if (visible) setId(visible);
  }
  React.useEffect(() => setMoveBlocked(false), [id]);
  const question = questions.find((q) => q.id === id) ?? questions[0];
  const index = questions.findIndex((q) => q.id === question?.id);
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
    if (recordHistory) {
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
    if (action !== "cancel" || !before || disabled || locked) return;
    setUndoStack(before.undo);
    setRedoStack(before.redo);
    if (surveyQuestionsContentSignature(before.original) !== questionsSignature) emit(before.original);
  };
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
  function add(type: SurveyQuestionType, position = questions.length, chapterId?: string) {
    if (locked || disabled) return;
    const next = createQuestion(type, crypto.randomUUID(), position + 1);
    if (chapterId) next.chapterId = chapterId;
    const items = [...questions];
    items.splice(position, 0, next);
    change(items);
    selectAndReveal(next.id);
    setPicking(false);
  }
  function dropTarget(event: React.DragEvent) {
    const card = (event.target as Element).closest<HTMLElement>("[data-survey-question-id]");
    const index = questions.findIndex(item => item.id === card?.dataset.surveyQuestionId);
    if (!card || index < 0) return { position: questions.length, chapterId: undefined };
    const rect = card.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    return { position: index + Number(after), chapterId: questions[index]!.chapterId };
  }
  function handleToolDragStart(event: React.DragEvent<HTMLButtonElement>, type: SurveyQuestionType) {
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("application/x-survey-question-type", type);
    setDraggingType(type);
  }
  function changeType(type: SurveyQuestionType) {
    if (!question) return;
    if (keepsChoiceOptions(question.type, type)) {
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
    return <SurveyTrial key={questionsSignature} questions={questions} surveyTitle={surveyTitle}
      device={previewDevice} onDevice={setPreviewDevice} onExit={target => {
        restoreTrialFocus.current = !target;
        selectAndReveal(target ?? question?.id);
        setTrialMode(false);
      }} />;
  }
  const openPicker = () => {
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
            </p>
          </div>
          {!locked && (
            <Button
              type="button"
              ref={overviewAdd}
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
  const visibleTypes = picking || studioLayout ? SURVEY_QUESTION_TYPES.filter(
    (item) =>
      (category === "全部" || item.category === category) &&
      `${item.label} ${item.description} ${translate("en", `survey.design.type.${item.type}.label`)} ${translate("en", `survey.design.type.${item.type}.description`)}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  ) : [];
  const showToolbox = studioLayout && !locked;
  const devicePicker = <DevicePicker device={previewDevice} onDevice={device => {
    if (studioLayout && device !== previewDevice) revealInCanvas.current = question?.id ?? null;
    setPreviewDevice(device);
  }} />;
  const panelTitle = t(showToolbox ? "survey.design.toolbox" : "survey.design.outline");
  const outlineContent = <QuestionOutline questions={questions} search={outlineSearch} onSearch={setOutlineSearch}
    activeId={question?.id} studio={studioLayout} editable={studioLayout && !locked && !disabled}
    onChange={change} onMove={move} onSelect={q => {
      setId(q.id);
      setPendingType(undefined);
      if (studioLayout && outlineOpen) {
        outlineSelection.current = q.id;
        setOutlineOpen(false);
      } else if (studioLayout) {
        revealQuestion(canvasRef.current, q.id);
      }
    }} />;
  return (
    <InlineEditContext.Provider value={inlineEdit}>
    <div className={studioLayout ? "relative flex min-h-0 flex-col gap-3 bg-muted/30 px-3 pb-3 sm:px-5 lg:h-full lg:overflow-hidden" : "space-y-5 p-5"}>
      <div ref={toolbarRef} className={studioLayout
        ? "sticky top-0 z-10 -mx-3 grid shrink-0 grid-cols-[1fr_auto] items-center gap-2 border-b border-border bg-card px-3 py-2 sm:-mx-5 sm:px-5 lg:static lg:grid-cols-[1fr_auto_1fr]"
        : "flex flex-wrap items-center justify-between gap-3"}>
        <div className="flex min-w-0 flex-wrap gap-2">
          {studioLayout && <Dialog open={outlineOpen} onOpenChange={setOutlineOpen}>
            <DialogTrigger asChild><Button type="button" variant="outline" className="px-2 sm:px-3" disabled={disabled} aria-expanded={outlineOpen}>
              <ListOrdered aria-hidden className="hidden size-4 min-[360px]:block" />{t("survey.design.outline")}
            </Button></DialogTrigger>
            <DialogContent className="max-h-[80dvh] max-w-lg overflow-y-auto survey-scrollbar" onCloseAutoFocus={(event) => {
              const selected = outlineSelection.current;
              outlineSelection.current = null;
              if (!selected) return;
              if (revealQuestion(canvasRef.current, selected)) event.preventDefault();
            }}>
              <DialogTitle>{t("survey.design.outline")}</DialogTitle>
              <DialogDescription>{t("survey.design.panelHint")}</DialogDescription>
              <fieldset disabled={disabled} className="min-w-0">{outlineContent}</fieldset>
            </DialogContent>
          </Dialog>}
          {studioLayout && !locked && (
            <Button ref={trialTrigger} type="button" variant="outline" className="px-2 sm:px-3" disabled={disabled} onClick={() => setTrialMode(true)}>
              <Eye aria-hidden className="hidden size-4 min-[360px]:block" />{t("survey.design.trySurvey")}
            </Button>
          )}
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
        </div>
        {studioLayout && <div className="order-last col-span-full justify-self-center rounded-control bg-muted p-0.5 lg:order-none lg:col-span-1">{devicePicker}</div>}
        {studioLayout && !locked && (
          <div className="flex justify-end gap-1">
            <Button type="button" variant="ghost" className="px-2" aria-label={t("survey.design.undoLabel")} disabled={disabled || !undoStack.length} onClick={undo}>
              <Undo2 aria-hidden className="size-4" /><span className="hidden sm:inline">{t("survey.design.undo")}</span>
            </Button>
            <Button type="button" variant="ghost" className="px-2" aria-label={t("survey.design.redoLabel")} disabled={disabled || !redoStack.length} onClick={redo}>
              <Redo2 aria-hidden className="size-4" /><span className="hidden sm:inline">{t("survey.design.redo")}</span>
            </Button>
          </div>
        )}
      </div>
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
        className={`grid min-w-0 ${studioLayout && preview ? "grid-cols-2 gap-2 lg:gap-4 lg:h-full lg:min-h-0 lg:flex-1 lg:grid-cols-[14rem_minmax(0,1fr)_17rem] lg:overflow-hidden xl:grid-cols-[16rem_minmax(0,1fr)_19rem]" : preview ? "gap-4 xl:grid-cols-[16rem_minmax(0,1fr)_minmax(0,1fr)]" : "gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]"}`}
      >
        <ResponsiveDesignerPanel title={panelTitle} enabled={showToolbox} disabled={disabled} onCloseAutoFocus={returnFromPanel}>
        <aside data-testid={studioLayout ? "survey-designer-toolbox" : undefined} aria-label={panelTitle}
          className={`relative min-w-0 space-y-5 rounded-lg border border-border bg-card p-3 lg:h-full lg:overflow-y-auto lg:overscroll-y-contain survey-scrollbar ${studioLayout && locked ? "hidden lg:block" : ""}`}>
          {studioLayout && locked && !outlineOpen && (
            <fieldset disabled={disabled} className="min-w-0 space-y-3">
              <h2 className="text-14 font-semibold">{panelTitle}</h2>
              {outlineContent}
            </fieldset>
          )}
          {showToolbox && <section aria-label={t("survey.design.toolbox")} className="space-y-3">
            <div className="sticky -top-3 z-10 -mb-3 bg-card pb-3 pt-1">
            <div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-14 font-semibold">{t("survey.design.toolbox")}</h2><Button type="button" size="sm" variant="ghost" onClick={() => add("short")}>{t("survey.design.addQuestion")}</Button></div>
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" className="h-9 pl-8 text-13" aria-label={t("survey.design.searchTypes")}
                placeholder={t("survey.design.searchTypesHint")} value={search} onChange={event => setSearch(event.target.value)} />
            </div>
            </div>
            {!visibleTypes.length && <p role="status" className="py-3 text-13 text-muted-foreground">{t("survey.design.noMatchingTypes")}</p>}
            {Array.from(new Set(visibleTypes.map(item => item.category))).map(group => <div key={group}>
              <h3 className="mb-2 text-12 font-medium text-muted-foreground">{t(categoryKeys[group]!)}</h3>
              <div className={`grid gap-2 ${locale === "en" ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2" : "grid-cols-2"}`}>
                {visibleTypes.filter(item => item.category === group).map(item => {
                  const Icon = questionTypeIcons[item.type] ?? FileText;
                  return <button
                    key={item.type} type="button" title={typeDescription(item.type)} draggable={!disabled}
                    data-testid={`add-question-${item.type}`}
                    onDragStart={(event) => handleToolDragStart(event, item.type)}
                    onDragEnd={() => { setDraggingType(null); setDropIndex(undefined); }}
                    onClick={() => add(item.type)}
                    className="flex min-h-10 min-w-0 cursor-grab items-center gap-1.5 rounded-md border border-border bg-card px-2 py-2 text-left text-12 font-medium transition-colors hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
                  ><Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{typeLabel(item.type)}</span></button>;
                })}
              </div>
            </div>)}
          </section>}
          {!studioLayout && outlineContent}
          {!locked && !studioLayout && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" aria-expanded={picking} onClick={() => picking ? setPicking(false) : openPicker()}>
                {t("survey.design.addQuestion")}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => add("page_break")}
              >
                {t("survey.design.addSection")}
              </Button>
            </div>
          )}

        </aside>
        </ResponsiveDesignerPanel>
        <ResponsiveDesignerPanel title={t("survey.design.settings")} enabled={studioLayout} disabled={disabled} onCloseAutoFocus={returnFromPanel}>
        <section ref={settingsRef} data-testid={studioLayout ? "survey-designer-settings" : undefined} aria-label={t("survey.design.settings")} className={`min-w-0 space-y-4 ${studioLayout && preview ? 'relative lg:order-3 lg:h-full lg:overflow-y-auto lg:overscroll-y-contain survey-scrollbar' : ''}`}>
          {locked && (
            <p className="rounded-md bg-muted p-3 text-12">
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
                    onClick={() => add(item.type)}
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
            <fieldset
              disabled={locked || disabled}
              className="min-w-0 space-y-4 rounded-lg border border-border bg-card p-4"
            >
              {studioLayout && <div className="border-b border-border pb-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-14 font-semibold">{t("survey.design.settings")}</h2>
                  <span className="rounded-control bg-accent px-2 py-1 text-12 font-medium tabular-nums text-accent-foreground">{String(index + 1).padStart(2, "0")} / {questions.length}</span>
                </div>
                <p className="mt-2 line-clamp-2 break-words text-13 text-muted-foreground" title={question.title}>{question.title || t("survey.design.untitledQuestion")}</p>
              </div>}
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
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-12">
                  {t("survey.design.questionType")}
                  <select
                    ref={typeControl}
                    aria-label={t("survey.design.questionType")}
                    className="mt-1 w-full rounded-md border border-border bg-background p-2"
                    value={question.type}
                    onChange={(event) => {
                      const type = event.target.value as SurveyQuestionType;
                      if (type !== question.type) setPendingType(type);
                    }}
                  >
                    {SURVEY_QUESTION_TYPES.map((item) => (
                      <option key={item.type} value={item.type}>
                        {typeLabel(item.type)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-12">
                  <input
                    type="checkbox"
                    disabled={["description", "page_break"].includes(
                      question.type,
                    )}
                    checked={question.required}
                    onChange={(event) =>
                      update({ ...question, required: event.target.checked })
                    }
                  />
                  {t("survey.design.required")}
                </label>
              </div>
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
                    {pendingType && (keepsChoiceOptions(question.type, pendingType)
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
              {issues.length > 0 && (
                <ul className="text-12 text-destructive" aria-label={t("survey.design.configCheck")}>
                  {issues.map((message, issueIndex) => (
                    <li key={`${issueIndex}:${message}`}>{displaySurveyDiagnostic(message, t)}</li>
                  ))}
                </ul>
              )}
              <div className="grid grid-cols-2 gap-2">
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
                  onClick={() => {
                    const copy = {
                      ...structuredClone(question),
                      id: crypto.randomUUID(),
                      title: t("survey.design.copyTitle", { title: question.title }),
                      provenance: question.provenance
                        ? { ...question.provenance, certifiedAt: undefined }
                        : undefined,
                    };
                    const next = [...questions];
                    next.splice(index + 1, 0, copy);
                    change(next);
                    selectAndReveal(copy.id);
                  }}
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
              </div>
            </fieldset>
          ) : (
            <p className="py-16 text-center text-muted-foreground">
              {t("survey.design.emptyDesign")}
            </p>
          )}
        </section>
        </ResponsiveDesignerPanel>
        {preview && !overviewFirst && (
          <aside ref={canvasRef} onScroll={studioLayout ? followCanvas : undefined} data-testid={studioLayout ? "survey-designer-canvas-scroll" : undefined} aria-label={t("survey.design.livePreview")} className={`min-w-0 space-y-4 bg-muted/30 ${studioLayout ? 'relative col-span-full min-h-0 lg:col-span-1 lg:order-2 lg:h-full lg:overflow-y-auto lg:overscroll-y-contain survey-scrollbar' : 'rounded-lg border border-border bg-card p-4'}`}>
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
                const type = event.dataTransfer.getData("application/x-survey-question-type") as SurveyQuestionType;
                if (type && type === draggingType) {
                  const target = dropTarget(event);
                  add(type, target.position, target.chapterId);
                }
                setDropIndex(undefined);
                setDraggingType(null);
              }}
              className={`mx-auto min-h-80 space-y-2 overflow-hidden rounded-lg border border-border bg-card pb-5 shadow-sm ${draggingType ? "ring-2 ring-ring" : ""} ${previewDevice === "mobile" ? "max-w-sm" : previewDevice === "tablet" ? "max-w-2xl" : "w-full max-w-4xl"}`}
            >
              {studioLayout && <section aria-label={t("survey.design.cover")} className="border-t-4 border-accent-foreground px-4 py-4 text-center sm:px-6">
                <h2 className="break-words text-20 font-semibold tracking-tight sm:text-24">{surveyTitle || t("survey.design.untitledSurvey")}</h2>
              </section>}
              {studioLayout && !locked && questions.length === 0 && (
                <div className="mx-4 rounded-lg border border-dashed border-border bg-muted/30 px-4 py-10 text-center sm:mx-6">
                  <p className="text-14 font-medium">{t("survey.design.emptyDesign")}</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {(["single", "multi", "short", "rating"] as const).map(type => {
                      const Icon = questionTypeIcons[type] ?? FileText;
                      return <Button type="button" key={type} data-testid={`quick-add-${type}`} variant="outline" size="sm"
                        disabled={disabled} onClick={() => add(type)}>
                        <Icon aria-hidden className="size-4" />{t("survey.design.quickAdd", { type: typeLabel(type) })}
                      </Button>;
                    })}
                  </div>
                </div>
              )}
              {(studioLayout ? questions : visibleSurveyQuestions(questions, answers)).map((q, questionIndex) => (
                <React.Fragment key={`${q.id}-${q.type}`}>
                  {studioLayout && (q.chapterId !== "general" || questionIndex > 0) && (questionIndex === 0 || questions[questionIndex - 1]?.chapterId !== q.chapterId) &&
                    <div className="mx-6 flex items-center justify-between gap-3 border-b border-border px-2 py-3">
                      <h3 className="text-16 font-semibold">{q.chapterId && q.chapterId !== "general" ? q.chapterId : t("survey.design.ungrouped")}</h3>
                      <span className="shrink-0 text-11 text-muted-foreground">
                        {t("survey.design.chapterCount", { count: questions.filter((item) => item.chapterId === q.chapterId).length })}
                      </span>
                    </div>}
                  <section data-survey-question-id={studioLayout ? q.id : undefined} tabIndex={studioLayout ? -1 : undefined}
                    aria-current={studioLayout && q.id === question?.id ? "true" : undefined}
                    onKeyUp={studioLayout ? event => { if (event.key === "Tab") setId(q.id); } : undefined}
                    onClick={studioLayout ? () => { setId(q.id); setPendingType(undefined); } : undefined} className={studioLayout ? `group scroll-mt-24 border-l-4 px-2 py-3 transition-colors sm:px-4 ${dropIndex === questionIndex ? "border-t-2 border-t-primary" : dropIndex === questions.length && questionIndex === questions.length - 1 ? "border-b-2 border-b-primary" : ""} ${q.id === question?.id ? "border-accent-foreground bg-accent/40" : "border-transparent hover:bg-muted/40"}` : ""}>
                    {studioLayout && <div className="flex items-start gap-1">
                      <span aria-hidden="true" className="min-w-4 shrink-0 pt-2 text-destructive">{q.required ? "*" : ""}</span>
                      <span className="shrink-0 whitespace-nowrap pt-2 text-16 font-semibold tabular-nums">{String(questionIndex + 1).padStart(2, "0")}</span>
                      <InlineQuestionText key={`${q.id}-title`} label={t("survey.design.content")} editLabel={t("survey.design.editQuestionTitle", { index: questionIndex + 1, title: q.title || t("survey.design.untitledQuestion") })} multiline disabled={locked || disabled}
                        className="min-w-0 flex-1 text-16 font-medium" value={q.title} onSelect={() => { setId(q.id); setPendingType(undefined); }} onChange={(title) => update({ ...q, title })} />
                    </div>}
                    {studioLayout && ["single", "multi", "dropdown"].includes(q.type) ? (
                      <fieldset disabled={locked || disabled} className="min-w-0 pl-4 text-13 sm:pl-10" aria-label={t("survey.design.editQuestion", { index: questionIndex + 1 })}>
                        <SurveyQuestionSettings
                          key={`${q.id}-inline-content`}
                          question={q}
                          questions={questions}
                          onChange={update}
                          mode="content"
                          inline
                        />
                      </fieldset>
                    ) : (
                      <div className={studioLayout ? "min-w-0 space-y-2 pl-4 sm:pl-10" : ""}>
                      {studioLayout && <InlineQuestionText key={`${q.id}-description`} label={t("survey.design.description")} placeholder={t("survey.design.addDescription")} multiline disabled={locked || disabled}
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
                    {studioLayout && !locked && <div aria-label={t("survey.design.questionActions", { index: questionIndex + 1 })} className={`mt-3 flex flex-wrap justify-end gap-1 ${q.id === question?.id ? "" : "invisible group-hover:visible group-focus-within:visible"}`}>
                      <Button type="button" size="icon" variant="ghost" aria-label={t("survey.design.addAfter", { index: questionIndex + 1 })} disabled={disabled} onClick={(event) => { event.stopPropagation(); add("short", questionIndex + 1, q.chapterId); }}><Plus className="size-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label={t("survey.design.copyOrdinal", { index: questionIndex + 1 })} disabled={disabled} onClick={(event) => { event.stopPropagation(); const copy = { ...structuredClone(q), id: crypto.randomUUID(), provenance: q.provenance ? { ...q.provenance, certifiedAt: undefined } : undefined }; const all = [...questions]; all.splice(questionIndex + 1, 0, copy); change(all); selectAndReveal(copy.id); }}><Copy className="size-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label={t("survey.design.moveUpOrdinal", { index: questionIndex + 1 })} disabled={disabled || questionIndex === 0} onClick={(event) => { event.stopPropagation(); setMoveBlocked(move(questionIndex, questionIndex - 1) ? false : "canvas"); }}><ArrowUp className="size-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label={t("survey.design.moveDownOrdinal", { index: questionIndex + 1 })} disabled={disabled || questionIndex === questions.length - 1} onClick={(event) => { event.stopPropagation(); setMoveBlocked(move(questionIndex, questionIndex + 1) ? false : "canvas"); }}><ArrowDown className="size-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label={t("survey.design.deleteOrdinal", { index: questionIndex + 1 })} disabled={disabled} onClick={(event) => { event.stopPropagation(); remove(q.id); }}><Trash2 className="size-4" /></Button>
                    </div>}
                  </section>
                </React.Fragment>
              ))}
            </div>
            </div>
          </aside>
        )}
      </div>
    </div>
    </InlineEditContext.Provider>
  );
}
