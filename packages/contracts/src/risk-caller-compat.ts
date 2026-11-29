/** Explicit opt-in trial caller protocol. A role label never grants Agent/Skill/project authority. */
import {z} from 'zod';
import {DeclaredRisk} from './risk-assessment-candidate';
export const RiskCallerEnvelope=z.object({compatibility:z.literal('S010-role-trial-v1'),roleRef:z.enum(['D001','D007']),legacySampleInput:z.string().min(1).max(100000),syntheticOnly:z.literal(true),sourceProjectId:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),declaredRisks:z.array(DeclaredRisk).min(1).max(30).optional()}).strict();
export const ErrorCode=z.enum(['S010_COMPAT_INPUT_REQUIRED','S010_COMPAT_VERSION_UNSUPPORTED','S010_COMPAT_SCOPE_MISMATCH']);

/** Immutable package identities shared by normal callers and evaluation wiring. */
export const RISK_COMPAT_LEGACY_DIGEST='sha256:070d089fb35253464496ee86a07dec5efb6596f4f3804faaf9e581858756b946';
export const RISK_COMPAT_CANDIDATE_DIGEST='sha256:ff3658ee2181b89b14c9c51c9018303d896d6cdaf6d1241ea568682a3216f1fb';

/** Native prepared-task profile budget leaves space inside the existing bounded host callback. */
export const S010_NATIVE_PREPARED_TASK_MAX_WIRE_BYTES=8*1024;
