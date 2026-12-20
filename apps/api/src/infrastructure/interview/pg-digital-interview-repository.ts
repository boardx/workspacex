import { randomUUID } from "node:crypto";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type {
  CreateDigitalInterviewRecordInput,
  DigitalInterviewRepository,
  StoredDigitalInterview,
  StoredDigitalInterviewListItem,
  StoredDigitalExpert,
  StoredDigitalInterviewSourceMaterial,
  StoredQuickInterview,
} from "../../application/interview/digital-interview-ports";
import type { DigitalInterviewStatusName } from "../../domain/interview/digital-interview";
import type { OrgId } from "../../domain/org-id";
import { guard } from "../../application/security/permission-filter";
import type { DigitalInterviewWorkflowView } from "../../application/interview/workflow/digital-interview-runtime.port";
import { projectDigitalInterviewState } from "../../domain/interview/digital-interview";
import {
  assessBrief,
  assessExpertCoverage,
  assessQuestionQuality,
  assessReadiness,
  buildEvidenceCoverage,
  estimateInterviewDuration,
} from "../../domain/interview/research-quality";
import {
  INTERVIEW_VISIBILITY_FACT_COLUMNS,
  VISIBILITY_PREDICATE,
} from "./pg-interview-scope-repository";

import { DIGITAL_REPORT_STALE_SQL } from "./workflow/digital-report-lease";
import { interview } from "@repo/contracts";
import { readInterviewMarkdownDocuments } from "./interview-markdown-store";
import { projectMarkdownHistory } from "./interview-markdown-history";

/** Shared by history, status filtering and detail reads (session table alias: s). */
const DIGITAL_INTERVIEW_READ_STATUS_SQL = `CASE
  WHEN s.digital_status='report_pending' AND EXISTS (
    SELECT 1 FROM digital_interview_reports recovery
      WHERE recovery.org_id=s.org_id AND recovery.interview_id=s.id AND recovery.report_id=s.report_id
        AND recovery.generation_status='running' AND recovery.previous_report IS NOT NULL
        AND ${DIGITAL_REPORT_STALE_SQL}
        AND EXISTS (SELECT 1 FROM digital_interview_revisions current_revision
          WHERE current_revision.org_id=recovery.org_id AND current_revision.id=recovery.revision_id
            AND current_revision.interview_id=s.id AND current_revision.is_current)
  ) THEN 'completed' ELSE s.digital_status END`;

interface DigitalInterviewRow {
  id: string;
  org_id: string;
  title: string;
  tags: string[];
  topic: string;
  digital_status: string;
  source_quick_interview_id: string | null;
  selected_expert_ids: string[];
  report_id: string | null;
  version: string;
  created_by: string;
  updated_at: Date | string;
  project_id: string | null;
  is_collaborator: boolean;
  quick_interview_id?: string | null;
  completed_expert_count?: number;
}

const COLUMNS = `id, org_id, title, tags, topic, digital_status,
  source_quick_interview_id, selected_expert_ids, report_id, version, created_by, updated_at`;

type StoredReportFinding = {
  findingId: string; title: string; summary: string; expertId: string; questionId: string;
  sourceAnswerId: string; goalIds?: string[]; exploratory: true;
  evidenceStatus?: "exploratory" | "triangulated" | "verified";
  evidenceRefs?: Array<{ sourceKind: "digital_expert" | "participant"; sourceAnswerId: string; expertId: string | null; participantId: string | null; questionId: string; revisionId: string }>;
  counterEvidenceCount?: number;
};

function toWorkflowFinding(finding: StoredReportFinding, revisionId: string): NonNullable<DigitalInterviewWorkflowView["report"]>["findings"][number] {
  return {
    ...finding,
    goalIds: finding.goalIds ?? [],
    evidenceStatus: finding.evidenceStatus ?? "exploratory",
    evidenceRefs: finding.evidenceRefs ?? [interview.synthesizeDigitalInterviewEvidenceRef(finding, revisionId)],
    counterEvidenceCount: finding.counterEvidenceCount ?? 0,
  };
}

function toStored(row: DigitalInterviewRow): StoredDigitalInterview {
  return {
    interviewId: row.id,
    orgId: row.org_id as OrgId,
    name: row.title,
    tags: row.tags,
    topic: row.topic,
    status: row.digital_status as DigitalInterviewStatusName,
    sourceQuickInterviewId: row.source_quick_interview_id,
    selectedExpertIds: row.selected_expert_ids,
    reportId: row.report_id,
    version: Number(row.version),
    createdBy: row.created_by,
  };
}

function toListItem(row: DigitalInterviewRow): StoredDigitalInterviewListItem {
  return { ...toStored(row), completedExpertCount: row.completed_expert_count ?? 0, updatedAt: new Date(row.updated_at).toISOString(), kind: row.quick_interview_id ? "quick" : "batch" };
}

export class PgDigitalInterviewRepository implements DigitalInterviewRepository {
  constructor(private readonly db: DatabasePort) {}

  // Metadata and history visibility are independent of workflow version/revision. Do not
  // invalidate an in-flight model command or delete its source/report rows here.
  async updateMetadata(input: { orgId: OrgId; actorId: string; interviewId: string; name: string; tags: readonly string[] }): Promise<boolean> {
    return this.db.withTenant(input.orgId, async (session) => {
      const result = await session.query(
        `UPDATE interview_sessions SET title=$4, tags=$5, updated_at=now()
          WHERE org_id=$1 AND created_by=$2 AND id=$3
            AND digital_status IS NOT NULL AND archived=false RETURNING id`,
        [input.orgId, input.actorId, input.interviewId, input.name, [...input.tags]],
      );
      return result.rows.length === 1;
    });
  }

  async archive(input: { orgId: OrgId; actorId: string; interviewId: string }): Promise<boolean> {
    return this.db.withTenant(input.orgId, async (session) => {
      const result = await session.query(
        `UPDATE interview_sessions SET archived=true, updated_at=now()
          WHERE org_id=$1 AND created_by=$2 AND id=$3
            AND digital_status IS NOT NULL RETURNING id`,
        [input.orgId, input.actorId, input.interviewId],
      );
      return result.rows.length === 1;
    });
  }

  async createDraft(input: CreateDigitalInterviewRecordInput): Promise<StoredDigitalInterview> {
    return this.db.withTenant(input.orgId, async (session) => {
      await session.query(
        `INSERT INTO interview_sessions
           (id, org_id, project_id, research_project_id, source_kind, title, created_by, tags,
            topic, digital_status, selected_expert_ids, version)
         VALUES ($1,$2,$3,$4,'virtual',$5,$6,$7,$8,'draft','{}',1)
        `,
        [
          input.interviewId,
          input.orgId,
          input.scope.projectId,
          input.scope.researchProjectId,
          input.name,
          input.actorId,
          [...input.tags],
          input.topic,
        ],
      );
      return {
        interviewId: input.interviewId,
        orgId: input.orgId,
        name: input.name,
        tags: input.tags,
        topic: input.topic,
        status: "draft",
        sourceQuickInterviewId: null,
        selectedExpertIds: [],
        reportId: null,
        version: 1,
        createdBy: input.actorId,
      };
    });
  }

  async findVisibleById(orgId: OrgId, viewerUserId: string, interviewId: string) {
    return this.db.withTenant(orgId, async (session) => {
      const result = await session.query<DigitalInterviewRow>(
        `SELECT s.id, s.org_id, s.title, s.tags, s.topic, ${DIGITAL_INTERVIEW_READ_STATUS_SQL} AS digital_status,
                s.source_quick_interview_id, s.selected_expert_ids, s.report_id,
                s.version, s.created_by, s.updated_at, s.project_id,
                q.interview_id AS quick_interview_id, ${INTERVIEW_VISIBILITY_FACT_COLUMNS}
           FROM interview_sessions s
           LEFT JOIN digital_quick_interviews q ON q.org_id=s.org_id AND q.interview_id=s.id
          WHERE s.org_id = $1 AND s.id = $3 AND s.digital_status IS NOT NULL
            AND ${VISIBILITY_PREDICATE}`,
        [orgId, viewerUserId, interviewId],
      );
      const row = result.rows[0];
      return row === undefined
        ? null
        : {
            item: guard({ kind: "interview", id: row.id }, toStored(row)),
            facts: {
              projectId: row.project_id,
              createdBy: row.created_by,
              isExplicitCollaborator: row.is_collaborator,
            },
          };
    });
  }

  async loadWorkflow(orgId: OrgId, interviewId: string) {
    return this.db.withTenant(orgId, async (session) => {
      const workflow = await readDigitalInterviewWorkflow(session, orgId, interviewId);
      return workflow === null ? null : guard({ kind: "interview", id: interviewId }, workflow);
    });
  }

  async updateStatus(input: {
    readonly orgId: OrgId;
    readonly interviewId: string;
    readonly expectedVersion: number;
    readonly fromStatus: DigitalInterviewStatusName;
    readonly toStatus: DigitalInterviewStatusName;
  }): Promise<void> {
    await this.db.withTenant(input.orgId, async (session) => {
      await session.query(
        `UPDATE interview_sessions
            SET digital_status = $1, version = version + 1, updated_at = now()
          WHERE org_id = $2 AND id = $3 AND digital_status = $4 AND version = $5`,
        [input.toStatus, input.orgId, input.interviewId, input.fromStatus, input.expectedVersion],
      );
    });
  }

  async listVisible(input: {
    readonly orgId: OrgId;
    readonly viewerUserId: string;
    readonly status?: DigitalInterviewStatusName;
  }) {
    return this.db.withTenant(input.orgId, async (session) => {
      const result = await session.query<DigitalInterviewRow>(
        `SELECT s.id, s.org_id, s.title, s.tags, s.topic, ${DIGITAL_INTERVIEW_READ_STATUS_SQL} AS digital_status,
                s.source_quick_interview_id, s.selected_expert_ids, s.report_id,
                s.version, s.created_by, GREATEST(s.updated_at, studio.updated_at) AS updated_at, s.project_id,
                q.interview_id AS quick_interview_id,
                (SELECT count(*)::int FROM digital_interview_expert_runs er
                   JOIN digital_interview_revisions r ON r.org_id=er.org_id AND r.id=er.revision_id
                     AND r.interview_id=er.interview_id AND r.is_current
                  WHERE er.org_id=s.org_id AND er.interview_id=s.id AND er.status='completed'
                    AND er.expert_id=ANY(s.selected_expert_ids)) AS completed_expert_count,
                ${INTERVIEW_VISIBILITY_FACT_COLUMNS}
           FROM interview_sessions s
           LEFT JOIN digital_quick_interviews q ON q.org_id=s.org_id AND q.interview_id=s.id
           LEFT JOIN digital_interview_studios studio ON studio.org_id=s.org_id
             AND studio.interview_id=s.id AND studio.actor_id=s.created_by AND studio.actor_id=$2
          WHERE s.org_id = $1 AND s.digital_status IS NOT NULL AND s.archived=false
            AND ${VISIBILITY_PREDICATE}
          ORDER BY updated_at DESC, s.id DESC`,
        [input.orgId, input.viewerUserId],
      );
      const projected=[];
      for(const row of result.rows) {
        const projection=await projectMarkdownHistory(session,input.orgId,toListItem(row));
        if(input.status && projection.status!==input.status) continue;
        projected.push({item:projection.item,facts:{projectId:row.project_id,createdBy:row.created_by,isExplicitCollaborator:row.is_collaborator}});
      }
      return projected;
    });
  }

  async listVisibleExperts(input: {
    readonly orgId: OrgId;
    readonly viewerUserId: string;
    readonly domain?: string;
  }): Promise<readonly StoredDigitalExpert[]> {
    return this.db.withTenant(input.orgId, async (session) => {
      const result = await session.query<{
        id: string;
        agent_version: string;
        initials: string | null;
        name: string;
        role: string | null;
        domains: string[];
        material_context_pack_id: string | null;
        material_version: string | null;
      }>(
        `SELECT a.id, v.id AS agent_version, a.initials, a.name, a.role, p.domains,
                p.material_context_pack_id, p.material_version
           FROM agents a
           JOIN agent_versions v
             ON v.org_id IS NULL AND v.agent_id=a.id AND v.id=a.published_version_id AND v.published_at IS NOT NULL
           JOIN capability_listings c
             ON c.org_id = $1 AND c.id = a.id AND c.kind = 'agent'
           JOIN digital_expert_profiles p
             ON p.org_id = c.org_id AND p.agent_id = a.id
          WHERE a.org_id IS NULL AND a.status = 'enabled' AND a.publish_state = '运行中'
            AND (ai_catalog_legacy_version_runnable('agent',a.id,v.id) OR EXISTS (
              SELECT 1 FROM ai_catalog_publications pub WHERE pub.kind='agent' AND pub.entity_id=a.id AND pub.version_id=v.id
            ))
            AND c.enabled = true
            AND ($3::text IS NULL OR $3 = ANY(p.domains))
            AND (c.scope = 'org-wide' OR c.owner_team_id = (
              SELECT om.team_id FROM org_memberships om
               WHERE om.org_id = $1 AND om.user_id = $2
            ))
          ORDER BY a.name`,
        [input.orgId, input.viewerUserId, input.domain ?? null],
      );
      return result.rows.map((row): StoredDigitalExpert => ({
        expertId: row.id,
        agentDefinitionId: row.id,
        agentVersion: row.agent_version,
        initials: row.initials,
        displayName: row.name,
        role: row.role,
        domains: row.domains,
        materialContextPackId: row.material_context_pack_id,
        materialVersion: row.material_version,
      }));
    });
  }

  async createQuick(input: { readonly orgId: OrgId; readonly interviewId: string; readonly actorId: string; readonly requestId: string; readonly expert: StoredDigitalExpert }): Promise<StoredQuickInterview> {
    return this.db.withTenant(input.orgId, async s => {
      await s.query("BEGIN");
      try {
        await s.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`${input.orgId}:${input.requestId}`]);
        const existing = await s.query<{interview_id:string;expert_snapshot:StoredDigitalExpert;version:string}>(
          `SELECT q.interview_id,q.expert_snapshot,i.version FROM digital_quick_interviews q
             JOIN interview_sessions i ON i.org_id=q.org_id AND i.id=q.interview_id
            WHERE q.org_id=$1 AND q.start_request_id=$2`, [input.orgId,input.requestId]);
        if (existing.rows[0]) {
          const messages = await this.readQuickMessages(s, input.orgId, existing.rows[0].interview_id);
          await s.query("COMMIT");
          return { interviewId: existing.rows[0].interview_id, expert: existing.rows[0].expert_snapshot,
            messages, version: Number(existing.rows[0].version) };
        }
        await s.query(`INSERT INTO interview_sessions
          (id,org_id,source_kind,title,created_by,tags,topic,digital_status,selected_expert_ids,version)
          VALUES ($1,$2,'virtual',$3,$4,ARRAY['快捷访谈'],$5,'running',ARRAY[$6],1)`,
          [input.interviewId,input.orgId,`${input.expert.displayName} · 快捷访谈`,input.actorId,"快捷探索性对话",input.expert.expertId]);
        await s.query(`INSERT INTO digital_quick_interviews(org_id,interview_id,expert_snapshot,start_request_id) VALUES($1,$2,$3::jsonb,$4)`,
          [input.orgId,input.interviewId,JSON.stringify(input.expert),input.requestId]);
        await s.query("COMMIT"); return { interviewId: input.interviewId, expert: input.expert, messages: [], version: 1 };
      } catch (e) { await s.query("ROLLBACK"); throw e; }
    });
  }

  async loadQuick(orgId: OrgId, interviewId: string): Promise<StoredQuickInterview | null> {
    return this.db.withTenant(orgId, async s => {
      const header = await s.query<{ expert_snapshot: StoredDigitalExpert; version: string }>(
        `SELECT q.expert_snapshot, i.version FROM digital_quick_interviews q JOIN interview_sessions i
           ON i.org_id=q.org_id AND i.id=q.interview_id WHERE q.org_id=$1 AND q.interview_id=$2`, [orgId,interviewId]);
      if (!header.rows[0]) return null;
      const messages = await this.readQuickMessages(s, orgId, interviewId);
      return { interviewId, expert: header.rows[0].expert_snapshot, version:Number(header.rows[0].version),
        messages };
    });
  }

  async appendQuickExchange(input: { readonly orgId: OrgId; readonly interviewId: string; readonly expectedVersion: number; readonly userMessageId: string; readonly assistantMessageId: string; readonly question: string; readonly answer: string; readonly sourcePointers: readonly string[] }): Promise<void> {
    await this.db.withTenant(input.orgId, async s => {
      await s.query("BEGIN"); try {
        const updated=await s.query(`UPDATE interview_sessions SET version=version+1,updated_at=now()
          WHERE org_id=$1 AND id=$2 AND version=$3 RETURNING version`,[input.orgId,input.interviewId,input.expectedVersion]);
        if (!updated.rows[0]) throw new Error("CONCURRENT_MODIFICATION");
        const n=await s.query<{next:string}>(`SELECT COALESCE(max(ordinal),0)+1 AS next FROM digital_quick_messages WHERE org_id=$1 AND interview_id=$2`,[input.orgId,input.interviewId]);
        const ordinal=Number(n.rows[0]!.next);
        await s.query(`INSERT INTO digital_quick_messages(org_id,interview_id,id,ordinal,role,body,source_pointers) VALUES
          ($1,$2,$3,$4,'user',$5,'{}'),($1,$2,$6,$7,'assistant',$8,$9)`,[input.orgId,input.interviewId,input.userMessageId,ordinal,input.question,input.assistantMessageId,ordinal+1,input.answer,[...input.sourcePointers]]);
        await s.query("COMMIT");
      } catch(e){await s.query("ROLLBACK");throw e;}
    });
  }

  async convertQuick(input: { readonly orgId: OrgId; readonly sourceInterviewId: string; readonly interviewId: string; readonly actorId: string; readonly expectedVersion: number; readonly name: string; readonly tags: readonly string[]; readonly topic: string }) {
    return this.db.withTenant(input.orgId, async s => {
      await s.query("BEGIN");
      try {
        const source=await s.query<{expert_snapshot:StoredDigitalExpert;converted_interview_id:string|null}>(`SELECT q.expert_snapshot,q.converted_interview_id FROM digital_quick_interviews q JOIN interview_sessions i ON i.org_id=q.org_id AND i.id=q.interview_id WHERE q.org_id=$1 AND q.interview_id=$2 AND i.version=$3 FOR UPDATE OF q`,[input.orgId,input.sourceInterviewId,input.expectedVersion]);
        if(!source.rows[0]) throw new Error("CONCURRENT_MODIFICATION");
        if(source.rows[0].converted_interview_id){
          await this.initializeConvertedWorkflow(s, input.orgId, source.rows[0].converted_interview_id, input.actorId);
          const existing=await s.query<DigitalInterviewRow>(`SELECT ${COLUMNS},project_id,false AS is_collaborator FROM interview_sessions WHERE org_id=$1 AND id=$2`,[input.orgId,source.rows[0].converted_interview_id]);
          const sourceMaterials=await this.readSourceMaterials(s,input.orgId,source.rows[0].converted_interview_id);
          await s.query("COMMIT"); return {...toStored(existing.rows[0]!),sourceMaterials};
        }
        const expert=source.rows[0].expert_snapshot;
        await s.query(`INSERT INTO interview_sessions(id,org_id,source_kind,title,created_by,tags,topic,digital_status,source_quick_interview_id,selected_expert_ids,version)
          VALUES($1,$2,'virtual',$3,$4,$5,$6,'draft',$7,ARRAY[$8],1)`,[input.interviewId,input.orgId,input.name,input.actorId,[...input.tags],input.topic,input.sourceInterviewId,expert.expertId]);
        await this.initializeConvertedWorkflow(s, input.orgId, input.interviewId, input.actorId);
        await s.query(`UPDATE digital_quick_interviews SET converted_interview_id=$3 WHERE org_id=$1 AND interview_id=$2`,[input.orgId,input.sourceInterviewId,input.interviewId]);
        await s.query(`INSERT INTO digital_interview_source_materials
          (org_id,interview_id,source_quick_interview_id,source_message_id,ordinal,role,body,source_pointers)
          SELECT org_id,$3,interview_id,id,ordinal,role,body,source_pointers
            FROM digital_quick_messages WHERE org_id=$1 AND interview_id=$2 ORDER BY ordinal`,
          [input.orgId,input.sourceInterviewId,input.interviewId]);
        const sourceMaterials=await this.readSourceMaterials(s,input.orgId,input.interviewId);
        await s.query("COMMIT");
        return {interviewId:input.interviewId,orgId:input.orgId,name:input.name,tags:input.tags,topic:input.topic,status:"draft" as const,sourceQuickInterviewId:input.sourceInterviewId,selectedExpertIds:[expert.expertId],reportId:null,version:1,createdBy:input.actorId,sourceMaterials};
      } catch(e){await s.query("ROLLBACK");throw e;}
    });
  }

  /** Conversion and its replay must produce a draft readable by the workflow API. */
  private async initializeConvertedWorkflow(session: TenantSession, orgId: OrgId, interviewId: string, actorId: string) {
    await session.query(`INSERT INTO digital_interview_revisions
      (org_id,id,interview_id,revision_number,is_current,created_by)
      SELECT $1,$2,$3,1,true,$4 WHERE NOT EXISTS
        (SELECT 1 FROM digital_interview_revisions WHERE org_id=$1 AND interview_id=$3)
      ON CONFLICT DO NOTHING`, [orgId, `rev-${randomUUID()}`, interviewId, actorId]);
    await session.query(`INSERT INTO digital_interview_skill_threads(org_id,id,interview_id,created_by)
      VALUES($1,$2,$3,$4) ON CONFLICT (org_id,interview_id) DO NOTHING`,
    [orgId, `thread-${randomUUID()}`, interviewId, actorId]);
  }

  private async readQuickMessages(session: {query<T>(sql:string,params?:readonly unknown[]):Promise<{rows:T[]}>}, orgId: OrgId, interviewId: string) {
    const messages = await session.query<{id:string;role:"user"|"assistant";body:string;source_pointers:string[];created_at:Date|string}>(
      `SELECT id,role,body,source_pointers,created_at FROM digital_quick_messages
        WHERE org_id=$1 AND interview_id=$2 ORDER BY ordinal`,[orgId,interviewId]);
    return messages.rows.map(m=>({messageId:m.id,role:m.role,text:m.body,sourcePointers:m.source_pointers,createdAt:new Date(m.created_at).toISOString()}));
  }

  private async readSourceMaterials(session: {query<T>(sql:string,params?:readonly unknown[]):Promise<{rows:T[]}>}, orgId: OrgId, interviewId: string): Promise<StoredDigitalInterviewSourceMaterial[]> {
    const materials=await session.query<{source_message_id:string;role:"user"|"assistant";body:string;source_pointers:string[]}>(
      `SELECT source_message_id,role,body,source_pointers FROM digital_interview_source_materials
        WHERE org_id=$1 AND interview_id=$2 ORDER BY ordinal`,[orgId,interviewId]);
    return materials.rows.map(row=>({sourceMessageId:row.source_message_id,role:row.role,text:row.body,sourcePointers:row.source_pointers}));
  }
}

interface WorkflowBaseRow extends DigitalInterviewRow {
  research_project_id: string | null;
  revision_id: string;
  revision_number: number;
  topic_version_id: string | null;
  expert_snapshot_version_id: string | null;
  question_version_id: string | null;
  skill_thread_id: string;
  study_evidence_mode: "simulated" | "mixed" | "participant";
}

export async function readDigitalInterviewWorkflow(
  session: TenantSession,
  orgId: OrgId,
  interviewId: string,
): Promise<DigitalInterviewWorkflowView | null> {
  const base = await session.query<WorkflowBaseRow>(
    `SELECT s.id, s.org_id, s.title, s.tags, s.topic, ${DIGITAL_INTERVIEW_READ_STATUS_SQL} AS digital_status,
            s.source_quick_interview_id, s.selected_expert_ids, s.report_id, s.version,
            s.created_by, s.updated_at, s.project_id, s.research_project_id, s.study_evidence_mode,
            false AS is_collaborator, r.id AS revision_id, r.revision_number,
            tv.id AS topic_version_id, ev.id AS expert_snapshot_version_id,
            qv.id AS question_version_id, st.id AS skill_thread_id
       FROM interview_sessions s
       JOIN digital_interview_revisions r
         ON r.org_id=s.org_id AND r.interview_id=s.id AND r.is_current
       JOIN digital_interview_skill_threads st
         ON st.org_id=s.org_id AND st.interview_id=s.id
       LEFT JOIN digital_interview_topic_versions tv
         ON tv.org_id=r.org_id AND tv.revision_id=r.id AND tv.is_current
       LEFT JOIN digital_interview_expert_snapshot_versions ev
         ON ev.org_id=r.org_id AND ev.revision_id=r.id AND ev.is_current
       LEFT JOIN digital_interview_question_versions qv
         ON qv.org_id=r.org_id AND qv.revision_id=r.id AND qv.is_current
      WHERE s.org_id=$1 AND s.id=$2 AND s.digital_status IS NOT NULL`,
    [orgId, interviewId],
  );
  const row = base.rows[0];
  if (!row) return null;

  const [questions, expertCandidates, questionCandidates, messages, expertRuns, proposals, reports, briefs, policies, readinessDecisions, reportReviews, artifacts] = await Promise.all([
    session.query<{
      question_id: string; expert_id: string; ordinal: number; body: string; purpose: string;
      section: DigitalInterviewWorkflowView["questions"][number]["section"]; goal_ids: string[];
    }>(
      `SELECT question_id, expert_id, ordinal, body, purpose, section, goal_ids
         FROM digital_interview_questions
        WHERE org_id=$1 AND version_id=$2
        ORDER BY ordinal`,
      [orgId, row.question_version_id],
    ),
    session.query<{
      expert_id: string; agent_definition_id: string; agent_version: string;
      initials: string; display_name: string; role: string; domains: string[];
      material_context_pack_id: string | null; material_version: string | null;
      category: string; bio: string; location: string; typical_advice: string;
      age: number; occupation: string; goals: string[]; interests: string[]; pain_points: string[];
      motivations: string[]; influences: string[];
      personality_traits: { introvertExtrovert: number; analyticalCreative: number; busyTimeRich: number };
      service_value: string;
    }>(
      `SELECT expert_id,agent_definition_id,agent_version,initials,display_name,role,domains,
              material_context_pack_id,material_version,category,bio,location,typical_advice,
              age,occupation,goals,interests,pain_points,motivations,influences,personality_traits,service_value
         FROM digital_interview_expert_candidates
        WHERE org_id=$1 AND revision_id=$2 ORDER BY ordinal`,
      [orgId, row.revision_id],
    ),
    session.query<{
      question_id: string; expert_id: string; ordinal: number; body: string; purpose: string;
      section: DigitalInterviewWorkflowView["questions"][number]["section"]; goal_ids: string[];
    }>(
      `SELECT question_id,expert_id,ordinal,body,purpose,section,goal_ids
         FROM digital_interview_question_candidates
        WHERE org_id=$1 AND revision_id=$2 ORDER BY ordinal`,
      [orgId, row.revision_id],
    ),
    session.query<{
      id: string; skill_thread_id: string; role: "user" | "assistant"; body: string; created_at: Date | string;
    }>(
      `SELECT id, skill_thread_id, role, body, created_at
         FROM digital_interview_skill_messages
        WHERE org_id=$1 AND skill_thread_id=$2
        ORDER BY ordinal`,
      [orgId, row.skill_thread_id],
    ),
    session.query<{
      expert_id: string; display_name: string; status: "running" | "completed" | "failed";
      answers: Array<{ questionId: string; question: string; answer: string }>;
      total_questions: number; error_code: string | null; updated_at: Date | string;
    }>(
      `SELECT expert_id,display_name,status,answers,total_questions,error_code,updated_at
         FROM digital_interview_expert_runs
        WHERE org_id=$1 AND interview_id=$2 AND revision_id=$3
        ORDER BY ordinal`,
      [orgId, interviewId, row.revision_id],
    ),
    session.query<{
      id: string; source_message_id: string; target_step: DigitalInterviewWorkflowView["currentStep"];
      base_revision_id: string; patch: Record<string, unknown>;
      status: DigitalInterviewWorkflowView["skillProposals"][number]["status"];
      applied_at: Date | string | null; rejected_at: Date | string | null;
      committed_version_id: string | null; created_at: Date | string;
    }>(
      `SELECT id, source_message_id, target_step, base_revision_id, patch, status,
              applied_at, rejected_at, committed_version_id, created_at
         FROM digital_interview_skill_proposals
        WHERE org_id=$1 AND skill_thread_id=$2
        ORDER BY created_at, id`,
      [orgId, row.skill_thread_id],
    ),
    session.query<{
      report_id: string; title: string | null; executive_summary: string | null; markdown: string | null;
      findings: StoredReportFinding[];
      review_state: { eligibility: "eligible" | "blocked_missing_participant_evidence" | "blocked_missing_counterexample" | "blocked_unreviewed_quality_flag" | "blocked_outdated_report"; message: string; action: string | null } | null;
      generated_at: Date | string; generation_status: "running" | "completed" | "failed";
      request_id: string | null; error_code: string | null; updated_at: Date | string;
      previous_report: DigitalInterviewWorkflowView["report"]; stale: boolean;
    }>(
      `SELECT report_id,title,executive_summary,markdown,findings,review_state,generated_at,
              generation_status,request_id,error_code,updated_at,previous_report,
              (generation_status='running' AND ${DIGITAL_REPORT_STALE_SQL}) AS stale
         FROM digital_interview_reports WHERE org_id=$1 AND interview_id=$2 AND revision_id=$3`,
      [orgId, interviewId, row.revision_id],
    ),
    session.query<{ brief: NonNullable<DigitalInterviewWorkflowView["researchBrief"]>; rule_version: string }>(
      `SELECT brief,rule_version FROM digital_interview_research_briefs
        WHERE org_id=$1 AND interview_id=$2 AND revision_id=$3`,
      [orgId, interviewId, row.revision_id],
    ),
    session.query<{ policy: NonNullable<DigitalInterviewWorkflowView["moderatorPolicy"]>; rule_version: string }>(
      `SELECT policy,rule_version FROM digital_interview_moderator_policies
        WHERE org_id=$1 AND interview_id=$2 AND revision_id=$3`,
      [orgId, interviewId, row.revision_id],
    ),
    session.query<{
      id: string; revision_id: string; assessment_rule_version: string;
      status: "ready" | "warning_accepted"; rationale: string | null;
      decided_by: string; decided_at: Date | string;
    }>(
      `SELECT id,revision_id,assessment_rule_version,status,rationale,decided_by,decided_at
         FROM digital_interview_readiness_decisions
        WHERE org_id=$1 AND interview_id=$2 AND revision_id=$3`,
      [orgId, interviewId, row.revision_id],
    ),
    session.query<{
      id: string; revision_id: string; report_id: string;
      status: "pending" | "approved" | "changes_requested"; note: string | null;
      reviewed_by: string | null; reviewed_at: Date | string | null;
    }>(
      `SELECT id,revision_id,report_id,status,note,reviewed_by,reviewed_at
         FROM digital_interview_report_reviews
        WHERE org_id=$1 AND interview_id=$2 AND revision_id=$3 AND report_id=$4`,
      [orgId, interviewId, row.revision_id, row.report_id],
    ),
    session.query<{
      artifact_id: string; step: "intake" | "analysis" | "experts" | "outline" | "runs" | "report";
      version_number: number; title: string; markdown: string;
      status: "draft" | "confirmed" | "generating" | "failed" | "completed";
      generated_at: Date | string | null; failure: { code: string; retryable: boolean } | null;
      evidence_mode: "simulated" | "participant" | "mixed";
    }>(
      `SELECT DISTINCT ON (step) artifact_id,step,version_number,title,markdown,status,generated_at,failure,evidence_mode
         FROM digital_interview_artifact_versions
        WHERE org_id=$1 AND interview_id=$2 AND revision_id=$3
        ORDER BY step, version_number DESC`,
      [orgId, interviewId, row.revision_id],
    ),
  ]);

  const reportRow = reports.rows[0];
  // Marked sources are verified before any consumer sees their body. Legacy rows
  // remain readable during the additive rollout without mutation in this GET.
  await readInterviewMarkdownDocuments(session, orgId, interviewId, row.revision_id);
  const stale = reportRow?.stale ?? false;
  const status = row.digital_status as DigitalInterviewStatusName;
  const scope = row.project_id !== null
    ? { kind: "project" as const, projectId: row.project_id, researchProjectId: null }
    : row.research_project_id !== null
      ? { kind: "research" as const, projectId: null, researchProjectId: row.research_project_id }
      : { kind: "none" as const, projectId: null, researchProjectId: null };
  const mappedExperts: DigitalInterviewWorkflowView["expertCandidates"] = expertCandidates.rows.map((candidate) => ({
    expertId: candidate.expert_id,
    agentDefinitionId: candidate.agent_definition_id,
    agentVersion: candidate.agent_version,
    initials: candidate.initials,
    displayName: candidate.display_name,
    role: candidate.role,
    domains: candidate.domains,
    materialContextPackId: candidate.material_context_pack_id,
    materialVersion: candidate.material_version,
    category: candidate.category,
    bio: candidate.bio,
    location: candidate.location,
    typicalAdvice: candidate.typical_advice,
    age: candidate.age,
    occupation: candidate.occupation,
    goals: candidate.goals,
    interests: candidate.interests,
    painPoints: candidate.pain_points,
    motivations: candidate.motivations,
    influences: candidate.influences,
    personalityTraits: candidate.personality_traits,
    serviceValue: candidate.service_value,
    materialBoundary: candidate.material_context_pack_id === null
      ? "未绑定 Context Pack 材料版本"
      : `Context Pack ${candidate.material_context_pack_id} · ${candidate.material_version}`,
    exploratory: true,
  }));
  const mapQuestions = (rows: typeof questions.rows): DigitalInterviewWorkflowView["questions"] => rows.map((question) => ({
    questionId: question.question_id,
    expertId: question.expert_id,
    order: question.ordinal,
    text: question.body,
    purpose: question.purpose,
    section: question.section,
    goalIds: question.goal_ids,
  }));
  const mappedQuestions = mapQuestions(questions.rows);
  const mappedQuestionCandidates = mapQuestions(questionCandidates.rows);
  const mappedRuns: DigitalInterviewWorkflowView["expertRuns"] = expertRuns.rows.map((run) => ({
    expertId: run.expert_id,
    displayName: run.display_name,
    status: run.status,
    completedQuestions: run.answers.length,
    totalQuestions: run.total_questions,
    answers: run.answers,
    errorCode: run.error_code,
    updatedAt: new Date(run.updated_at).toISOString(),
  }));
  const researchBrief = briefs.rows[0]?.brief ?? null;
  const moderatorPolicy = policies.rows[0]?.policy ?? null;
  const briefIssues = researchBrief ? assessBrief(researchBrief) : [];
  const selectedExpertIds = new Set(row.selected_expert_ids);
  const expertIssues = researchBrief ? assessExpertCoverage({ brief: researchBrief,
    experts: mappedExperts.filter((expert) => selectedExpertIds.has(expert.expertId)) }) : [];
  const questionFindings = researchBrief
    ? assessQuestionQuality({ brief: researchBrief, questions: mappedQuestions, selectedExpertIds: row.selected_expert_ids })
    : [];
  const duration = moderatorPolicy
    ? estimateInterviewDuration({ questions: mappedQuestions, policy: moderatorPolicy })
    : { min: 0, max: 0, issues: [] };
  const readiness = researchBrief && moderatorPolicy
    ? assessReadiness({ briefIssues, expertIssues, questionIssues: questionFindings, durationIssues: duration.issues })
    : null;
  const readinessRow = readinessDecisions.rows[0];
  const readinessDecision: DigitalInterviewWorkflowView["quality"]["readinessDecision"] = readinessRow ? {
    decisionId: readinessRow.id,
    revisionId: readinessRow.revision_id,
    assessmentRuleVersion: readinessRow.assessment_rule_version,
    status: readinessRow.status,
    rationale: readinessRow.rationale,
    decidedBy: readinessRow.decided_by,
    decidedAt: new Date(readinessRow.decided_at).toISOString(),
  } : null;
  const reportFindings = (reports.rows[0]?.findings ?? []).map((finding) => ({ ...finding, goalIds: finding.goalIds ?? [] }));
  const evidenceCoverage = researchBrief ? buildEvidenceCoverage({
    brief: researchBrief,
    expertIds: row.selected_expert_ids,
    questions: mappedQuestions,
    runs: mappedRuns,
    findings: reportFindings,
  }) : [];
  const reviewRow = reportReviews.rows[0];
  const workflow: DigitalInterviewWorkflowView = {
    interviewId: row.id,
    name: row.title,
    tags: row.tags,
    scope,
    topic: row.topic,
    status,
    sourceQuickInterviewId: row.source_quick_interview_id,
    selectedExpertIds: row.selected_expert_ids,
    reportId: row.report_id,
    studyEvidenceMode: row.study_evidence_mode,
    reportEvidenceEligibility: reports.rows[0]?.review_state
      ?? interview.DEFAULT_DIGITAL_INTERVIEW_REPORT_EVIDENCE_ELIGIBILITY,
    report: reports.rows[0]?.generation_status === "completed" ? {
      reportId: reports.rows[0].report_id,
      title: reports.rows[0].title!,
      executiveSummary: reports.rows[0].executive_summary!,
      markdown: reports.rows[0].markdown!,
      findings: reportFindings.map((finding) => toWorkflowFinding(finding, row.revision_id)),
      generatedAt: new Date(reports.rows[0].generated_at).toISOString(),
    } : stale ? reportRow?.previous_report ?? null : null,
    // A failed replacement keeps the last completed report and the attempt error.
    reportGeneration: reports.rows[0] && (reports.rows[0].generation_status !== "completed" || reports.rows[0].error_code !== null) ? {
      reportId: reports.rows[0].report_id,
      requestId: reports.rows[0].request_id!,
      status: stale || reports.rows[0].generation_status === "completed" ? "failed" : reports.rows[0].generation_status,
      title: reports.rows[0].title,
      executiveSummary: reports.rows[0].executive_summary,
      markdown: reports.rows[0].markdown ?? "",
      findings: reportFindings.map((finding) => toWorkflowFinding(finding, row.revision_id)),
      errorCode: stale ? "DEPENDENCY_UNAVAILABLE" : reports.rows[0].error_code,
      updatedAt: new Date(reports.rows[0].updated_at).toISOString(),
    } : null,
    version: Number(row.version),
    currentStep: projectDigitalInterviewState(status).currentStep,
    revisionId: row.revision_id,
    topicVersionId: row.topic_version_id,
    expertSnapshotVersionId: row.expert_snapshot_version_id,
    questionVersionId: row.question_version_id,
    expertCandidates: mappedExperts,
    questions: mappedQuestions,
    questionCandidates: mappedQuestionCandidates,
    expertRuns: mappedRuns,
    artifacts: artifacts.rows.map((artifact) => ({
      artifactId: artifact.artifact_id, step: artifact.step, title: artifact.title, markdown: artifact.markdown,
      version: artifact.version_number, status: artifact.status,
      generatedAt: artifact.generated_at === null ? null : new Date(artifact.generated_at).toISOString(),
      failure: artifact.failure, evidenceMode: artifact.evidence_mode,
    })),
    skillThreadId: row.skill_thread_id,
    skillMessages: messages.rows.map((message) => ({
      messageId: message.id,
      skillThreadId: message.skill_thread_id,
      role: message.role,
      text: message.body,
      createdAt: new Date(message.created_at).toISOString(),
    })),
    skillProposals: proposals.rows.map((proposal) => ({
      proposalId: proposal.id,
      sourceMessageId: proposal.source_message_id,
      targetStep: proposal.target_step,
      baseRevisionId: proposal.base_revision_id,
      patch: proposal.patch,
      status: proposal.status,
      appliedAt: proposal.applied_at === null ? null : new Date(proposal.applied_at).toISOString(),
      rejectedAt: proposal.rejected_at === null ? null : new Date(proposal.rejected_at).toISOString(),
      committedVersionId: proposal.committed_version_id,
      createdAt: new Date(proposal.created_at).toISOString(),
    })) as DigitalInterviewWorkflowView["skillProposals"],
    researchBrief,
    moderatorPolicy,
    quality: {
      previewStatus: researchBrief ? "available" : "unavailable",
      briefIssues: [...briefIssues],
      expertCoverage: [],
      questionFindings: [...questionFindings],
      readiness: readiness ? {
        ...readiness,
        issues: [...readiness.issues],
        ruleVersion: policies.rows[0]?.rule_version ?? briefs.rows[0]?.rule_version ?? "quality-v1",
        evaluatedAt: new Date(row.updated_at).toISOString(),
        estimatedMinutes: { min: duration.min, max: duration.max },
      } : null,
      readinessDecision,
      evidenceCoverage: [...evidenceCoverage],
    },
    reportReview: reviewRow ? {
      reviewId: reviewRow.id,
      revisionId: reviewRow.revision_id,
      reportId: reviewRow.report_id,
      status: reviewRow.status,
      note: reviewRow.note,
      reviewedBy: reviewRow.reviewed_by,
      reviewedAt: reviewRow.reviewed_at === null ? null : new Date(reviewRow.reviewed_at).toISOString(),
    } : null,
  };
  return workflow;
}
