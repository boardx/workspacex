import {chmod,mkdtemp,readdir,readFile,stat,rm,mkdir,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {fileURLToPath} from "node:url";
import {afterEach,expect,it,vi} from "vitest";
import {DurableCreditUsageMeter} from "../../src/infrastructure/billing/durable-credit-usage";
import {type OrgId,toOrgId} from "../../src/domain/org-id";
import type {TokenUsageRecord} from "../../src/application/agent-run/ports";
import type {DatabasePort} from "../../src/application/ports/database.port";
import {PgTokenUsageRepository} from "../../src/infrastructure/auth/pg-token-usage-repository";
import {creditUsageMeter,replayLegacyLocalCreditUsage} from "../../src/infrastructure/billing/credit-usage-meter";
const org=toOrgId("durable-credit-test"),dirs:string[]=[];
const start=(id="request")=>({requestId:id,userId:"user",runId:null,modelProvider:"provider",modelId:"model",startedAt:"2026-10-23T00:00:00Z",executionAttemptId:null,projectId:null});
const usage=(id="request"):TokenUsageRecord=>({eventId:id,userId:"user",runId:null,modelProvider:"provider",modelId:"model",tokensTotal:11,promptTokens:10,completionTokens:1,outcome:"succeeded",totalSource:"reported"});
async function fixture(maxPending=2){const directory=await mkdtemp(join(tmpdir(),"credit-spool-"));dirs.push(directory);const delegate={startRequest:vi.fn(async(_org:OrgId,_input:ReturnType<typeof start>)=>undefined),record:vi.fn(async(_org:OrgId,_usage:TokenUsageRecord)=>undefined)};return {directory,delegate,meter:new DurableCreditUsageMeter(delegate,{directory,maxPending,retainUntilReplay:false})};}
afterEach(async()=>{await Promise.all(dirs.splice(0).map(d=>rm(d,{recursive:true,force:true})));});

it.skipIf(process.platform === "win32")("replays a legacy local receipt without assigning new requests to the old bundle", async () => {
  const { directory, delegate } = await fixture();
  const testId = `legacy-local-test-${randomUUID()}`;
  const legacy = fileURLToPath(new URL(`../../../../.harness/state/.cache/credit-receipts/${testId}`, import.meta.url));
  dirs.push(legacy);
  const db = {} as DatabasePort;
  const record = vi.spyOn(PgTokenUsageRepository.prototype, "record").mockResolvedValue();
  vi.stubEnv("WORKSPACEX_EDITION", "local");
  vi.stubEnv("WORKSPACEX_ISOLATION_ID", testId);
  vi.stubEnv("WORKSPACEX_CREDIT_RECEIPT_DIR", directory);
  try {
    expect(creditUsageMeter(db).directory).toBe(directory);
    expect(await replayLegacyLocalCreditUsage(db)).toBeUndefined();
    await expect(stat(legacy)).rejects.toMatchObject({ code: "ENOENT" });
    const oldMeter = new DurableCreditUsageMeter(delegate, { directory: legacy });
    await oldMeter.startRequest(org, start(testId));
    delegate.record.mockRejectedValueOnce(new Error("database_offline"));
    await expect(oldMeter.record(org, usage(testId))).rejects.toThrow("database_offline");
    expect(await replayLegacyLocalCreditUsage(db)).toEqual({ settled: 1, pending: 0 });
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(org, usage(testId));
    expect(await readdir(legacy)).toEqual([]);
  } finally {
    record.mockRestore();
    vi.unstubAllEnvs();
  }
});

it.skipIf(process.platform === "win32")("writes local receipts under the writable profile even when process.cwd() is a read-only bundle", async () => {
  const readOnlyBundle = await mkdtemp(join(tmpdir(), "readonly-dmg-bundle-"));
  const writableProfile = await mkdtemp(join(tmpdir(), "writable-local-profile-"));
  dirs.push(readOnlyBundle, writableProfile);
  const receiptDir = join(writableProfile, "credit-receipts");
  const previousCwd = process.cwd();
  const db = {} as DatabasePort;
  const startRequest = vi.spyOn(PgTokenUsageRepository.prototype, "startRequest").mockResolvedValue();
  const record = vi.spyOn(PgTokenUsageRepository.prototype, "record").mockResolvedValue();
  await chmod(readOnlyBundle, 0o555);
  process.chdir(readOnlyBundle);
  vi.stubEnv("WORKSPACEX_EDITION", "local");
  vi.stubEnv("WORKSPACEX_CREDIT_RECEIPT_DIR", receiptDir);
  try {
    const meter = creditUsageMeter(db);
    expect(meter.directory).toBe(receiptDir);
    await meter.startRequest(org, start("readonly-bundle-chat"));
    await meter.record(org, usage("readonly-bundle-chat"));
    expect(startRequest).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect((await stat(receiptDir)).mode & 0o777).toBe(0o700);
    expect(await meter.replayPending()).toEqual({ settled: 1, pending: 0 });
    expect(await readdir(receiptDir)).toEqual([]);
    expect(await replayLegacyLocalCreditUsage(db)).toBeUndefined();
  } finally {
    process.chdir(previousCwd);
    await chmod(readOnlyBundle, 0o700);
    startRequest.mockRestore();
    record.mockRestore();
    vi.unstubAllEnvs();
  }
});

it("refuses local-edition fallback to the bundle .harness directory when WORKSPACEX_CREDIT_RECEIPT_DIR is unset or blank", async () => {
  const dbMissing = {} as DatabasePort;
  const dbBlank = {} as DatabasePort;
  const startRequest = vi.spyOn(PgTokenUsageRepository.prototype, "startRequest").mockResolvedValue();
  vi.stubEnv("WORKSPACEX_EDITION", "local");
  vi.stubEnv("WORKSPACEX_CREDIT_RECEIPT_DIR", "");
  try {
    const blankMeter = creditUsageMeter(dbBlank);
    await expect(blankMeter.startRequest(org, start("blank-dir"))).rejects.toMatchObject({ code: "credit_accounting_unavailable" });
    await expect(blankMeter.replayPending()).rejects.toThrow("credit_receipt_persistent_directory_unconfigured");

    delete process.env.WORKSPACEX_CREDIT_RECEIPT_DIR;
    const missingMeter = creditUsageMeter(dbMissing);
    await expect(missingMeter.startRequest(org, start("missing-dir"))).rejects.toMatchObject({ code: "credit_accounting_unavailable" });
    await expect(missingMeter.replayPending()).rejects.toThrow("credit_receipt_persistent_directory_unconfigured");
    expect(startRequest).not.toHaveBeenCalled();
  } finally {
    startRequest.mockRestore();
    vi.unstubAllEnvs();
  }
});
it("persists private metadata before DB record, then removes only confirmed receipts",async()=>{const f=await fixture();await f.meter.startRequest(org,start());f.delegate.record.mockImplementationOnce(async()=>{const files=await readdir(f.directory);const file=files.find(n=>n.endsWith(".json"))!;expect((await stat(join(f.directory,file))).mode&0o777).toBe(0o600);expect((await readFile(join(f.directory,file),"utf8"))).toContain('"tokensTotal":11');});await f.meter.record(org,usage());expect(await readdir(f.directory)).toEqual([]);expect(f.delegate.record).toHaveBeenCalledTimes(1);});
it("recovers after DB outage and fresh process without repeating provider dispatch",async()=>{const f=await fixture();await f.meter.startRequest(org,start());f.delegate.record.mockRejectedValueOnce(new Error("database_offline"));await expect(f.meter.record(org,usage())).rejects.toThrow("database_offline");expect((await readdir(f.directory)).filter(n=>n.endsWith(".json"))).toHaveLength(1);const recovered=new DurableCreditUsageMeter(f.delegate,{directory:f.directory});expect(await recovered.replayPending()).toEqual({settled:1,pending:0});expect(f.delegate.startRequest).toHaveBeenCalledTimes(1);expect(f.delegate.record).toHaveBeenLastCalledWith(org,usage());expect(await readdir(f.directory)).toEqual([]);});
it("lost commit acknowledgement replays the same stable event identity",async()=>{const f=await fixture();await f.meter.startRequest(org,start());const debits=new Set<string>();f.delegate.record.mockImplementation(async(_org:OrgId,u:TokenUsageRecord)=>{debits.add(u.eventId!);if(f.delegate.record.mock.calls.length===1)throw new Error("ack_lost");});await expect(f.meter.record(org,usage())).rejects.toThrow("ack_lost");await f.meter.replayPending();expect(debits.size).toBe(1);expect(await readdir(f.directory)).toEqual([]);});
it("preserves bigint native quantities/prices, never serializes unrelated credentials",async()=>{const f=await fixture();await f.meter.startRequest(org,start());f.delegate.record.mockRejectedValueOnce(new Error("offline"));const u={...usage(),costMicros:1234567890123456789n,currency:"CNY",priceVersion:"v1",nativeUsage:{unit:"millisecond" as const,quantity:9007199254740993n,source:"reported" as const},password:"secret",prompt:"private"};await expect(f.meter.record(org,u)).rejects.toThrow();const file=(await readdir(f.directory)).find(n=>n.endsWith(".json"))!;const body=await readFile(join(f.directory,file),"utf8");expect(body).not.toContain("secret");expect(body).not.toContain("private");expect(await f.meter.replayPending()).toEqual({settled:1,pending:0});expect(f.delegate.record.mock.calls.at(-1)?.[1]).toMatchObject({costMicros:1234567890123456789n,nativeUsage:{quantity:9007199254740993n}});});
it("admission reserves bounded spool slots before model dispatch and retains uncertain starts",async()=>{const f=await fixture(1);await f.meter.startRequest(org,start("first"));await expect(f.meter.startRequest(org,start("second"))).rejects.toMatchObject({code:"credit_accounting_unavailable"});expect(f.delegate.startRequest).toHaveBeenCalledTimes(1);expect(await f.meter.replayPending()).toEqual({settled:0,pending:0});await f.meter.record(org,usage("first"));await f.meter.startRequest(org,start("second"));expect(f.delegate.startRequest).toHaveBeenCalledTimes(2);});
it("unwritable/nonprivate storage fails before DB admission or dispatch",async()=>{const f=await fixture();const blocked=join(f.directory,"file");await writeFile(blocked,"not-directory");const bad=new DurableCreditUsageMeter(f.delegate,{directory:blocked});await expect(bad.startRequest(org,start())).rejects.toMatchObject({code:"credit_accounting_unavailable"});expect(f.delegate.startRequest).not.toHaveBeenCalled();});
it("failed admission frees its local slot while preserving real accounting error",async()=>{const f=await fixture(1);f.delegate.startRequest.mockRejectedValueOnce(new Error("credit_required"));await expect(f.meter.startRequest(org,start())).rejects.toThrow("credit_required");expect(await readdir(f.directory)).toEqual([]);});
it("corrupt receipts remain visible and block false success",async()=>{const f=await fixture();await mkdir(f.directory,{recursive:true});await writeFile(join(f.directory,`${"a".repeat(64)}.json`),"{broken",{mode:0o600});expect(await f.meter.replayPending()).toEqual({settled:0,pending:1});expect(f.delegate.record).not.toHaveBeenCalled();expect(await readdir(f.directory)).toHaveLength(1);});

it("admits twenty normal concurrent starts without spurious accounting failures",async()=>{const f=await fixture(20);await Promise.all(Array.from({length:20},(_,i)=>f.meter.startRequest(org,start(`parallel-${i}`))));expect(f.delegate.startRequest).toHaveBeenCalledTimes(20);expect((await readdir(f.directory)).filter(n=>n.endsWith(".reserved"))).toHaveLength(20);await expect(f.meter.startRequest(org,start("overflow"))).rejects.toMatchObject({code:"credit_accounting_unavailable"});});
it("repeated confirmed predispatch credit rejection never consumes spool capacity",async()=>{const f=await fixture(1);f.delegate.startRequest.mockRejectedValue(new Error("credit_required"));for(let i=0;i<100;i++)await expect(f.meter.startRequest(org,start(`rejected-${i}`))).rejects.toThrow("credit_required");expect(await readdir(f.directory)).toEqual([]);f.delegate.startRequest.mockResolvedValue(undefined);await f.meter.startRequest(org,start("funded"));expect((await readdir(f.directory)).filter(n=>n.endsWith(".reserved"))).toHaveLength(1);});

it("retains terminal receipt after scoped delegate returns before outer commit",async()=>{const f=await fixture();const scoped=new DurableCreditUsageMeter(f.delegate,{directory:f.directory});await scoped.startRequest(org,start());await scoped.record(org,usage());expect((await readdir(f.directory)).filter(n=>n.endsWith(".json"))).toHaveLength(1);const committed=new DurableCreditUsageMeter(f.delegate,{directory:f.directory});expect(await committed.replayPending()).toEqual({settled:1,pending:0});expect(await readdir(f.directory)).toEqual([]);});

it("private runtime prepareStart validates durable capacity without duplicating SQL admission",async()=>{const f=await fixture(1);await f.meter.prepareStart(org,start("private-runtime"));expect(f.delegate.startRequest).not.toHaveBeenCalled();await expect(f.meter.prepareStart(org,start("private-overflow"))).rejects.toMatchObject({code:"credit_accounting_unavailable"});await f.meter.discardPreparedStart(org,start("private-runtime"));expect(await readdir(f.directory)).toEqual([]);await f.meter.prepareStart(org,start("private-overflow"));});
it("private runtime preparation storage failure prevents any downstream start",async()=>{const f=await fixture();const file=join(f.directory,"file");await writeFile(file,"blocked");const blocked=new DurableCreditUsageMeter(f.delegate,{directory:file});await expect(blocked.prepareStart(org,start())).rejects.toMatchObject({code:"credit_accounting_unavailable"});expect(f.delegate.startRequest).not.toHaveBeenCalled();expect(f.delegate.record).not.toHaveBeenCalled();});

it("missing explicit production storage fails only model admission without crashing application construction",async()=>{const f=await fixture(),previous=process.env.WORKSPACEX_CREDIT_RECEIPT_DIR;delete process.env.WORKSPACEX_CREDIT_RECEIPT_DIR;try{const missing=new DurableCreditUsageMeter(f.delegate,{requireExplicitDirectory:true});await expect(missing.startRequest(org,start())).rejects.toMatchObject({code:"credit_accounting_unavailable"});await expect(missing.record(org,usage())).rejects.toMatchObject({code:"credit_accounting_unavailable"});await expect(missing.replayPending()).rejects.toThrow("credit_receipt_persistent_directory_unconfigured");expect(f.delegate.startRequest).not.toHaveBeenCalled();expect(f.delegate.record).not.toHaveBeenCalled();}finally{if(previous===undefined)delete process.env.WORKSPACEX_CREDIT_RECEIPT_DIR;else process.env.WORKSPACEX_CREDIT_RECEIPT_DIR=previous;}});
it("replay ACK only removes the version it read while new diagnostics remain durable",async()=>{const f=await fixture();const meter=new DurableCreditUsageMeter(f.delegate,{directory:f.directory});await meter.startRequest(org,start());await meter.record(org,{...usage(),promptTokens:null,completionTokens:null});let release!:()=>void,observed!:()=>void;const entered=new Promise<void>(resolve=>{observed=resolve;}),wait=new Promise<void>(resolve=>{release=resolve;});f.delegate.record.mockImplementationOnce(async()=>{observed();await wait;});const oldReplay=meter.replayPending();await entered;await meter.record(org,usage());release();expect(await oldReplay).toEqual({settled:1,pending:0});expect((await readdir(f.directory)).filter(n=>n.endsWith(".json"))).toHaveLength(1);const recovered=new DurableCreditUsageMeter(f.delegate,{directory:f.directory});expect(await recovered.replayPending()).toEqual({settled:1,pending:0});expect(f.delegate.record.mock.calls.at(-1)?.[1]).toMatchObject({promptTokens:10,completionTokens:1});expect(await readdir(f.directory)).toEqual([]);});
it("merges monotonic diagnostics before a worker tick and preserves them through database outage",async()=>{const f=await fixture(1),meter=new DurableCreditUsageMeter(f.delegate,{directory:f.directory});await meter.startRequest(org,start());await meter.record(org,{...usage(),promptTokens:null,completionTokens:null});f.delegate.record.mockRejectedValueOnce(new Error("offline"));await expect(meter.record(org,usage())).rejects.toThrow("offline");await expect(meter.record(org,{...usage(),tokensTotal:12})).rejects.toMatchObject({code:"credit_accounting_unavailable"});expect(await new DurableCreditUsageMeter(f.delegate,{directory:f.directory}).replayPending()).toEqual({settled:1,pending:0});expect(f.delegate.record.mock.calls.at(-1)?.[1]).toMatchObject({tokensTotal:11,promptTokens:10,completionTokens:1});expect(await readdir(f.directory)).toEqual([]);});
it("recovers both confirmed interim debit and an unknown terminal after an outage",async()=>{
 const f=await fixture(),meter=new DurableCreditUsageMeter(f.delegate,{directory:f.directory});await meter.startRequest(org,start());
 const interim={...usage(),billingReceipt:{id:"confirmed",final:false}};
 const terminal={...usage(),tokensTotal:0,promptTokens:null,completionTokens:null,totalSource:"unknown" as const,outcome:"failed" as const,billingReceipt:{id:"terminal-unknown",final:true}};
 f.delegate.record.mockRejectedValue(new Error("offline"));
 await expect(meter.record(org,interim)).rejects.toThrow("offline");await expect(meter.record(org,terminal)).rejects.toThrow("offline");
 f.delegate.record.mockReset().mockResolvedValue(undefined);
 expect(await new DurableCreditUsageMeter(f.delegate,{directory:f.directory}).replayPending()).toEqual({settled:1,pending:0});
 expect(f.delegate.record.mock.calls.map(call=>call[1])).toMatchObject([{tokensTotal:11,totalSource:"reported",billingReceipt:{final:false}},{tokensTotal:0,totalSource:"unknown",billingReceipt:{final:true}}]);
 expect(await readdir(f.directory)).toEqual([]);
});
it("preserves compatible late diagnostics and pricing on a retained terminal fragment",async()=>{
 const f=await fixture(),meter=new DurableCreditUsageMeter(f.delegate,{directory:f.directory});await meter.startRequest(org,start());
 const initial={...usage(),promptTokens:null,completionTokens:null,billingReceipt:{id:"terminal",final:true}};
 await meter.record(org,initial);const enriched={...initial,promptTokens:10,completionTokens:1,costMicros:7n,currency:"CNY",priceVersion:"late-v1"};
 await meter.record(org,enriched);
 expect(f.delegate.record.mock.calls.at(-1)?.[1]).toMatchObject(enriched);
 await expect(meter.record(org,{...enriched,promptTokens:9})).rejects.toMatchObject({code:"credit_accounting_unavailable"});
 expect(await meter.replayPending()).toEqual({settled:1,pending:0});expect(f.delegate.record.mock.calls.at(-1)?.[1]).toMatchObject(enriched);
});
