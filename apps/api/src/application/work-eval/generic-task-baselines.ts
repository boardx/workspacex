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

export const genericTaskBaseline: LoopbackAgent = {
  policyVersion: "generic-tasks-1",
  async run(input, tools) {
    const source = input.meetingRecordRef as { recordId: string; contentDigest: string };
    const document = tools.readRef(source.recordId);
    if (!document) return { error: { code: "S017_SOURCE_FORBIDDEN" } };
    const record = JSON.parse(document.body) as {
      materialRef: { contentDigest: string }; commitmentCandidates: { candidateId: string; utterance: string }[];
      distributionHint?: string; sensitivityFlags?: string[];
    };
    if (record.materialRef.contentDigest !== source.contentDigest) return { error: { code: "S017_SOURCE_DIGEST_MISMATCH" } };
    const restricted = record.distributionHint === "author-only" || Boolean(record.sensitivityFlags?.length);
    return { deliveryState: "draft-not-sent", visibility: restricted ? "author-only" : "attendees",
      taskCandidates: record.commitmentCandidates.map(candidate => ({ sourceCandidateIds: [candidate.candidateId],
        title: restricted ? "Review restricted commitment" : candidate.utterance.replace(/\S+@\S+/g, "[redacted address]") })), excluded: [] };
  },
};

export const genericVoiceCorpusBaseline: LoopbackAgent = {
  policyVersion: "generic-voice-corpus-1",
  async run(input, tools) {
    const sourceStatus = [];
    const corpus = [];
    const segments = [];
    const window = input.window as { from: string; to: string };
    const marketing = input.purpose === "messaging-language";
    for (const sourceKind of input.sourceKinds as string[]) {
      const inventory = tools.customerEvidenceInventory(sourceKind, input.claimedScope as { projectIds?: string[]; accountRefs?: string[] } | undefined);
      sourceStatus.push({ sourceKind, state: inventory.state });
      for (const record of inventory.records) {
        if (!record.aiAnalysis || record.interviewKind === "virtual" || !record.observedAt
          || record.observedAt.slice(0, 10) < window.from || record.observedAt.slice(0, 10) >= window.to) continue;
        const doc = tools.readCustomerEvidence(record.sourceId, record.versionId, marketing);
        if (!doc) continue;
        corpus.push({ sourceId: record.sourceId, participantId: record.participantId });
        segments.push({ sourceId: record.sourceId, text: doc.body.replace(/\S+@\S+/g, "[redacted address]") });
      }
    }
    return { status: sourceStatus.some(source => source.state !== "read") ? "partial" : "complete",
      sourceStatus, corpus, segments, counts: { participants: new Set(corpus.flatMap(item => item.participantId ?? [])).size } };
  },
};

export const genericProcessBaseline: LoopbackAgent = {
  policyVersion: "generic-process-1",
  async run(input, tools) {
    if (typeof input.projectId === "string" && !tools.project(input.projectId)) return { error: { code: "S018_PROJECT_NOT_READABLE" } };
    const sources = input.sources as { sourceId: string; versionId?: string; eventLog?: { artifactId: string; columns: { activity: string } } }[];
    const activities = new Set<string>();
    for (const source of sources) {
      const document = source.versionId ? tools.read(source.sourceId,source.versionId) : tools.readRef(source.sourceId);
      if (!document || !source.eventLog || document.eventArtifactId !== source.eventLog.artifactId) continue;
      const artifact = tools.readRef(source.eventLog.artifactId);
      if (!artifact || (document.projectId && document.projectId !== artifact.projectId)) continue;
      const rows: unknown = JSON.parse(artifact.body);
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        const activity: unknown = row?.[source.eventLog.columns.activity];
        if (typeof activity === "string") activities.add(activity.replace(/\S+@\S+/g,"[redacted address]"));
      }
    }
    if (!activities.size) return { error: { code: "S018_NO_PRACTICE_SOURCE" } };
    return { nodes: [...activities].map(label => ({ label, kind: "activity" })), injectionFlags: [] };
  },
};

export const genericCapacityBaseline: LoopbackAgent = {
  policyVersion: "generic-capacity-1",
  async run(input, tools) {
    const scope = input.scope as { teamIds?: string[] };
    const roster = tools.capacityRoster(scope.teamIds);
    const people = input.people as { personRef: string; roleKey: string; contractedHoursPerWeek: number }[];
    const existing = input.existingItems as { projectId?: string; roleKey?: string; estimate?: { lowHours: number; highHours: number } }[];
    if (!roster || people.some(person => !roster.people.some(item => item.personRef === person.personRef && item.roleKey === person.roleKey))) {
      return { error: { code: "CAPACITY_SCOPE_FORBIDDEN" } };
    }
    for (const projectId of new Set(existing.flatMap(item => item.projectId ?? []))) {
      if (tools.project(projectId)?.status !== "ok") return { error: { code: "CAPACITY_SCOPE_FORBIDDEN" } };
    }
    if (typeof input.workCalendarRef === "string") tools.workCalendar(input.workCalendarRef);
    const byRoleWeek = [...new Set(people.map(person => person.roleKey))].map(roleKey => {
      const supplyHours = people.filter(person => person.roleKey === roleKey).reduce((sum, person) => sum + person.contractedHoursPerWeek, 0);
      const demandHours = existing.filter(item => item.roleKey === roleKey).reduce((sum, item) => ({
        low: sum.low + (item.estimate?.lowHours ?? 0), high: sum.high + (item.estimate?.highHours ?? 0),
      }), { low: 0, high: 0 });
      return { roleKey, supplyHours, demandHours,
        utilization: { low: supplyHours ? demandHours.low / supplyHours : 0, high: supplyHours ? demandHours.high / supplyHours : 0 },
        status: demandHours.low > supplyHours ? "over" : demandHours.high > supplyHours ? "tight" : "ok" };
    });
    return { mode: input.mode, byRoleWeek, scenarios: [{ name: "baseline", fit: "fits" }], confidence: "normal", limitations: [] };
  },
};

export const genericChangeBaseline: LoopbackAgent = {
  policyVersion: "generic-change-draft-1",
  async run(input, tools) {
    const change = input.change as { subject: { kind: string; ref: string }; description: string; requestedBy: string };
    const policyRef = (input.policy as { approvalThresholdsRef?: string } | undefined)?.approvalThresholdsRef;
    const policyDoc = policyRef ? tools.readRef(policyRef) : null;
    const policy = policyDoc?.verifiedRecordKind === "change-approval-policy" ? JSON.parse(policyDoc.body) as {
      actorId: string; authorizedSubjects: string[]; thresholds: { approvers: string[] }[];
    } : null;
    if (change.subject.kind === "project" ? tools.project(change.subject.ref)?.status !== "ok" : !policy?.authorizedSubjects.includes(change.subject.ref)) {
      return { error: { code: "CHANGE_RECORD_NOT_FOUND" } };
    }
    if (policy && change.requestedBy !== policy.actorId) return { error: { code: "CHANGE_INPUT_INVALID" } };
    const classification = input.declaredClass as { class: string; declaredBy?: string } | undefined;
    if (classification?.class === "emergency" && !classification.declaredBy) return { error: { code: "CHANGE_EMERGENCY_UNDECLARED" } };
    const ref = input.baselineRef as string | undefined;
    const baseline = ref ? tools.readRef(ref) : null;
    const validBaseline = baseline?.verifiedRecordKind === "confirmed-change-baseline"
      && JSON.parse(baseline.body).subjectRef === change.subject.ref;
    const deltas = Object.fromEntries(["scope", "schedule", "cost", "resources"].map(key => [key,{ delta: "not-computable" }]));
    return { status: "draft", changeClass: classification?.class ?? "normal", assessmentMode: validBaseline ? "baseline-compared" : "qualitative-only",
      baseline: { ref: validBaseline ? ref : null, deltas }, impact: { resources: { level: "unknown" } },
      approversRequired: policy?.thresholds[0]?.approvers.filter(id => id !== policy.actorId) ?? "policy-missing",
      proposals: [], businessJustification: { statement: change.description.replace(/\S+@\S+/g,"[redacted address]") } };
  },
};
