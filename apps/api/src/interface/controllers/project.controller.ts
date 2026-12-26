/**
 * F117 / F122 的两条路由（UC-P1 / UC-P2）。协议适配，判断全在 `application`。
 *
 *   POST /projects   建一个容器（受全局 Guard 保护）
 *   GET  /projects   两段式列表（F122，UC-P2）：`{ member, managed }`
 *
 * ## `GET /projects` 的 `orgId` 从 query 来，不从 `principal.orgId` 来
 *
 * 与 `createProject` 同一条理由：`orgId` 不是授权依据，用例拿它去查
 * **调用者在该组织的角色**，查不到就当非管理者处理（`managed` 段为 `[]`）。
 * 之所以不直接用会话里的「当前组织」，是因为契约 `listProjects.in` 显式收
 * `orgId` 这个字段——两个来源打架时（前端在多组织间来回切换但会话还没落定），
 * 让 query 参数赢，与 `createProject.in.orgId` 同型。
 *
 * ## 🔴 这里**没有**第二条创建路由，那是本 feature 的交付物之一
 *
 * Q-1 裁 C：一条创建路径 + 蓝本可选参数。三类容器**不各开一条**
 * （`POST /workshops` / `POST /research-projects` / …），空白新建也**不另开一条**。
 * 理由与 `addProjectMember` 那条「两个入口共用同一个用例」逐字相同：
 * 另开一个接口意味着不变量要写两遍，**漏掉的那一遍不会有任何东西报警**。
 * `tests/project/create-project-atomic-two-rows.test.ts` 里两条断言把它变成会红的东西
 * （唯一的路由 + 唯一的 `INSERT INTO projects` 写点）。
 *
 * ## `orgId` 从 body 来，不从路径来
 *
 * 契约 `createProject.path` 是 `/projects`，`in` 里带 `orgId` —— 与 `inviteOrgMember`
 * 那条（路径参数 + body 回声）形状不同，所以这里没有「路径参数赢」的取舍。
 * ⚠ 但 `orgId` 仍然**不是**授权依据：用例拿它去查**调用者在该组织的角色**，
 *   查不到或不是 `lead` 一律 `ORG_ROLE_INSUFFICIENT`。请求体里写谁都改不了这一点。
 *
 * ## `provenanceEventId` 不在响应体里
 *
 * 契约 `createProject.out` 要求它，而 `ProvenanceEventType` 里没有「项目已创建」
 * 这个类型（契约自己登记的 `KNOWN_CONTRACT_GAPS.P3`）。编一个 id 让响应体好看，
 * 等于宣称写了一条审计而审计里什么都没有。理由与不选边的判断写在
 * `application/project/create-project.ts` 的文件头，并已报给签核人。
 */
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { project as C, orgAdmin as OA, projectEvidence as CE } from "@repo/contracts";
import type { z } from "zod";
import { createProject } from "../../application/project/create-project";
import { listProjects } from "../../application/project/list-projects";
import { renderRoleView } from "../../application/project/render-role-view";
import { previewAsRole } from "../../application/project/preview-as-role";
import { advanceAgendaSegment } from "../../application/project/advance-agenda-segment";
import { createAgendaSegment } from "../../application/project/create-agenda-segment";
import { listAgendaSegments } from "../../application/project/list-agenda-segments";
import {
  AgendaSegmentNotFoundError,
  MergeTargetRequiredError,
} from "../../application/project/advance-agenda-segment-errors";
import { getProjectOverview } from "../../application/project/get-project-overview";
import { archiveProject } from "../../application/project/archive-project";
import { unarchiveProject } from "../../application/project/unarchive-project";
import { renameProject, updateProjectTags } from "../../application/project/update-project-tags";
import { AIDT_PROJECT_EDITOR, updateAidtProject, type AidtProjectEditor, type AidtProjectEdit } from "../../application/project/update-aidt-project";
import { addProjectMember } from "../../application/project/add-project-member";
import { changeProjectRole } from "../../application/project/change-project-role";
import { removeProjectMember } from "../../application/project/remove-project-member";
import { listProjectMembers } from "../../application/project/list-project-members";
import { listNonWorkshopMembers } from "../../application/project/list-non-workshop-member";
import { addNonWorkshopMember } from "../../application/project/add-non-workshop-member";
import { PROJECT_MEMBER_ADDED_NOTIFIER, type ProjectMemberAddedNotifier } from "../../application/project/project-invitation-ports";
import { removeNonWorkshopMember } from "../../application/project/remove-non-workshop-member";
import {
  NON_WORKSHOP_MEMBER_REPOSITORY,
  type NonWorkshopMemberRepository,
} from "../../application/project/non-workshop-member-ports";
import { listProjectResources } from "../../application/project/list-project-resources";
import { linkProjectResource } from "../../application/project/link-project-resource";
import { unlinkProjectResource } from "../../application/project/unlink-project-resource";
import { listProjectEvidence } from "../../application/project/list-project-evidence";
import { getProjectEvidence } from "../../application/project/get-project-evidence";
import { ProjectEvidenceError } from "../../application/project/evidence-errors";
import { PROJECT_EVIDENCE_REPOSITORY, type ProjectEvidencePort } from "../../application/project/project-evidence-ports";
import { EVIDENCE_SOURCE_REPOSITORY, type ProjectEvidenceSourcePort } from "../../application/project/collect-evidence/ports";
import { LOGGER_PORT, type LoggerPort } from "../../application/ports/logger.port";
import {
  PROJECT_RESOURCE_REPOSITORY,
  type ProjectResourcePort,
} from "../../application/project/project-resource-ports";
import {
  ProjectArchiveBlockedByActiveSegmentError,
  ProjectError,
  ProjectKindMismatchError,
  ProjectMemberAlreadyExistsError,
} from "../../application/project/errors";
import {
  AGENDA_SEGMENT_REPOSITORY,
  BLUEPRINT_REFERENCE_REPOSITORY,
  PROJECT_ARCHIVE_REPOSITORY,
  PROJECT_LIST_REPOSITORY,
  PROJECT_OVERVIEW_REPOSITORY,
  PROJECT_REPOSITORY,
  PROJECT_TAGS_REPOSITORY,
  type AgendaSegmentRepository,
  type BlueprintReferenceRepository,
  type ProjectArchiveRepository,
  type ProjectListRepository,
  type ProjectOverviewRepository,
  type ProjectRepository,
  type ProjectTagsRepository,
} from "../../application/project/ports";
import {
  MEMBER_SUBJECT_RESOLVER,
  PROJECT_MEMBERSHIP_REPOSITORY,
  PROJECT_MEMBER_ROSTER_REPOSITORY,
  type MemberSubjectResolver,
  type ProjectMemberRosterRepository,
  type ProjectMembershipRepository,
} from "../../application/project/member-ports";
import {
  DECISION_ID_FACTORY,
  IDENTITY_REPOSITORY,
  type IdentityRepository,
  type DecisionIdFactory,
} from "../../application/identity/ports";
import { isProjectRole } from "../../domain/identity/roles";
import {
  BINDING_REPOSITORY,
  type BindingDeps,
  type BindingRepository,
} from "../../application/artifact/binding-ports";
import {
  ARTIFACT_REPOSITORY,
  ID_FACTORY,
  type ArtifactRepository,
  type IdFactory,
} from "../../application/artifact/ports";
import {
  PROVENANCE_WRITER,
  type ProvenanceWriter,
} from "../../application/provenance/ports";
import {
  TEMPORARY_GRANT_REPOSITORY,
  type TemporaryGrantRepository,
} from "../../application/identity/temporary-grant-ports";
import { CLOCK, type Clock } from "../../application/auth/ports";
import { toOrgId } from "../../domain/org-id";
import type { Principal } from "../../domain/principal";
import { assertPrincipal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

/** 导出，供 `contract-single-source.test.ts` 断言与契约是**同一个对象**而非长得像。 */
export const CREATE_PROJECT_SCHEMA = C.operations.createProject.in;
/** 同上，`listProjects` 的入参契约。 */
export const LIST_PROJECTS_SCHEMA = C.operations.listProjects.in;
/** F04 —— `renderRoleView` / `previewAsRole` 属 `org-admin` 束，入参契约同一条纪律。 */
export const RENDER_ROLE_VIEW_SCHEMA = OA.operations.renderRoleView.in;
export const PREVIEW_AS_ROLE_SCHEMA = OA.operations.previewAsRole.in;
/** 同上，`advanceAgendaSegment` 的入参契约（F119）。 */
export const ADVANCE_AGENDA_SEGMENT_SCHEMA = C.operations.advanceAgendaSegment.in;

/** 直接取自契约的推断类型——`action` 因此是四值联合而不是裸 `string`（同 F119 domain 层）。 */
type AdvanceBody = z.infer<typeof C.operations.advanceAgendaSegment.in>;

/** #627，`createAgendaSegment` 的入参契约。 */
export const CREATE_AGENDA_SEGMENT_SCHEMA = C.operations.createAgendaSegment.in;
type CreateAgendaSegmentBody = z.infer<typeof C.operations.createAgendaSegment.in>;

/** 同上，`getProjectOverview` 的入参契约（F123）。 */
export const GET_PROJECT_OVERVIEW_SCHEMA = C.operations.getProjectOverview.in;
/** #609：GET 没有 body，路径参数照样要过一遍契约的 `in`——同 `overview` 那条路由的理由。 */
export const LIST_PROJECT_MEMBERS_SCHEMA = C.operations.listProjectMembers.in;
/** 同上，`archiveProject` / `unarchiveProject` 的入参契约（F124）。两者形状相同：`{ projectId }`。 */
export const ARCHIVE_PROJECT_SCHEMA = C.operations.archiveProject.in;
export const UNARCHIVE_PROJECT_SCHEMA = C.operations.unarchiveProject.in;
/** 同上，`updateProjectTags` 的入参契约（F185，2026-08-16 delta）。 */
export const UPDATE_PROJECT_TAGS_SCHEMA = C.operations.updateProjectTags.in;
/** 同上，F125 三个成员操作的入参契约。 */
export const ADD_PROJECT_MEMBER_SCHEMA = C.operations.addProjectMember.in;
export const CHANGE_PROJECT_ROLE_SCHEMA = C.operations.changeProjectRole.in;
export const REMOVE_PROJECT_MEMBER_SCHEMA = C.operations.removeProjectMember.in;

/** 项目中枢 B2-S1（#4425）：项目资源关联三条的入参契约。 */
export const LIST_PROJECT_RESOURCES_SCHEMA = C.operations.listProjectResources.in;
export const LINK_PROJECT_RESOURCE_SCHEMA = C.operations.linkProjectResource.in;
export const UNLINK_PROJECT_RESOURCE_SCHEMA = C.operations.unlinkProjectResource.in;
export const LIST_PROJECT_EVIDENCE_SCHEMA = CE.operations.listProjectEvidence.in;
export const GET_PROJECT_EVIDENCE_SCHEMA = CE.operations.getProjectEvidence.in;
type LinkResourceBody = z.infer<typeof C.operations.linkProjectResource.in>;

/** 项目中枢 B3-T5（#4499）：非工作坊两类容器的协作者三条。 */
export const LIST_NON_WORKSHOP_MEMBERS_SCHEMA = C.operations.listNonWorkshopMembers.in;
export const ADD_NON_WORKSHOP_MEMBER_SCHEMA = C.operations.addNonWorkshopMember.in;
export const REMOVE_NON_WORKSHOP_MEMBER_SCHEMA = C.operations.removeNonWorkshopMember.in;
type AddNonWorkshopMemberBody = z.infer<typeof C.operations.addNonWorkshopMember.in>;

type AddMemberBody = z.infer<typeof C.operations.addProjectMember.in>;
type ChangeRoleBody = z.infer<typeof C.operations.changeProjectRole.in>;

type CreateBody = z.infer<typeof CREATE_PROJECT_SCHEMA>;

@Controller()
export class ProjectController {
  constructor(
    @Inject(PROJECT_REPOSITORY) private readonly repo: ProjectRepository,
    @Inject(PROJECT_LIST_REPOSITORY) private readonly listRepo: ProjectListRepository,
    @Inject(PROJECT_OVERVIEW_REPOSITORY) private readonly overviewRepo: ProjectOverviewRepository,
    @Inject(IDENTITY_REPOSITORY) private readonly identity: IdentityRepository,
    @Inject(DECISION_ID_FACTORY) private readonly decisions: DecisionIdFactory,
    @Inject(AGENDA_SEGMENT_REPOSITORY) private readonly segments: AgendaSegmentRepository,
    @Inject(PROJECT_ARCHIVE_REPOSITORY) private readonly archiveRepo: ProjectArchiveRepository,
    @Inject(PROJECT_TAGS_REPOSITORY) private readonly tagsRepo: ProjectTagsRepository,
    @Inject(PROJECT_MEMBERSHIP_REPOSITORY) private readonly members: ProjectMembershipRepository,
    @Inject(PROJECT_MEMBER_ROSTER_REPOSITORY) private readonly roster: ProjectMemberRosterRepository,
    @Inject(MEMBER_SUBJECT_RESOLVER) private readonly memberSubjects: MemberSubjectResolver,
    @Inject(BINDING_REPOSITORY) private readonly bindings: BindingRepository,
    @Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepository,
    @Inject(ID_FACTORY) private readonly ids: IdFactory,
    @Inject(PROVENANCE_WRITER) private readonly provenance: ProvenanceWriter,
    @Inject(TEMPORARY_GRANT_REPOSITORY) private readonly grants: TemporaryGrantRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BLUEPRINT_REFERENCE_REPOSITORY) private readonly blueprintReference: BlueprintReferenceRepository,
    @Inject(PROJECT_RESOURCE_REPOSITORY) private readonly projectResources: ProjectResourcePort,
    @Inject(NON_WORKSHOP_MEMBER_REPOSITORY) private readonly nonWorkshopMembers: NonWorkshopMemberRepository,
    @Inject(PROJECT_EVIDENCE_REPOSITORY) private readonly projectEvidence: ProjectEvidencePort,
    @Inject(EVIDENCE_SOURCE_REPOSITORY) private readonly evidenceSources: ProjectEvidenceSourcePort,
    @Inject(LOGGER_PORT) private readonly logger: LoggerPort,
    @Inject(PROJECT_MEMBER_ADDED_NOTIFIER) private readonly memberAddedNotifier: ProjectMemberAddedNotifier,
    @Inject(AIDT_PROJECT_EDITOR) private readonly aidtEditor: AidtProjectEditor,
  ) {}

  /**
   * F123 只复用这一整套（`listBackflow` 要求完整的 `BindingDeps`），不新开一套
   * 「只带 bindings + auth」的窄类型——同 `ArtifactBindingController` 的 `deps` getter。
   */
  private get bindingDeps(): BindingDeps {
    return {
      bindings: this.bindings,
      artifacts: this.artifacts,
      auth: { repo: this.identity, ids: this.decisions },
      ids: this.ids,
      provenance: this.provenance,
    };
  }

  @Post("/projects")
  async create(
    @Body(new ZodBodyPipe(CREATE_PROJECT_SCHEMA)) body: CreateBody,
    @CurrentPrincipal() principal: Principal,
  ) {
    assertPrincipal(principal);

    try {
      const out = await createProject(
        { repo: this.repo, identity: this.identity, blueprintReference: this.blueprintReference },
        {
          orgId: toOrgId(body.orgId),
          actorId: principal.userId,
          name: body.name,
          kind: body.kind,
          blueprintVersionId: body.blueprintVersionId,
          ...(body.profile === undefined ? {} : { profile: body.profile }),
          ...(body.courseTag === undefined ? {} : { courseTag: body.courseTag }),
          ...(body.aidtCover === undefined ? {} : { aidtCover: body.aidtCover }),
        },
      );
      // ⚠ `created`/`initialized` 都不进响应体：契约的 `out` 是 `.strict()`，
      //   BP-08 本轮未走新的契约 delta 加字段（`application/project/ports.ts` 的
      //   `CreatedProject.initialized` 头注）。`created` 只是让幂等在测试里可断言；
      //   把它们暴露出去，前端会拿"这次是不是新建/初始化了什么"去分支，
      //   而这两件事在契约层面目前都没有对应位置。
      return { id: out.id, kind: out.kind, status: out.status, ...(out.aidtCover ? { aidtCover: out.aidtCover } : {}) };
    } catch (e) {
      if (e instanceof ProjectError) {
        // ⚠ `INVALID_KIND` 在 HTTP 上**到不了这里**：`ZodBodyPipe` 会先用契约的
        //   三值闭集把它拦成字段级 400。留着这一支不是死代码——用例的 `kind` 收的是
        //   `string`，任何不经 HTTP 的调用方（脚本、未来的队列消费者）都走那道门，
        //   而它们抛出来的码必须与契约对得上。
        if (e.reasonCode === "INVALID_KIND" || e.reasonCode === "INVALID_CREATION_PROFILE") {
          throw new BadRequestException({ reasonCode: e.reasonCode });
        }
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          // 503 而不是 403：判定服务不可用**不是**一个裁定。把它渲染成拒绝，
          // 用户会去找管理员要一个他本来就有的权限。
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        // BP-08：五个蓝本相关码，映射与 `blueprint.controller.ts` 对同名码的映射逐字一致
        // （同码同义不该在 HTTP 状态码这一层又分叉出两种渲染）。
        if (e.reasonCode === "BLUEPRINT_NOT_FOUND") {
          throw new NotFoundException({ reasonCode: e.reasonCode });
        }
        if (e.reasonCode === "BLUEPRINT_NOT_VISIBLE") {
          throw new ForbiddenException({ reasonCode: e.reasonCode });
        }
        if (
          e.reasonCode === "BLUEPRINT_NOT_PUBLISHED" ||
          e.reasonCode === "BLUEPRINT_VERSION_ARCHIVED" ||
          e.reasonCode === "INITIALIZATION_FAILED"
        ) {
          // 422：请求形式合法，但当前资源状态不满足语义前置条件——同
          // `blueprint.controller.ts` 的 `publishBlueprintVersion` 对 `gate-blocked` 的映射。
          throw new UnprocessableEntityException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  @Get("/projects")
  async list(
    @Query("orgId") orgId: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Query("includeAidtCover") includeAidtCover?: string,
  ) {
    assertPrincipal(principal);
    // GET 没有 body，契约的 `in` 照样要过一遍——同 `backflow` 那条路由的理由：
    // 跳过它，`GET /projects` 就是唯一一个没有任何东西校验入参的操作。
    const input = new ZodBodyPipe(LIST_PROJECTS_SCHEMA).transform({ orgId, includeAidtCover }) as z.infer<typeof LIST_PROJECTS_SCHEMA>;

    try {
      const out = await listProjects(
        { repo: this.listRepo, identity: this.identity },
        {
          orgId: toOrgId(input.orgId), actorId: principal.userId,
          ...(input.includeAidtCover === "1" ? { includeAidtCover: true } : {}),
        },
      );
      return out;
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * F04 `RenderRoleView` —— 同一套屏按项目角色裁剪。
   *
   * ⚠ 契约 `err: []`：这条路由**永不 403/503**，无权限时也是 200 +
   * `allowed:false` 的 `decision`（见 `render-role-view.ts` 头部理由）。
   */
  @Get("/projects/:projectId/role-view")
  async roleView(
    @Param("projectId") projectId: string,
    @Query("orgId") orgId: string | undefined,
    @Query("screen") screen: string | undefined,
    @CurrentPrincipal() principal: Principal,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(RENDER_ROLE_VIEW_SCHEMA).transform({ projectId, orgId, screen }) as {
      projectId: string;
      orgId: string;
      screen: string;
    };
    return renderRoleView(
      { repo: this.identity, ids: this.decisions },
      {
        userId: principal.userId,
        orgId: toOrgId(input.orgId),
        projectId: input.projectId,
        screen: input.screen,
      },
    );
  }

  /**
   * F04 `PreviewAsRole` —— 视角切换器（引导师/项目负责人预览别人看到什么）。
   *
   * ⚠ I-30：切换视角不改数据，只改可见范围；预览态下全部写端点必须另经
   * `authorizeProjectWrite({ previewing: true })`，本路由本身不执行、也不暴露任何写操作。
   */
  @Get("/projects/:projectId/role-view/preview")
  async previewRoleView(
    @Param("projectId") projectId: string,
    @Query("screen") screen: string | undefined,
    @Query("asRole") asRole: string | undefined,
    @CurrentPrincipal() principal: Principal,
  ) {
    assertPrincipal(principal);
    // ⚠ 契约 `previewAsRole.in` **没有** `orgId` 字段（与 `renderRoleView` 不同形）：
    // orgId 取自会话里的 `principal.orgId`，不再走 query——这是签核契约本身的形状，不是本
    // 实现临时决定的。
    const input = new ZodBodyPipe(PREVIEW_AS_ROLE_SCHEMA).transform({ projectId, asRole }) as {
      projectId: string;
      asRole: string;
    };
    if (!isProjectRole(input.asRole)) {
      throw new BadRequestException({ reasonCode: "INVALID_ROLE" });
    }
    try {
      return await previewAsRole(
        { repo: this.identity, ids: this.decisions, provenance: this.provenance },
        {
          userId: principal.userId,
          orgId: principal.orgId,
          projectId: input.projectId,
          screen: screen ?? "project-workbench",
          asRole: input.asRole,
        },
      );
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * F119 UC-P7：推进 / 提前结束 / 跳过 / 合并。`workshopId` 在超类型模型下与 `projectId`
   * 同值域（F116），鉴权仍走 `authorize({ object: { kind: "project", id: workshopId } })`——
   * 同 `bind-to-project-step` 一路复用「project」这个 object kind，不为工作坊另开一种。
   */
  @Post("/workshops/:workshopId/agenda-segments/:segmentId/advance")
  async advance(
    @CurrentPrincipal() principal: Principal,
    @Param("workshopId") workshopId: string,
    @Param("segmentId") segmentId: string,
    @Body(new ZodBodyPipe(ADVANCE_AGENDA_SEGMENT_SCHEMA)) body: AdvanceBody,
  ) {
    assertPrincipal(principal);
    // 同 `bind`/`upgrade` 的纪律：路径是资源，body 是契约校验的对象，两者不一致时
    // 不许静默择一——否则审计里记的可能不是调用者以为自己在动的那一条环节。
    if (body.workshopId !== workshopId || body.segmentId !== segmentId) {
      throw new BadRequestException("workshop_or_segment_id_mismatch");
    }

    try {
      const out = await advanceAgendaSegment(
        {
          auth: { repo: this.identity, ids: this.decisions },
          segments: this.segments,
          provenance: this.provenance,
          // F127: real storage layer for `revokedTemporaryGrants` -- see
          // `advance-agenda-segment.ts`'s header and `pg-temporary-grant-repository.ts`.
          grants: this.grants,
          clock: { now: () => this.clock.now().toISOString() },
        },
        {
          userId: principal.userId,
          orgId: principal.orgId,
          workshopId,
          segmentId,
          action: body.action,
          mergeIntoSegmentId: body.mergeIntoSegmentId,
        },
      );
      return out;
    } catch (e) {
      if (e instanceof AgendaSegmentNotFoundError) {
        // ⚠ 契约的 `err` 里没有专门的码——见 `advance-agenda-segment-errors.ts` 头注。
        throw new NotFoundException();
      }
      if (e instanceof MergeTargetRequiredError) {
        throw new BadRequestException("merge_requires_target");
      }
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        // 409，不是 403：这两个码是**状态冲突**（并发抢到同一个 active 名额 / 对终态
        // 再次操作），调用者的权限没有问题——同 `CANNOT_DOWNGRADE` 在 binding 控制器
        // 里的映射（`artifact-binding.controller.ts:213`）。
        if (e.reasonCode === "SEGMENT_ALREADY_ACTIVE" || e.reasonCode === "SEGMENT_TERMINAL") {
          throw new ConflictException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * #627 UC-P6：新建一条环节。契约 `path` 与 `advance` 同前缀，`workshopId` 走路径
   * 参数、其余字段走 body——`in.workshopId` 在契约里是必填的（`.strict()`），与
   * `advance` 的「路径/body 双写、必须一致」不同形：这里只有路径一个来源，
   * body 里的 `workshopId` 只是契约形状本身要求的回声字段，用路径值覆盖，不比对
   * 后 400——同 `bindTemplateToSegment` 的路径参数优先处理方式，没有第二个来源
   * 需要防「悄悄择一」。
   */
  @Post("/workshops/:workshopId/agenda-segments")
  async createSegment(
    @CurrentPrincipal() principal: Principal,
    @Param("workshopId") workshopId: string,
    @Body(new ZodBodyPipe(CREATE_AGENDA_SEGMENT_SCHEMA)) body: CreateAgendaSegmentBody,
  ) {
    assertPrincipal(principal);
    try {
      const segment = await createAgendaSegment(
        { auth: { repo: this.identity, ids: this.decisions }, segments: this.segments },
        {
          userId: principal.userId,
          orgId: principal.orgId,
          workshopId,
          agendaSegmentDefinitionId: body.agendaSegmentDefinitionId,
          ordinal: body.ordinal,
          title: body.title,
          duration: body.duration,
        },
      );
      return C.operations.createAgendaSegment.out.parse(segment);
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * #853 UC-P6：`listAgendaSegments`——与 `createSegment` 同一个路径前缀、同一张表，
   * 补的是这条契约操作本身从未挂过 controller 的实现缺口（见
   * `application/project/list-agenda-segments.ts` 文件头）。拒绝面与 `createSegment`
   * 同型：`AUTH_SERVICE_UNAVAILABLE` → 503（判定服务不可用不是裁定），其余 → 403。
   * 实践中 `PROJECT_ROLE_INSUFFICIENT` 不可达（`read.published` 四种角色都持有），
   * 但契约 `err` 只声明了 `NO_PROJECT_ROLE`，所以 catch-all 就是它。
   */
  @Get("/workshops/:workshopId/agenda-segments")
  async listSegments(
    @CurrentPrincipal() principal: Principal,
    @Param("workshopId") workshopId: string,
  ) {
    assertPrincipal(principal);
    try {
      const segments = await listAgendaSegments(
        { auth: { repo: this.identity, ids: this.decisions }, segments: this.segments },
        { userId: principal.userId, orgId: principal.orgId, workshopId },
      );
      return C.operations.listAgendaSegments.out.parse(segments);
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * F123 / UC-P3。三态在这里映射成三种 HTTP 呈现，互不可混：
   *   200   正常返回（含空态——`backflow: []` / 四个角色计数为 0 都是合法的 200 体）
   *   403   `NO_PROJECT_ROLE` / `ADMIN_NOT_SUPERUSER`（分层无权限，两个不同的 reasonCode）
   *   503   `DEPENDENCY_UNAVAILABLE`（依赖失败——不得渲染成空列表，见用例文件头）
   */
  @Get("/projects/:projectId/overview")
  async overview(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
  ) {
    assertPrincipal(principal);
    // GET 没有 body，契约的 `in` 照样要过一遍——同 `list`/`backflow` 两条路由的理由。
    const input = new ZodBodyPipe(GET_PROJECT_OVERVIEW_SCHEMA).transform({ projectId }) as {
      projectId: string;
    };

    try {
      return await getProjectOverview(
        {
          repo: this.overviewRepo,
          auth: { repo: this.identity, ids: this.decisions },
          binding: this.bindingDeps,
        },
        {
          userId: principal.userId,
          orgId: principal.orgId,
          projectId: input.projectId,
        },
      );
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE" || e.reasonCode === "DEPENDENCY_UNAVAILABLE") {
          // ⚠ 两者都是 503：判定服务不可用、以及本操作自己的依赖不可用，都不是一个
          //   裁定，渲染成 403 会让用户去找管理员要一个他本来就有的权限。
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * F124 UC-P4 `archiveProject`。`orgId` 取自 `principal.orgId`——同 `advance`/`overview`
   * 两条路由的形状，契约 `archiveProject.in` 本就只有 `{ projectId }`，没有 `orgId` 字段。
   *
   * ⚠ `active-segment-exists`（U-2⑵）落成一个**不带 `reasonCode` 的裸 400**——
   * 契约的 `archiveProject.err` 表达不了这个已裁定的失败（`KNOWN_CONTRACT_GAPS.P7`），
   * 见 `application/project/errors.ts` 的 `ProjectArchiveBlockedByActiveSegmentError`
   * 文件头。这不是本路由的疏漏，是已知、已报告的契约缺口。
   */
  @Post("/projects/:projectId/archive")
  async archive(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(ARCHIVE_PROJECT_SCHEMA).transform({ projectId }) as {
      projectId: string;
    };

    try {
      return await archiveProject(
        { repo: this.archiveRepo, identity: this.identity },
        { orgId: principal.orgId, actorId: principal.userId, projectId: input.projectId },
      );
    } catch (e) {
      if (e instanceof ProjectArchiveBlockedByActiveSegmentError) {
        throw new BadRequestException();
      }
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * F124 UC-P4 `unarchiveProject`（U-2⑴ 裁 a：归档可逆，权限同归档者）。
   */
  @Post("/projects/:projectId/unarchive")
  async unarchive(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(UNARCHIVE_PROJECT_SCHEMA).transform({ projectId }) as {
      projectId: string;
    };

    try {
      return await unarchiveProject(
        { repo: this.archiveRepo, identity: this.identity },
        { orgId: principal.orgId, actorId: principal.userId, projectId: input.projectId },
      );
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * `updateProjectTags`（F185，2026-08-16 delta）。`orgId` 取自 `principal.orgId`——
   * 同 `archive`/`unarchive` 两条路由的形状，契约 `updateProjectTags.in` 的
   * `projectId` 来自路径，`tags` 来自 body，两者合并后一起过 `ZodBodyPipe`。
   */
  @Patch("/projects/:projectId/tags")
  async updateTags(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Body() rawBody: unknown,
  ) {
    assertPrincipal(principal);
    const body = (rawBody ?? {}) as { tags?: unknown };
    const input = new ZodBodyPipe(UPDATE_PROJECT_TAGS_SCHEMA).transform({
      projectId,
      tags: body.tags,
    }) as { projectId: string; tags: string[] };

    try {
      return await updateProjectTags(
        { repo: this.tagsRepo, identity: this.identity },
        { orgId: principal.orgId, actorId: principal.userId, projectId: input.projectId, tags: input.tags },
      );
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        if (e.reasonCode === "PROJECT_NOT_FOUND") {
          throw new NotFoundException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  @Patch(C.operations.updateAidtProject.path)
  async editAidtProject(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Body(new ZodBodyPipe(C.operations.updateAidtProject.in)) input: AidtProjectEdit,
  ) {
    assertPrincipal(principal);
    if (input.projectId !== projectId) throw new BadRequestException("project_id_mismatch");
    try {
      return await updateAidtProject({ repo: this.identity, ids: this.decisions }, this.aidtEditor, principal, input);
    } catch (error) {
      if (!(error instanceof ProjectError)) throw error;
      const body = { reasonCode: error.reasonCode };
      if (error.reasonCode === "AUTH_SERVICE_UNAVAILABLE") throw new ServiceUnavailableException(body);
      if (error.reasonCode === "PROJECT_NOT_FOUND") throw new NotFoundException(body);
      if (error.reasonCode === "PROJECT_TAG_LIMIT_EXCEEDED") throw new BadRequestException(body);
      throw new ForbiddenException(body);
    }
  }

  @Patch("/projects/:projectId/name")
  async rename(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Body() rawBody: unknown,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(C.operations.renameProject.in).transform({ ...Object(rawBody), projectId }) as z.infer<typeof C.operations.renameProject.in>;
    try {
      return await renameProject(
        { repo: this.tagsRepo, identity: this.identity },
        { orgId: principal.orgId, actorId: principal.userId, projectId: input.projectId, name: input.name },
      );
    } catch (error) {
      if (!(error instanceof ProjectError)) throw error;
      const body = { reasonCode: error.reasonCode };
      if (error.reasonCode === "AUTH_SERVICE_UNAVAILABLE") throw new ServiceUnavailableException(body);
      if (error.reasonCode === "PROJECT_NOT_FOUND") throw new NotFoundException(body);
      throw new ForbiddenException(body);
    }
  }

  /**
   * #609 UC-P9 `listProjectMembers` —— 与 `addProjectMember` **同路径不同方法**
   * （`POST` 写 / `GET` 读）。拒绝面与同束其它读路由同型：`AUTH_SERVICE_UNAVAILABLE` → 503
   * （判定服务不可用不是一个裁定，渲染成 403 会让用户去找管理员要一个他本来就有的权限），
   * 其余 → 403。
   *
   * ⚠ 非工作坊两类返回的是 `{ members: null }` 的 **200**，不是 404 也不是空数组——
   *   「这一类容器的名单尚未建（设计缺口）」是一个如实的成功响应，前端据此显示那句话；
   *   见 `application/project/list-project-members.ts` 文件头。
   */
  @Get("/projects/:projectId/members")
  async listMembers(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(LIST_PROJECT_MEMBERS_SCHEMA).transform({ projectId }) as {
      projectId: string;
    };

    try {
      const result = await listProjectMembers(
        { auth: { repo: this.identity, ids: this.decisions }, roster: this.roster },
        { userId: principal.userId, orgId: principal.orgId, projectId: input.projectId },
      );
      // 响应体过一遍契约（contract-design 硬规则 6）——`out` 是 `.strict()` 的，
      // 多一个字段会在这里红，而不是在联调时。
      return C.operations.listProjectMembers.out.parse(result);
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * F125 UC-P9 `addProjectMember` —— 两个入口（`subject.kind: "orgUser" | "inviteToken"`）
   * 共用同一个 application 用例，见 `application/project/add-project-member.ts` 文件头。
   *
   * ⚠ `orgId` 取自 `principal.orgId`，同 `advance`/`overview`/`archive` 几条路由的形状——
   * 契约 `addProjectMember.in` 本就只有 `projectId`/`subject`/`projectRole`/`isHost`，
   * 没有 `orgId` 字段。
   */
  @Post("/projects/:projectId/members")
  async addMember(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Body(new ZodBodyPipe(ADD_PROJECT_MEMBER_SCHEMA)) body: AddMemberBody,
  ) {
    assertPrincipal(principal);
    if (body.projectId !== projectId) {
      throw new BadRequestException("project_id_mismatch");
    }

    try {
      return await addProjectMember(
        {
          identity: this.identity,
          members: this.members,
          resolver: this.memberSubjects,
          provenance: this.provenance,
        },
        {
          actorId: principal.userId,
          orgId: principal.orgId,
          projectId,
          subject: body.subject,
          projectRole: body.projectRole,
          isHost: body.isHost,
        },
      );
    } catch (e) {
      if (e instanceof ProjectMemberAlreadyExistsError) {
        // ⚠ 契约没有为「已经是成员」命名任何码——见该类文件头。落成一个不带码的 400。
        throw new BadRequestException();
      }
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * F125 UC-P9 `changeProjectRole`——下一次请求即生效（Q-4③），不缓存跨请求判定结论。
   */
  @Patch("/projects/:projectId/members/:userId")
  async changeMemberRole(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Param("userId") userId: string,
    @Body(new ZodBodyPipe(CHANGE_PROJECT_ROLE_SCHEMA)) body: ChangeRoleBody,
  ) {
    assertPrincipal(principal);
    if (body.projectId !== projectId || body.userId !== userId) {
      throw new BadRequestException("project_or_user_id_mismatch");
    }

    try {
      return await changeProjectRole(
        { identity: this.identity, members: this.members, provenance: this.provenance },
        {
          actorId: principal.userId,
          orgId: principal.orgId,
          projectId,
          userId,
          projectRole: body.projectRole,
          isHost: body.isHost,
        },
      );
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }

  /**
   * F125 UC-P9 `removeProjectMember`。契约 `removeProjectMember.in` 是 `{ projectId, userId }`,
   * 两者都已在路径参数里,不需要额外的 body 回声比对（同 GET 路由用 query 参数过一遍契约
   * 校验的理由，这里两个字段都来自路径，直接构造后过校验）。
   */
  @Delete("/projects/:projectId/members/:userId")
  async removeMember(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Param("userId") userId: string,
  ) {
    assertPrincipal(principal);
    REMOVE_PROJECT_MEMBER_SCHEMA.parse({ projectId, userId });

    try {
      return await removeProjectMember(
        { identity: this.identity, members: this.members, provenance: this.provenance },
        { actorId: principal.userId, orgId: principal.orgId, projectId, userId },
      );
    } catch (e) {
      if (e instanceof ProjectError) {
        if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
          throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
        }
        throw new ForbiddenException({ reasonCode: e.reasonCode });
      }
      throw e;
    }
  }
  /**
   * 项目中枢 B3-T5（#4499）：研究项目 / 用户洞察两类容器的协作者三条（`/collaborators`）。
   * 路径取契约符号。拒绝面：`AUTH_SERVICE_UNAVAILABLE` → 503；`ProjectKindMismatchError`
   * （拿工作坊容器调这组路由）→ **400 不带码** `project_kind_mismatch`，形状同上方
   * `project_id_mismatch`；其余 `ProjectError` → 403。`orgId` 取自 `principal.orgId`。
   */
  private get nonWorkshopMemberDeps() {
    return {
      identity: this.identity,
      ids: this.decisions,
      members: this.nonWorkshopMembers,
      provenance: this.provenance,
      // #4787：加人成功后尽力而为地通知被加的人；失败只记日志。
      notifier: this.memberAddedNotifier,
      log: (message: string, detail: Record<string, unknown>) =>
        this.logger.error(message, { traceId: "project-member-added", err: detail.err ?? message }),
    };
  }

  private static rethrowNonWorkshopMemberError(e: unknown): never {
    if (e instanceof ProjectKindMismatchError) {
      throw new BadRequestException("project_kind_mismatch");
    }
    if (e instanceof ProjectError) {
      if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
        throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
      }
      throw new ForbiddenException({ reasonCode: e.reasonCode });
    }
    throw e;
  }

  @Get(C.operations.listNonWorkshopMembers.path)
  async listNonWorkshopMembers(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(LIST_NON_WORKSHOP_MEMBERS_SCHEMA).transform({ projectId }) as { projectId: string };
    try {
      const result = await listNonWorkshopMembers(this.nonWorkshopMemberDeps, {
        actorId: principal.userId,
        orgId: principal.orgId,
        projectId: input.projectId,
      });
      return C.operations.listNonWorkshopMembers.out.parse(result);
    } catch (e) {
      ProjectController.rethrowNonWorkshopMemberError(e);
    }
  }

  @Post(C.operations.addNonWorkshopMember.path)
  async addNonWorkshopMember(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Body(new ZodBodyPipe(ADD_NON_WORKSHOP_MEMBER_SCHEMA)) body: AddNonWorkshopMemberBody,
  ) {
    assertPrincipal(principal);
    if (body.projectId !== projectId) throw new BadRequestException("project_id_mismatch");
    try {
      const result = await addNonWorkshopMember(this.nonWorkshopMemberDeps, {
        actorId: principal.userId,
        orgId: principal.orgId,
        projectId,
        userId: body.userId,
        role: body.role,
        ...(body.aidtAdmin !== undefined ? { aidtAdmin: body.aidtAdmin } : {}),
      });
      return C.operations.addNonWorkshopMember.out.parse(result);
    } catch (e) {
      ProjectController.rethrowNonWorkshopMemberError(e);
    }
  }

  @Delete(C.operations.removeNonWorkshopMember.path)
  async removeNonWorkshopMember(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Param("userId") userId: string,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(REMOVE_NON_WORKSHOP_MEMBER_SCHEMA).transform({ projectId, userId }) as {
      projectId: string;
      userId: string;
    };
    try {
      const result = await removeNonWorkshopMember(this.nonWorkshopMemberDeps, {
        actorId: principal.userId,
        orgId: principal.orgId,
        projectId: input.projectId,
        userId: input.userId,
      });
      return C.operations.removeNonWorkshopMember.out.parse(result);
    } catch (e) {
      ProjectController.rethrowNonWorkshopMemberError(e);
    }
  }

  /**
   * 项目中枢 B2-S1（#4425）：项目资源关联三条。路径取契约符号（`C.operations.*.path`），
   * 不复写字面量。拒绝面：`AUTH_SERVICE_UNAVAILABLE` → 503；`RESOURCE_NOT_FOUND` → 404
   * （「不存在」与「不是你的」同一个出口）；其余 → 403。`orgId` 取自 `principal.orgId`。
   */
  private get resourceDeps() {
    return {
      auth: { repo: this.identity, ids: this.decisions },
      resources: this.projectResources,
      // B3-T1（#4495）：挂载成功后顺带采证据；失败只记日志（见 `link-project-resource.ts`）。
      evidence: { sources: this.evidenceSources, evidence: this.projectEvidence },
      logger: this.logger,
    };
  }

  private static rethrowResourceError(e: unknown): never {
    if (e instanceof ProjectError) {
      if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
        throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
      }
      if (e.reasonCode === "RESOURCE_NOT_FOUND") {
        throw new NotFoundException({ reasonCode: e.reasonCode });
      }
      throw new ForbiddenException({ reasonCode: e.reasonCode });
    }
    throw e;
  }

  @Get(C.operations.listProjectResources.path)
  async listResources(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(LIST_PROJECT_RESOURCES_SCHEMA).transform({ projectId }) as { projectId: string };
    try {
      const result = await listProjectResources(this.resourceDeps, {
        userId: principal.userId,
        orgId: principal.orgId,
        projectId: input.projectId,
      });
      return C.operations.listProjectResources.out.parse(result);
    } catch (e) {
      ProjectController.rethrowResourceError(e);
    }
  }

  @Post(C.operations.linkProjectResource.path)
  async linkResource(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Body(new ZodBodyPipe(LINK_PROJECT_RESOURCE_SCHEMA)) body: LinkResourceBody,
  ) {
    assertPrincipal(principal);
    if (body.projectId !== projectId) throw new BadRequestException("project_id_mismatch");
    try {
      const result = await linkProjectResource(this.resourceDeps, {
        userId: principal.userId,
        orgId: principal.orgId,
        projectId,
        kind: body.kind,
        resourceId: body.resourceId,
      });
      return C.operations.linkProjectResource.out.parse(result);
    } catch (e) {
      ProjectController.rethrowResourceError(e);
    }
  }

  @Delete(C.operations.unlinkProjectResource.path)
  async unlinkResource(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Param("kind") kind: string,
    @Param("resourceId") resourceId: string,
  ) {
    assertPrincipal(principal);
    // 路径里的 `kind` 也要过契约枚举——一个不在闭合枚举里的 kind 是 400，不是查一张不存在的表。
    const input = new ZodBodyPipe(UNLINK_PROJECT_RESOURCE_SCHEMA).transform({ projectId, kind, resourceId }) as z.infer<
      typeof UNLINK_PROJECT_RESOURCE_SCHEMA
    >;
    try {
      const result = await unlinkProjectResource(this.resourceDeps, {
        userId: principal.userId,
        orgId: principal.orgId,
        projectId: input.projectId,
        kind: input.kind,
        resourceId: input.resourceId,
      });
      return C.operations.unlinkProjectResource.out.parse(result);
    } catch (e) {
      ProjectController.rethrowResourceError(e);
    }
  }

  /**
   * 项目中枢 B3-T1（#4495）：项目证据库两条读（契约 `projectEvidence.operations.*`，路径取契约符号）。
   * 拒绝面：`AUTH_SERVICE_UNAVAILABLE` → 503；`EVIDENCE_NOT_FOUND` → 404；`NO_PROJECT_ROLE` → 403。
   * 查询串是字符串：`includeRevoked` 只认 "true"，`limit` 转数字后一起过契约 `in` schema（越界 400）。
   */
  private get evidenceDeps() {
    return { auth: { repo: this.identity, ids: this.decisions }, evidence: this.projectEvidence };
  }

  private static rethrowEvidenceError(e: unknown): never {
    if (e instanceof ProjectEvidenceError) {
      if (e.reasonCode === "AUTH_SERVICE_UNAVAILABLE") {
        throw new ServiceUnavailableException({ reasonCode: e.reasonCode });
      }
      if (e.reasonCode === "EVIDENCE_NOT_FOUND") {
        throw new NotFoundException({ reasonCode: e.reasonCode });
      }
      throw new ForbiddenException({ reasonCode: e.reasonCode });
    }
    throw e;
  }

  @Get(CE.operations.listProjectEvidence.path)
  async listEvidence(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Query("sourceKind") sourceKind: string | undefined,
    @Query("includeRevoked") includeRevoked: string | undefined,
    @Query("limit") limit: string | undefined,
    @Query("cursor") cursor: string | undefined,
  ) {
    assertPrincipal(principal);
    const rawLimit = limit === undefined || limit === "" ? undefined : Number(limit);
    const input = new ZodBodyPipe(LIST_PROJECT_EVIDENCE_SCHEMA).transform({
      projectId,
      ...(sourceKind !== undefined && sourceKind !== "" ? { sourceKind } : {}),
      ...(includeRevoked !== undefined ? { includeRevoked: includeRevoked === "true" } : {}),
      ...(rawLimit !== undefined ? { limit: rawLimit } : {}),
      ...(cursor !== undefined && cursor !== "" ? { cursor } : {}),
    }) as z.infer<typeof LIST_PROJECT_EVIDENCE_SCHEMA>;
    try {
      const result = await listProjectEvidence(this.evidenceDeps, {
        userId: principal.userId,
        orgId: principal.orgId,
        ...input,
      });
      return CE.operations.listProjectEvidence.out.parse(result);
    } catch (e) {
      ProjectController.rethrowEvidenceError(e);
    }
  }

  @Get(CE.operations.getProjectEvidence.path)
  async getEvidence(
    @CurrentPrincipal() principal: Principal,
    @Param("projectId") projectId: string,
    @Param("evidenceId") evidenceId: string,
  ) {
    assertPrincipal(principal);
    const input = new ZodBodyPipe(GET_PROJECT_EVIDENCE_SCHEMA).transform({ projectId, evidenceId }) as z.infer<
      typeof GET_PROJECT_EVIDENCE_SCHEMA
    >;
    try {
      const result = await getProjectEvidence(this.evidenceDeps, {
        userId: principal.userId,
        orgId: principal.orgId,
        projectId: input.projectId,
        evidenceId: input.evidenceId,
      });
      return CE.operations.getProjectEvidence.out.parse(result);
    } catch (e) {
      ProjectController.rethrowEvidenceError(e);
    }
  }
}
