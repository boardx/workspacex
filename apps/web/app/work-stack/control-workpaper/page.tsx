'use client';
import * as React from 'react';
import Link from 'next/link';
import {useRouter,useSearchParams} from 'next/navigation';
import {AppShell} from '@/components/shell/app-shell';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Select} from '@/components/ui/select';
import {Checkbox} from '@/components/ui/checkbox';
import {useSession} from '@/components/session/session-provider';
import {useAuthenticatedSessionScope} from '@/lib/authenticated-session-scope';
import {listProjects,type ProjectListItem} from '@/lib/live-projects';
import {apiRequest,ApiError} from '@/lib/api-client';
import * as C from '@repo/contracts/control-drafts';
import type {z} from 'zod';
export default function ControlWorkpaperPage(){const scope=useAuthenticatedSessionScope();return <AppShell previewRole={null}>{scope===null?null:<Workbench key={scope}/>}</AppShell>;}
function Workbench(){
 const {session}=useSession(),router=useRouter(),search=useSearchParams();
 const [projects,setProjects]=React.useState<ProjectListItem[]>([]),[projectId,setProject]=React.useState(search.get('projectId')??''),[engagement,setEngagement]=React.useState('synthetic-audit-01'),[sample,setSample]=React.useState('sample-01'),[approver,setApprover]=React.useState(''),[reviewDate,setReviewDate]=React.useState(''),[present,setPresent]=React.useState(true),[receipt,setReceipt]=React.useState<z.infer<typeof C.Receipt>|null>(null),[error,setError]=React.useState<string|null>(null),[busy,setBusy]=React.useState(false);
 const version=search.get('versionId');
 React.useEffect(()=>{let cancelled=false;if(session?.currentOrgId)void listProjects(session.currentOrgId).then(r=>{if(!cancelled){setProjects([...r]);if(!projectId&&!version)setProject(r[0]?.id??'');}}).catch(()=>{if(!cancelled)setError('无法读取项目');});return()=>{cancelled=true;};},[session?.currentOrgId,projectId,version]);
 React.useEffect(()=>{let cancelled=false;setReceipt(null);if(version&&projectId){setBusy(true);void apiRequest(C.operations.read.path.replace(':projectId',encodeURIComponent(projectId)).replace(':versionId',encodeURIComponent(version))).then(r=>{if(!cancelled){setReceipt(C.Receipt.parse(r));setError(null);}}).catch(e=>{if(!cancelled)setError(e instanceof ApiError?(e.reasonCode??e.message):'读取失败');}).finally(()=>{if(!cancelled)setBusy(false);});}return()=>{cancelled=true;};},[version,projectId]);
 async function create(){if(!projectId||busy)return;setBusy(true);setError(null);try{const body=C.Input.parse({projectId,executorDigest:C.executor.sourceDigest,executorVersion:C.executor.version,syntheticOnly:true,engagementRef:engagement,controlId:'access-review',samples:[{sampleId:sample,sourceProjectId:projectId,sourceRef:`synthetic:${sample}`,approver,reviewDate,evidencePresent:present}]});const r=C.Receipt.parse(await apiRequest(C.operations.create.path.replace(':projectId',encodeURIComponent(projectId)),{method:'POST',body}));setReceipt(r);router.replace(`/work-stack/control-workpaper?projectId=${encodeURIComponent(projectId)}&versionId=${encodeURIComponent(r.versionId)}`);}catch(e){setError(e instanceof ApiError?(e.reasonCode??e.message):'输入无效或无法保存');}finally{setBusy(false);}}
 return <main className="mx-auto max-w-4xl space-y-5 p-6" data-testid="control-workpaper">
  <Link href="/agent" className="text-12 underline">返回数字人目录</Link>
  <h1 className="text-xl font-semibold">控制测试底稿 · D063 候选试运行</h1>
  <p className="text-13 text-muted-foreground">使用声明的合成样本检查审批人和复核日期是否填写，结果需人工复核，不构成控制有效性或审计意见。此入口未启用官方数字人或 S086，不读取外部证据。</p>
  <section className="space-y-3 rounded border border-border p-4">
   <label className="block">保存到项目<Select data-testid="control-project" aria-label="保存到项目" className="ml-3" value={projectId} disabled={busy||!!version} onValueChange={setProject} options={projects.map(p=>({value:p.id,label:p.name}))} placeholder="选择项目"/></label>
   {!version?<><label className="block">委托编号<Input data-testid="control-engagement" className="ml-3 rounded border p-2" value={engagement} onChange={e=>setEngagement(e.target.value)}/></label><label className="block">样本编号<Input data-testid="control-sample" className="ml-3 rounded border p-2" value={sample} onChange={e=>setSample(e.target.value)}/></label><Checkbox checked={present} onChange={e=>setPresent(e.target.checked)} label="已提供合成样本字段"/><label className="block">审批人（可留空以检查缺口）<Input data-testid="control-approver" className="ml-3 rounded border p-2" value={approver} onChange={e=>setApprover(e.target.value)}/></label><label className="block">复核日期<Input data-testid="control-review-date" className="ml-3 rounded border p-2" value={reviewDate} onChange={e=>setReviewDate(e.target.value)} placeholder="2026-11-01"/></label><Button data-testid="control-run" disabled={busy||!projectId} onClick={()=>void create()}>{busy?'保存中…':'运行并保存底稿'}</Button></>:<Link href="/work-stack/control-workpaper" className="underline">新建另一次试运行</Link>}
  </section>
  {error?<p role="alert" data-testid="control-error">{error}</p>:null}
  {busy?<p role="status">正在处理…</p>:null}
  {receipt?<section className="space-y-3 rounded border border-border p-4" data-testid="control-saved"><h2 className="font-medium">已保存 · 待人工复核</h2><p className="text-12">产物 {receipt.artifactId} · 版本 {receipt.versionNumber}</p><p className="text-12">执行版本 {receipt.run.executor.version} · {receipt.run.executor.sourceDigest}</p><pre data-testid="control-markdown" className="overflow-x-auto whitespace-pre-wrap text-13">{receipt.run.markdown}</pre><p className="text-12">来源仅为声明的合成字段，未验证外部证据字节。存储内容已校验，刷新读取同一版本。</p></section>:null}
 </main>;
}
