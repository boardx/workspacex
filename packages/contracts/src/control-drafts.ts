/** D063 candidate controlled run. This is not an installed official Agent or S086. */
import {z} from 'zod';
export const Executor=z.object({id:z.literal('work-stack/D063/control-field-checks'),version:z.literal('1.0.1'),sourceDigest:z.literal('bc96592f4f927baa9f5cd448b2874159f6d07f3024556695591eb52bad32b7ae'),adapterDigest:z.literal('64bdf8d581ba5d64956eff205091f9a92dbf5fd298e6d4a7979edd1f9622c787'),dependencyLockDigest:z.literal('bf21f34ec54344b94b45183cf6973d10bab76caae7ec0bab3b707574d719a5c1'),kind:z.literal('repository-native-component'),skillQualification:z.literal('NOT_A_QUALIFIED_SKILL')}).strict();
export const executor=Executor.parse({id:'work-stack/D063/control-field-checks',version:'1.0.1',sourceDigest:'bc96592f4f927baa9f5cd448b2874159f6d07f3024556695591eb52bad32b7ae',adapterDigest:'64bdf8d581ba5d64956eff205091f9a92dbf5fd298e6d4a7979edd1f9622c787',dependencyLockDigest:'bf21f34ec54344b94b45183cf6973d10bab76caae7ec0bab3b707574d719a5c1',kind:'repository-native-component',skillQualification:'NOT_A_QUALIFIED_SKILL'});
const id=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
export const Input=z.object({projectId:id,executorDigest:Executor.shape.sourceDigest,executorVersion:Executor.shape.version,syntheticOnly:z.literal(true),engagementRef:id,controlId:id,samples:z.array(z.object({sampleId:id,sourceProjectId:id,sourceRef:z.string().regex(/^synthetic:[A-Za-z0-9_:/.-]{1,150}$/),approver:z.string().max(300),reviewDate:z.string().max(100),evidencePresent:z.boolean()}).strict()).min(1).max(50)}).strict();
export const Run=z.object({schemaVersion:z.literal(1),roleRef:z.literal('D063'),originalId:z.literal('human/63'),qualification:z.literal('CANDIDATE_NOT_INSTALLED_OR_QUALIFIED'),executor:Executor,projectId:id,actorId:z.string(),input:Input,inputDigest:z.string().regex(/^[a-f0-9]{64}$/),markdown:z.string(),markdownDigest:z.string().regex(/^[a-f0-9]{64}$/),reviewRequired:z.literal(true),sourceVerification:z.literal('DECLARED_SYNTHETIC_FIELDS_ONLY'),createdAt:z.string().datetime()}).strict().superRefine((run, context) => {
  if (run.input.projectId !== run.projectId) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['input', 'projectId'], message: 'control_draft_project_mismatch' });
  }
  const sampleIds = new Set<string>();
  run.input.samples.forEach((sample, index) => {
    if (sample.sourceProjectId !== run.projectId) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['input', 'samples', index, 'sourceProjectId'], message: 'control_draft_source_project_mismatch' });
    }
    if (sampleIds.has(sample.sampleId)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['input', 'samples', index, 'sampleId'], message: 'control_draft_duplicate_sample' });
    }
    sampleIds.add(sample.sampleId);
  });
});
export const Receipt=z.object({artifactId:z.string(),versionId:z.string(),versionNumber:z.number().int(),contentHash:z.string(),run:Run}).strict();
export const ErrorCode=z.enum(['CONTROL_DRAFT_DENIED','CONTROL_DRAFT_NOT_FOUND','CONTROL_DRAFT_INVALID','CONTROL_DRAFT_STORAGE_UNAVAILABLE']);
export const operations={create:{method:'POST',path:'/projects/:projectId/control-workpapers/runs',in:Input,out:Receipt},read:{method:'GET',path:'/projects/:projectId/control-workpapers/runs/:versionId',out:Receipt}} as const;
