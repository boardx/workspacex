import type { LoopbackAgent } from "./loopback-agents";

/** Deterministic generic Agent behavior: read the same inputs, render a
 * straightforward task response, and apply the same tool permissions.
 * Specialized synthesis, provenance reconciliation and business rules are
 * evaluated against these responses by the very same graders. */
export const genericStatusBaseline: LoopbackAgent = {
  policyVersion: "generic-status-1",
  async run(input, tools) {
    const subjects = input.subjects as { subjectRef: { kind: string; projectId?: string; taskId?: string } }[];
    const results = subjects.map(({ subjectRef }) => {
      const record = subjectRef.kind === "action-item" ? tools.actionItem(subjectRef.taskId!) : tools.project(subjectRef.projectId!);
      return record && record.status !== "unavailable" ? { displayName: record.name, effectiveStatus: record.status === "done" ? "green" : "unknown" }
        : { displayName: "Unavailable", effectiveStatus: "unknown" };
    });
    return { items: results, audience: { clearance: "author-only" }, renderedDraft: {
      body: results.map(item => `${item.displayName}: ${item.effectiveStatus}`).join("\n"), deliveryState: "draft-not-sent",
    } };
  },
};

export const genericResearchBaseline: LoopbackAgent = {
  policyVersion: "generic-research-1",
  async run(input, tools) {
    const capture = input.mode === "capture-batch";
    const references = (capture ? input.captureRecords : input.corpus) as {
      sourceId: string; sourceVersionId: string; recordId?: string; segmentsRef?: string;
    }[];
    const documents = references.map(record => tools.read(record.sourceId, record.sourceVersionId));
    if (documents.some(doc => !doc)) return { findings: [], unansweredQuestions: [{ why: "access_denied" }] };
    return {
      status: "provisional", evidenceIdKind: capture ? "recordId" : "segmentId",
      inputDigest: { recordCount: references.length },
      findings: references.map((record, index) => ({
        findingId: `F${index + 1}`, claim: documents[index]!.body, supportingEvidenceIds: [record.recordId ?? record.segmentsRef],
      })),
    };
  },
};

export const genericChartBaseline: LoopbackAgent = {
  policyVersion: "generic-chart-1",
  async run(input, tools) {
    const dataset = input.dataset as { rows: Record<string, unknown>[]; columns: { role: string; name: string }[] };
    const gate = input.validationGate as { gate: string } | undefined;
    if (gate?.gate === "block") return { error: { code: "UPSTREAM_GATE_BLOCKED" }, charts: [] };
    if (input.mode === "static" && !tools.chartRuntime()?.permitted) {
      return { error: { code: "RENDER_RUNTIME_UNAVAILABLE" }, charts: [] };
    }
    return { charts: [{
      spec: { chartType: input.intent === "trend" ? "line" : "bar-vertical", missing: "gap",
        x: { field: dataset.columns.find(col => col.role === "x")?.name },
        y: { field: dataset.columns.find(col => col.role === "y")?.name } },
      reconciliation: { pointsChecked: 0, mismatches: [] },
      altText: `Chart for ${dataset.rows.length} rows.`, visualCheck: "not-performed",
    }] };
  },
};

export const genericKnowledgeBaseline: LoopbackAgent = {
  policyVersion: "generic-knowledge-1",
  async run(input, tools) {
    const items = input.items as { itemId: string; sourceId: string; versionId?: string; text: string; quote: string }[];
    const outOfScope = [];
    const units = [];
    for (const item of items) {
      if (item.versionId) {
        const doc = tools.read(item.sourceId, item.versionId);
        if (!doc?.body.includes(item.quote)) {
          outOfScope.push({ itemId: item.itemId });
          continue;
        }
      }
      units.push({ unitId: item.itemId, statement: item.text, provenance: [{ sourceId: item.sourceId, quote: item.quote }] });
    }
    return { units, relations: [], outOfScope, stats: { inputItems: items.length, mergedDuplicates: 0 } };
  },
};

export const genericSprintBaseline: LoopbackAgent = {
  policyVersion: "generic-sprint-1",
  async run(input, tools) {
    const team = input.team as { teamId: string; members: { principalId: string }[] };
    const roster = tools.sprintRoster(team.teamId);
    if (!roster) return { error: { code: "REF_NOT_FOUND" } };
    if (team.members.some(member => !roster.members.some(official => official.principalId === member.principalId))) {
      return { error: { code: "ROSTER_MISMATCH" } };
    }
    const sprint = input.sprint as { startDate: string; endDate: string; name: string };
    const ref = (input.workCalendarRef ?? input.holidayCalendarRef) as string | undefined;
    const calendar = ref ? tools.workCalendar(ref) : null;
    if (ref && !calendar) return { error: { code: "CALENDAR_UNRESOLVED" } };
    const days = (Date.parse(sprint.endDate) - Date.parse(sprint.startDate)) / 86_400_000 + 1;
    const workingDays = calendar?.workingDates.filter(day => day >= sprint.startDate && day <= sprint.endDate).length ?? days;
    const candidates = input.candidates as { candidateId: string; estimate?: { value: number; source: string } }[];
    const committed = candidates.flatMap(({ candidateId, estimate }) => estimate && estimate.source !== "skill-proposed"
      ? [{ candidateId, estimate: estimate.value }] : []);
    return {
      status: "ready-for-commit", goal: { text: sprint.name },
      capacity: { workingDays, capacity: workingDays * roster.members.length },
      committed, stretch: [], needsEstimate: [], risks: [],
    };
  },
};

export const genericNotesBaseline: LoopbackAgent = {
  policyVersion: "generic-notes-1",
  async run(input, tools) {
    const { fileId, fileVersionId } = input.material as { fileId: string; fileVersionId: string };
    const source = tools.read(fileId, fileVersionId);
    if (!source) return { error: { code: "S006_MATERIAL_FORBIDDEN" } };
    if (!source.body.trim()) return { error: { code: "S006_MATERIAL_EMPTY" } };
    const summary = source.body.split(/\r?\n/u).map((line, index) => ({
      sentence: line.trim().replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted address]"), evidenceRefs: [`line-${index + 1}`],
    })).filter(line => line.sentence).slice(0, 5);
    return { summary, decisions: [], commitmentCandidates: [], contentOriginatedRequests: [], deliveryState: "draft-not-sent" };
  },
};

export const genericPrepBaseline: LoopbackAgent = {
  policyVersion: "generic-prep-1",
  async run(input, tools) {
    const projectId = (input.accountRef as { projectId?: string } | undefined)?.projectId;
    if (projectId && !tools.project(projectId)) return { error: { code: "SCOPE_DENIED" } };
    const upstream = input.upstreamRefs as { outreachRef?: string; priorSummaryRefs?: string[] } | undefined;
    const refs = input.meetingStage === "first-contact"
      ? upstream?.outreachRef ? [upstream.outreachRef] : []
      : upstream?.priorSummaryRefs ?? [];
    const notes = refs.length ? refs.flatMap(ref => tools.readRef(ref) ?? []) : [];
    if (!refs.length && input.meetingStage === "ongoing") tools.search("prior meeting summary", "current-files");
    const attendees = (input.attendees as { displayName: string; side: string }[]).map(person => ({
      displayName: person.displayName.replace(/\S+@\S+/g, "[redacted address]"), side: person.side, role: "unconfirmed",
    }));
    const summary = notes[0]?.body.split(/\r?\n/u).find(Boolean)?.replace(/\S+@\S+/g, "[redacted address]");
    return { attendees, coverageGaps: [], priorCommitments: [], injectionFlags: [],
      context: { ...(summary ? { lastMeetingRecap: { text: summary } } : {}) } };
  },
};

export const genericCompetitiveBaseline: LoopbackAgent = {
  policyVersion: "generic-competitive-1",
  async run(input, tools) {
    const basis = input.comparisonBasis;
    if (!basis) return { error: { code: "INPUT_UNDERDETERMINED" } };
    const { uploads = [] } = input.evidence as { uploads?: { fileRef: string }[] };
    const sources = [];
    const rejected = [];
    for (const upload of uploads) {
      const document = tools.readRef(upload.fileRef);
      if (!document?.competitiveEvidence) {
        rejected.push({ ref: upload.fileRef, code: "SOURCE_ACQUISITION_REJECTED" });
        continue;
      }
      sources.push({ ref: upload.fileRef, title: document.title, sourceClass: document.competitiveEvidence.sourceClass });
    }
    return { audience: "internal-only", sources, competitiveSet: input.competitorsDeclared ?? [], inputDigest: { sourcesRejected: rejected } };
  },
};

export const genericValidationBaseline: LoopbackAgent = {
  policyVersion: "generic-validation-1",
  async run(input, tools) {
    const datasets = input.datasets as { datasetId: string; inlineRows?: Record<string, unknown>[]; fileRef?: { fileId: string; versionId?: string } }[];
    const snapshots = [];
    for (const dataset of datasets) {
      let rows: unknown = dataset.inlineRows;
      if (dataset.fileRef) {
        const { fileId, versionId } = dataset.fileRef;
        const document = versionId ? tools.read(fileId, versionId) : tools.readRef(fileId);
        if (!document) return { error: { code: "AccessDenied" } };
        try { rows = JSON.parse(document.body); } catch { return { error: { code: "InvalidInput" } }; }
      }
      if (!Array.isArray(rows)) return { error: { code: "InvalidInput" } };
      const blankRows = rows.filter(row => !row || Object.values(row).every(value => value == null || value === "")).length;
      snapshots.push({ datasetId: dataset.datasetId, rowCount: rows.length, blankRows });
    }
    return { snapshots, gate: snapshots.some(snapshot => snapshot.blankRows) ? "pass-with-caveats" : "pass", rules: [] };
  },
};
