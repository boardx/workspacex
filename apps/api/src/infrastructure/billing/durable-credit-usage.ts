import {createHash,randomUUID} from "node:crypto";
import {mkdir,open,readdir,readFile,unlink,lstat,link,rmdir} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
import {resolve,join} from "node:path";
import type {TokenUsageMeterPort,TokenUsageRecord} from "../../application/agent-run/ports";
import type {OrgId} from "../../domain/org-id";
import {toOrgId} from "../../domain/org-id";
import {CreditConsumptionError} from "../../application/billing/credit-consumption";
import {SqliteCreditReceipts} from "./sqlite-credit-receipts";
import {ensureWindowsCreditDirectory} from "./windows-credit-directory";
type Start=Parameters<NonNullable<TokenUsageMeterPort["startRequest"]>>[1];
type Receipt={version:1;orgId:OrgId;usage:TokenUsageRecord};
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,v)=>typeof v==="bigint"?{$creditBigint:v.toString()}:v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
function parse(value:string):Receipt {
 const obj:unknown=JSON.parse(value,(_key,v)=>v&&typeof v==="object"&&Object.keys(v).length===1&&typeof v.$creditBigint==="string"&&/^\d{1,19}$/.test(v.$creditBigint)?BigInt(v.$creditBigint):v);
 if(!obj||typeof obj!=="object")throw new Error("invalid_credit_spool_receipt");
 const r=obj as Receipt,u=r.usage;
 if(r.version!==1||!u||typeof u.eventId!=="string"||!u.eventId||typeof u.userId!=="string"||!u.userId||typeof u.modelProvider!=="string"||typeof u.modelId!=="string"||!Number.isSafeInteger(u.tokensTotal)||u.tokensTotal<0||!["succeeded","failed"].includes(u.outcome)||!(u.runId===null||typeof u.runId==="string"))throw new Error("invalid_credit_spool_receipt");
 toOrgId(r.orgId);
 if(u.costMicros!==undefined&&(typeof u.costMicros!=="bigint"||u.costMicros<0n))throw new Error("invalid_credit_spool_cost");
 if(u.nativeUsage&&u.nativeUsage.quantity!==null&&(typeof u.nativeUsage.quantity!=="bigint"||u.nativeUsage.quantity<0n))throw new Error("invalid_credit_spool_native");
 if(u.billingReceipt&&(typeof u.billingReceipt.id!=="string"||u.billingReceipt.id.length<1||u.billingReceipt.id.length>200||typeof u.billingReceipt.final!=="boolean"))throw new Error("invalid_credit_spool_receipt_identity");
 return r;
}
const receiptMeasure=(u:TokenUsageRecord):bigint|null=>u.totalSource==="reported"?BigInt(u.tokensTotal):u.nativeUsage?.source==="reported"&&u.nativeUsage.quantity!==null?u.nativeUsage.quantity:null;
/** Diagnostics may fill unknown fields; known quantities and pricing never change. */
function enrichDiagnostics(prior:Receipt,incoming:Receipt):Receipt{
 const merged={...prior.usage} as Record<string,unknown>;
 for(const key of ["promptTokens","completionTokens","cacheInputTokens","reasoningOutputTokens","costMicros","currency","priceVersion"] as const){
  const old=prior.usage[key],next=incoming.usage[key];if(next===undefined||next===null)continue;
  if(old!==undefined&&old!==null&&old!==next)throw new Error("credit_spool_replay_mismatch");merged[key]=next;
 }
 return {...prior,usage:merged as unknown as TokenUsageRecord};
}
/** Immutable versions avoid an ACK deleting facts enriched during a concurrent replay. */
const receiptIdentity = ["eventId","userId","runId","modelProvider","modelId","projectId","threadId","agentId","callPurpose","executionAttemptId","subtaskId","requestStartedAt"] as const;
function sameReceiptIdentity(a:Receipt,b:Receipt):boolean {
 return a.orgId===b.orgId&&receiptIdentity.every(key=>canonical(a.usage[key]??null)===canonical(b.usage[key]??null));
}
function mergeReceipt(prior:Receipt,incoming:Receipt):Receipt {
 const a=prior.usage,b=incoming.usage;
 if(a.billingReceipt||b.billingReceipt){
  if(!sameReceiptIdentity(prior,incoming))throw new Error("credit_spool_replay_mismatch");
  const old=receiptMeasure(a),next=receiptMeasure(b),oldFinal=a.billingReceipt?.final??true,nextFinal=b.billingReceipt?.final??true;
  if(a.billingReceipt?.id===b.billingReceipt?.id&&(a.totalSource!==b.totalSource||old!==next||oldFinal!==nextFinal||a.outcome!==b.outcome))throw new Error("credit_spool_replay_mismatch");
  if(old!==null&&next!==null&&(a.totalSource!==b.totalSource||a.nativeUsage?.unit!==b.nativeUsage?.unit))throw new Error("credit_spool_replay_mismatch");
  if(oldFinal&&old!==null){if(next!==null&&(next>old||nextFinal&&(next!==old||a.outcome!==b.outcome)))throw new Error("credit_spool_replay_mismatch");return nextFinal&&next!==null?enrichDiagnostics(prior,incoming):prior;}
  if(next===null&&old!==null)return prior;
  if(nextFinal&&old!==null&&next!==null&&next<old)throw new Error("credit_spool_replay_mismatch");
  return old!==null&&next!==null&&old>next?prior:incoming;
 }
 if(!sameReceiptIdentity(prior,incoming)||a.outcome!==b.outcome)throw new Error("credit_spool_replay_mismatch");
 const merged={...enrichDiagnostics(prior,incoming).usage} as Record<string,unknown>;
 if(b.totalSource!=="unknown"){
  if(a.totalSource!=="unknown"&&(a.totalSource!==b.totalSource||a.tokensTotal!==b.tokensTotal))throw new Error("credit_spool_replay_mismatch");
  merged.totalSource=b.totalSource;merged.tokensTotal=b.tokensTotal;
 }
 if(b.nativeUsage){
  if(a.nativeUsage&&a.nativeUsage.unit!==b.nativeUsage.unit)throw new Error("credit_spool_replay_mismatch");
  if(a.nativeUsage?.source==="reported"&&b.nativeUsage.source==="reported"&&a.nativeUsage.quantity!==b.nativeUsage.quantity)throw new Error("credit_spool_replay_mismatch");
  if(!a.nativeUsage||a.nativeUsage.source!=="reported"&&b.nativeUsage.source!=="unknown")merged.nativeUsage=b.nativeUsage;
 }
 return {...prior,usage:merged as unknown as TokenUsageRecord};
}
/** An unknown terminal cannot replace confirmed interim debit, nor disappear
 * behind it. Commit the latest confirmed snapshot first, then the unknown terminal;
 * immutable versions survive until both steps have independently committed.
 */
function settlementBatch(versions:Receipt[]):Receipt[]{
 const terminals=versions.filter(r=>r.usage.billingReceipt?.final===true);
 if(terminals.length&&terminals.every(r=>r.usage.outcome==="failed")&&versions.every(r=>r.usage.billingReceipt)){
  const terminal=terminals.reduce(mergeReceipt);
  const interim=versions.filter(r=>r.usage.billingReceipt?.final===false);
  for(const version of interim){
   if(!sameReceiptIdentity(terminal,version)||terminals.some(r=>r.usage.billingReceipt?.id===version.usage.billingReceipt?.id))throw new Error("credit_spool_replay_mismatch");
  }
  return interim.length?[interim.reduce(mergeReceipt),terminal]:[terminal];
 }
 const known=versions.filter(r=>receiptMeasure(r.usage)!==null);
 const unknownFinal=versions.filter(r=>r.usage.billingReceipt?.final===true&&receiptMeasure(r.usage)===null);
 if(!known.length||!unknownFinal.length||known.some(r=>r.usage.billingReceipt?.final!==false))return [versions.reduce(mergeReceipt)];
 const progress=known.reduce(mergeReceipt),terminal=unknownFinal.reduce(mergeReceipt);
 for(const version of versions)mergeReceipt(progress,version); // keep identity/replay validation for every durable version
 return [progress,terminal];
}
const receiptName=/^[a-f0-9]{64}(?:\.[a-f0-9]{64})?\.json$/;
/**
 * Private fsync-backed outbox. Stores usage metadata only, never provider bodies,
 * prompts or credentials. A deploy MUST mount directory on persistent local storage.
 * Uncertain start slots never expire: operators reconcile them rather than erase holds.
 */
export class DurableCreditUsageMeter implements TokenUsageMeterPort {
 readonly directory:string;
 private readonly maximum:number;
 private replaying=false;
 private readonly retainUntilReplay:boolean;
 private readonly requireExplicitDirectory:boolean;
 private readonly explicitlyConfigured:boolean;
 private readonly sqlite?:SqliteCreditReceipts;
 constructor(private readonly delegate:TokenUsageMeterPort,options:{directory?:string;maxPending?:number;retainUntilReplay?:boolean;requireExplicitDirectory?:boolean;storage?:"sqlite"}={}){
  const rawConfigured=options.directory??process.env.WORKSPACEX_CREDIT_RECEIPT_DIR;
  const configured=typeof rawConfigured==="string"&&rawConfigured.trim().length>0?rawConfigured.trim():undefined;
  this.explicitlyConfigured=configured!==undefined;
  this.requireExplicitDirectory=options.requireExplicitDirectory??false;
  this.directory=resolve(configured??join(process.cwd(),".harness/state/.cache/credit-receipts"));
  if(options.storage==="sqlite")this.sqlite=new SqliteCreditReceipts(this.directory);
  this.maximum=options.maxPending??10000;
  this.retainUntilReplay=options.retainUntilReplay??true;
  if(!Number.isSafeInteger(this.maximum)||this.maximum<1)throw new Error("invalid_credit_spool_capacity");
 }
 private key(id:string){return createHash("sha256").update(id).digest("hex");}
 private unavailable(org:OrgId,message="credit_receipt_store_unavailable"){return new CreditConsumptionError("credit_accounting_unavailable","team",org,message);}
 private async directoryReady(){
  if(this.requireExplicitDirectory&&!this.explicitlyConfigured)throw new Error("credit_receipt_persistent_directory_unconfigured");
  if(this.sqlite&&process.platform==="win32")return ensureWindowsCreditDirectory(this.directory);
  await mkdir(this.directory,{recursive:true,mode:0o700});
  const stat=await lstat(this.directory);
  if(!stat.isDirectory()||stat.isSymbolicLink()||(stat.mode&0o077)!==0)throw new Error("credit_spool_directory_not_private");
 }
 private async syncDirectory(){const handle=await open(this.directory,"r");try{await handle.sync();}finally{await handle.close();}}
 private async atomicFile(path:string,contents:string){
  const temp=join(this.directory,`.${randomUUID()}.tmp`);
  const handle=await open(temp,"wx",0o600);
  try{await handle.writeFile(contents,"utf8");await handle.sync();}catch(error){await unlink(temp).catch(()=>undefined);throw error;}finally{await handle.close();}
  try{try{await link(temp,path);}catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;if(await readFile(path,"utf8")!==contents)throw new Error("credit_spool_replay_mismatch");}await this.syncDirectory();}
  finally{await unlink(temp).catch(()=>undefined);}
 }
 private startSubject(orgId:OrgId,input:Start){
  // Bounds and prices remain authoritative in PostgreSQL.
  return canonical({orgId,userId:input.userId,requestId:input.requestId,modelProvider:input.modelProvider,modelId:input.modelId});
 }
 async prepareStart(orgId:OrgId,input:Start):Promise<void>{
  const key=this.key(input.requestId),slot=join(this.directory,`${key}.reserved`),lock=join(this.directory,".admission-lock");
  let locked=false;
  try{
   await this.directoryReady();
   if(this.sqlite)return await this.sqlite.reserve(key,this.startSubject(orgId,input),this.maximum);
   const deadline=Date.now()+5000;
   while(!locked){try{await mkdir(lock,{mode:0o700});locked=true;}catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST"||Date.now()>=deadline)throw error;await delay(20);}}
   const names=await readdir(this.directory),keys=new Set(names.filter(n=>/^[a-f0-9]{64}\.reserved$/.test(n)||receiptName.test(n)).map(n=>n.slice(0,64)));
   if(!keys.has(key)&&keys.size>=this.maximum)throw new Error("credit_spool_capacity_exhausted");
   await this.atomicFile(slot,this.startSubject(orgId,input));
  }catch{throw this.unavailable(orgId);}finally{if(locked)await rmdir(lock).catch(()=>undefined);}
 }
 /** Only a confirmed nondispatch path may discard its local admission slot. */
 async discardPreparedStart(orgId:OrgId,input:Start):Promise<void>{
  const key=this.key(input.requestId),slot=join(this.directory,`${key}.reserved`);
  const expected=this.startSubject(orgId,input);
  if(this.sqlite){
   await this.directoryReady();
   if(!await this.sqlite.discard(key,expected))throw this.unavailable(orgId,"credit_spool_start_identity_mismatch");
   return;
  }
  if((await readdir(this.directory)).some(name=>name.startsWith(key)&&receiptName.test(name)))return;
  try{if(await readFile(slot,"utf8")!==expected)throw this.unavailable(orgId,"credit_spool_start_identity_mismatch");await unlink(slot);await this.syncDirectory();}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
 }
 async startRequest(orgId:OrgId,input:Start):Promise<void>{
  await this.prepareStart(orgId,input);
  if(!this.delegate.startRequest)throw this.unavailable(orgId,"credit_start_boundary_missing");
  try{await this.delegate.startRequest(orgId,input);}catch(error){await this.discardPreparedStart(orgId,input).catch(()=>undefined);throw error;}
 }
 async assertCreditContinuation(orgId:OrgId,userId:string,requestId:string):Promise<void>{
  await this.delegate.assertCreditContinuation?.(orgId,userId,requestId);
 }
 async record(orgId:OrgId,usage:TokenUsageRecord):Promise<void>{
  if(!usage.eventId)throw this.unavailable(orgId,"credit_receipt_identity_missing");
  const key=this.key(usage.eventId);
  // Whitelist fields; caller additions must never persist prompts or secrets.
  const safe:TokenUsageRecord={eventId:usage.eventId,userId:usage.userId,runId:usage.runId,modelProvider:usage.modelProvider,modelId:usage.modelId,tokensTotal:usage.tokensTotal,promptTokens:usage.promptTokens,completionTokens:usage.completionTokens,outcome:usage.outcome,
   ...(usage.billingReceipt?{billingReceipt:{id:usage.billingReceipt.id,final:usage.billingReceipt.final}}:{}),
   ...(usage.totalSource!==undefined?{totalSource:usage.totalSource}:{}),...(usage.nativeUsage?{nativeUsage:{unit:usage.nativeUsage.unit,quantity:usage.nativeUsage.quantity,source:usage.nativeUsage.source}}:{}),
   ...(usage.costMicros!==undefined?{costMicros:usage.costMicros,currency:usage.currency,priceVersion:usage.priceVersion}:{}),...(usage.projectId!==undefined?{projectId:usage.projectId}:{}),...(usage.threadId!==undefined?{threadId:usage.threadId}:{}),...(usage.agentId!==undefined?{agentId:usage.agentId}:{}),...(usage.callPurpose!==undefined?{callPurpose:usage.callPurpose}:{}),...(usage.executionAttemptId!==undefined?{executionAttemptId:usage.executionAttemptId}:{}),...(usage.subtaskId!==undefined?{subtaskId:usage.subtaskId}:{}),...(usage.requestStartedAt!==undefined?{requestStartedAt:usage.requestStartedAt}:{}),...(usage.requestEndedAt!==undefined?{requestEndedAt:usage.requestEndedAt}:{}),...(usage.cacheInputTokens!==undefined?{cacheInputTokens:usage.cacheInputTokens}:{}),...(usage.reasoningOutputTokens!==undefined?{reasoningOutputTokens:usage.reasoningOutputTokens}:{})};
  const incoming:Receipt={version:1,orgId,usage:safe};let acknowledge:string[]=[];let batch:Receipt[]=[];
  const mergeVersions=(versions:Receipt[])=>{
   batch=settlementBatch([...versions,incoming]);
   return batch.map(receipt=>{
    const contents=canonical(receipt);if(Buffer.byteLength(contents)>65536)throw new Error("credit_spool_receipt_too_large");parse(contents);
    return {name:`${key}.${createHash("sha256").update(contents).digest("hex")}.json`,contents};
   });
  };
  try{
   await this.directoryReady();
   if(this.sqlite){
    acknowledge=await this.sqlite.append(key,previous=>mergeVersions(previous.map(version=>parse(version.contents))));
   }else{
    const versions:Receipt[]=[];
    for(const name of (await readdir(this.directory)).filter(name=>name.startsWith(key)&&receiptName.test(name))){
     try{versions.push(parse(await readFile(join(this.directory,name),"utf8")));acknowledge.push(name);}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
    }
    for(const {name,contents} of mergeVersions(versions)){
     await this.atomicFile(join(this.directory,name),contents);acknowledge.push(name);
    }
   }
  }catch{throw this.unavailable(orgId);}
  // A failure leaves all fsynced versions for replay, never re-executes the model.
  for(const receipt of batch)await this.delegate.record(orgId,receipt.usage);
  // Scoped delegates may only have returned from a nested transaction; the root
  // replay worker independently commits before acknowledging these exact versions.
  if(!this.retainUntilReplay)await this.acknowledge(key,acknowledge);
 }
 private async acknowledge(key:string,files:readonly string[]){
  if(this.sqlite){
   await this.directoryReady();
   return this.sqlite.acknowledge(key,files);
  }
  for(const file of files)await unlink(join(this.directory,file)).catch(error=>{if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;});
  if(!(await readdir(this.directory)).some(name=>name.startsWith(key)&&receiptName.test(name)))await unlink(join(this.directory,`${key}.reserved`)).catch(error=>{if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;});
  await this.syncDirectory();
 }
 async replayPending():Promise<{settled:number;pending:number}>{
  if(this.replaying)return {settled:0,pending:0};this.replaying=true;
  let settled=0,pending=0;
  try{
   await this.directoryReady();
   const snapshot=this.sqlite?await this.sqlite.pending():(await readdir(this.directory)).filter(n=>receiptName.test(n)).map(name=>({name,key:name.slice(0,64),contents:undefined}));
   const groups=new Map<string,(typeof snapshot)[number][]>();
   for(const version of snapshot){
    const existing=groups.get(version.key);
    if(existing)existing.push(version);else groups.set(version.key,[version]);
   }
   for(const [key,files]of groups){
    try{
     const versions:Receipt[]=[];
     for(const file of files){try{const receipt=parse(file.contents??await readFile(join(this.directory,file.name),"utf8"));if(this.key(receipt.usage.eventId!)!==key)throw new Error("credit_spool_filename_mismatch");versions.push(receipt);}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}}
     if(!versions.length)continue;
     for(const receipt of settlementBatch(versions))await this.delegate.record(receipt.orgId,receipt.usage);
     await this.acknowledge(key,files.map(file=>file.name));settled++;
    }catch{pending++;}
   }
   return {settled,pending};
  }finally{this.replaying=false;}
 }
}
