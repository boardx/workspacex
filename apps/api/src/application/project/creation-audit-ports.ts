import type {Output} from '@repo/contracts/project-creation-audit';
import type {z} from 'zod';
import type {OrgId} from '../../domain/org-id';
import type {Guarded} from '../security/permission-filter';
export const PROJECT_CREATION_AUDIT=Symbol('ProjectCreationAudit');
export interface ProjectCreationAudit{read(org:OrgId,projectId:string):Promise<Guarded<z.infer<typeof Output>|null>>;}
