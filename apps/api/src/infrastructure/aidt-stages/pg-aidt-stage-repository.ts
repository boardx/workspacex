import { readNativeTranscript } from "../agent-run/audio-transcript-storage";
import { aidtEntityThreadId } from "../../application/aidt-stages/entity-thread";
import { readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { revokedAidtInterviewIds } from "../../domain/chat/aidt-source-revocation";
/** Shared drafts use their own append-only history. Project row lock serializes CAS + receipt.
 * All content leaves storage Guarded and is disclosed only by the application authorization.
 */
import { randomUUID, createHash } from "node:crypto";
import { aidtContextCanonicalJson } from "@repo/contracts/aidt-run-context";
import { PgAidtRawFilesRepository } from "../aidt-files/pg-aidt-raw-files-repository";
import { authorize } from "../../application/identity/authorize";
import { discloseDecided, isDisclosed } from "../../application/security/permission-filter";
import { GuideRecord } from "../../application/aidt-stages/guide-workflow";
import { SharedStage, type SharedStageValue } from "@repo/contracts/aidt-stages";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { AidtStageRepository, StageActor, StageTransaction } from "../../application/aidt-stages/ports";
import { guard } from "../../application/security/permission-filter";
import { PgIdentityRepository } from "../identity/pg-identity-repository";
import { PgChatRepository } from "../chat/pg-chat-repository";
import { PgProjectResourceRepository } from "../project/pg-project-resource-repository";
import { PgProvenanceRepository } from "../provenance/pg-provenance-repository";
import { PgDesignProjectRepository } from "../design-workbench/pg-design-project-repository";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import type { OrgId } from "../../domain/org-id";
function boundDatabase(session:TenantSession,orgId:OrgId):DatabasePort { return {
  async withTenant<T>(requested:OrgId,fn:(s:TenantSession)=>Promise<T>):Promise<T> {if(requested!==orgId) throw new Error("tenant mismatch");return fn(session);},
  async withoutTenant<T>():Promise<T> {throw new Error("global stage reads forbidden");},async close() {},
}; }
type Row={project_id:string;stage_id:number;revision:number;content:unknown;source_stage_revisions:unknown;updated_by:string;updated_at:Date|string;request_key:string};
function stage(row:Row):SharedStageValue {return SharedStage.parse({projectId:row.project_id,stageId:row.stage_id,revision:row.revision,content:row.content,sourceStageRevisions:row.source_stage_revisions,updatedBy:row.updated_by,updatedAt:new Date(row.updated_at).toISOString()});}
export class PgAidtStageRepository implements AidtStageRepository {
  constructor(private readonly db:DatabasePort, private readonly objects?: import("../../application/artifact/ports").ObjectStore) {}
  inProject<T>(actor:StageActor,fn:(tx:StageTransaction)=>Promise<T>):Promise<T> {
    return this.db.withTenant(actor.orgId,async s=>{
      // Same lock as tag replacement/archiving. Organization status cannot change during write.
      const p=await s.query<{status:string;org_status:string;kind:string;aidt:boolean}>(`SELECT p.status, o.status AS org_status, p.kind,
        EXISTS(SELECT 1 FROM project_tags t WHERE t.org_id=p.org_id AND t.project_id=p.id AND t.tag='workspacex:aidt') AS aidt
        FROM projects p JOIN organizations o ON o.id=p.org_id
        WHERE p.org_id=$1 AND p.id=$2 FOR NO KEY UPDATE OF p FOR SHARE OF o`,[actor.orgId,actor.projectId]);
      const project=p.rows[0];
      // Hold the actual membership row through commit; a concurrent removal either precedes
      // this transaction's recheck or waits until its already-authorized write finishes.
      // This is only a lock; IdentityRepository remains the sole role interpretation.
      await s.query(`SELECT user_id FROM general_project_members WHERE org_id=$1 AND project_id=$2 AND user_id=$3 FOR SHARE`,[actor.orgId,actor.projectId,actor.userId]);
      const ref={kind:"project" as const,id:actor.projectId};
      const db = boundDatabase(s, actor.orgId);
      const objects = this.objects;
      return fn({identity:new PgIdentityRepository(db),
        evidence: {
          async readableFile(ref, pastedPrefix) {
            if (ref.projectId !== actor.projectId) return false;
            return new PgAidtRawFilesRepository(db).inProject(actor, async raw => {
              const guarded = await raw.content(ref.runId);
              if (!guarded || guarded.ref.kind !== "artifact" || guarded.ref.id !== ref.artifactId) return false;
              const decision = await authorize({ repo: raw.identity, ids: { next: randomUUID } }, {
                ...actor, object: { kind: "artifact", id: guarded.ref.id }, action: "read.allHands",
              });
              const row = discloseDecided(guarded, decision);
              if (!isDisclosed(row)) return false;
              const file = row.payload;
              const matches = !file.failed && file.versionId === ref.versionId && file.sha256 === ref.sha256 && file.sizeBytes === ref.bytes
                && file.filename === ref.name && file.mime.split(";")[0]?.trim().toLowerCase() === ref.mime.split(";")[0]?.trim().toLowerCase();
              if (!matches || pastedPrefix === undefined) return matches;
              if (!pastedPrefix.trim() || file.mime.split(";")[0] !== "text/plain") return false;
              if (createHash("sha256").update(pastedPrefix).digest("hex") === file.sha256) return true;
              const bytes = await objects?.get(file.objectKey);
              return !!bytes && createHash("sha256").update(bytes).digest("hex") === file.sha256
                && new TextDecoder().decode(bytes).startsWith(pastedPrefix);
            });
          },
          async nativeDocument(entityId, clientMessageId, attachmentId) {
            const thread = aidtEntityThreadId(actor, 2, entityId, "stage");
            const result = await s.query<{ id: string; filename: string; excerpt: string | null }>(`SELECT a.id, a.filename,
                CASE WHEN a.extraction_status='extracted' THEN LEFT(a.extracted_excerpt, 1700) END AS excerpt
              FROM chat_message_attachments a
              JOIN chat_messages m ON (m.org_id,m.thread_id,m.id)=(a.org_id,a.thread_id,a.message_id)
              JOIN chat_threads t ON (t.org_id,t.id)=(a.org_id,a.thread_id)
              WHERE a.org_id=$1 AND t.project_id=$2 AND t.id=$3 AND m.client_message_id=$4
                AND ($5::text IS NULL OR a.id=$5) AND a.cancelled_at IS NULL
                AND (a.mime IN ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document') OR a.mime LIKE 'text/%')
                AND m.author_kind='human' AND NOT m.raw_transcript AND COALESCE(m.visibility_scope,t.visibility_scope)='plenary'
                AND t.visibility_scope='plenary' AND t.ownership_layer='project' AND NOT t.agent_private AND t.group_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM aidt_chat_privacy p WHERE p.org_id=t.org_id AND p.thread_id=t.id AND p.revoked_before >= m.created_at)
              ORDER BY a.created_at,a.id LIMIT 1 FOR SHARE OF a,m,t`, [actor.orgId, actor.projectId, thread, clientMessageId, attachmentId ?? null]);
            const row = result.rows[0];
            return row ? { pin: { clientMessageId, attachmentId: row.id, name: row.filename }, text: (row.excerpt || "").slice(0, 1700).trim() } : null;
          },
          async nativeTranscript(entityId, pin) {
            if (!objects) return null;
            const thread = aidtEntityThreadId(actor,2,entityId,"stage");
            const result = await s.query(`SELECT 1 FROM chat_message_attachments a
              JOIN chat_messages m ON (m.org_id,m.thread_id,m.id)=(a.org_id,a.thread_id,a.message_id)
              JOIN chat_threads t ON (t.org_id,t.id)=(a.org_id,a.thread_id)
              JOIN agent_runs r ON (r.org_id,r.thread_id,r.input_message_id)=(m.org_id,m.thread_id,m.id)
              JOIN aidt_run_context_snapshots snap ON (snap.org_id,snap.run_id,snap.thread_id,snap.input_message_id)=(r.org_id,r.id,r.thread_id,m.id)
              WHERE a.org_id=$1 AND t.project_id=$2 AND t.id=$3 AND r.id=$4 AND a.id=$5 AND a.filename=$6
                AND a.cancelled_at IS NULL AND a.mime IN ('audio/wav','audio/x-wav','audio/wave','audio/mpeg')
                AND m.author_kind='human' AND NOT m.raw_transcript AND COALESCE(m.visibility_scope,t.visibility_scope)='plenary'
                AND t.visibility_scope='plenary' AND t.ownership_layer='project' AND NOT t.agent_private AND t.group_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM aidt_chat_privacy p WHERE p.org_id=t.org_id AND p.thread_id=t.id AND p.revoked_before >= m.created_at)
                AND snap.selector_hash=r.aidt_selector_hash AND snap.requested_by=m.author_id
                AND snap.selector_json->>'entityId'=$7 AND snap.selector_json->>'purpose'='stage' AND snap.selector_json->>'stageId'='2'
              FOR SHARE OF a,m,t`,[actor.orgId,actor.projectId,thread,pin.runId,pin.attachmentId,pin.name,entityId]);
            return result.rows.length ? readNativeTranscript(objects, actor.orgId, pin) : null;
          },
          async surveyResponseHash(surveyId, responseId) {
            // The native survey GET restricts response bodies to the owner. AIDT also requires a current project link.
            const result = await s.query<{ answer: unknown }>(`SELECT answer FROM survey_workspaces w
              JOIN project_resource_links l ON l.org_id=w.org_id AND l.resource_id=w.id AND l.kind='survey'
              CROSS JOIN LATERAL jsonb_array_elements(w.document->'model'->'responses') answer
              WHERE w.org_id=$1 AND l.project_id=$2 AND w.owner_id=$3 AND w.id=$4
              AND answer->>'id'=$5 AND answer->>'analysis' IS DISTINCT FROM 'excluded' FOR SHARE OF w,l`,
              [actor.orgId, actor.projectId, actor.userId, surveyId, responseId]);
            return result.rows[0] ? createHash("sha256").update(aidtContextCanonicalJson(result.rows[0].answer)).digest("hex") : null;
          },
        },
        guide: {
          async legacy(stageId) {
            const { rows } = await s.query<Row>(`SELECT r.* FROM aidt_guide_legacy_heads b JOIN aidt_stage_revisions r
              USING (org_id,project_id,stage_id,revision) WHERE b.org_id=$1 AND b.project_id=$2 AND b.stage_id=$3`,
              [actor.orgId, actor.projectId, stageId]);
            return guard(ref, rows[0] ? stage(rows[0]) : null);
          },
          async heads() {
            const { rows } = await s.query<{ stage_id: import("@repo/contracts/aidt-workshop/guide").AidtGuideStage; entity_id: string; record: unknown }>(
              `SELECT DISTINCT ON (stage_id,entity_id) stage_id,entity_id,record - 'exchanges' AS record FROM aidt_guide_revisions
               WHERE org_id=$1 AND project_id=$2 ORDER BY stage_id,entity_id,revision DESC`, [actor.orgId, actor.projectId]);
            return guard(ref, rows.map(row => ({ stageId: row.stage_id, entityId: row.entity_id, record: GuideRecord.parse(row.record) })));
          },
          async current(stageId, entityId) {
            const { rows } = await s.query<{ record: unknown }>(
              `SELECT record FROM aidt_guide_revisions WHERE org_id=$1 AND project_id=$2 AND stage_id=$3 AND entity_id=$4
               ORDER BY revision DESC LIMIT 1`, [actor.orgId, actor.projectId, stageId, entityId]);
            return guard(ref, rows[0] ? GuideRecord.parse(rows[0].record) : null);
          },
          async receipt(operationId) {
            const { rows } = await s.query<{ request_key: string }>(
              "SELECT request_key FROM aidt_guide_revisions WHERE org_id=$1 AND project_id=$2 AND updated_by=$3 AND operation_id=$4",
              [actor.orgId, actor.projectId, actor.userId, operationId]);
            return guard(ref, rows[0] ? { requestKey: rows[0].request_key } : null);
          },
          async append(stageId, entityId, record, operationId, requestKey) {
            await s.query(`INSERT INTO aidt_guide_revisions(org_id,project_id,stage_id,entity_id,revision,record,updated_by,operation_id,request_key)
              VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8::uuid,$9)`, [actor.orgId, actor.projectId, stageId, entityId,
              record.revision, JSON.stringify(record), actor.userId, operationId, requestKey]);
          },
        },
        outputEdits: {
          async read(target, sourceKey) {
            const { rows } = await s.query<{revision: number; fields: Record<string,string>}>(
              `SELECT revision, fields FROM aidt_output_edit_revisions
               WHERE org_id=$1 AND project_id=$2 AND stage_id=$3 AND entity_id=$4 AND template_id=$5 AND source_key=$6
               ORDER BY revision DESC LIMIT 1`, [actor.orgId, actor.projectId, target.stageId, target.entityId, target.templateId, sourceKey]);
            return guard(ref, rows[0] ?? null);
          },
          async append(target, sourceKey, value) {
            await s.query(`INSERT INTO aidt_output_edit_revisions
              (org_id,project_id,stage_id,entity_id,template_id,source_key,source_revision,revision,fields,updated_by)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
              [actor.orgId, actor.projectId, target.stageId, target.entityId, target.templateId, sourceKey,
                target.sourceRevision, value.revision, JSON.stringify(value.fields), actor.userId]);
          },
        },
        async timer(stageId, entityId) {
          const key = [actor.orgId, actor.projectId, stageId, entityId];
          const { rows } = await s.query<{ remaining_ms: number | null; ends_at_ms: string | null; now_ms: string }>(
            `SELECT t.remaining_ms, t.ends_at_ms, floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now_ms
             FROM (SELECT 1) AS clock LEFT JOIN aidt_card_timers t
             ON t.org_id=$1 AND t.project_id=$2 AND t.stage_id=$3 AND t.entity_id=$4`, key);
          const row = rows[0]!;
          return { nowMs: Number(row.now_ms), timer: row.remaining_ms === null ? null : {
            remainingMs: row.remaining_ms, endsAtMs: row.ends_at_ms === null ? null : Number(row.ends_at_ms),
          } };
        },
        async saveTimer(stageId, entityId, timer) {
          const key = [actor.orgId, actor.projectId, stageId, entityId];
          if (timer === null) {
            await s.query("DELETE FROM aidt_card_timers WHERE org_id=$1 AND project_id=$2 AND stage_id=$3 AND entity_id=$4", key);
            return;
          }
          await s.query(`INSERT INTO aidt_card_timers (org_id, project_id, stage_id, entity_id, remaining_ms, ends_at_ms)
            VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (org_id, project_id, stage_id, entity_id)
            DO UPDATE SET remaining_ms=EXCLUDED.remaining_ms, ends_at_ms=EXCLUDED.ends_at_ms`,
            [...key, timer.remainingMs, timer.endsAtMs]);
        },
        projectResources: () => new PgProjectResourceRepository(db).listProjectResources(actor.orgId, actor.projectId),
        async linkedPrototypeDesign(designId) {
          const { rows } = await s.query<{ owner_id: string }>(
            `SELECT design.owner_id FROM project_resource_links link
             JOIN design_projects design ON design.org_id=link.org_id AND design.id=link.resource_id
             WHERE link.org_id=$1 AND link.project_id=$2 AND link.kind='design' AND design.id=$3
             FOR SHARE OF link,design`, [actor.orgId, actor.projectId, designId]);
          return guard(ref, rows[0] ? { ownerId: rows[0].owner_id } : null);
        },
        async prototypeVersion(designId, versionId) {
          const version = await new PgDesignProjectRepository(db).forOrg(actor.orgId).getVersion(designId, versionId);
          if (!version || version.frames.length !== version.prototype.length) return guard(ref, null);
          return guard(ref, { seq: version.seq, source: version.source, summary: version.summary, createdAt: version.createdAt,
            frameCount: version.frames.length, generatedFrameCount: version.prototype.filter(Boolean).length });
        },
        intakeTurns(threadId, stageId, entityId, stageRevision) {
          // Walk the existing chat index in bounded pages. A server-pinned selector binds each admitted human turn.
          const pageSize = 50;
          const turns = async function* () {
            type Turn = { id: string; created_at: string; body: string };
            let after: Turn | undefined;
            for (;;) {
              const { rows } = await s.query<Turn>(`
            SELECT human.id, human.created_at::text AS created_at, LEFT(human.body, 6000) AS body
            FROM chat_threads t
            JOIN chat_messages human ON human.org_id=t.org_id AND human.thread_id=t.id
              AND human.author_kind='human' AND NOT human.raw_transcript
              AND COALESCE(human.visibility_scope,t.visibility_scope)='plenary'
            WHERE t.org_id=$1 AND t.project_id=$2 AND t.id=$3
              AND t.visibility_scope='plenary' AND t.ownership_layer='project'
              AND NOT t.agent_private AND t.group_id IS NULL
              AND EXISTS (
                SELECT 1 FROM aidt_run_context_snapshots snap
                WHERE snap.org_id=t.org_id AND snap.project_id=t.project_id AND snap.thread_id=t.id
                  AND snap.input_message_id=human.id AND snap.requested_by=human.author_id
                  AND snap.selector_json->>'purpose'='stage' AND snap.selector_json->>'stageId'=$4
                  AND snap.selector_json->>'entityId'=$5
                  AND ($9::integer IS NULL OR snap.selector_json->'stageRevisions' @>
                    jsonb_build_array(jsonb_build_object('stageId',$4::text::integer,'revision',$9::integer)))
              )
              AND ($6::timestamptz IS NULL OR (human.created_at,human.id) > ($6::timestamptz,$7::text))
            ORDER BY human.created_at,human.id LIMIT $8`, [
                actor.orgId, actor.projectId, threadId, String(stageId), entityId,
                after?.created_at ?? null, after?.id ?? null, pageSize, stageRevision ?? null,
              ]);
              yield* rows;
              if (rows.length < pageSize) return;
              after = rows.at(-1);
            }
          };
          return guard(ref, turns());
        },
        async ensureEntityThread(threadId, title, syncInterviewTitle, privacyEntityId) {
          // The project row lock above serializes this lookup, insert and audit.
          const chat = new PgChatRepository(db);
          const existing = await chat.findThreadFacts(actor.orgId, threadId);
          const registerPrivacy = async () => {
            if (!privacyEntityId) return;
            const latest = (await s.query<Row>(`SELECT * FROM aidt_stage_revisions
              WHERE org_id=$1 AND project_id=$2 AND stage_id=2 ORDER BY revision DESC LIMIT 1`,[actor.orgId,actor.projectId])).rows[0];
            const allowed = latest && readAidtInterviews(stage(latest).content.draft.fields).find(row => row.id === privacyEntityId)?.consent?.notes === true;
            await s.query(`INSERT INTO aidt_chat_privacy(org_id,project_id,thread_id,entity_id,epoch,revoked_before)
              VALUES($1,$2,$3,$4,CASE WHEN $5::boolean THEN 0 ELSE 1 END,
                CASE WHEN $5::boolean THEN NULL ELSE clock_timestamp() END)
              ON CONFLICT(org_id,thread_id) DO NOTHING`, [actor.orgId,actor.projectId,threadId,privacyEntityId,Boolean(allowed)]);
          };
          if (existing) {
            if (existing.projectId !== actor.projectId || existing.groupId !== null || existing.visibilityScope !== "plenary") {
              throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
            }
            if (existing.archived) throw new AidtStageError("AIDT_STAGE_READONLY");
            if (syncInterviewTitle) {
              const presentation = await chat.findThreadPresentation(actor.orgId, threadId);
              if (presentation && presentation.title !== title) await chat.renameThread(actor.orgId, threadId, title, presentation.version);
            }
            await registerPrivacy();
            return guard(ref, { threadId });
          }
          await chat.createThread({ orgId: actor.orgId, threadId, projectId: actor.projectId,
            groupId: null, visibilityScope: "plenary", title, titleSource: "user", createdBy: actor.userId });
          await new PgProvenanceRepository(db).append({ orgId: actor.orgId, type: "thread-created",
            actorId: actor.userId, target: { kind: "thread", id: threadId }, detail: { projectId: actor.projectId, title } });
          await registerPrivacy();
          return guard(ref, { threadId });
        },
        project:project?{status:project.status,orgStatus:project.org_status,aidt:project.kind==="general"&&project.aidt}:null,
        async revision(stageId,revision) {const r=await s.query<Row>(`SELECT * FROM aidt_stage_revisions WHERE org_id=$1 AND project_id=$2 AND stage_id=$3 AND revision=$4`,[actor.orgId,actor.projectId,stageId,revision]);return guard(ref,r.rows[0]?stage(r.rows[0]):null);},
        async current(stageId) {const r=await s.query<Row>(`SELECT * FROM aidt_stage_revisions WHERE org_id=$1 AND project_id=$2 AND stage_id=$3 ORDER BY revision DESC LIMIT 1`,[actor.orgId,actor.projectId,stageId]);return guard(ref,r.rows[0]?stage(r.rows[0]):null);},
        async history(stageId,beforeRevision,limit) {const r=await s.query<Row>(`SELECT * FROM aidt_stage_revisions WHERE org_id=$1 AND project_id=$2 AND stage_id=$3 AND ($4::integer IS NULL OR revision<$4) ORDER BY revision DESC LIMIT $5`,[actor.orgId,actor.projectId,stageId,beforeRevision??null,limit]);return guard(ref,r.rows.map(stage));},
        async receipt(operationId) {const r=await s.query<Row>(`SELECT * FROM aidt_stage_revisions WHERE org_id=$1 AND project_id=$2 AND updated_by=$3 AND operation_id=$4`,[actor.orgId,actor.projectId,actor.userId,operationId]);return guard(ref,r.rows[0]?{stage:stage(r.rows[0]),requestKey:r.rows[0].request_key}:null);},
        async hasRevision(stageId,revision) {const r=await s.query(`SELECT 1 FROM aidt_stage_revisions WHERE org_id=$1 AND project_id=$2 AND stage_id=$3 AND revision=$4`,[actor.orgId,actor.projectId,stageId,revision]);return r.rows.length>0;},
        async hasImageAttachment(ref) {const r=await s.query(`SELECT a.id FROM chat_message_attachments a
          JOIN chat_threads t ON t.org_id=a.org_id AND t.id=a.thread_id
          JOIN chat_messages m ON m.org_id=a.org_id AND m.id=a.message_id AND m.thread_id=t.id
          WHERE a.org_id=$1 AND t.project_id=$2 AND a.id=$3 AND a.thread_id=$4
          AND t.visibility_scope='plenary' AND t.ownership_layer='project' AND NOT t.agent_private AND t.group_id IS NULL
          AND a.message_id IS NOT NULL AND a.cancelled_at IS NULL AND a.filename=$5 AND a.mime IN ('image/png','image/jpeg','image/webp')
          FOR SHARE OF a,t,m`,[actor.orgId,actor.projectId,ref.attachmentId,ref.threadId,ref.name]);return r.rows.length>0;},
        async append(input,requestKey) {
          if (input.stageId === 2) {
            const prior = (await s.query<Row>(`SELECT * FROM aidt_stage_revisions
              WHERE org_id=$1 AND project_id=$2 AND stage_id=2 ORDER BY revision DESC LIMIT 1`, [actor.orgId,actor.projectId])).rows[0];
            const revoked = prior ? revokedAidtInterviewIds(stage(prior).content.draft.fields,input.content.draft.fields) : [];
            if (revoked.length) {
              // Existing entity threads may predate the registry and be revoked before reopening the card.
              for (const entityId of revoked) await s.query(`INSERT INTO aidt_chat_privacy(org_id,project_id,thread_id,entity_id)
                SELECT t.org_id,t.project_id,t.id,$4 FROM chat_threads t
                WHERE t.org_id=$1 AND t.project_id=$2 AND t.id=$3
                  AND t.ownership_layer='project' AND t.visibility_scope='plenary' AND t.group_id IS NULL AND NOT t.agent_private
                ON CONFLICT(org_id,thread_id) DO NOTHING`,[actor.orgId,actor.projectId,aidtEntityThreadId(actor,2,entityId,"stage"),entityId]);
              await s.query(`UPDATE aidt_chat_privacy SET epoch=epoch+1,
                revoked_before=GREATEST(COALESCE(revoked_before,'-infinity'::timestamptz),clock_timestamp())
                WHERE org_id=$1 AND project_id=$2 AND entity_id=ANY($3::text[])`, [actor.orgId,actor.projectId,revoked]);
              await s.query(`UPDATE agent_runs r SET cancel_requested_at=COALESCE(r.cancel_requested_at,clock_timestamp())
                FROM aidt_chat_privacy privacy,chat_messages original
                WHERE r.org_id=$1 AND privacy.org_id=r.org_id AND privacy.project_id=$2
                  AND privacy.entity_id=ANY($3::text[]) AND privacy.thread_id=r.thread_id
                  AND original.org_id=r.org_id AND original.id=r.input_message_id
                  AND original.created_at<=privacy.revoked_before
                  AND r.status NOT IN ('succeeded','failed','cancelled')`,[actor.orgId,actor.projectId,revoked]);
            }
          }
          const r=await s.query<Row>(`INSERT INTO aidt_stage_revisions(org_id,project_id,stage_id,revision,content,source_stage_revisions,updated_by,operation_id,request_key)
          VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9) RETURNING *`,[actor.orgId,actor.projectId,input.stageId,input.expectedRevision+1,JSON.stringify(input.content),JSON.stringify(input.sourceStageRevisions),actor.userId,input.operationId,requestKey]);return guard(ref,stage(r.rows[0]!));},
      });
    });
  }
}
