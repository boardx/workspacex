"use client";
import * as React from "react";
import Link from "next/link";
import { Title as DialogTitle } from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Bot, ChevronRight, Mic, BookOpen } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { tagInputLimits, interview } from "@repo/contracts";
import { TagField, commitDraft } from "@/components/ui/tag-input";
import { withProjectId } from "@/components/project/project-breadcrumb";
import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import {
  createDigitalInterviewDraft,
  type DigitalInterviewWorkflowView,
  type InterviewScope,
} from "@/lib/itv-guest-runtime";
import { StudioHeader } from "./studio-header";
import { studioScope, putStudio, type StudioRecord } from "./studio-store";
import type { StudioData } from "./studio-types";
import "./studio.css";

const limits = tagInputLimits(interview.DigitalInterviewDraftInput.shape.tags);
export type StartProps = {
  projectId?: string | null;
  knownTags?: ReadonlyMap<string, number>;
  expertId?: string;
  back: () => void;
  identity?: DigitalInterviewWorkflowView;
  started?: (record: StudioRecord) => void;
  onBusy?: (busy: boolean) => void;
};

export function Start({
  projectId = null,
  knownTags,
  expertId,
  back,
  identity,
  started,
  onBusy,
}: StartProps) {
  const { t } = useI18n();
  const router = useRouter();
  const scopeKey = studioScope(useOptionalSession()?.session);
  const [name, setName] = React.useState(identity?.name ?? t("itv.create.untitled"));
  const original = React.useRef(name),
    goal = React.useRef<HTMLTextAreaElement>(null),
    leave = React.useRef<HTMLDialogElement>(null);
  const [missing, setMissing] = React.useState(false);
  const [tags, setTags] = React.useState<readonly string[]>(identity?.tags ?? []);
  const [brief, setBrief] = React.useState(identity?.topic ?? "");
  const [tagDraft, setTagDraft] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [failure, setFailure] = React.useState<import("@/lib/i18n/messages").MessageKey>();
  const message = failure ? t("itv.create.failure", { detail: t(failure) }) : error;
  const [pendingId, setPendingId] = React.useState(identity?.interviewId);
  const [restore, setRestore] = React.useState<string | null>(null);
  const attempt = React.useRef<{
    fingerprint: string;
    requestId: string;
  } | null>(null);
  const errorRef = React.useRef<HTMLParagraphElement>(null);
  const nameInput = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (identity) nameInput.current?.blur();
  }, [identity]);
  React.useEffect(() => {
    if (message) errorRef.current?.focus();
  }, [message]);
  const cancel = () => {
    if (busy) return;
    if (
      name !== original.current ||
      brief !== (identity?.topic ?? "") ||
      tagDraft ||
      (!identity && tags.length)
    )
      return leave.current?.showModal();
    back();
  };
  async function launch(mode: StudioData["mode"]) {
    if (busy || !name.trim()) return;
    setFailure(undefined);
    if (!brief.trim()) {
      setMissing(true);
      goal.current?.focus();
      return;
    }
    const chosen = identity?.tags ?? commitDraft(tags, tagDraft, limits);
    const scope: InterviewScope = projectId
      ? { kind: "project", projectId, researchProjectId: null }
      : { kind: "none", projectId: null, researchProjectId: null };
    const payload = { name: name.trim(), tags: [...chosen], scope };
    const fingerprint = JSON.stringify(payload);
    if (attempt.current?.fingerprint !== fingerprint)
      attempt.current = { fingerprint, requestId: crypto.randomUUID() };
    setBusy(true);
    onBusy?.(true);
    setError("");
    let id = pendingId;
    try {
      if (!id) {
        const created = await createDigitalInterviewDraft({
          ...payload,
          requestId: attempt.current.requestId,
        });
        id = created.interviewId;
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
      setBusy(false);
      onBusy?.(false);
      if (cause instanceof ApiError && cause.status === 409) {
        setError("此访谈已有保存的内容，请从历史访谈重新打开。");
        return;
      }
      if (id) {
        setError("访谈已创建，工作区保存失败。请重试，或从历史访谈继续设置。");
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
      <div className="v2 hub start" data-testid="screen-start">
        <StudioHeader
          title={identity?.name ?? t("itv.new")}
          back={cancel}
          status={
            <small data-testid="itv-create-scope">
              {projectId ? t("itv.create.project") : t("itv.create.independent")}
            </small>
          }
        />
        <div className="newform">
          <dialog className="exit-check" ref={leave} aria-label="放弃编辑">
            <h2>放弃尚未保存的内容？</h2>
            <p>返回后，本次填写的内容将丢失。</p>
            <div className="row">
              <button className="btn thin" onClick={() => leave.current?.close()}>
                继续编辑
              </button>
              <button
                className="btn black"
                onClick={() => {
                  leave.current?.close();
                  back();
                }}
              >
                放弃并返回
              </button>
            </div>
          </dialog>
          <Button
            variant="ghost"
            data-testid="cancel-start"
            className="btn plain backhome"
            disabled={busy}
            onClick={cancel}
          >
            <ArrowLeft />
            返回{expertId ? "专家列表" : "历史访谈"}
          </Button>
          <div className="between">
            {identity ? (
              <h1>访谈设计</h1>
            ) : (
              <DialogTitle asChild>
                <h1>{t("itv.new")}</h1>
              </DialogTitle>
            )}
            <Button
              variant="ghost"
              className="btn thin"
              disabled={busy}
              onClick={() => {
                setMissing(false);
                if (restore !== null) {
                  setBrief(restore);
                  setRestore(null);
                } else {
                  setRestore(brief);
                  setBrief(
                    "回顾新团队第一次邀请成员的经历，找出用户在哪一步停下、担心什么，以及怎样判断改进是否有效。",
                  );
                }
                setError("");
              }}
            >
              <BookOpen />
              {restore !== null ? "恢复原文" : "填入目标示例"}
            </Button>
          </div>
          <div className="setup">
            <div className="twofields">
              <div>
                <div className="label-line">
                  <Label htmlFor="itv-create-name">{t("itv.create.name")}</Label>
                  <small>{pendingId ? "" : name.length + " / 60"}</small>
                </div>
                <Input
                  id="itv-create-name"
                  disabled={busy || !!pendingId}
                  ref={nameInput}
                  data-testid="itv-create-name"
                  maxLength={60}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError("");
                  }}
                  aria-required
                  aria-invalid={!name.trim()}
                  aria-describedby={!name.trim() ? "itv-create-name-hint" : undefined}
                  placeholder={t("itv.create.placeholder")}
                />
                {!name.trim() && (
                  <small className="error" id="itv-create-name-hint">
                    {t("itv.create.nameRequired")}
                  </small>
                )}
              </div>
              <TagField
                disabled={busy || !!pendingId}
                value={tags}
                onChange={setTags}
                draft={tagDraft}
                onDraftChange={setTagDraft}
                knownTags={knownTags}
                label={t("itv.create.tags")}
                {...limits}
                testIdPrefix="itv-create-tag"
              />
            </div>
            <label>
              研究目标 <small>必填</small>
              <Textarea
                data-testid="goal"
                aria-label="研究目标"
                aria-required
                ref={goal}
                aria-invalid={missing}
                aria-describedby={missing ? "goal-help goal-error" : "goal-help"}
                maxLength={65536}
                value={brief}
                disabled={busy}
                onChange={(e) => {
                  setMissing(false);
                  setRestore(null);
                  setBrief(e.target.value);
                  setError("");
                }}
                placeholder="希望通过这次访谈了解什么？"
              />
              {missing && (
                <small role="alert" id="goal-error" className="error">
                  请填写研究目标，明确希望通过访谈解决的问题。
                </small>
              )}
              <span className="between wrap">
                <small id="goal-help">写明对象、场景及要做的决定。请用代号代替姓名。</small>
                <small>{brief.length} / 65536</small>
              </span>
            </label>
          </div>
          <div className="row wrap goal-actions">
            <button
              className="btn thin"
              disabled={busy}
              onClick={() => {
                if (restore === null) setRestore(brief);
                setMissing(false);
                setBrief(
                  "复盘最近一次采购审批，了解哪些材料需要反复补交、谁决定退回，以及如何减少等待时间。",
                );
                goal.current?.focus();
              }}
            >
              流程复盘
            </button>
            {!pendingId && (
              <button
                className="btn text"
                disabled={busy || !brief.trim()}
                onClick={() => {
                  setName(
                    brief
                      .trim()
                      .split(/[。！？\n]/u)[0]
                      ?.trim()
                      .slice(0, 60) || brief.trim().slice(0, 60),
                  );
                  nameInput.current?.focus();
                  nameInput.current?.select();
                }}
              >
                用目标命名
              </button>
            )}
            {brief && (
              <button
                className="btn text"
                disabled={busy}
                onClick={() => {
                  setRestore(brief);
                  setBrief("");
                  goal.current?.focus();
                }}
              >
                清空目标
              </button>
            )}
            {scopeKey === "guest" && <small>访客资料仅保存在此浏览器</small>}
          </div>
          <div className="between wrap modehead">
            <h2>选择访谈方式</h2>
            {message && (
              <p className="error" role="alert" tabIndex={-1} ref={errorRef}>
                {message}
              </p>
            )}
          </div>
          <div className="routes">
            {(["sim", "real"] as const).map((mode) => {
              const sim = mode === "sim";
              return (
                <div key={mode} className={sim ? "path ai-path" : "path human-path"}>
                  <div className="between">
                    <span className="routeicon">{sim ? <Bot /> : <Mic />}</span>
                    <span className={"badge " + (sim ? "violet" : "yes")}>
                      {sim ? "数字专家模拟回答" : "受访者本人回答"}
                    </span>
                  </div>
                  <h2>{sim ? "模拟访谈" : "真人访谈"}</h2>
                  <p>
                    {sim
                      ? "选择一位或多位数字专家，逐题模拟回答和追问。报告对照不同观点，列出待验证的假设。"
                      : "添加多位受访者，设计共有题和个人专属题。逐人录音、校对，生成一份可回看原话的综合报告。"}
                  </p>
                  {sim && expertId && <div className="invited">将带入刚才选中的专家</div>}
                  <div className="steps">
                    {(sim
                      ? ["选数字专家", "生成问题", "模拟问答", "报告"]
                      : ["受访者名单", "设计提纲", "逐人录音", "综合报告"]
                    ).map((label, i) => (
                      <React.Fragment key={label}>
                        {i > 0 && <ChevronRight />}
                        {label}
                      </React.Fragment>
                    ))}
                  </div>
                  <Button
                    variant="ghost"
                    type="button"
                    className="btn wide black"
                    onClick={() => void launch(mode)}
                    disabled={busy || !name.trim()}
                    data-testid={"to-" + mode + "-people"}
                  >
                    {busy ? "正在保存…" : sim ? "创建模拟访谈" : "创建真人访谈"}
                    <ArrowRight />
                  </Button>
                </div>
              );
            })}
          </div>
          <p className="newhint">
            录音仅保存在当前浏览器，请在获得受访者同意后录制。转录文字需手动录入并校对。
          </p>
          {identity ? (
            <Link
              className="btn plain"
              href={withProjectId("/itv/" + encodeURIComponent(identity.interviewId) + "/intake", projectId)}
            >
              打开原访谈的需求文档
            </Link>
          ) : (
            <Button variant="ghost" className="btn plain" disabled={busy} onClick={cancel}>
              {t("itv.cancel")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
