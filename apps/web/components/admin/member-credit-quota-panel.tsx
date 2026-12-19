'use client';
import * as React from 'react';
import {MemberMonthlyCreditLimit,type MemberCreditQuotaSnapshot} from '@repo/contracts/member-credit-quota';
import {useI18n} from '@/lib/i18n/provider';
import {getMemberCreditQuotas,setMemberCreditQuota,setMemberCreditQuotas} from '@/lib/live-member-credit-quota';
import {ApiError} from '@/lib/api-client';
import {memberFailure} from '@/lib/admin-member-copy';
import {Card,CardContent} from '@/components/ui/card';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/ui/badge';
import {Avatar} from '@/components/ui/avatar';
import {matchesPeople, useLatestRead} from '@/components/org-admin/people-controls';
import {AdminModal,Field} from './panel';
type Member=MemberCreditQuotaSnapshot['members'][number];
const normalizeLimit=(value:string)=>value.replace(/[０-９]/g,digit=>digit.normalize('NFKC'));
export function MemberCreditQuotaPanel({orgId}:{orgId:string}){
 const {t,locale}=useI18n();
 const [query,setQuery]=React.useState('');
 const [page,setPage]=React.useState(1);
 const [status,setStatus]=React.useState('all');
 const [order,setOrder]=React.useState('original');
 const searchRef=React.useRef<HTMLInputElement>(null);
 React.useEffect(()=>setPage(1),[query,status,order]);
 const [data,setData]=React.useState<MemberCreditQuotaSnapshot|null>(null);
 const [loadError,setLoadError]=React.useState<unknown>(null);
 const [editing,setEditing]=React.useState<Member|null>(null);
 const [batchOpen,setBatchOpen]=React.useState(false);
 const [previewLimit,setPreviewLimit]=React.useState<number|null>(null);
 const [exceptions,setExceptions]=React.useState<Record<string,string>>({});
 const [draft,setDraft]=React.useState('');
 const [error,setError]=React.useState<unknown>(null);
 const [invalid,setInvalid]=React.useState(false);
 const [saving,setSaving]=React.useState(false);
 const [savedCount,setSavedCount]=React.useState<number|null>(null);
 const [missingMember,setMissingMember]=React.useState(false);
 const beginRead=useLatestRead();
 function updateDraft(e:React.ChangeEvent<HTMLInputElement>){
  setDraft(normalizeLimit(e.target.value));
  setError(null);setInvalid(false);
 }
 function submitLimit(e:React.KeyboardEvent<HTMLInputElement>){
  if(e.key!=='Enter'||e.repeat||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
  e.preventDefault();
  if(batchOpen&&previewLimit===null)void saveBatch();
  else if(editing)void save();
 }
 function rejectLimit(id:string){
  setInvalid(true);
  document.getElementById(id)?.focus();
 }
 const load=React.useCallback(async()=>{
  const isLatest=beginRead();
  setLoadError(null);setData(null);
  try{const fresh=await getMemberCreditQuotas(orgId);if(isLatest())setData(fresh);}
  catch(e){if(isLatest())setLoadError(e);}
 },[orgId,beginRead]);
 const targetChecked=React.useRef(false);
 React.useEffect(()=>{setEditing(null);setBatchOpen(false);void load();},[load]);
 React.useEffect(()=>{
  if(!data?.enterprise || targetChecked.current)return;
  targetChecked.current=true;
  const params=new URLSearchParams(window.location.search);
  // Only resolve a deep link against the current organization's authenticated snapshot.
  if(params.get('org')!==orgId)return;
  const member=data.members.find(m=>m.userId===params.get('member'));
  if(member){setEditing(member);setDraft(String(member.monthlyLimit));}
  else if(params.get('member'))setMissingMember(true);
 },[data,orgId]);
 const fmt=(n:number)=>n.toLocaleString(locale,{maximumFractionDigits:2});
 const rangeMessage=t('adminMemberQuotas.creditRange',{max:fmt(MemberMonthlyCreditLimit.maxValue!)});
 const parseLimit=(value:string)=>MemberMonthlyCreditLimit.safeParse(/^\d+$/.test(value.trim())?Number(value):NaN);
 const committed=(member:Member)=>(Math.round(member.usedCredits*100)+Math.round(member.heldCredits*100))/100;
 const minimum=(member:Member)=>Math.ceil(committed(member));
 const conflicts=previewLimit===null?[]:(data?.members??[]).filter(member=>minimum(member)>previewLimit);
 const updates=previewLimit===null?[]:(data?.members??[]).flatMap(member=>{
  if(minimum(member)<=previewLimit)return [{userId:member.userId,monthlyLimit:previewLimit}];
  const custom=parseLimit(exceptions[member.userId]??'');
  return custom.success&&custom.data>=minimum(member)?[{userId:member.userId,monthlyLimit:custom.data}]:[];
 });
 const invalidException=conflicts.some(member=>{
  const value=exceptions[member.userId]?.trim();
  if(!value)return false;
  const parsed=parseLimit(value);
  return !parsed.success||parsed.data<minimum(member);
 });
 const quotaError=(failure:unknown)=>failure instanceof ApiError&&failure.reasonCode==='MEMBER_CREDIT_LIMIT_BELOW_USAGE'
  ?t('adminMemberQuotas.usageChanged'):memberFailure(failure,locale);
 async function saveBatch(){
  if(saving)return;
  if(previewLimit===null){
   const parsed=parseLimit(draft);
   if(!parsed.success){rejectLimit('batch-credit-limit');return;}
   setInvalid(false);setError(null);setExceptions({});setPreviewLimit(parsed.data);
   return;
  }
  if(!updates.length||invalidException)return;
  setSaving(true);setError(null);
  try{const {updated}=await setMemberCreditQuotas(orgId,updates);setSavedCount(updated);setBatchOpen(false);await load();}
  catch(e){
   setError(e);
   if(e instanceof ApiError&&(e.status===409||e.status===404)){
    try{setData(await getMemberCreditQuotas(orgId));}catch{/* Keep the error and let the administrator retry. */}
    setPreviewLimit(null);
   }
  }finally{setSaving(false);}
 }
 async function save(){
  if(!editing||saving)return;
  const parsed=parseLimit(draft);
  if(!parsed.success){rejectLimit('member-credit-limit');return;}
  setSaving(true);setInvalid(false);setError(null);
  try{await setMemberCreditQuota(orgId,editing.userId,parsed.data);setSavedCount(1);setEditing(null);await load();}
  catch(e){setError(e);}finally{setSaving(false);}
 }
 if(loadError)return <Card><CardContent className="flex items-center gap-2 p-3 text-12"><span>{t('adminMemberQuotas.creditLoadError')}: {memberFailure(loadError,locale)}</span><Button size="xs" variant="outline" onClick={()=>void load()}>{t('adminCommon.retry')}</Button></CardContent></Card>;
 if(!data)return <p className="text-12 text-muted-foreground">{t('adminMemberQuotas.loadingQuota')}</p>;
 if(!data.enterprise)return <Card>
  <CardContent className="space-y-2 p-4" data-testid="admin-member-credit-unavailable">
   <h2 className="text-14 font-semibold">{t('adminMemberQuotas.creditTitle')}</h2>
   <p className="text-12 text-muted-foreground">{t('adminMemberQuotas.creditUnavailable')}</p>
  </CardContent>
 </Card>;
 const matches=matchesPeople(query);
 const filteredMembers=data.members.filter(m=>{
  if(!matches(m.displayName,m.email,m.userId))return false;
  if(status==='override')return m.overridden;
  if(status==='held')return m.heldCredits>0;
  if(status==='exhausted')return committed(m)>=m.monthlyLimit;
  if(status==='available')return committed(m)<m.monthlyLimit;
  return true;
 });
 const available=(m:Member)=>Math.max(0,Math.round(m.monthlyLimit*100)-Math.round(committed(m)*100))/100;
 if(order!=='original')filteredMembers.sort((a,b)=>(available(a)-available(b))*(order==='asc'?1:-1));
 const pages=Math.max(1,Math.ceil(filteredMembers.length/10));
 const currentPage=Math.min(page,pages);
 const visibleMembers=filteredMembers.slice((currentPage-1)*10,currentPage*10);
 return <section className="flex flex-col gap-3" data-testid="admin-member-credit-quotas">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h2 className="text-14 font-semibold">{t('adminMemberQuotas.creditTitle')}</h2>
   <Button size="sm" variant="primary" disabled={!data.members.length} onClick={()=>{setSavedCount(null);setDraft(String(data.defaultMonthlyLimit));setPreviewLimit(null);setError(null);setInvalid(false);setBatchOpen(true);}}>{t('adminMemberQuotas.batchTitle')}</Button>
  </div>
  {missingMember&&<p role="alert" className="text-13 text-destructive">{t('orgPeople.missingMember')}</p>}
  {savedCount!==null&&<p role="status" className="text-13">{t('orgPeople.quotaComplete',{count:savedCount})}</p>}
  <p className="text-12 text-muted-foreground">{t('adminMemberQuotas.creditDefault',{amount:fmt(data.defaultMonthlyLimit)})}</p>
  <p className="text-11 text-muted-foreground">{t('adminMemberQuotas.creditMonth',{month:data.month})}</p>
  <dl className="flex flex-wrap gap-x-6 gap-y-1 text-12 text-muted-foreground">
   <div className="flex gap-2"><dt>{t('orgControlsRedesign.enterpriseBudget')}</dt><dd>{t('orgControlsRedesign.unlimited')}</dd></div>
   <div className="flex gap-2"><dt>{t('orgControlsRedesign.members')}</dt><dd>{data.members.length}</dd></div>
   <div className="flex gap-2"><dt>{t('orgControlsRedesign.used')}</dt><dd>{fmt(data.members.reduce((n,m)=>n+m.usedCredits,0))}</dd></div>
  </dl>
  <div className="flex flex-wrap items-center gap-3">
   <input ref={searchRef} type="search" className="min-w-0 flex-1 basis-52 rounded-md border border-input bg-background px-3 py-2 text-14" aria-label={t('orgControlsRedesign.searchMembers')} placeholder={t('orgControlsRedesign.searchMembers')} value={query} onChange={e=>setQuery(e.target.value)} /><select className="rounded-md border border-input bg-background px-3 py-2 text-14" aria-label={t('orgControlsRedesign.status')} value={status} onChange={e=>setStatus(e.target.value)}><option value="all">{t('orgControlsRedesign.all')}</option><option value="available">{t('orgControlsRedesign.available')}</option><option value="exhausted">{t('orgControlsRedesign.exhausted')}</option><option value="override">{t('orgPeople.hasOverride')}</option><option value="held">{t('orgPeople.onlyReserved')}</option></select>
   <select className="rounded-md border border-input bg-background px-3 py-2 text-14"
     aria-label={t('orgPeople.sortMembers')} value={order} onChange={e=>setOrder(e.target.value)}>
    <option value="original">{t('orgPeople.original')}</option>
    <option value="asc">{t('adminMemberQuotas.leastRemaining')}</option>
    <option value="desc">{t('adminMemberQuotas.mostRemaining')}</option>
   </select>
   <span role="status" className="text-12 tabular-nums text-muted-foreground">
    {t('orgPeople.moreResults',{count:filteredMembers.length,total:data.members.length})}
   </span>
   {(status!=='all'||query)&&<Button size="sm" variant="ghost"
     onClick={()=>{setStatus('all');setQuery('');searchRef.current?.focus();}}>{t('orgPeople.reset')}</Button>}
  </div>
  <div className="overflow-x-auto rounded-lg border border-border"><table className="w-full min-w-[42rem] text-left text-13 tabular-nums"><thead className="bg-muted/40 text-muted-foreground"><tr>{(['members','used','remaining','status','actions'] as const).map(k=><th key={k} className="px-4 py-3 font-medium">{t(`orgControlsRedesign.${k}`)}</th>)}</tr></thead><tbody>{visibleMembers.map(m=>{
   const remaining=available(m);
   return <tr key={m.userId} className="border-t border-border transition-colors hover:bg-muted/20">
    <td className="max-w-xs px-4 py-3">
     <div className="flex items-center gap-3"><Avatar initials={m.displayName.slice(0,1)} size="sm"/>
      <div className="min-w-0 break-all"><p className="font-medium">{m.displayName}</p><p className="text-12 text-muted-foreground">{m.email}</p></div>
     </div>
    </td>
    <td className="px-4 py-3">
     <span data-testid={`member-credit-usage-${m.userId}`}>{t('adminMemberQuotas.creditUsage',{used:fmt(m.usedCredits),limit:fmt(m.monthlyLimit)})}</span>
     {m.heldCredits>0&&<p className="text-12 text-muted-foreground">{t('orgPeople.held',{count:fmt(m.heldCredits)})}</p>}
     <progress className={`mt-2 block h-1.5 w-full ${remaining === 0 ? 'accent-destructive' : 'accent-accent-foreground'}`}
       max={Math.max(1,m.monthlyLimit)} value={Math.min(m.monthlyLimit,m.usedCredits)} aria-label={t('orgPeople.memberUsage',{name:m.displayName})} />
    </td>
    <td className="px-4 py-3">{fmt(remaining)}</td>
    <td className="px-4 py-3"><Badge tone={remaining>0?'success':'danger'}>{t(remaining>0?'orgControlsRedesign.available':'orgControlsRedesign.exhausted')}</Badge>{m.overridden&&<p className="mt-1 text-12 text-muted-foreground">{t('orgPeople.hasOverride')}</p>}</td>
    <td className="px-4 py-3"><Button size="sm" variant="outline" onClick={()=>{setSavedCount(null);setEditing(m);setDraft(String(m.monthlyLimit));setError(null);setInvalid(false);}} aria-label={t('adminMemberQuotas.adjustTitle',{name:m.displayName.trim()||m.email})} data-testid={`member-credit-adjust-${m.userId}`}>{t('adminMemberQuotas.adjust')}</Button></td>
   </tr>;
  })}{filteredMembers.length===0&&<tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">{t('orgControlsRedesign.noMatches')}</td></tr>}</tbody></table></div>
  {pages>1&&<div className="flex flex-wrap items-center justify-end gap-3 text-13"><span>{t('orgControlsRedesign.page',{page:currentPage,total:pages})}</span><Button size="sm" variant="outline" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>{t('orgControlsRedesign.previous')}</Button><Button size="sm" variant="outline" disabled={currentPage===pages} onClick={()=>setPage(currentPage+1)}>{t('orgControlsRedesign.next')}</Button></div>}
  {batchOpen&&<AdminModal title={t('adminMemberQuotas.batchTitle')} testid="member-credit-batch-modal" onClose={()=>{if(!saving)setBatchOpen(false);}} footer={<>
   <Button size="sm" variant="ghost" disabled={saving} onClick={()=>setBatchOpen(false)}>{t('adminCommon.cancel')}</Button>
   {previewLimit!==null&&<Button size="sm" variant="outline" disabled={saving} onClick={()=>setPreviewLimit(null)}>{t('adminMemberQuotas.batchBack')}</Button>}
   <Button variant="primary" size="sm" disabled={saving||(previewLimit!==null&&(!updates.length||invalidException))} onClick={()=>void saveBatch()}>{t(previewLimit===null?'adminMemberQuotas.batchPreview':'adminCommon.save')}</Button>
  </>}>
   {filteredMembers.length<data.members.length&&<p className="text-13 font-medium">{t('orgPeople.scopeWarning',{count:data.members.length})}</p>}
   {previewLimit===null?<Field id="batch-credit-limit" label={t('adminMemberQuotas.creditLabel')} value={draft} inputMode="numeric" disabled={saving}
    aria-invalid={invalid} aria-describedby={invalid?'batch-credit-error':undefined} onChange={updateDraft} onKeyDown={submitLimit}/>:<>
    <p>{t('adminMemberQuotas.batchSummary',{total:data.members.length,updated:updates.length,amount:fmt(previewLimit)})}</p>
    {updates.length<data.members.length&&<p role="status">{t('orgPeople.skipped',{count:data.members.length-updates.length})}</p>}
    {conflicts.length>0&&<p>{t('adminMemberQuotas.batchConflict')}</p>}
    <ul className="max-h-64 space-y-3 overflow-y-auto">
     {conflicts.map((member,index)=>{
      const value=exceptions[member.userId]??'';
      const invalidValue=!!value.trim()&&!updates.some(m=>m.userId===member.userId);
      const hint=`batch-credit-hint-${index}`;
      return <li key={member.userId}>
      <p>{member.displayName} · {member.email}</p>
      <p id={hint} role={invalidValue?'alert':undefined} className={invalidValue?'text-12 text-destructive':'text-12 text-muted-foreground'}>
       {invalidValue&&!parseLimit(value).success?rangeMessage:t('adminMemberQuotas.minimum',{amount:fmt(minimum(member))})}
      </p>
      <Field id={`batch-credit-exception-${index}`} label={t('adminMemberQuotas.batchException',{name:member.displayName})} value={value} inputMode="numeric" disabled={saving}
       aria-invalid={invalidValue} aria-describedby={hint}
       onChange={e=>{const next=normalizeLimit(e.currentTarget.value);setError(null);setExceptions(values=>({...values,[member.userId]:next}));}}/>
     </li>;})}
    </ul>
   </>}
   {invalid&&<p id="batch-credit-error" role="alert" className="text-destructive">{rangeMessage}</p>}
   {error!=null&&<p role="alert" className="text-destructive">{quotaError(error)}</p>}
  </AdminModal>}
  {editing&&<AdminModal title={t('adminMemberQuotas.adjustTitle',{name:editing.displayName})} testid="member-credit-quota-modal" onClose={()=>{if(!saving)setEditing(null);}} footer={<><Button size="sm" variant="ghost" disabled={saving} onClick={()=>setEditing(null)}>{t('adminCommon.cancel')}</Button><Button variant="primary" size="sm" disabled={saving} onClick={()=>void save()} data-testid="member-credit-save">{t('adminCommon.save')}</Button></>}>
   <p className="break-all text-13">{editing.email}</p>
   <p id="member-credit-note" className="text-12 text-muted-foreground">{t('adminMemberQuotas.singleUsage',{amount:fmt(committed(editing))})}</p>
   <Field id="member-credit-limit" label={t('adminMemberQuotas.creditLabel')} value={draft} inputMode="numeric" disabled={saving} aria-invalid={invalid}
    aria-describedby={invalid?'member-credit-error':'member-credit-note'} onChange={updateDraft} onKeyDown={submitLimit} data-testid="member-credit-limit"/>
   {invalid&&<p id="member-credit-error" role="alert" className="text-12 text-destructive">{rangeMessage}</p>}
   {error!=null&&<p role="alert" className="text-12 text-destructive">{quotaError(error)}</p>}
  </AdminModal>}
 </section>;
}
