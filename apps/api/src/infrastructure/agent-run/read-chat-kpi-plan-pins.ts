import { WorkGateStatus } from "@repo/contracts/work-eval";
import { buildOfficialAgentRolePack } from "../../domain/agent/official-role-packs";
import type { TenantSession } from "../../application/ports/database.port";
import type { ExecutionAuthorityContext } from "../../application/agent-run/tool-execution-authority";
import type { ChatKpiPlanPins } from "../../application/work-content/plan-chat-kpi-verification";

type SignedRole = Pick<ReturnType<typeof buildOfficialAgentRolePack>["agents"][number],
  "roleRef" | "stableName" | "instructionDigest" | "authoredSkillBindings">;

const currentD040 = () => buildOfficialAgentRolePack().agents.find(role => role.roleRef === "D040");

/** Use only the current authored official role and exact published, verified contents. */
export async function readChatKpiPlanPins(session: TenantSession, context: ExecutionAuthorityContext,
  role: SignedRole | undefined = currentD040()): Promise<(ChatKpiPlanPins & { threadId: string; requesterId: string }) | null> {
  if (role?.roleRef !== "D040") return null;
  const coords = role.authoredSkillBindings ?? [];
  const design = coords.filter(entry => entry.stableId === "S162");
  const recompute = coords.filter(entry => entry.stableId === "S158");
  if (design.length !== 1 || recompute.length !== 1) return null;
  const run = (await session.query<{ runtime_pins: string[]; role_pins: string[]; thread_id: string; requester_id: string }>(`
    SELECT r.skill_version_ids AS runtime_pins, v.skill_version_ids AS role_pins, r.thread_id, m.author_id AS requester_id
      FROM agent_runs r
      JOIN agents a ON a.org_id=r.org_id AND a.id=r.agent_id
      JOIN agent_versions v ON v.org_id=r.org_id AND v.id=r.agent_version_id AND v.agent_id=a.id
      JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id AND m.thread_id=r.thread_id AND m.author_kind='human'
     WHERE r.org_id=$1 AND r.id=$2 AND r.skill_scope='agent_pins' AND r.runtime_profile='native-v1'
       AND a.catalog_source='official' AND a.status='enabled' AND a.published_version_id=v.id
       AND a.stable_name=$3 AND v.instruction_digest=$4`,
  [context.orgId, context.parentRunId, role.stableName, role.instructionDigest])).rows[0];
  if (!run) return null;
  const expected = [design[0]!, recompute[0]!];
  const versions = await session.query<{ id: string; stable_id: string; stable_name: string; content_digest: string; gate_status: unknown }>(`
    SELECT v.id,e.stable_id,s.stable_name,v.content_digest,g.status AS gate_status
      FROM skill_versions v
      JOIN skills s ON s.org_id=v.org_id AND s.id=v.skill_id
      JOIN skill_catalog_entries e ON e.org_id=s.org_id AND e.skill_id=s.id
      JOIN skill_gate_records g ON g.org_id=v.org_id AND g.skill_id=s.id AND g.skill_version_id=v.id
     WHERE v.org_id=$1 AND v.published AND s.status='enabled' AND e.channel='verified'
       AND e.stable_id=ANY($2::text[]) AND v.content_digest=ANY($3::text[])`,
  [context.orgId, expected.map(entry => entry.stableId), expected.map(entry => entry.contentDigest)]);
  const [designIds, recomputeIds] = expected.map(coordinate => versions.rows
    .filter(row => {
      if (row.stable_id !== coordinate.stableId || row.stable_name !== coordinate.stableName
        || row.content_digest !== coordinate.contentDigest) return false;
      const status = WorkGateStatus.safeParse(row.gate_status);
      return status.success && status.data.stableId === coordinate.stableId
        && status.data.subjectVersionDigest === `sha256:${coordinate.contentDigest}`
        && !!status.data.evidenceReportPath && status.data.gates.every(gate => gate.outcome === "pass");
    })
    .map(row => row.id));
  if (designIds!.length !== 1 || recomputeIds!.length !== 1) return null;
  return { designVersionId: designIds![0]!, recomputeVersionId: recomputeIds![0]!,
    runPinnedVersionIds: run.runtime_pins.filter(id => run.role_pins.includes(id)),
    threadId: run.thread_id, requesterId: run.requester_id };
}
