'use client';
import * as React from 'react';
import Link from 'next/link';
import {useRouter,useSearchParams} from 'next/navigation';
import {AppShell} from '@/components/shell/app-shell';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Select} from '@/components/ui/select';
import {useSession} from '@/components/session/session-provider';
import {useAuthenticatedSessionScope} from '@/lib/authenticated-session-scope';
import {listProjects,type ProjectListItem} from '@/lib/live-projects';
import {apiRequest,ApiError} from '@/lib/api-client';
import * as C from '@repo/contracts/assessment-candidates';
import type {z} from 'zod';
export default function CandidatePage(){const scope=useAuthenticatedSessionScope();return <AppShell previewRole={null}>{scope===null?null:<Workbench key={scope}/>}</AppShell>;}
function Workbench(){
 const {session}=useSession(),router=useRouter(),search=useSearchParams(),version=search.get('versionId');
 const [projects,setProjects]=React.useState<ProjectListItem[]>([]),[projectId,setProject]=React.useState(search.get('projectId')??''),[receipt,setReceipt]=React.useState<z.infer<typeof C.Receipt>|null>(null),[error,setError]=React.useState<string|null>(null),[busy,setBusy]=React.useState(false);
 const [value,setValue]=React.useState('0'),[unknown,setUnknown]=React.useState('known');
 React.useEffect(()=>{let cancelled=false;if(session?.currentOrgId)void listProjects(session.currentOrgId).then(r=>{if(!cancelled){setProjects([...r]);if(!projectId&&!version)setProject(r[0]?.id??'');}}).catch(()=>{if(!cancelled)setError('无法读取项目');});return()=>{cancelled=true;};},[session?.currentOrgId,projectId,version]);
 React.useEffect(()=>{let cancelled=false;setReceipt(null);if(version&&projectId){setBusy(true);void apiRequest(C.operations.read.path.replace(':projectId',encodeURIComponent(projectId)).replace(':versionId',encodeURIComponent(version))).then(r=>{const saved=C.Receipt.parse(r);if(saved.run.roleRef!=='D026')throw Error('ROLE_MISMATCH');if(!cancelled){setReceipt(saved);setError(null);}}).catch(e=>{if(!cancelled)setError(e instanceof ApiError?(e.reasonCode??e.message):'产物不属于此候选角色或无法读取');}).finally(()=>{if(!cancelled)setBusy(false);});}return()=>{cancelled=true;};},[version,projectId]);
 async function create(){if(!projectId||busy)return;setBusy(true);setError(null);try{const ex=C.executor;const body=C.Input.parse({roleRef:'D026',projectId,sourceProjectId:projectId,executorVersion:ex.version,executorDigest:ex.sourceDigest,syntheticOnly:true,label:'synthetic-assessment',sources:[{id:'source-1',sourceProjectId:projectId,sourceRef:'synthetic:source-1'}],items:[{id:'i1',sourceId:'source-1'},{id:'i2',sourceId:'source-1'}],learners:[{id:'L1',responses:[{itemId:'i1',value:1},{itemId:'i2',value:1}]},{id:'L2',responses:[{itemId:'i1',value:1},{itemId:'i2',value:unknown==='unknown'||value.trim()===''?null:Number(value)}]},{id:'L3',responses:[{itemId:'i1',value:0},{itemId:'i2',value:1}]},{id:'L4',responses:[{itemId:'i1',value:0},{itemId:'i2',value:0}]}]});const saved=C.Receipt.parse(await apiRequest(C.operations.create.path.replace(':projectId',encodeURIComponent(projectId)),{method:'POST',body}));setReceipt(saved);router.replace(`/work-stack/assessment?projectId=${encodeURIComponent(projectId)}&versionId=${encodeURIComponent(saved.versionId)}`);}catch(e){setError(e instanceof ApiError?(e.reasonCode??e.message):'输入无效或无法保存');}finally{setBusy(false);}}
 const field=(label:string,testid:string,value:string,set:(v:string)=>void,type='text')=><label className="block space-y-1">{label}<Input data-testid={testid} type={type} value={value} onChange={e=>set(e.target.value)}/></label>;
 return <main className="mx-auto max-w-4xl space-y-5 p-6" data-testid="governance-candidate"><Link href="/agent" className="text-12 underline">返回数字人目录</Link><h1 className="text-xl font-semibold">题目作答覆盖与题余相关 · D026 候选试运行</h1><p className="text-13 text-muted-foreground">仅处理声明的合成数据，尚未安装官方角色或通过 Skill 资格。不连接外部服务、不联系参与者、发布或外发。</p>
 <section className="space-y-3 rounded border border-border p-4"><label className="block">保存到项目<Select data-testid="candidate-project" aria-label="保存到项目" value={projectId} disabled={busy||!!version} onValueChange={setProject} options={projects.map(p=>({value:p.id,label:p.name}))}/></label>
 {!version?<><p>4个匿名合成作答者、2题。只比较题目级已答比例与完整样本题余相关，不输出个人成绩或分流判定。</p>{field('L2对i2的合成二分作答（0/1，留空缺答）','assessment-value',value,setValue,'number')}<label>输入依据<Select data-testid="assessment-unknown" value={unknown} onValueChange={setUnknown} options={[{value:'known',label:'明确声明'},{value:'unknown',label:'未知'}]}/></label>
 <Button data-testid="candidate-run" disabled={busy||!projectId} onClick={()=>void create()}>{busy?'保存中…':'运行并保存'}</Button></>:<Link href={'/work-stack/assessment'} className="underline">新建另一次试运行</Link>}
 </section>{error?<p role="alert" data-testid="candidate-error">{error}</p>:null}{busy?<p role="status">正在处理…</p>:null}{receipt?<section data-testid="candidate-saved" className="space-y-3 rounded border border-border p-4"><h2 className="font-medium">已保存 · 待人工复核</h2><p className="text-12">产物 {receipt.artifactId} · 版本 {receipt.versionNumber} · 执行器 {receipt.run.executor.version}</p><pre data-testid="candidate-markdown" className="overflow-x-auto whitespace-pre-wrap text-13">{receipt.run.markdown}</pre><p className="text-12">来源为声明的合成数据，仅核对声明的合成输入，未核验实际业务来源。刷新读取同一不可变产物。</p></section>:null}
 </main>;
}
