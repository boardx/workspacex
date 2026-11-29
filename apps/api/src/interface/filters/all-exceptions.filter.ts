import {ErrorCode as MedinfoCandidateErrorCode} from "@repo/contracts/medinfo-candidates";
import {ErrorCode as DossierCandidateErrorCode} from "@repo/contracts/dossier-candidates";
import {ErrorCode as EndpointCandidateErrorCode} from "@repo/contracts/endpoint-candidates";
import {ErrorCode as SafetyCandidateErrorCode} from "@repo/contracts/safety-candidates";
import {ErrorCode as BedflowCandidateErrorCode} from "@repo/contracts/bedflow-candidates";
import {ErrorCode as ObligationsCandidateErrorCode} from "@repo/contracts/obligations-candidates";
import {ErrorCode as ClaimsCandidateErrorCode} from "@repo/contracts/claims-candidates";
import {ErrorCode as TalentCandidateErrorCode} from "@repo/contracts/talent-candidates";
import {ErrorCode as IntakeCandidateErrorCode} from "@repo/contracts/intake-candidates";
import {ErrorCode as RfiCandidateErrorCode} from "@repo/contracts/rfi-candidates";
import {ErrorCode as LoadCandidateErrorCode} from "@repo/contracts/load-candidates";
import {ErrorCode as AssessmentCandidateErrorCode} from "@repo/contracts/assessment-candidates";
import {ErrorCode as AllocationCandidateErrorCode} from "@repo/contracts/allocation-candidates";
import {ErrorCode as AvailabilityCandidateErrorCode} from "@repo/contracts/availability-candidates";
import {ErrorCode as CompatCandidateErrorCode} from "@repo/contracts/compat-candidates";
import {ErrorCode as RepricingCandidateErrorCode} from "@repo/contracts/repricing-candidates";
import {ErrorCode as StatementsCandidateErrorCode} from "@repo/contracts/statements-candidates";
import {ErrorCode as RetailCandidateErrorCode} from "@repo/contracts/retail-candidates";
import {ErrorCode as SourcingCandidateErrorCode} from "@repo/contracts/sourcing-candidates";
import {ErrorCode as OeeCandidateErrorCode} from "@repo/contracts/oee-candidates";
import {ErrorCode as FlowCandidateErrorCode} from "@repo/contracts/flow-candidates";
import {ErrorCode as AdoptionCandidateErrorCode} from "@repo/contracts/adoption-candidates";
import {ErrorCode as SpcCandidateErrorCode} from "@repo/contracts/spc-candidates";
import {ErrorCode as RedesignCandidateErrorCode} from "@repo/contracts/redesign-candidates";
import {ErrorCode as GrowthCandidateErrorCode} from "@repo/contracts/growth-candidates";
import {ErrorCode as LogisticsCandidateErrorCode} from "@repo/contracts/logistics-candidates";
import {ErrorCode as DecisionCandidateErrorCode} from "@repo/contracts/decision-candidates";
import {ErrorCode as LeanCandidateErrorCode} from "@repo/contracts/lean-candidates";
import {ErrorCode as EmissionsCandidateErrorCode} from "@repo/contracts/emissions-candidates";
import {ErrorCode as IamCandidateErrorCode} from "@repo/contracts/iam-candidates";
import {ErrorCode as EditorialCandidateErrorCode} from "@repo/contracts/editorial-candidates";
import {ErrorCode as UsabilityCandidateErrorCode} from "@repo/contracts/usability-candidates";
import {ErrorCode as LeaseCandidateErrorCode} from "@repo/contracts/lease-candidates";
import {ErrorCode as EnergyCandidateErrorCode} from "@repo/contracts/energy-candidates";
import {ErrorCode as ConstructionCandidateErrorCode} from "@repo/contracts/construction-candidates";
import {ErrorCode as RiskquantCandidateErrorCode} from "@repo/contracts/riskquant-candidates";
import {ErrorCode as ValuationCandidateErrorCode} from "@repo/contracts/valuation-candidates";
import {ErrorCode as CreditCandidateErrorCode} from "@repo/contracts/credit-candidates";
import {ErrorCode as ProcessCandidateErrorCode} from "@repo/contracts/process-candidates";
import {ErrorCode as TraceabilityCandidateErrorCode} from "@repo/contracts/traceability-candidates";
import {ErrorCode as LearningCandidateErrorCode} from "@repo/contracts/learning-candidates";
import {ErrorCode as RevenueCandidateErrorCode} from "@repo/contracts/revenue-candidates";
import {ErrorCode as SupplyCandidateErrorCode} from "@repo/contracts/supply-candidates";
import {ErrorCode as SupportCandidateErrorCode} from "@repo/contracts/support-candidates";
import {ErrorCode as PipelineCandidateErrorCode} from "@repo/contracts/pipeline-candidates";
import {ErrorCode as AnalyticsCandidateErrorCode} from "@repo/contracts/analytics-candidates";
import {ErrorCode as QualityCandidateErrorCode} from "@repo/contracts/quality-candidates";
import {ErrorCode as ManufacturingCandidateErrorCode} from "@repo/contracts/manufacturing-candidates";
import {ErrorCode as TreasuryCandidateErrorCode} from "@repo/contracts/treasury-candidates";
import {ErrorCode as ProcurementCandidateErrorCode} from "@repo/contracts/procurement-candidates";
import {ErrorCode as FinanceCandidateErrorCode} from "@repo/contracts/finance-candidates";
import {ErrorCode as RiskCallerErrorCode} from "@repo/contracts/risk-caller-compat";
import {ErrorCode as ComplianceCandidateErrorCode} from "@repo/contracts/compliance-candidates";
import {ErrorCode as ReconciliationCandidateErrorCode} from "@repo/contracts/reconciliation-candidates";
import {ErrorCode as GrantCandidateErrorCode} from "@repo/contracts/grant-candidates";
import {ErrorCode as GovernanceCandidateErrorCode} from "@repo/contracts/governance-candidates";
import {ErrorCode as ControlDraftErrorCode} from "@repo/contracts/control-drafts";
import { AidtContextErrorCode } from "@repo/contracts/aidt-run-context";
import { CourseError as AidtCourseErrorCode } from "@repo/contracts/aidt-courses";
import { MemberCreditQuotaError } from "@repo/contracts/member-credit-quota";
import { StageError as AidtStageErrorCode, SharedStage as AidtSharedStage } from "@repo/contracts/aidt-stages";
import { Reason as ProjectMemberChatReason } from "@repo/contracts/project-member-chat";
import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import { ErrorCode as AiCatalogErrorCode } from "@repo/contracts/ai-catalog-admin";
import {TeamBillingHttpException} from "../controllers/team-billing-http-exception";
import {EnterpriseHttpException,ENTERPRISE_CACHE_CONTROL} from "../controllers/enterprise-http-exception";
import {operations as enterpriseOperations,TeamBillingErrorCode} from "@repo/contracts/billing-team";
import {CreditConsumptionError} from "../../application/billing/credit-consumption";
import {CreditRequiredBody} from "@repo/contracts/billing-consumption";
import { SubscriptionHttpException } from "../controllers/subscription-http-exception";
import { SubscriptionErrorCode } from "@repo/contracts/billing-subscription";
import { BillingErrorCode } from "@repo/contracts/billing-credits";
import { BillingHttpException } from "../controllers/billing-http-exception";
import { PersonalCheckoutHttpException } from "../controllers/personal-checkout-http-exception";
import { operations as personalPricingOperations } from "@repo/contracts/billing-pricing";
/**
 * Error boundary -- one of the three mandatory runtime gates in `architecture.md`.
 *
 * Contract: the response body carries only an error code and a traceId; detail goes to
 * the log. `err.message` routinely contains SQL fragments, table names and connection
 * strings, none of which may reach the response body.
 *
 * But returning only `internal_error` is not enough either: that would make production
 * issues undiagnosable, trading security for unoperability. Hence the mandatory traceId,
 * with the full detail available in the log under the same id (I-11).
 *
 * Error codes come from a CLOSED mapping off the status code, never from the exception
 * message -- using messages as codes turns internal strings into a public contract.
 */
import { ReportFileErrorCode } from "@repo/contracts/report-files";
import { SkillFileEditError, SkillFileEditConflict } from "@repo/contracts/skill-file-edit";
import { AgentRoleImportError, AgentRoleImportFailureDetail } from "@repo/contracts/agent-role";
import { WorkSkillErrorBody } from "@repo/contracts/work-skill-meta";
import { WorkEvalErrorBody } from "@repo/contracts/work-eval";
import { InterviewMarkdownReportReviewErrorCode } from "@repo/contracts/interview-markdown-report-review";
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
  Optional,
} from "@nestjs/common";
import {
  agentRuntime,
  subtaskRun,
  artifact,
  auth,
  canvas,
  chat,
  designPrototype,
  designWorkbench,
  chatFileUpload,
  files,
  identity,
  interview,
  knowledgeGraph,
  orgAdmin,
  homeConfig,
  personalRealtimeTranscription,
  planControl,
  platformMembers,
  platformOrganizations,
  project,
  research,
  recording,
  skills,
  survey,
  wave2Runtime,
  whiteboardImport,
  whiteboard,
} from "@repo/contracts";
import { z } from "zod";
import type { Response } from "express";
import { errorDetailOf, LOGGER_PORT, type LoggerPort } from "../../application/ports/logger.port";
import { ERROR_LOG_PORT, type ErrorLogPort } from "../../application/ports/error-log.port";
import { DEBUG_TRACE_PORT, type DebugTracePort } from "../../application/ports/debug-trace.port";
import { ContractValidationError } from "../pipes/zod-body.pipe";
import { traceIdOf } from "../middleware/trace";

/** status code -> public error code. Closed set: additions go through review. */
const CODE_BY_STATUS: Readonly<Record<number, string>> = {
  502: "bad_gateway",
  400: "bad_request",
  401: "unauthenticated",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  /**
   * 2026-08-12 头像二次上传 408 修复顺手补的洞：`readRawBody` 的 REQUEST_BODY_TIMEOUT
   * 走 408，此前不在映射里，被渲染成 `internal_error`——一个服务端正确拒绝的超时，
   * 响应体却声称服务器坏了（与下面 410/413/415 的教训逐字相同）。devapp 两条 traceId
   * （082a9287-… / 457a6102-…）的响应体就是这么把排查方向骗向「服务器内部错误」的。
   */
  408: "request_timeout",
  /**
   * F32: a short-lived download URL that has aged out.
   *
   * Distinct from 409 on purpose -- 「过期了，重新点一次下载」 and 「这条链接已经被用掉了」 send
   * the user to two different places, and without an entry here a 410 would be rendered
   * `internal_error`: a correct status paired with a body claiming the server broke.
   */
  410: "gone",
  /**
   * #363 delta: `uploadOrgAvatar`'s two server-side rejection codes, same reasoning as
   * 410 above -- without entries here a correct 413/415 would render `internal_error`,
   * a body claiming the server broke over a request the server correctly refused.
   */
  413: "payload_too_large",
  415: "unsupported_media_type",
  422: "unprocessable",
  429: "rate_limited",
  503: "dependency_unavailable",
};

/**
 * The ONE piece of exception detail allowed into a response body: `reasonCode`.
 *
 * This looks like the thing the file's header forbids, so here is the distinction. The ban
 * is on using exception MESSAGES as codes -- arbitrary internal strings becoming a public
 * contract by accident. `PermissionReason` is the opposite: a closed enum in
 * `@repo/contracts` that the frontend already renders against, and it is parsed against
 * that enum here, so nothing outside it can pass through no matter what an exception
 * carries.
 *
 * It has to be here because UC-0.3 R8 requires a denial to say WHICH LAYER refused --
 * "org-level restriction: this resource is limited to the energy team" versus "you have no
 * role in this project". Four different problems rendered as one bare 403 send the user
 * hunting for a permission that was never the issue.
 *
 * ## Two enums, both closed (F19)
 *
 * `auth.AuthReason` joins `identity.PermissionReason` here because the auth bundle's
 * failures are the same kind of thing: a closed enum in `@repo/contracts` that the frontend
 * renders against. Without it an `INVITE_CODE_INVALID` would be silently DROPPED by the
 * parse below and the caller would receive a bare `bad_request` -- the registration wizard
 * could not tell an unusable invite code from a malformed request body, and nothing would
 * report the loss because dropping is this function's normal behaviour for anything it does
 * not recognise.
 *
 * ⚠ Tried in order, and the union is still CLOSED: a value outside both enums cannot pass,
 * no matter what an exception carries. Adding a third enum here should be a deliberate act;
 * adding a free string must never be one.
 */
function permissionReasonOf(exception: HttpException): { reasonCode?: string; currentVersionId?: string; current?: SharedStageValue | null; detail?: unknown; remainingTokens?: number; allocated?: number } {
  const body = exception.getResponse();
  if (typeof body !== "object" || body === null) return {};
  const raw = (body as { reasonCode?: unknown }).reasonCode;
  const aidtContext = AidtContextErrorCode.safeParse(raw);
  if (aidtContext.success) return { reasonCode: aidtContext.data };
  const aidtCourse = AidtCourseErrorCode.safeParse(raw);
  if (aidtCourse.success) return { reasonCode: aidtCourse.data };
  const aidtStage = AidtStageErrorCode.safeParse(raw);
  if (aidtStage.success) {
    // A conflict's current draft is disclosed by the service only after project authorization.
    // Never forward unvalidated exception properties, SQL/debug data or another error's body.
    if (exception.getStatus() === HttpStatus.CONFLICT && aidtStage.data === "AIDT_STAGE_REVISION_CONFLICT") {
      const current = AidtSharedStage.nullable().safeParse((body as { current?: unknown }).current);
      if (current.success) return { reasonCode: aidtStage.data, current: current.data };
    }
    return { reasonCode: aidtStage.data };
  }
  const memberChat = ProjectMemberChatReason.safeParse(raw);
  if (memberChat.success) return { reasonCode: memberChat.data };
  const aiCatalog = AiCatalogErrorCode.safeParse(raw);
  if(aiCatalog.success)return {reasonCode:aiCatalog.data};
  const skillFileEdit = SkillFileEditError.safeParse(raw);
  if (skillFileEdit.success) {
    // Project only the reviewed conflict fields. SQL/debug/other exception data never leaks.
    const conflict = SkillFileEditConflict.safeParse({ reasonCode: raw,
      currentVersionId: (body as { currentVersionId?: unknown }).currentVersionId });
    if (exception.getStatus() === HttpStatus.CONFLICT && conflict.success) return conflict.data;
    return { reasonCode: skillFileEdit.data };
  }

  const subtaskEnqueue = subtaskRun.EnqueueSubtaskRunFailure.safeParse(raw);
  if (subtaskEnqueue.success) return { reasonCode: subtaskEnqueue.data };
  const subtaskCancellation = subtaskRun.CancelSubtaskRunFailure.safeParse(raw);
  if (subtaskCancellation.success) return { reasonCode: subtaskCancellation.data };
  const permission = identity.PermissionReason.safeParse(raw);
  if (permission.success) return { reasonCode: permission.data };

  // F20/F21: `auth.AuthReason` passes for the same reason and under the same restriction.
  //
  // It is a closed enum in `@repo/contracts`, parsed against that enum here, so nothing
  // outside it reaches a response no matter what an exception carries. The frontend renders
  // against it directly (the login screen's error copy is per-code).
  //
  // ⚠ Two codes appear in BOTH enums (`AUTH_SERVICE_UNAVAILABLE`). That is not a
  // duplicated fact -- `identity`'s means "the authorization service is unreachable" and
  // `auth`'s means "the session store is unreachable", and both must reach the client as
  // "refuse", never as a degraded allow. Ordering matters only in that the first match wins,
  // and for that code the rendered result is identical either way.
  const authReason = auth.AuthReason.safeParse(raw);
  if (authReason.success) return { reasonCode: authReason.data };

  /**
   * F16: `identity.LocalOrgReason`, the third and last closed enum here.
   *
   * Same restriction, same reasoning -- a closed enum in `@repo/contracts`, parsed against
   * that enum, so nothing outside it reaches a response. It is separate from
   * `PermissionReason` because it answers a different question: `PermissionReason` says WHO
   * was refused and at which layer, while these say the local runtime is down, the endpoint
   * is off-machine, or this route only serves personal-local organizations. Rendering a
   * dependency failure as a permission denial sends the user to ask an administrator for
   * access they already have.
   *
   * ⚠ Note what does NOT pass: the startup hint. It is a contract CONSTANT
   * (`LOCAL_RUNTIME_STARTUP_HINT`) the frontend reads directly, so the server never carries
   * the sentence across the wire -- carrying it would be the same fact in two places, which
   * is the failure this project has had five times.
   */
  const localOrg = identity.LocalOrgReason.safeParse(raw);
  if (localOrg.success) return { reasonCode: localOrg.data };

  /**
   * F17: `identity.LocalExportReason`, the fourth closed enum.
   *
   * ⚠ Added because its two codes were being SILENTLY DROPPED here. They are declared in the
   * contract (`previewExport.err` / `exportToOrganization.err`) but belonged to no enum, so
   * the parses above all failed and the caller got a bare `conflict`. The status code was
   * right and the reason was gone -- and the UI needs the reason, because "you have not
   * previewed" and "this request does not match the list you confirmed" ask the user for
   * different things.
   *
   * Same shape of exemption as the three above, same restriction: a closed enum in
   * `@repo/contracts`, parsed against that enum, nothing else passes.
   */
  const localExport = identity.LocalExportReason.safeParse(raw);
  if (localExport.success) return { reasonCode: localExport.data };
  const boardImport = whiteboardImport.WhiteboardImportFailure.safeParse(raw);
  if (boardImport.success) return { reasonCode: boardImport.data };

  /**
   * #638 delta，迭代 2：`identity.SelfServiceProfileError` —— 同一个 bug 又发生了一次。
   *
   * `uploadOwnAvatar`/`updateOwnProfile`/`changeOwnPassword` 的失败码
   * （`CURRENT_PASSWORD_INVALID`、`FILE_TOO_LARGE`、…）不属于上面任何一个枚举，于是
   * 两次 safeParse 全部失败，调用方收到一个光秃秃的 `{"error":"forbidden"}` ——
   * 本机真实 HTTP 实测踩到的坑，见该枚举的文档注释。
   */
  const selfServiceProfile = identity.SelfServiceProfileError.safeParse(raw);
  if (selfServiceProfile.success) return { reasonCode: selfServiceProfile.data };

  /**
   * F80: `interview.InterviewError`, the fifth closed enum —— 加它的理由与上一条**逐字相同**，
   * 而且是同一个 bug 又发生了一次。
   *
   * `SCOPE_NOT_VISIBLE` 声明在契约的 `listInterviews.err` 里，却不属于上面任何一个枚举，
   * 于是四次 safeParse 全部失败，调用方收到一个光秃秃的 `{"error":"forbidden"}`。
   * 状态码对，原因没了 —— 而 uc-6-0/V7 要求「本范围无访谈」与「无权查看本范围」
   * **文案不同**，前端唯一能据以分辨的就是这个码。丢掉它，那条验收线索在实现上无法满足。
   *
   * ⚠ 这不是给异常开的口子：`InterviewError` 是 `@repo/contracts` 里的封闭枚举，
   * 在这里对着那个枚举 parse，枚举之外的任何字符串都过不来。
   *
   * ⚠ 注意 `NO_INTERVIEW_ACCESS` **不走这条路**：它必须与「不存在」逐字节不可区分，
   * 所以那条路径抛的是不带 `reasonCode` 的裸 404（见 `interview-scope.controller.ts`）。
   * 一个「顺手把 reasonCode 带上」的改动会当场打开 uc-6-0/E3 的枚举探测面。
   */
  const interviewError = interview.InterviewError.safeParse(raw);
  if (interviewError.success) return { reasonCode: interviewError.data };
  // Closed review codes only; never reveal NO_INTERVIEW_ACCESS or exception text.
  const reportFileError = ReportFileErrorCode.safeParse(raw);
  if (reportFileError.success) return { reasonCode: reportFileError.data };
  const sourceReportReviewError = InterviewMarkdownReportReviewErrorCode.safeParse(raw);
  if (sourceReportReviewError.success) return { reasonCode: sourceReportReviewError.data };

  const creditQuotaReason = MemberCreditQuotaError.safeParse(raw);
  if (creditQuotaReason.success) return { reasonCode: creditQuotaReason.data };

  /**
   * F10: `orgAdmin.OrgAdminError`, the SIXTH closed enum.
   *
   * Added for the same reason `LocalExportReason` was: without it, `INVITE_NOT_FOUND` and
   * `INVITE_DUPLICATE` are declared in the contract (`activateOrgMember.err` /
   * `inviteOrgMember.err`) but belong to no enum here, so every parse above fails and the
   * caller gets a bare `bad_request`. The status would be right and the reason gone -- and
   * the reason is the whole interface: "this link is no longer usable" and "your request
   * body was malformed" send the user to two completely different places.
   *
   * ⚠ Same restriction as the five above: a closed enum in `@repo/contracts`, parsed against
   * that enum, nothing outside it passes. ⚠ It OVERLAPS `identity.PermissionReason` by
   * design (`PROJECT_ROLE_INSUFFICIENT`, `AUTH_SERVICE_UNAVAILABLE`, ...) -- `org-admin`'s
   * usecases.md says in its first section that permission failures REUSE identity's codes
   * rather than growing a second set, so the earlier parse winning is the contracted
   * outcome, not a collision to be broken.
   */
  const orgAdminReason = orgAdmin.OrgAdminError.safeParse(raw);
  if (orgAdminReason.success) {
    // Only these reviewed 409 fields carry quota guidance. Reuse canonical numeric
    // contracts and project explicitly so private and cross-reason fields stay closed.
    if (exception.getStatus() === HttpStatus.CONFLICT) {
      if (orgAdminReason.data === "QUOTA_OVERALLOCATED") {
        const remaining = orgAdmin.operations.setMemberTokenQuota.in.shape.monthlyLimit.safeParse(
          (body as { remainingTokens?: unknown }).remainingTokens,
        );
        if (remaining.success) return { reasonCode: orgAdminReason.data, remainingTokens: remaining.data };
      }
      if (orgAdminReason.data === "BUDGET_BELOW_ALLOCATED") {
        const allocated = orgAdmin.operations.setOrgTokenBudget.in.shape.monthlyBudget.safeParse(
          (body as { allocated?: unknown }).allocated,
        );
        if (allocated.success) return { reasonCode: orgAdminReason.data, allocated: allocated.data };
      }
    }
    return { reasonCode: orgAdminReason.data };
  }

  /**
   * 组织首页配置（`homeConfig.HomeConfigError`，Refs #4698）：闭集枚举，同上面各条的限制。
   * 其中 `NO_ORG_MEMBERSHIP`/`FORBIDDEN`/`FILE_TOO_LARGE`/`UNSUPPORTED_CONTENT_TYPE` 与 org-admin
   * 同名、上面已放行；这里补的是 home-config 独有的 `BANNER_COLOR_REQUIRED` /
   * `BANNER_ARTIFACT_NOT_OWNED`——不登记的话它们到前端就是裸 `{"error":"conflict"}`，
   * 用户看不到「该改什么」（tests/home/home-config-http.test.ts 真实 HTTP 抓到的）。
   */
  const homeConfigReason = homeConfig.HomeConfigError.safeParse(raw);
  if (homeConfigReason.success) return { reasonCode: homeConfigReason.data };

  /**
   * F117: `project.ProjectReason`, the SEVENTH closed enum —— 又是同一个 bug 的第四次。
   *
   * ⚠ 「第七」是 **rebase 到 F49 之后重新数的**（`grep -c "safeParse(raw)"` = 7），
   *   不是沿用写这段话时的序号。F80 加过第五个、F10 加过第六个，两次都是并行开发；
   *   本轮 F49 没有动这个函数，所以序号没变——**没变这件事也是量出来的**。
   *
   * `ORG_ROLE_INSUFFICIENT` 与 `INVALID_KIND` 声明在 `createProject.err` 里，
   * 而它们**不属于**上面任何一个枚举（`ORG_ROLE_INSUFFICIENT` 是本束的第一处声明，
   * 见 `KNOWN_CONTRACT_GAPS.P1`）。少了这一段，六次 safeParse 全部失败，
   * 调用方收到一个光秃秃的 `{"error":"forbidden"}` —— 而「你的组织角色不够」
   * 与「你不在这个组织里」把用户送去两个完全不同的地方（前者找 lead，后者找 admin）。
   *
   * ⚠ 与 `orgAdmin` 一样与 `PermissionReason` **有意重叠**
   *   （`NO_PROJECT_ROLE` / `ADMIN_NOT_SUPERUSER` / `AUTH_SERVICE_UNAVAILABLE` …）：
   *   契约里 `_sharedWithIdentity` 那道编译期门控钉死了「同名是刻意的」，
   *   所以前面的 parse 先赢是**契约要的结果**，不是一次要去掉的碰撞。
   */
  const projectReason = project.ProjectReason.safeParse(raw);
  if (projectReason.success) return { reasonCode: projectReason.data };

  /**
   * F32: `files.FilesError`, the EIGHTH closed enum —— 加它的理由与前三条**逐字相同**，
   * 这是同一个 bug 第四次发生。
   *
   * ⚠ 「第八」是 **rebase 到同时含 F49 / F117 / F81 的 main 之后重新数的**
   *   （`grep -c "^  const .*safeParse(raw);" ` = 8 —— 数**调用点**，不是数提及；
   *   本段与 F117 那段各自提了一次 `safeParse(raw)`，裸 grep 会报 10），
   *   不是沿用写这段话时的序号。
   *   写这段话时 F117 还没合入，F32 数出来的是「第七」；合流后 F117 占了第七。
   *   两次都是实测，而**第一次已经作废** —— 与 `verify-rls.sh` 那个 ratchet 是同一件事的
   *   第二种形态：并行分支各自数到同一个序号，合流后必须重数，否则文件里会出现两个「第七」。
   *
   * `DOWNLOAD_URL_EXPIRED` / `DOWNLOAD_URL_CONSUMED` 声明在契约的 `issueDownloadUrl.err` 里，
   * 却不属于上面任何一个枚举，于是前七次 safeParse 全部失败，调用方收到一个光秃秃的
   * `{"error":"gone"}` / `{"error":"conflict"}`。状态码对，原因没了 —— 而这两件事对用户的
   * 出口完全不同：「过期了，重新点一次下载」 vs 「这条链接已经被别人用掉了，这值得你查一下」。
   * 前者是重试，后者可能是一次转发泄露。丢掉这个码，第二种情况在界面上不存在。
   *
   * ⚠ 不是给异常开的口子：`FilesError` 是 `@repo/contracts` 里的封闭枚举，
   *   在这里对着那个枚举 parse，枚举之外的任何字符串都过不来。
   * ⚠ 注意 `ARTIFACT_NOT_FOUND` **不走这条路**，虽然它就在这个枚举里：契约对它有一条更严的
   *   要求——与「真的不存在」**逐字节同响应**（N-25 / V6·22-1）。所以 `files-delivery.controller.ts`
   *   那条路径抛的是**不带 reasonCode 的裸 404**。一个「顺手把 reasonCode 带上」的改动
   *   会当场把整个组织的 artifact id 变成可探测的存在性预言机。
   */
  const filesError = files.FilesError.safeParse(raw);
  if (filesError.success) return { reasonCode: filesError.data };

  const skillStarterImport = wave2Runtime.SkillStarterImportError.safeParse(raw);
  if (skillStarterImport.success) return { reasonCode: skillStarterImport.data };

  /**
   * AG02 UC-2 E1：`AgentRoleImportError` 可附 `AgentRoleImportFailureDetail`（stableName + 字段路径）。
   * 只投影经契约 parse 过、code 与 reasonCode 一致的 detail；其它任何字段仍被丢弃。
   */
  const agentRoleImport = AgentRoleImportError.safeParse(raw);
  if (agentRoleImport.success) {
    const detail = AgentRoleImportFailureDetail.safeParse((body as { detail?: unknown }).detail);
    if (detail.success && detail.data.code === agentRoleImport.data) return { reasonCode: agentRoleImport.data, detail: detail.data };
    return { reasonCode: agentRoleImport.data };
  }

  const agentStarterImport = wave2Runtime.AgentStarterImportError.safeParse(raw);
  if (agentStarterImport.success) return { reasonCode: agentStarterImport.data };

  /**
   * #595: `wave2Runtime.SkillUrlImportError` —— **同一个 bug 又发生了一次**，
   * 而这次是在接 controller 的当天现场撞见的，不是事后被人报上来的。
   *
   * 实测：`/admin/skills/url-imports` 第一次跑起来时，六条负样本断言全部收到
   * `reasonCode: undefined`。⇒ 本文件是**允许列表**，没登记的码被**静默丢掉**，
   * 调用方只剩一个光秃秃的 `{"error":"forbidden"}` / `{"error":"unprocessable"}`。
   *
   * ⚠ 状态码对、原因没了，在这条路由上尤其糟：本枚举里同时住着**两类**含义完全不同的失败——
   *   · 「你传错了」（`IMPORT_URL_MALFORMED`、`IMPORT_CONTENT_INVALID`）；
   *   · 「**服务端替你做了一次安全判定并拒绝了**」（`IMPORT_URL_HOST_NOT_PUBLIC`、
   *     `IMPORT_URL_FORBIDDEN_FOR_LOCAL_ORG`、`IMPORT_URL_CREDENTIALS_FORBIDDEN`）。
   *   压成同一个 422，管理员无法分辨「我的链接打错了」和「这个地址被 SSRF 门拦了」，
   *   而后者是一条**值得他去查一下**的信号。
   *
   * ⚠ 仍然只放闭集里的值过去：`SkillUrlImportError` 是 `@repo/contracts` 里的封闭枚举，
   *   在这里对着那个枚举 parse，枚举之外的任何字符串都过不来。
   * ⚠ 该枚举本身仍标注**未签核**（ADR-023，草案登记在 #595）。签核改码名时改契约那一处，
   *   本行会跟着编译走。
   */
  const skillUrlImport = wave2Runtime.SkillUrlImportError.safeParse(raw);
  if (skillUrlImport.success) return { reasonCode: skillUrlImport.data };

  /**
   * #595 A2: `agentRuntime.AgentSkillPinsError` —— 登记在接线的同一轮，不是事后补的，
   * 因为上面那条 `SkillUrlImportError` 的教训（同一个 bug 第八次）就发生在这个分支的
   * 上一段：写完 controller 才发现漏登记，六条负样本第一次跑全收到 `undefined`。
   * ⇒ 这次在写 controller 时就把登记一并做了。
   *
   * ⚠ 该枚举本身仍标注**未签核**（ADR-023，草案登记在 #595）。
   */
  const riskCaller=RiskCallerErrorCode.safeParse(raw);
  if(riskCaller.success)return {reasonCode:riskCaller.data};
  const supplyCandidate=SupplyCandidateErrorCode.safeParse(raw);
  const revenueCandidate=RevenueCandidateErrorCode.safeParse(raw);
  if(revenueCandidate.success)return {reasonCode:revenueCandidate.data};
  const learningCandidate=LearningCandidateErrorCode.safeParse(raw);
  if(learningCandidate.success)return {reasonCode:learningCandidate.data};
  const traceabilityCandidate=TraceabilityCandidateErrorCode.safeParse(raw);
  if(traceabilityCandidate.success)return {reasonCode:traceabilityCandidate.data};
  const processCandidate=ProcessCandidateErrorCode.safeParse(raw);
  if(processCandidate.success)return {reasonCode:processCandidate.data};
  const creditCandidate=CreditCandidateErrorCode.safeParse(raw);
  if(creditCandidate.success)return {reasonCode:creditCandidate.data};
  const valuationCandidate=ValuationCandidateErrorCode.safeParse(raw);
  if(valuationCandidate.success)return {reasonCode:valuationCandidate.data};
  const usabilityCandidate=UsabilityCandidateErrorCode.safeParse(raw);
  if(usabilityCandidate.success)return {reasonCode:usabilityCandidate.data};
  const iamCandidate=IamCandidateErrorCode.safeParse(raw);
  if(iamCandidate.success)return {reasonCode:iamCandidate.data};
  const emissionsCandidate=EmissionsCandidateErrorCode.safeParse(raw);
  if(emissionsCandidate.success)return {reasonCode:emissionsCandidate.data};
  const leanCandidate=LeanCandidateErrorCode.safeParse(raw);
  if(leanCandidate.success)return {reasonCode:leanCandidate.data};
  const decisionCandidate=DecisionCandidateErrorCode.safeParse(raw);
  if(decisionCandidate.success)return {reasonCode:decisionCandidate.data};
  const logisticsCandidate=LogisticsCandidateErrorCode.safeParse(raw);
  if(logisticsCandidate.success)return {reasonCode:logisticsCandidate.data};
  const growthCandidate=GrowthCandidateErrorCode.safeParse(raw);
  if(growthCandidate.success)return {reasonCode:growthCandidate.data};
  const redesignCandidate=RedesignCandidateErrorCode.safeParse(raw);
  if(redesignCandidate.success)return {reasonCode:redesignCandidate.data};
  const spcCandidate=SpcCandidateErrorCode.safeParse(raw);
  if(spcCandidate.success)return {reasonCode:spcCandidate.data};
  const adoptionCandidate=AdoptionCandidateErrorCode.safeParse(raw);
  if(adoptionCandidate.success)return {reasonCode:adoptionCandidate.data};
  const flowCandidate=FlowCandidateErrorCode.safeParse(raw);
  if(flowCandidate.success)return {reasonCode:flowCandidate.data};
  const oeeCandidate=OeeCandidateErrorCode.safeParse(raw);
  if(oeeCandidate.success)return {reasonCode:oeeCandidate.data};
  const sourcingCandidate=SourcingCandidateErrorCode.safeParse(raw);
  if(sourcingCandidate.success)return {reasonCode:sourcingCandidate.data};
  const retailCandidate=RetailCandidateErrorCode.safeParse(raw);
  if(retailCandidate.success)return {reasonCode:retailCandidate.data};
  const statementsCandidate=StatementsCandidateErrorCode.safeParse(raw);
  if(statementsCandidate.success)return {reasonCode:statementsCandidate.data};
  const repricingCandidate=RepricingCandidateErrorCode.safeParse(raw);
  if(repricingCandidate.success)return {reasonCode:repricingCandidate.data};
  const compatCandidate=CompatCandidateErrorCode.safeParse(raw);
  if(compatCandidate.success)return {reasonCode:compatCandidate.data};
  const availabilityCandidate=AvailabilityCandidateErrorCode.safeParse(raw);
  if(availabilityCandidate.success)return {reasonCode:availabilityCandidate.data};
  const allocationCandidate=AllocationCandidateErrorCode.safeParse(raw);
  if(allocationCandidate.success)return {reasonCode:allocationCandidate.data};
  const assessmentCandidate=AssessmentCandidateErrorCode.safeParse(raw);
  if(assessmentCandidate.success)return {reasonCode:assessmentCandidate.data};
  const loadCandidate=LoadCandidateErrorCode.safeParse(raw);
  if(loadCandidate.success)return {reasonCode:loadCandidate.data};
  const rfiCandidate=RfiCandidateErrorCode.safeParse(raw);
  if(rfiCandidate.success)return {reasonCode:rfiCandidate.data};
  const intakeCandidate=IntakeCandidateErrorCode.safeParse(raw);
  if(intakeCandidate.success)return {reasonCode:intakeCandidate.data};
  const talentCandidate=TalentCandidateErrorCode.safeParse(raw);
  if(talentCandidate.success)return {reasonCode:talentCandidate.data};
  const claimsCandidate=ClaimsCandidateErrorCode.safeParse(raw);
  if(claimsCandidate.success)return {reasonCode:claimsCandidate.data};
  const obligationsCandidate=ObligationsCandidateErrorCode.safeParse(raw);
  if(obligationsCandidate.success)return {reasonCode:obligationsCandidate.data};
  const bedflowCandidate=BedflowCandidateErrorCode.safeParse(raw);
  if(bedflowCandidate.success)return {reasonCode:bedflowCandidate.data};
  const safetyCandidate=SafetyCandidateErrorCode.safeParse(raw);
  if(safetyCandidate.success)return {reasonCode:safetyCandidate.data};
  const endpointCandidate=EndpointCandidateErrorCode.safeParse(raw);
  if(endpointCandidate.success)return {reasonCode:endpointCandidate.data};
  const dossierCandidate=DossierCandidateErrorCode.safeParse(raw);
  if(dossierCandidate.success)return {reasonCode:dossierCandidate.data};
  const medinfoCandidate=MedinfoCandidateErrorCode.safeParse(raw);
  if(medinfoCandidate.success)return {reasonCode:medinfoCandidate.data};
  const editorialCandidate=EditorialCandidateErrorCode.safeParse(raw);
  if(editorialCandidate.success)return {reasonCode:editorialCandidate.data};
  const leaseCandidate=LeaseCandidateErrorCode.safeParse(raw);
  if(leaseCandidate.success)return {reasonCode:leaseCandidate.data};
  const energyCandidate=EnergyCandidateErrorCode.safeParse(raw);
  if(energyCandidate.success)return {reasonCode:energyCandidate.data};
  const riskquantCandidate=RiskquantCandidateErrorCode.safeParse(raw);
  if(riskquantCandidate.success)return {reasonCode:riskquantCandidate.data};
  const constructionCandidate=ConstructionCandidateErrorCode.safeParse(raw);
  if(constructionCandidate.success)return {reasonCode:constructionCandidate.data};
  const supportCandidate=SupportCandidateErrorCode.safeParse(raw);
  const pipelineCandidate=PipelineCandidateErrorCode.safeParse(raw);
  const analyticsCandidate=AnalyticsCandidateErrorCode.safeParse(raw);
  const qualityCandidate=QualityCandidateErrorCode.safeParse(raw);
  const manufacturingCandidate=ManufacturingCandidateErrorCode.safeParse(raw);
  const treasuryCandidate=TreasuryCandidateErrorCode.safeParse(raw);
  const procurementCandidate=ProcurementCandidateErrorCode.safeParse(raw);
  const financeCandidate=FinanceCandidateErrorCode.safeParse(raw);
  if(financeCandidate.success)return {reasonCode:financeCandidate.data};
  if(procurementCandidate.success)return {reasonCode:procurementCandidate.data};
  if(supplyCandidate.success)return {reasonCode:supplyCandidate.data};
  if(supportCandidate.success)return {reasonCode:supportCandidate.data};
  if(pipelineCandidate.success)return {reasonCode:pipelineCandidate.data};
  if(analyticsCandidate.success)return {reasonCode:analyticsCandidate.data};
  if(qualityCandidate.success)return {reasonCode:qualityCandidate.data};
  if(manufacturingCandidate.success)return {reasonCode:manufacturingCandidate.data};
  if(treasuryCandidate.success)return {reasonCode:treasuryCandidate.data};
  const complianceCandidate=ComplianceCandidateErrorCode.safeParse(raw);
  if(complianceCandidate.success)return {reasonCode:complianceCandidate.data};
  const reconciliationCandidate=ReconciliationCandidateErrorCode.safeParse(raw);
  if(reconciliationCandidate.success)return {reasonCode:reconciliationCandidate.data};
  const grantCandidate=GrantCandidateErrorCode.safeParse(raw);
  if(grantCandidate.success)return {reasonCode:grantCandidate.data};
  const governanceCandidate = GovernanceCandidateErrorCode.safeParse(raw);
  if(governanceCandidate.success)return {reasonCode:governanceCandidate.data};
  const controlDraft = ControlDraftErrorCode.safeParse(raw);
  if(controlDraft.success)return {reasonCode:controlDraft.data};
  const elevationReview = z.enum(agentRuntime.operations.decideElevationRequest.err).safeParse(raw);
  if (elevationReview.success) return { reasonCode: elevationReview.data };

  const agentSkillPins = agentRuntime.AgentSkillPinsError.safeParse(raw);
  if (agentSkillPins.success) return { reasonCode: agentSkillPins.data };

  /**
   * #595 后台编辑最小闭环：`wave2Runtime.SkillVersionEditError` —— 登记在写
   * controller 的同一轮，吸取上面 `SkillUrlImportError` 那条「第八次」的教训：
   * 本文件是允许列表，没登记的 `reasonCode` 会被静默丢掉。
   *
   * ⚠ 该枚举本身仍标注**未签核**（ADR-023，草案登记在 #595）。
   */
  const skillVersionEdit = wave2Runtime.SkillVersionEditError.safeParse(raw);
  if (skillVersionEdit.success) return { reasonCode: skillVersionEdit.data };

  /**
   * #459：`skills.SkillError` —— 声明式契约 skill 的失败面。
   *
   * ⚠ 加进这个白名单是**必需的**，不是顺手：本文件是允许列表，没登记的
   *   `reasonCode` 会被**静默丢掉**，于是 controller 抛的
   *   `DATA_SCOPE_EXCEEDS_SUBMITTER` / `REFERENCES_NOT_ENUMERATED` 到了前端
   *   只剩一个光秃秃的状态码，界面没法按项给「申请授权」入口——而
   *   「说得出理由」是 F61 的验收判据之一，不是调试信息。
   *
   * ⚠ 仍然只放**闭集里的值**过去：这道 `safeParse` 就是防枚举探测的那道门，
   *   任何自造的字符串（例如重名冲突那个缺口用的码）在这里过不去，
   *   于是它不会变成一个可探测的存在性预言机。
   */
  const skillError = skills.SkillError.safeParse(raw);
  if (skillError.success) return { reasonCode: skillError.data };

  const researchError = research.ResearchError.safeParse(raw);
  if (researchError.success) return { reasonCode: researchError.data };
  // Runtime-only errors come from the operation contract, not a second enum.
  const guidedRuntimeError = research.operations.executeGuidedResearchRuntime.err.find((code) => code === raw);
  if (guidedRuntimeError) return { reasonCode: guidedRuntimeError };

  /**
   * F109: `chat.ChatError`, the NINTH closed enum —— 同一个 bug 第五次发生。
   *
   * ⚠ 「第九」是 **rebase 到同时含 F49 / F117 / F81 / F18 / F32 的 main 之后重新数的**
   *   （`grep -c "^  const .*safeParse(raw);"` = 8，本条是第 9 个）。
   *   **数调用点，不是数提及**：本段与 F117 / F32 那两段各自提了一次 `safeParse(raw)`，
   *   裸 `grep -c 'safeParse(raw)'` 会报 11。前一位 F32 已经踩过这个坑并写在上面，
   *   这里照它的方法数了一遍，而不是把它的「第八」加一。
   *
   * `mutateThread.err` 里的 `NO_WRITE_ROLE` / `THREAD_ARCHIVED_READONLY` /
   * `VERSION_CHANGED` / `TITLE_INVALID` 声明在契约里，却不属于上面任何一个枚举，
   * 于是前八次 safeParse 全部失败，调用方收到光秃秃的 `{"error":"forbidden"}` /
   * `{"error":"conflict"}`。状态码对，原因没了 —— 而这四件事的出口完全不同：
   *   · `NO_WRITE_ROLE` 找人要权限；
   *   · `THREAD_ARCHIVED_READONLY` 先解归档，**要权限没有用**（uc-8-1 R7：归档只读）；
   *   · `VERSION_CHANGED` 刷新后重试，且必须提示「别人改过了」而不是「你没权限」（V7 / E2）；
   *   · `TITLE_INVALID` 改输入。
   * 把前两个都渲染成一个 403，用户会去找管理员要一个他早就有的权限。
   *
   * ⚠ **`NOT_VISIBLE` 刻意不走这条路**，虽然它就在这个枚举里 —— 与上面 `ARTIFACT_NOT_FOUND`
   *   同型同理由：I-3 要求「不可见」与「不存在」**逐字节相同**，所以 `chat.controller.ts`
   *   那条路径抛的是**不带 reasonCode 的裸 404**。一次「顺手把 reasonCode 带上」的改动
   *   会把每一条私聊/别组线程的 id 变成可探测的存在性预言机，而状态码看起来毫无变化。
   *   反证在 `visibility-two-layer-intersection.test.ts` 与
   *   `messages-jsonl-file-granularity.test.ts` 的两条「逐字节相同」断言上。
   */
  const chatError = chat.ChatError.safeParse(raw);
  if (chatError.success) return { reasonCode: chatError.data };

  /**
   * #946 · V9-a F150: `chatFileUpload.ChatAttachmentError`，本文件下一个（第十个）封闭枚举。
   *
   * 加它的理由与 F109 `chat.ChatError` 逐字同型：`uploadAttachment.err` 里的
   * `FILE_TOO_LARGE` / `FILE_TYPE_REJECTED` / `MIME_MISMATCH` / `ATTACHMENT_LIMIT_EXCEEDED`
   * 声明在契约 `chat-file-upload.ts`，却不属于上面任何枚举，于是前面每次 safeParse 都失败，
   * 调用方只会收到光秃秃的 `{"error":"..."}`——状态码对、原因没了，而这四件事的用户出口
   * 完全不同（换小文件 / 换类型 / 别改扩展名骗过检测 / 先减附件）。
   *
   * ⚠ 该枚举含 `THREAD_NOT_VISIBLE`，但**它刻意不走这条路**——与 `chat.NOT_VISIBLE` 同型：
   *   I-3 要求「不可见」与「不存在」逐字节相同，所以 `chat-attachment.controller.ts` 的
   *   `AttachmentUploadError("THREAD_NOT_VISIBLE")` 那条抛的是**不带 reasonCode 的裸 404**
   *   （见该控制器 catch 段），不经由本函数。`NO_WRITE_ROLE` / `STORAGE_UNAVAILABLE` 两码
   *   与 `chat.ChatError` 重叠，本可由上一条放行；这里一并覆盖，语义单源在本枚举。
   */
  const attachmentError = chatFileUpload.ChatAttachmentError.safeParse(raw);
  if (attachmentError.success) return { reasonCode: attachmentError.data };

  /**
   * #463: `canvas.CanvasError`，第十个闭集枚举 —— 同一个 bug 第六次发生。
   *
   * ⚠ 「第十」是**数调用点数出来的**，不是把上一条的「第九」加一：
   *   `grep -c "^  const .*safeParse(raw);"` 在本改动前报 9，本条是第 10 个。
   *   上面 F32 与 F109 两段各自记过一次「裸 grep 会多报，因为注释里也提到了它」，
   *   这里照它们的方法重数了一遍。
   *
   * `canvas.ts` 的五个注册表操作声明了 `TEMPLATE_NOT_FOUND` / `ROLE_INSUFFICIENT` /
   * `BUILTIN_TEMPLATE_UNDELETABLE` / `NO_PROJECT_ROLE` / `DEPENDENCY_UNAVAILABLE`，
   * 而它们不属于上面任何一个枚举 —— 于是前九次 safeParse 全部失败，调用方收到光秃秃的
   * `{"error":"forbidden"}`。状态码对，原因没了，而这几件事的出口互不相同：
   *   · `ROLE_INSUFFICIENT` 去找管理员；
   *   · `BUILTIN_TEMPLATE_UNDELETABLE` **找谁都没用**，19 个内置模板本来就不可归档；
   *   · `NO_PROJECT_ROLE` 是「你根本不在这个组织」。
   * 把前两个都渲染成同一个 403，用户会去要一个不存在的权限。
   *
   * ⚠ `TEMPLATE_NOT_FOUND` **走这条路是安全的**，与 `chat.NOT_VISIBLE` / `ARTIFACT_NOT_FOUND`
   *   那两条刻意不走的不同：`canvas-template.controller.ts` 里权限判定在存在性查询**之前**
   *   （见 `publish-template.ts` 的那条注释），所以一个无权者永远拿不到 404 与 403 的
   *   差别，这个码只可能出现在一个已经被授权的管理员眼前。反证在
   *   `template-lifecycle-http.test.ts` 的「普通成员发布」与「租户隔离」两条断言上：
   *   前者收到的是 403 而不是 404，后者收到的是 404 而不是别的组织的存在性。
   */
  const canvasError = canvas.CanvasError.safeParse(raw);
  if (canvasError.success) return { reasonCode: canvasError.data };

  /**
   * #465: `recording.RecordingError`，第十一个闭集枚举 —— 同一个 bug 第七次发生。
   *
   * ⚠ 「第十一」是**数调用点数出来的**，不是把上一条的「第十」加一：
   *   本改动前 `grep -c "^  const .*safeParse(raw);"` 报 10，本条是第 11 个。
   *   上面 F32 / F109 / #463 三段各自记过一次「裸 grep 会多报，因为注释里也提到了它」，
   *   这里照它们的方法重数了一遍。
   *
   * 录音会话生命周期的四个操作声明了 `CONSENT_NOT_COMPLETED` / `RETENTION_POLICY_MISSING` /
   * `SESSION_ENDED` / `SESSION_NOT_ENDED` / `MIC_NOT_GRANTED` / `ANCHOR_MISSING` …，
   * 它们不属于上面任何一个枚举 —— 前十次 safeParse 全部失败，调用方收到光秃秃的
   * `{"error":"conflict"}`。状态码对，原因没了，而这几件事的出口彼此毫无关系：
   *   · `CONSENT_NOT_COMPLETED` 去催授权，**且要能说出是谁的哪一项**；
   *   · `RETENTION_POLICY_MISSING` 去配置项目留存期，跟授权没有一点关系；
   *   · `SESSION_ENDED` 这场已经结束了，重试多少次都一样；
   *   · `MIC_NOT_GRANTED` 是这一路本来就没在录，不是权限不够。
   * 把它们都渲染成一个 409，界面只能说「操作失败」。
   *
   * ⚠ 与 `chat.NOT_VISIBLE` / `ARTIFACT_NOT_FOUND` 那两条刻意不走这条路的相反，
   *   `recording.controller.ts` 的跨租户路径抛的是 `SESSION_NOT_FOUND`，而它与
   *   「这个 id 根本不存在」返回的是同一个码 —— 因为在那条路径上二者本来就是同一件事：
   *   会话查询在租户事务里做，别的租户的行读不出来，所以不存在探测面。反证在
   *   `tests/rec/recording-http-session-lifecycle.test.ts` 的「另一个租户不能推分段」上。
   */
  const recordingError = recording.RecordingError.safeParse(raw);
  if (recordingError.success) return { reasonCode: recordingError.data };

  const personalTranscriptionError = personalRealtimeTranscription.PersonalTranscriptionError.safeParse(raw);
  if (personalTranscriptionError.success) return { reasonCode: personalTranscriptionError.data };

  /**
   * #548: `agentRuntime.AgentRuntimeError`, the FIFTEENTH closed enum —— **同一个 bug 又一次**。
   *
   * ⚠ 「第十五」是实测数出来的，不是沿用写这段话时的序号：
   *   `grep -c "^  const .*safeParse(raw);"` 在加本段之前 = 14。前面几段各自记过
   *   「序号要重新数」，因为并行开发把它改过好几次；这里照做。
   *
   * `COMPLIANCE_ATTR_UNKNOWN` 声明在 `registerModel.err` 里，却不属于上面任何一个枚举，
   * 于是十四次 safeParse 全部失败，调用方收到一个光秃秃的
   * `{"error":"bad_request","traceId":"…"}`。状态码对，原因没了——而 uc-20-1 要求
   * 「必须指出卡在哪一项」：管理员提交了一批合规属性，被告知「请求有误」却不知道是哪个值
   * 越出了组织词表，这道门就退化成一个谜。
   *
   * ⚠ 这不是实测出来的猜测：`tests/capability/model/register-model-e2e.test.ts` 的
   *   ⑤ 先红在这里，才有了这一段。少了它，那条用例拿不到码。
   *
   * ⚠ 同前十四条一样的限制：`AgentRuntimeError` 是 `@repo/contracts` 里的封闭枚举
   *   （它自己的文件头声明「每一个成员都在下方某个操作的 `err` 里出现」），
   *   在这里对着那个枚举 parse，枚举之外的任何字符串都过不来。
   *
   * ⚠ 与 `identity.PermissionReason` / `orgAdmin` **有意重叠**（`NOT_ORG_ADMIN`、
   *   `DEPENDENCY_UNAVAILABLE`、`VERSION_CHANGED`）：契约里 `NOT_ORG_ADMIN` 的注释逐字写着
   *   「判定属 `org-admin` 束，此处透传」，所以前面的 parse 先赢是契约要的结果，
   *   不是一次要去掉的碰撞。
   *
   * #595 Line A 补一笔同一枚举的第二个受益方：`trialRunAgent.err` 的 `AGENT_DEPENDENCY_FAILED`
   * 在这段登记之前同样会被静默丢弃（`ROLE_INSUFFICIENT` 因为也在 `identity.PermissionReason`
   * 里而先一步通过，掩盖了 `AGENT_DEPENDENCY_FAILED` 那一半），由
   * `trial-run-agent.test.ts` 的断言实测发现——不是新缺口，是同一段登记原本就该覆盖到的
   * 另一个操作。
   */
  const agentRuntimeError = agentRuntime.AgentRuntimeError.safeParse(raw);
  if (agentRuntimeError.success) return { reasonCode: agentRuntimeError.data };

  /**
   * 本 PR（plan-control 契约束 UC-3…UC-10/UC-13 补 HTTP 面）：`PlanControlError`
   * ——第十六个闭集枚举，**同一个 bug 又一次**（第八次），实测撞见的方式与
   * `#595 SkillUrlImportError`、`orgAdmin` 那几条完全一样：先写完 controller，
   * 真实 HTTP 往返测试断言 `reasonCode`，收到 `undefined`——这份文件是**允许列表**，
   * 没登记的码会被静默丢弃，`PLAN_REVISION_CHANGED`/`PLAN_CONSTRAINT_BLANK`/
   * `NO_ACTIVE_RUN`… 一律只剩一个光秃秃的 `{"error":"conflict"}`。
   *
   * `plan-edit-support.ts`/`confirm-plan.ts`/`pause-plan-run.ts` 等应用层函数
   * 抛出的 `PlanEditError` 携带的码本就是 `PlanControlError` 的子集
   * （`plan-edit-errors.ts` 的 `PlanEditErrorCode` 用 `Extract<PlanControlError, …>`
   * 定义），controller 层 `HttpException({reasonCode: e.code}, status)` 直接透传，
   * 这里只是把它接进既有闭集校验，不引入新码、不放开枚举外的任意字符串。
   */
  const planControlError = planControl.PlanControlError.safeParse(raw);
  if (planControlError.success) return { reasonCode: planControlError.data };

  /**
   * member-role-management delta：`platformMembers.PlatformMembersError`——加它的理由与
   * 前面每一段**逐字相同**：`MEMBER_NOT_FOUND` / `LAST_ADMIN` 在 `orgAdmin.OrgAdminError`
   * 里已经能过（两束同码同义），但 `NOT_PLATFORM_SUPERUSER` 此前只靠
   * `PlatformSuperuserGuard` 抛出、从未在任何闭集里登记——`GET /system/error-logs` 的
   * 403 在响应体里其实是光秃秃的 `{"error":"forbidden"}`，前端 `feedback-screen.tsx`
   * 按 `reasonCode === "NOT_PLATFORM_SUPERUSER"` 判「仅平台运维可见」的那个分支
   * 一直没被真正走到过。平台成员屏要靠同一个码区分「你不是超管」与「服务挂了」，
   * 所以这里把它接进闭集。仍然是闭集：枚举外的任意字符串照旧到不了客户端。
   */
  const platformOrganizationError = platformOrganizations.ErrorCode.safeParse(raw);
  if (platformOrganizationError.success) return { reasonCode: platformOrganizationError.data };
  const platformMembersError = platformMembers.PlatformMembersError.safeParse(raw);
  if (platformMembersError.success) return { reasonCode: platformMembersError.data };

  /**
   * UC-17.8 B5.3 迭代 5：`designWorkbench.DesignWorkbenchError`——PM 设计工作台的闭集。之前它一直没登记，
   * `NOT_PROJECT_OWNER` / `VERSION_NOT_FOUND` / `PROTOTYPE_PATCH_REJECTED` 到客户端都是光秃秃的
   * `forbidden` / `not_found` / `bad_request`——属性面板要靠 `PROTOTYPE_PATCH_REJECTED` 才能把
   * 结构化的 `patchReason` 接上（见 `prototypePatchRejectionOf`）。仍是闭集：枚举外的字符串到不了客户端。
   */
  const designWorkbenchError = designWorkbench.DesignWorkbenchError.safeParse(raw);
  if (designWorkbenchError.success) return { reasonCode: designWorkbenchError.data };

  /**
   * Phase 18：`knowledgeGraph.KgErrorCode`——会话记忆 / 个人空间的闭集。之前没登记，契约许诺的
   * `KG_REVISION_CHANGED`（409）、`KG_NOT_OWNER`（403）、`KG_CONTESTED_NEEDS_RESOLUTION` 等到客户端
   * 都只剩光秃秃的 `conflict` / `forbidden`，前端 `knowledge-graph-failure.ts` 按码给的人话永远用不上
   * （F14 端到端发现）。不可见与不存在仍是同一个出口：控制器对两者抛同一个码，这里只是原样放行。
   * 仍是闭集：枚举外的 `KG_*` 字符串到不了客户端。
   */
  const knowledgeGraphError = knowledgeGraph.KgErrorCode.safeParse(raw);
  if (knowledgeGraphError.success) return { reasonCode: knowledgeGraphError.data };

  /**
   * Board resource mutations use these closed codes to distinguish recoverable conflicts:
   * a stale revision can be refreshed and retried, while permanent deletion first requires
   * archiving.  Keep the global error boundary closed by parsing the contract enum instead
   * of forwarding an exception message or arbitrary response field.
   */
  const whiteboardError = whiteboard.WhiteboardErrorCode.safeParse(raw);
  return whiteboardError.success ? { reasonCode: whiteboardError.data } : {};
}

/**
 * 迭代 5：`PROTOTYPE_PATCH_REJECTED` 的结构化明细——`patchReason` 是契约闭集
 * `designPrototype.PrototypePatchRejectReason`，`nodeId` 是调用方刚刚自己点名的节点 id（它已经在自己的
 * 画布上，不泄露任何它不能命名的资源）。自由文本的 message 不过这里，只进日志。
 */
function prototypePatchRejectionOf(exception: HttpException): { patchReason?: string; nodeId?: string } {
  const body = exception.getResponse();
  if (typeof body !== "object" || body === null) return {};
  const raw = body as { reasonCode?: unknown; patchReason?: unknown; nodeId?: unknown };
  if (raw.reasonCode !== "PROTOTYPE_PATCH_REJECTED") return {};
  const reason = designPrototype.PrototypePatchRejectReason.safeParse(raw.patchReason);
  if (!reason.success) return {};
  const nodeId = designPrototype.PrototypeNodeId.safeParse(raw.nodeId);
  return nodeId.success ? { patchReason: reason.data, nodeId: nodeId.data } : { patchReason: reason.data };
}

function researchConflictDetailOf(exception: HttpException): { latestProjection?: unknown } {
  const body = exception.getResponse();
  if (typeof body !== "object" || body === null) return {};
  const raw = body as { latestProjection?: unknown; reasonCode?: unknown };
  if (raw.reasonCode !== "RESEARCH_GRAPH_VERSION_CONFLICT") return {};
  const projection = research.GuidedResearchWorkflowProjection.safeParse(raw.latestProjection);
  return projection.success ? { latestProjection: projection.data } : {};
}

/**
 * The SECOND and last piece of exception detail allowed through: an `ArtifactError` code and
 * the artifact it is about (F07 / E1).
 *
 * Same shape of exemption as `permissionReasonOf`, and it needs the same justification.
 * `REQUIRES_PINNED` is not an internal string: it is a member of a closed enum in
 * `@repo/contracts`, it is parsed against that enum here, and nothing outside it passes no
 * matter what an exception carries. `artifactId` is parsed as a plain non-empty string and
 * is only ever the PARENT of a version the caller just addressed successfully -- it
 * discloses no resource the caller could not already name.
 *
 * It has to be here because AC1's refusal is required to be actionable: uc-0-1 E1 says the
 * denial must offer 一键定版, and an interface that receives `{"error":"conflict"}` has
 * nothing to offer it with. That is the difference between a gate and a dead end -- and a
 * dead end is what users route around by copying the content somewhere the gate is not.
 */
function artifactErrorOf(exception: HttpException): { artifactError?: string; artifactId?: string } {
  const body = exception.getResponse();
  if (typeof body !== "object" || body === null) return {};
  const raw = body as { artifactError?: unknown; artifactId?: unknown };
  const code = artifact.ArtifactError.safeParse(raw.artifactError);
  if (!code.success) return {};
  const id = typeof raw.artifactId === "string" && raw.artifactId.length > 0 ? raw.artifactId : undefined;
  return id === undefined ? { artifactError: code.data } : { artifactError: code.data, artifactId: id };
}

// F11 曾在这里加过一个 `teamOccupancyOf` 结构化异常字段（`TEAM_IN_USE` 的 `blocked` 占用项），
// 服务 `mutateTeam` 的删除阻断响应。issue #2615（组织去掉团队概念）把 `mutateTeam`
// 连同 `TEAM_IN_USE` 一起移除后，这个字段已没有任何路径能产生——同一并删除，
// 不留一段永远返回 `{}` 的死代码。

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    @Inject(LOGGER_PORT) private readonly logger: LoggerPort,
    @Inject(ERROR_LOG_PORT) private readonly errorLog: ErrorLogPort,
    /**
     * issue #3082 —— 未处理异常同时记一条 `exception.unhandled` 到 debug recorder，让
     * `GET /system/debug/traces/:traceId` 在同一条链路里既看到请求也看到异常。可选注入：
     * 测试里不提供它时行为与此前逐字节相同。`record()` 同步、不抛（见端口头注）。
     */
    @Optional() @Inject(DEBUG_TRACE_PORT) private readonly debugTrace?: DebugTracePort,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const traceId = traceIdOf(http.getRequest());
    const routePath=http.getRequest<{route?:{path?:unknown}}>().route?.path;
    const enterpriseRoute=Object.values(enterpriseOperations).some(operation=>operation.path===routePath);
    const platformFinancialRead=routePath===platformOrganizations.operations.listOrganizations.path||routePath===platformOrganizations.operations.getOrganization.path;
    if((enterpriseRoute||platformFinancialRead)&&!res.headersSent)res.setHeader("Cache-Control",ENTERPRISE_CACHE_CONTROL);

    // A streaming handler (SSE / chunked) that fails after its headers went out cannot get a JSON
    // body: `res.json` would throw ERR_HTTP_HEADERS_SENT out of the filter and take the whole
    // process down (WorkspaceX Local 实测 2026-09-17, a DB stall mid-stream killed the API).
    // Log, close the connection so the client sees a broken stream, and stop.
    if (res.headersSent) {
      this.logger.error("exception after headers sent; closing response", { traceId, err: exception });
      res.end();
      return;
    }

    if (exception instanceof CreditConsumptionError) {
      this.logger.info("credit_consumption_request_refused", {traceId,code:exception.code});
      const guidance=exception.code === "credit_required" ? CreditRequiredBody.safeParse({code:exception.code,
        ownerType:exception.ownerType,ownerId:exception.ownerId,rechargePath:exception.rechargePath,...(exception.reason?{reason:exception.reason}:{}),traceId}) : null;
      if(guidance?.success)res.status(402).json(guidance.data);
      else res.status(503).json({code:"credit_accounting_unavailable",traceId});
      return;
    }

    if (exception instanceof ContractValidationError) {
      // Field-level errors are PART OF THE CONTRACT, not internal detail:
      // a path plus a zod code, never the submitted value.
      this.logger.error("contract validation failed", { traceId, err: exception });
      res.status(HttpStatus.BAD_REQUEST).json({
        error: "validation_failed",
        traceId,
        fields: exception.fields,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      this.logger.error("http exception", { traceId, err: exception, status });
      const permission=permissionReasonOf(exception);
      const permissionCode=enterpriseRoute?TeamBillingErrorCode.safeParse(permission.reasonCode):null;
      res.status(status).json({
        error: CODE_BY_STATUS[status] ?? "internal_error",
        traceId,
        ...(exception instanceof EnterpriseHttpException && TeamBillingErrorCode.safeParse(exception.enterpriseCode).success ? { code: exception.enterpriseCode } : {}),
        ...(exception instanceof BillingHttpException && BillingErrorCode.safeParse(exception.billingCode).success ? { code: exception.billingCode } : {}),
        ...(exception instanceof SubscriptionHttpException && SubscriptionErrorCode.safeParse(exception.subscriptionCode).success ? { code: exception.subscriptionCode } : {}),
        ...(exception instanceof TeamBillingHttpException && TeamBillingErrorCode.safeParse(exception.billingTeamCode).success ? {code:exception.billingTeamCode} : {}),
        ...(exception instanceof PersonalCheckoutHttpException && personalPricingOperations.createPersonalCheckout.err.includes(exception.checkoutCode) ? { code: exception.checkoutCode } : {}),
        ...(permissionCode?.success?{code:permissionCode.data}:permission),
        ...surveyErrorOf(exception),
        ...researchConflictDetailOf(exception),
        ...artifactErrorOf(exception),
        ...prototypePatchRejectionOf(exception),
        ...workSkillErrorOf(exception),
        ...workEvalErrorOf(exception),
      });
      return;
    }

    this.logger.error("unhandled exception", { traceId, err: exception });
    // ⚠ Fire-and-forget, never awaited: the response must not wait on a second I/O call, and
    //   a Postgres hiccup here (possibly the SAME outage that caused `exception` in the first
    //   place) must not turn one failure into two. See `error-log.port.ts` for why this branch
    //   specifically (not the `HttpException`/`ContractValidationError` branches above) is the
    //   one that gets persisted.
    void this.errorLog.record({ traceId, msg: "unhandled exception", detail: errorDetailOf(exception) }).catch(() => undefined);
    this.debugTrace?.record({ traceId, kind: "exception.unhandled", level: "error", msg: "unhandled exception", data: errorDetailOf(exception) });
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ error: "internal_error", traceId });
  }
}

function surveyErrorOf(exception: HttpException): {
  reasonCode?: string;
  blockers?: unknown;
} {
  const body = exception.getResponse();
  if (typeof body !== "object" || body === null) return {};
  const raw = body as { reasonCode?: unknown; blockers?: unknown };
  const reason = survey.SurveyCommandErrorCodeSchema.safeParse(raw.reasonCode);
  if (!reason.success) return {};
  if (reason.data !== "SURVEY_PUBLISH_BLOCKED")
    return { reasonCode: reason.data };
  const blockers = survey.SurveyPublishBlockerSchema.array().safeParse(raw.blockers);
  return blockers.success
    ? { reasonCode: reason.data, blockers: blockers.data }
    : { reasonCode: reason.data };
}

/**
 * Phase 20 WS02：`work-skill-meta` 的错误体（契约 `WorkSkillErrorBody`：code / message / issues[]）。
 * 同其他结构化字段：只放通过契约闭集 parse 的值（code 是封闭枚举，issues 是 file/fieldPath/message），
 * 不合契约的形状整体丢弃。E1 的 `issues[]` 是契约面的一部分（作者要据此改 frontmatter），不是内部细节。
 */
function workSkillErrorOf(exception: HttpException): Partial<z.infer<typeof WorkSkillErrorBody>> {
  const body = exception.getResponse();
  if (typeof body !== "object" || body === null) return {};
  const parsed = WorkSkillErrorBody.safeParse((body as { workSkillError?: unknown }).workSkillError);
  return parsed.success ? parsed.data : {};
}

/** Phase 20 EV04：`work-eval` 的错误体（契约 `WorkEvalErrorBody`），同上只放通过契约 parse 的值。 */
function workEvalErrorOf(exception: HttpException): Partial<z.infer<typeof WorkEvalErrorBody>> {
  const body = exception.getResponse();
  if (typeof body !== "object" || body === null) return {};
  const parsed = WorkEvalErrorBody.safeParse((body as { workEvalError?: unknown }).workEvalError);
  return parsed.success ? parsed.data : {};
}
