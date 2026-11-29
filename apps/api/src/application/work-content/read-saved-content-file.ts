import {SavedPrdFile,PrdFileReceipt} from '@repo/contracts/work-content';
import type {z} from 'zod';
import {MaterializationFailedError,type MaterializeDeps} from '../artifact/materialize-artifact';
import {computeContentHash,versionContentHash} from '../../domain/artifact/content-hash';
import {toOrgId} from '../../domain/org-id';
export async function readSavedContentParts(files:MaterializeDeps|undefined,orgId:string,receipt:z.infer<typeof PrdFileReceipt>){
 if(!files)throw new MaterializationFailedError('Workflow file storage not configured');
 const version=await files.repo.findVersion(toOrgId(orgId),receipt.versionId);
 if(!version||version.artifactId!==receipt.artifactId||version.versionNumber!==receipt.versionNumber||version.objectStorageKey!==receipt.materializedKeys[0]||version.contentHash!==receipt.contentHash)throw new MaterializationFailedError('Workflow saved version unavailable');
 const parts=await Promise.all(receipt.materializedKeys.map(key=>files.store.get(key)));
 if(parts.some(bytes=>!bytes?.byteLength)||versionContentHash(parts.map(bytes=>computeContentHash(bytes!)))!==receipt.contentHash)throw new MaterializationFailedError('Workflow saved file unreadable or changed');
 const {materializedKeys:_keys,...reference}=receipt;return {file:SavedPrdFile.parse({...reference,markdown:Buffer.from(parts[0]!).toString('utf8')}),parts};
}

export async function readSavedContentFile(files:MaterializeDeps|undefined,orgId:string,receipt:z.infer<typeof PrdFileReceipt>){return (await readSavedContentParts(files,orgId,receipt)).file;}
