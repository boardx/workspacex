/** Explicit opt-in trial caller protocol. A role label never grants Agent/Skill/project authority. */
import {z} from 'zod';
import {DeclaredRisk} from './risk-assessment-candidate';
export const RiskCallerEnvelope=z.object({compatibility:z.literal('S010-role-trial-v1'),roleRef:z.enum(['D001','D007']),legacySampleInput:z.string().min(1).max(100000),syntheticOnly:z.literal(true),sourceProjectId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),declaredRisks:z.array(DeclaredRisk).min(1).max(30).optional()}).strict();
export const ErrorCode=z.enum(['S010_COMPAT_INPUT_REQUIRED','S010_COMPAT_VERSION_UNSUPPORTED','S010_COMPAT_SCOPE_MISMATCH']);
