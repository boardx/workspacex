"use client";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Title as DialogTitle } from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  ChevronRight,
  Mic,
  BookOpen,
  Folder,
  ChevronDown,
  Undo2,
  ShieldCheck,
  Sparkles,
  Tag,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { tagInputLimits, interview } from "@repo/contracts";
import { TagInput, commitDraft } from "@/components/ui/tag-input";
import { withProjectId } from "@/components/project/project-breadcrumb";
import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import {
  createDigitalInterviewDraft,
  type DigitalInterviewWorkflowView,
  type InterviewScope,
} from "@/lib/itv-guest-runtime";
import { NameSuggestions, moveChoice } from "./start-suggestions";
import { studioScope, putStudio, type StudioRecord } from "./studio-store";
import type { StudioData } from "./studio-types";
import "./studio.css";
import "./start.css";

const emptyTags = new Map<string, number>();
const limits = tagInputLimits(interview.DigitalInterviewStudioCard.shape.data.shape.tags);
export type StartProps = {
  preferredMode?: StudioData["mode"];
  projectId?: string | null;
  escapeRef?: React.Ref<() => void>;
  knownNames?: readonly string[];
  knownTags?: ReadonlyMap<string, number>;
  expertId?: string;
  back: () => void;
  identity?: DigitalInterviewWorkflowView;
  started?: (record: StudioRecord) => void;
  onBusy?: (busy: boolean) => void;
};

export function Start({
  projectId = null,
  preferredMode,
  knownTags = emptyTags,
  knownNames = [],
  escapeRef,
  expertId,
  back,
  identity,
  started,
  onBusy,
}: StartProps) {
  const { t, locale } = useI18n();
  const examples = [
    { title: t("itv.start.inviteTitle"), topic: t("itv.start.invite") },
    { title: t("itv.start.purchaseTitle"), topic: t("itv.start.purchase") },
    { title: t("itv.start.renewalTitle"), topic: t("itv.start.renewal") },
  ];
  const router = useRouter();
  const scopeKey = studioScope(useOptionalSession()?.session);
  const [manualName, setManualName] = React.useState<string | null>(identity?.name ?? null);
  const [prior, setPrior] = React.useState<string | null>();
  const goal = React.useRef<HTMLTextAreaElement>(null);
  const leave = React.useRef<HTMLDialogElement>(null);
  const replace = React.useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = React.useState("");
  const [popup, setPopup] = React.useState<"examples" | "names" | "tags" | null>(null);
  const nameContext = JSON.stringify([projectId, scopeKey, locale]);
  const [requestedContext, setRequestedContext] = React.useState<string>();
  const namesOpen = popup === "names" && requestedContext === nameContext;
  React.useEffect(() => {
    if (popup === "names" && !namesOpen) setPopup(null);
  }, [namesOpen, popup]);
  const root = React.useRef<HTMLDivElement>(null);
  const [missing, setMissing] = React.useState(false);
  const [tags, setTags] = React.useState<readonly string[]>(identity?.tags ?? []);
  const [brief, setBrief] = React.useState(identity?.topic ?? "");
  const [tagDraft, setTagDraft] = React.useState("");
  const [saving, setSaving] = React.useState<StudioData["mode"]>();
  const busy = !!saving;
  const savingNow = React.useRef(false);
  // Keep the fallback derived until the user edits the title or accepts a suggestion.
  const topic = brief.trim();
  const defaultName =
    examples.find((e) => e.topic === topic)?.title ??
    (
      topic
        .split(/[。！？!?\n]/u)
        .find((s) => s.trim())
        ?.trim() || topic
    )
      .slice(0, 60)
      .replace(/[\uD800-\uDBFF]$/u, "");
  const name = manualName ?? defaultName;
  const invalidName = manualName !== null && !name.trim();
  const duplicate =
    !!name.trim() && knownNames.some((n) => n.trim().toLowerCase() === name.trim().toLowerCase());
  const [error, setError] = React.useState<"itv.start.conflict" | "itv.start.saveFailed">();
  const [failure, setFailure] = React.useState<import("@/lib/i18n/messages").MessageKey>();
  const message = failure ? t("itv.create.failure", { detail: t(failure) }) : error ? t(error) : "";
  const [pendingId, setPendingId] = React.useState(identity?.interviewId);
  const [restore, setRestore] = React.useState<string | null>(null);
  const attempt = React.useRef<{
    fingerprint: string;
    requestId: string;
  } | null>(null);
  const errorRef = React.useRef<HTMLParagraphElement>(null);
  const nameInput = React.useRef<HTMLInputElement>(null);
  const locked = busy || !!pendingId;
  const clearFailure = () => {
    setError(undefined);
    setFailure(undefined);
  };
  const updateTopic = (value: string, allowUndo = false) => {
    if (popup === "names") setPopup(null);
    setRestore(allowUndo ? brief : null);
    setBrief(value);
    setMissing(false);
    clearFailure();
  };
  const applyExample = (value: string) => {
    setPopup(null);
    updateTopic(value, true);
    goal.current?.focus();
  };
  const closePanel = (escape = false) => {
    if (popup === "tags") {
      if (!escape) setTags(commitDraft(tags, tagDraft, limits));
      setTagDraft("");
    }
    if (escape)
      root.current
        ?.querySelector<HTMLButtonElement>('[data-panel="' + popup + '"][aria-expanded=true]')
        ?.focus();
    setPopup(null);
  };
  const closeOutside = (event: React.SyntheticEvent) => {
    if (popup && event.target instanceof Element && !event.target.closest('[data-panel="' + popup + '"]'))
      closePanel();
  };
  React.useEffect(() => {
    if (popup === "examples") root.current?.querySelector<HTMLButtonElement>(".samples button")?.focus();
    if (popup === "tags")
      root.current?.querySelector<HTMLInputElement>(".label-popup input:not(:disabled)")?.focus();
  }, [popup]);
  React.useEffect(() => {
    if (message) errorRef.current?.focus();
  }, [message]);
  const cancel = () => {
    if (busy) return;
    if (
      name !== (identity?.name ?? "") ||
      brief !== (identity?.topic ?? "") ||
      tagDraft ||
      (!identity && tags.length)
    )
      return leave.current?.showModal();
    back();
  };
  const escape = () => {
    if (leave.current?.open) leave.current.close();
    else if (replace.current?.open) replace.current.close();
    else if (popup) closePanel(true);
    else cancel();
  };
  React.useImperativeHandle(escapeRef, () => escape);
  const validateTopic = () => {
    if (topic) return true;
    setMissing(true);
    goal.current?.focus();
    return false;
  };
  async function launch(mode: StudioData["mode"]) {
    if (savingNow.current || !validateTopic()) return;
    if (invalidName) return nameInput.current?.focus();
    setPopup(null);
    const chosen = identity?.tags ?? commitDraft(tags, tagDraft, limits);
    const scope: InterviewScope = projectId
      ? { kind: "project", projectId, researchProjectId: null }
      : { kind: "none", projectId: null, researchProjectId: null };
    const payload = { name: name.trim(), tags: [...chosen], scope };
    const fingerprint = JSON.stringify(payload);
    if (attempt.current?.fingerprint !== fingerprint)
      attempt.current = { fingerprint, requestId: crypto.randomUUID() };
    savingNow.current = true;
    setSaving(mode);
    onBusy?.(true);
    clearFailure();
    let id = pendingId;
    try {
      if (!id) {
        const created = await createDigitalInterviewDraft({
          ...payload,
          requestId: attempt.current.requestId,
        });
        id = created.interviewId;
        // A retry may change the topic, but the draft metadata has already been persisted.
        setManualName(payload.name);
        setTags(payload.tags);
        setTagDraft("");
        setPendingId(id);
      }
      const data: StudioData = {
        title: name.trim(),
        brief: brief.trim(),
        mode,
        tags: [...chosen],
        stage: mode + "-people",
        payload: mode === "sim" && expertId ? { expertId } : {},
        summary: { people: 0, total: 0, done: 0, recordings: 0, roster: "" },
      };
      const record = await putStudio(scopeKey, id, 0, data);
      if (started) started(record);
      else router.push(withProjectId("/itv/" + encodeURIComponent(id) + "/setup", projectId));
    } catch (cause) {
      savingNow.current = false;
      setSaving(undefined);
      onBusy?.(false);
      if (cause instanceof ApiError && cause.status === 409) {
        setError("itv.start.conflict");
        return;
      }
      if (id) {
        setError("itv.start.saveFailed");
        return;
      }
      const detail =
        cause instanceof ApiError && cause.status === 401
          ? "itv.create.error.expired"
          : cause instanceof ApiError && cause.status === 403
            ? "itv.create.error.forbidden"
            : cause instanceof ApiError && [400, 422].includes(cause.status)
              ? "itv.create.error.invalid"
              : "itv.create.error.unavailable";
      setFailure(detail);
    }
  }
  return (
    <div className="itv-studio">
      <div
        className="v2 hub composer"
        ref={root}
        data-testid="screen-start"
        onPointerDownCapture={closeOutside}
        onFocusCapture={closeOutside}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.defaultPrevented) return;
          if (event.key === "Escape" && !escapeRef && !leave.current?.open && !replace.current?.open) {
            event.preventDefault();
            escape();
          }
          if (
            event.key === "Enter" &&
            (event.metaKey || event.ctrlKey) &&
            !popup &&
            !leave.current?.open &&
            !replace.current?.open
          ) {
            event.preventDefault();
            if (invalidName) nameInput.current?.focus();
            else if (validateTopic())
              root.current
                ?.querySelector<HTMLButtonElement>(
                  preferredMode ? ".routes .preferred button" : ".routes button",
                )
                ?.focus();
          }
        }}
      >
        <header>
          <div className="brand">
            <Image src="/favicon-32x32.png" alt="" width={27} height={27} />
            WorkspaceX
          </div>
          <span className="head-divider" />
          <Button
            variant="ghost"
            className="backlink"
            data-testid="cancel-start"
            disabled={busy}
            onClick={cancel}
          >
            <ArrowLeft />
            {expertId ? t("itv.experts.back") : t("itv.back")}
          </Button>
          <div className="where" data-testid="itv-create-scope">
            <Folder />
            <span>{projectId ? t("itv.create.project") : t("itv.create.independent")}</span>
          </div>
        </header>
        <main>
          <div className="composer-title">
            {identity ? (
              <h1>{t("itv.start.design")}</h1>
            ) : (
              <DialogTitle asChild>
                <h1>{t("itv.new")}</h1>
              </DialogTitle>
            )}
            {scopeKey === "guest" && <small className="carry">{t("itv.start.guest")}</small>}
          </div>
          <div className="field-line">
            <Label htmlFor="itv-topic">{t("itv.brief.topic")}</Label>
            <div className="pop-base">
              <Button
                variant="ghost"
                className="tool"
                disabled={busy}
                data-testid="use-example"
                data-panel="examples"
                aria-expanded={popup === "examples"}
                aria-controls={popup === "examples" ? "samples" : undefined}
                onClick={() => setPopup(popup === "examples" ? null : "examples")}
              >
                <BookOpen />
                {t("itv.start.examples")}
                <ChevronDown />
              </Button>
              {popup === "examples" && (
                <div
                  className="popup samples"
                  data-panel="examples"
                  id="samples"
                  role="group"
                  aria-label={t("itv.start.examples")}
                  onKeyDown={moveChoice}
                >
                  {examples.map(({ title, topic: value }, index) => (
                    <Button
                      key={title}
                      variant="ghost"
                      data-testid={"sample-" + index}
                      onClick={() => {
                        setPopup(null);
                        if (topic && brief !== value) {
                          setSelected(value);
                          replace.current?.showModal();
                        } else applyExample(value);
                      }}
                    >
                      <strong>{title}</strong>
                      <span>{value}</span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className={"writing" + (missing ? " invalid" : "")}>
            <Textarea
              id="itv-topic"
              data-testid="goal"
              aria-keyshortcuts="Control+Enter Meta+Enter"
              ref={goal}
              required
              aria-required
              aria-invalid={missing}
              aria-describedby={missing ? "goal-error" : "goal-help"}
              maxLength={65536}
              value={brief}
              disabled={busy}
              onChange={(e) => updateTopic(e.target.value)}
              placeholder={t("itv.start.hint")}
            />
            <div className="editbar">
              {restore !== null && (
                <Button
                  variant="ghost"
                  className="tool"
                  data-testid="undo"
                  disabled={busy}
                  onClick={() => {
                    updateTopic(restore);
                    goal.current?.focus();
                  }}
                >
                  <Undo2 />
                  {restore ? t("itv.start.restore") : t("itv.start.undo")}
                </Button>
              )}
              {brief.length > 0 && <small>{brief.length} / 65536</small>}
              {brief && (
                <Button
                  variant="ghost"
                  className="tool"
                  data-testid="clear"
                  disabled={busy}
                  onClick={() => applyExample("")}
                >
                  {t("itv.start.clear")}
                </Button>
              )}
            </div>
          </div>
          {missing ? (
            <div className="err" role="alert" id="goal-error">
              {t("itv.start.missing")}
            </div>
          ) : (
            <div className="privacy" id="goal-help">
              <ShieldCheck />
              {t("itv.start.privacy")}
            </div>
          )}
          <div className="meta-row">
            <div className="name-field">
              <div className="field-line">
                <Label htmlFor="itv-create-name">{t("itv.create.name")}</Label>
                {!pendingId && (
                  <div className="name-tools">
                    <Button
                      variant="ghost"
                      className="tool propose"
                      disabled={busy}
                      data-panel="names"
                      data-testid="ai-name"
                      aria-expanded={namesOpen}
                      aria-controls={namesOpen ? "name-options" : undefined}
                      onClick={() => {
                        if (!validateTopic()) return;
                        setRequestedContext(nameContext);
                        setPopup(namesOpen ? null : "names");
                      }}
                    >
                      <Sparkles />
                      {t("itv.start.ai")}
                    </Button>
                    {prior !== undefined && (
                      <Button
                        variant="ghost"
                        className="tool"
                        disabled={busy}
                        data-testid="undo-name"
                        onClick={() => {
                          setManualName(prior);
                          setPrior(undefined);
                          nameInput.current?.focus();
                        }}
                      >
                        <Undo2 />
                        {t("itv.start.undo")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <div className={"namebox" + (invalidName ? " invalid" : "")}>
                <Input
                  ref={nameInput}
                  id="itv-create-name"
                  data-testid="itv-create-name"
                  required
                  aria-required
                  disabled={locked}
                  maxLength={60}
                  value={name}
                  onChange={(e) => {
                    setManualName(e.target.value);
                    setPrior(undefined);
                    clearFailure();
                    setPopup(null);
                  }}
                  aria-invalid={invalidName}
                  aria-describedby="itv-create-name-hint"
                  placeholder={t("itv.start.placeholder")}
                />
                {name.length > 0 && <small>{name.length} / 60</small>}
              </div>
              {namesOpen && !locked && (
                <div data-panel="names">
                  <NameSuggestions
                    topic={topic}
                    projectId={projectId}
                    guest={scopeKey === "guest"}
                    choose={(option) => {
                      setPrior(manualName);
                      setManualName(option);
                      setPopup(null);
                      clearFailure();
                      nameInput.current?.focus();
                    }}
                  />
                </div>
              )}
              <div
                id="itv-create-name-hint"
                aria-live="polite"
                className={invalidName ? "err" : "name-hint" + (duplicate ? " duplicate" : "")}
              >
                {invalidName && topic && !locked && (
                  <button
                    type="button"
                    data-testid="sync-name"
                    onClick={() => {
                      setManualName(null);
                      setPrior(undefined);
                      nameInput.current?.focus();
                    }}
                  >
                    {t("itv.start.useTopic")}
                  </button>
                )}
                {invalidName
                  ? t("itv.create.nameRequired")
                  : duplicate && !pendingId
                    ? t("itv.start.duplicate")
                    : t("itv.start.nameHint")}
              </div>
            </div>
            <div className="tags-zone">
              <div className="field-line">
                <Label htmlFor="itv-tags">
                  {t("itv.start.tags")} <span>{t("itv.start.optional")}</span>
                </Label>
              </div>
              <Button
                variant="ghost"
                className="tag-launch"
                disabled={locked}
                data-panel="tags"
                data-testid="open-tags"
                id="itv-tags"
                aria-expanded={popup === "tags"}
                aria-controls={popup === "tags" ? "itv-tags-menu" : undefined}
                onClick={() => (popup === "tags" ? closePanel() : setPopup("tags"))}
              >
                <Tag />
                {tags.length ? (
                  <>
                    <span className="tag-brief">{tags[0]}</span>
                    {tags.length > 1 && <small>+{tags.length - 1}</small>}
                  </>
                ) : (
                  <span>{t("itv.start.addTags")}</span>
                )}
                <ChevronDown />
              </Button>
              {popup === "tags" && (
                <div
                  className="popup label-popup"
                  data-panel="tags"
                  id="itv-tags-menu"
                  role="group"
                  aria-label={t("itv.start.tags")}
                >
                  <div className="pop-title">
                    <strong>{t("itv.start.tags")}</strong>
                    <Button
                      variant="ghost"
                      className="tool"
                      data-testid="done-tags"
                      onClick={() => {
                        closePanel();
                        root.current?.querySelector<HTMLButtonElement>("#itv-tags")?.focus();
                      }}
                    >
                      {t("itv.start.done")}
                    </Button>
                  </div>
                  <TagInput
                    disabled={locked}
                    value={tags}
                    onChange={setTags}
                    draft={tagDraft}
                    onDraftChange={setTagDraft}
                    knownTags={knownTags}
                    noteFor={(count) => t("itv.start.count", { count })}
                    {...limits}
                    testIdPrefix="itv-create-tag"
                  />
                </div>
              )}
            </div>
          </div>

          {message && (
            <p className="err" role="alert" tabIndex={-1} ref={errorRef}>
              {message}
            </p>
          )}
          <section className="decide" aria-labelledby="choose-path">
            <h2 id="choose-path">
              {t("itv.start.mode")} <kbd>Ctrl / ⌘ + Enter</kbd>
            </h2>
            <div className="routes">
              {(["sim", "real"] as const).map((mode) => {
                const sim = mode === "sim";
                const steps = sim
                  ? [
                      t("itv.start.experts"),
                      t("itv.start.questions"),
                      t("itv.start.answers"),
                      t("itv.start.reviewSim"),
                      t("itv.start.report"),
                    ]
                  : [
                      t("itv.start.people"),
                      t("itv.start.guide"),
                      t("itv.start.record"),
                      t("itv.start.reviewReal"),
                      t("itv.start.summary"),
                    ];
                return (
                  <article
                    key={mode}
                    data-testid={"mode-" + mode}
                    className={
                      (sim ? "path ai-path" : "path human-path") +
                      (preferredMode === mode ? " preferred" : "")
                    }
                  >
                    <div className="between">
                      <span className="routeicon">{sim ? <Bot /> : <Mic />}</span>
                      <h3>{sim ? t("itv.start.sim") : t("itv.start.real")}</h3>
                      <span className={"badge " + (sim ? "violet" : "yes")}>
                        {sim ? t("itv.start.simSource") : t("itv.start.realSource")}
                      </span>
                    </div>
                    <p>{sim ? t("itv.start.simInfo") : t("itv.start.realInfo")}</p>
                    {sim && expertId && <div className="carry">{t("itv.start.expert")}</div>}
                    <div className="steps" aria-hidden="true">
                      {steps.map((step, index) => (
                        <React.Fragment key={step}>
                          {index > 0 && <ChevronRight />}
                          <span>{step}</span>
                        </React.Fragment>
                      ))}
                    </div>
                    <Button
                      type="button"
                      className="btn black wide"
                      variant="ghost"
                      onClick={() => void launch(mode)}
                      data-testid={"to-" + mode + "-people"}
                      aria-busy={saving === mode}
                      disabled={busy || invalidName}
                      aria-describedby={invalidName ? "itv-create-name-hint" : undefined}
                    >
                      {saving === mode
                        ? t("itv.create.pending")
                        : sim
                          ? t("itv.start.createSim")
                          : t("itv.start.createReal")}
                      <ArrowRight />
                    </Button>
                  </article>
                );
              })}
            </div>
          </section>
          <p className="recording-note">{t("itv.start.recording")}</p>
          {identity && (
            <Link
              className="btn plain"
              href={withProjectId("/itv/" + encodeURIComponent(identity.interviewId) + "/intake", projectId)}
            >
              {t("itv.start.legacy")}
            </Link>
          )}
        </main>
        <dialog ref={leave} aria-labelledby="exit-title">
          <h2 id="exit-title">{t("itv.start.exit")}</h2>
          <p>{t("itv.start.exitHint")}</p>
          <div>
            <Button variant="ghost" className="thin" onClick={() => leave.current?.close()}>
              {t("itv.start.stay")}
            </Button>
            <Button
              variant="ghost"
              className="go"
              onClick={() => {
                leave.current?.close();
                back();
              }}
            >
              {t("itv.start.leave")}
            </Button>
          </div>
        </dialog>
        <dialog ref={replace} aria-labelledby="replace-title">
          <h2 id="replace-title">{t("itv.start.replaceTitle")}</h2>
          <p>{t("itv.start.replaceHint")}</p>
          <div>
            <Button variant="ghost" className="thin" onClick={() => replace.current?.close()}>
              {t("itv.start.keep")}
            </Button>
            <Button
              variant="ghost"
              className="go"
              data-testid="replace"
              onClick={() => {
                replace.current?.close();
                applyExample(selected);
              }}
            >
              {t("itv.start.replace")}
            </Button>
          </div>
        </dialog>
      </div>
    </div>
  );
}
