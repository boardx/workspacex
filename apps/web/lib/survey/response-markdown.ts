import {formatSurveyAnswer,isSurveyPageElement,type SurveyResponse,type SurveyWorkflowQuestion} from '@repo/contracts/survey';
import { responseAnswers } from './response-review';
const escape=(value:string)=>value.replace(/[\\`*_{}\[\]<>]/g,'\\$&').replace(/[\r\n]/g,' ');
export async function surveyResponseMarkdown(responses:SurveyResponse[],questions:SurveyWorkflowQuestion[],readAttachment:(responseId:string,id:string)=>Promise<{attachmentId:string;name:string;mime:string;sizeBytes:number}>) {
 const rows=await Promise.all(responses.map(async response=>{
  const view = responseAnswers(response, questions);
  const answers=await Promise.all(questions.filter(q=>!isSurveyPageElement(q)).map(async q=>{
   const raw = view.answers.get(q.id);
   let value = view.visible && !view.visible.has(q.id) ? '逻辑跳过' : raw === undefined ? '未填写' : formatSurveyAnswer(q, raw);
   if((q.type==='file'||q.type==='signature')&&Array.isArray(raw)) {
    value=(await Promise.all(raw.map(async id=>{
     const file=await readAttachment(response.id,id);
     return `- ${escape(file.name)} · ${file.sizeBytes} bytes · ${escape(file.mime)} · 附件 ID: ${escape(id)}`;
    }))).join('\n') || '未填写';
   }
   return `### ${q.title.replace(/[\r\n]+/g, ' ').trim()}\n\n${value}`;
  }));
  return [`## 答卷 ${response.id}`,`提交时间：${response.submittedAt}`,`用时：${response.durationSeconds} 秒`,`质量状态：${response.quality === 'review' ? '待复核' : '正常'}`,`分析状态：${response.analysis==='excluded'?'已排除':'纳入分析'}`,...answers].join('\n\n');
 }));
 return ['# 问卷答卷',...rows].join('\n\n');
}
