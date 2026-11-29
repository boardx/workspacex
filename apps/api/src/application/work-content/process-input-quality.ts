import {z} from 'zod';
const id=z.string().min(1).max(160),text=z.string().min(1).max(1500);
/** Read-only development/preparation subset of W055 trigger; not published Workflow schema/admission. */
export const ProcessInspectionInput=z.object({mode:z.enum(['diagnose_and_plan','pilot_review']),processKey:id,processName:z.string().min(1).max(200),processOwnerRole:id,policyRef:id,locale:z.enum(['zh-CN','en-US']),timeZone:id,lens:z.enum(['general','lean','quality']).default('general'),audienceLevel:z.enum(['org-internal','analysis-team']).default('org-internal'),trigger:z.object({reason:z.enum(['complaint','metric-deviation','audit-finding','periodic-review','owner-request']),problemStatement:text}).strict().optional(),evidence:z.array(z.object({kind:z.enum(['interview','policy-doc','event-log','ticket-records','meeting-notes','measurement']),ref:z.string().regex(/^artifact-version:[A-Za-z0-9_-]{1,160}$/)}).strict()).max(60).default([]),planInstanceRef:id.optional(),pilotResults:z.array(z.object({pilotId:id,metricSeriesRef:id,counterMetricSeriesRef:id.optional()}).strict()).max(60).optional()}).strict();
export function parseProcessInspection(raw:unknown){
 const input=ProcessInspectionInput.parse(raw);
 // Validate dates' interpretation before reading any evidence; no system-default timezone fallback.
 new Intl.DateTimeFormat('en-US',{timeZone:input.timeZone});
 if(input.mode==='diagnose_and_plan'&&!input.trigger)throw Error('PROCESS_TRIGGER_REQUIRED');
 if(input.mode==='pilot_review'&&(!input.planInstanceRef||!input.pilotResults?.length))throw Error('PROCESS_PILOT_INPUTS_REQUIRED');
 if(new Set(input.evidence.map(e=>e.ref)).size!==input.evidence.length)throw Error('PROCESS_DUPLICATE_SOURCE');
 if(input.pilotResults&&new Set(input.pilotResults.map(p=>p.pilotId)).size!==input.pilotResults.length)throw Error('PROCESS_DUPLICATE_PILOT');
 return input;
}
export function processInputWarnings(input:ReturnType<typeof parseProcessInspection>){
 const issues=['PROCESS_OWNER_BINDING_UNRESOLVED','POLICY_REFERENCE_NOT_RESOLVED'];
 if(!input.evidence.length)issues.push('NO_EVIDENCE_DECLARED');
 if(input.evidence.length&&input.evidence.every(e=>e.kind==='policy-doc'))issues.push('NO_OBSERVATIONAL_SOURCE_DECLARED');
 if(input.audienceLevel==='analysis-team')issues.push('ANALYSIS_AUDIENCE_REQUIRES_H1_GRANT');
 if(input.mode==='pilot_review')issues.push('PLAN_AND_METRIC_REFERENCES_REQUIRE_SEPARATE_RESOLVERS');
 return issues;
}
