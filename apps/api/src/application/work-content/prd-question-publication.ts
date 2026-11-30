import type {z} from 'zod';
import * as Q from '@repo/contracts/canonical-prd-questions';
import {prdPublicationParts} from './prd-publication';
export function appendPrdQuestions(markdown:string,questions:z.infer<typeof Q.Questions>):string {
 return markdown+'\n## 待解决问题（用户输入，需G4批准）\n'+(questions.length?questions.map(q=>`- ${q.id} [blocking=${q.blocking}] ${q.text}`).join('\n'):'明确记录：无待解决问题。')+'\n';
}
export function prdQuestionPublicationParts(args:Parameters<typeof prdPublicationParts>[0],questions:z.infer<typeof Q.Questions>){
 const record=Q.Record.parse({schemaVersion:1,authorship:'human-user-input',authorUserId:args.initiatorUserId,questions});
 const parts=prdPublicationParts(args),provenance=JSON.parse(parts['provenance.json'].toString('utf8'));
 return {'content.md':Buffer.from(appendPrdQuestions(parts['content.md'].toString('utf8'),record.questions)),'provenance.json':Buffer.from(JSON.stringify({...provenance,canonicalQuestions:record})+'\n')};
}
