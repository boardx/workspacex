'use client';
import {useEffect,useState} from 'react';
import type {z} from 'zod';
import * as C from '@repo/contracts/controlled-sprint';
import {apiRequest} from '@/lib/api-client';
import {workflowErrorCode} from '@/lib/workflow-runtime-api';
export function ControlledSprintViewer({instanceId}:{instanceId:string}){
 const [view,setView]=useState<z.infer<typeof C.View>|null>(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;void apiRequest(C.read.path.replace(':instanceId',encodeURIComponent(instanceId))).then(raw=>{if(live)setView(C.View.parse(raw));}).catch(e=>{if(live)setError(workflowErrorCode(e)??'无法读取受控草案');});return ()=>{live=false;};},[instanceId]);
 return <section className="space-y-4" data-testid="sprint-proposal-view"><h1>受控 Sprint 草案</h1><p>这是受控 plan-only 文件，不代表 W030 完整验收、真实团队承诺或看板落卡。</p>{error?<p role="alert">{error}</p>:view?<><p data-testid="sprint-file-receipt">文件 {view.file.artifactId} · v{view.file.versionNumber} · {view.file.versionId} · SHA256 {view.file.contentHash}</p><pre className="whitespace-pre-wrap" data-testid="sprint-saved-markdown">{view.file.markdown}</pre><p>来源版本 {view.proposal.source.reference.versionId} · 批准门 {view.proposal.source.approvalGateId}</p></>:<p>正在读取已保存文件…</p>}</section>;
}
