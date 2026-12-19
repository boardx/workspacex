import {creditErrorGuidance} from "../credit-error-guidance";
import type {CreditRequiredBody} from "@repo/contracts/billing-consumption";
import { createHash } from "node:crypto";
import type { Server } from "node:http";
import type { Duplex } from "node:stream";
import { personalRealtimeTranscription as C } from "@repo/contracts";
import { WebSocketServer, type WebSocket } from "ws";
import type { IdGenerator } from "../../application/recording/ports";
import type { PersonalTranscriptionRepository } from "../../application/recording/personal-transcription-ports";
import { completePersonalCapture, persistThenPublishFinal, type AsrUsageMeter, type CompletionTransaction,
  type RealtimeAsrTicketStore } from "../../application/recording/personal-realtime-asr";
import type { AsrProviderPort, AsrSession } from "../../application/recording/asr-ports";
import { toOrgId } from "../../domain/org-id";

const CANONICAL_PATH=/^\/recording\/realtime-asr\/sessions\/([^/?]+)\/captures\/([^/?]+)\/stream$/;
const ROUTED_ALIAS_PATH=/^\/recording\/sessions\/([^/?]+)\/asr-stream$/;
type Frame=typeof C.RealtimeAsrServerEvent._type;
// 6s startup buffer (16kHz PCM16 mono = 32 KB/s) to absorb WAN latency or local ASR cold start.
const MAX_PROVIDER_STARTUP_AUDIO_BYTES=192_000;
export interface PersonalRealtimeAsrObservation {
  readonly captureId:string; readonly outcome:"completed"|"failed";
  readonly providerOpenMs:number|null; readonly firstAudioMs:number|null;
  readonly finalReceivedMs:number|null; readonly finalPersistedMs:number|null;
  readonly stopRequestedMs:number|null; readonly totalMs:number;
}
export interface PersonalRealtimeAsrGatewayDeps { tickets:RealtimeAsrTicketStore; repository:PersonalTranscriptionRepository;
  withCompletionTransaction?: CompletionTransaction;
  provider:AsrProviderPort; usage:AsrUsageMeter; ids:IdGenerator; observe?: (event:PersonalRealtimeAsrObservation)=>void; }
/**
 * e2e 反证开关（release-gate `core-loop.spec.ts` 步骤 7 的 `CORE_LOOP_COUNTERPROOF_7`）：与
 * `interface/recording/segment-ingestion.ts` 的 `counterproofMode` 同一个环境变量、同一条纪律——
 * 只在非 production 生效。转写页（`/rec`）走的是本网关的 `appendFinal`，不经过 `ingestSegment`，
 * 所以同一个开关必须在这条写路径上也生效，否则 `drop-persist` / `noop-persist` 对它就是空转。
 *   · `drop-persist`：落库整个失败 ⇒ `final` 永远不会发出（它在落库之后才发）。
 *   · `noop-persist`：落库假装成功（`final` 照常发出、状态照常），但一行都不写库。
 */
function counterproofMode():"drop-persist"|"noop-persist"|null{
  if(process.env.NODE_ENV==="production")return null;
  const mode=process.env.WORKSPACEX_COUNTERPROOF_INGEST;
  return mode==="drop-persist"||mode==="noop-persist"?mode:null;
}
function refuse(socket:Duplex,status:number){socket.write(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);socket.destroy();}

export function matchPersonalRealtimeAsrPath(url:URL):{transcriptionId:string;captureId:string}|null{
  const canonical=CANONICAL_PATH.exec(url.pathname);
  const encodedTranscriptionId=canonical?.[1]??ROUTED_ALIAS_PATH.exec(url.pathname)?.[1];
  const encodedCaptureId=canonical?.[2]??url.searchParams.get(C.streamOperation.captureQueryParameter);
  if(!encodedTranscriptionId||!encodedCaptureId)return null;
  try{return{transcriptionId:decodeURIComponent(encodedTranscriptionId),captureId:decodeURIComponent(encodedCaptureId)};}
  catch{return null;}
}

export function attachPersonalRealtimeAsrGateway(server:Server,deps:PersonalRealtimeAsrGatewayDeps):WebSocketServer{
  const wss=new WebSocketServer({noServer:true});
  server.on("upgrade",(request,socket,head)=>{const url=new URL(request.url??"/","http://localhost");const match=matchPersonalRealtimeAsrPath(url);
    if(!match)return; void(async()=>{const {transcriptionId,captureId}=match;
      const ticket=url.searchParams.get(C.streamOperation.ticketQueryParameter); if(!ticket)return refuse(socket,401);
      const [encodedOrg]=ticket.split("."); let orgId; try{orgId=toOrgId(Buffer.from(encodedOrg??"","base64url").toString("utf8"));}
      catch{return refuse(socket,401);}
      const consumed=await deps.tickets.consume({ticketHash:createHash("sha256").update(ticket).digest("hex"),orgId,transcriptionId,captureId});
      if(!consumed.ok)return refuse(socket,consumed.reason==="TICKET_EXPIRED"?410:401);
      wss.handleUpgrade(request,socket,head,ws=>serve(ws,deps,consumed));
    })().catch(()=>refuse(socket,500));
  }); return wss;
}
function serve(ws:WebSocket,deps:PersonalRealtimeAsrGatewayDeps,auth:{orgId:ReturnType<typeof toOrgId>;ownerUserId:string;transcriptionId:string;captureId:string}){
  const send=(f:Frame)=>{if(ws.readyState===ws.OPEN)ws.send(JSON.stringify(C.RealtimeAsrServerEvent.parse(f)));};
  let upstream:AsrSession|null=null,ordinal=0,writeChain=Promise.resolve();
  let starting=false; const pendingAudio:Uint8Array[]=[]; let pendingBytes=0;
  const startedAt=Date.now(),providerSessionId=deps.ids.next("asr-provider-session");
  let receivedPcmBytes=0,lastFinalEndMs=0,stopping=false,terminal=false;
  let providerReadyAt:number|undefined,firstAudioAt:number|undefined,finalReceivedAt:number|undefined,finalPersistedAt:number|undefined,stopRequestedAt:number|undefined;
  let observed=false;
  const observeTerminal=(outcome:"completed"|"failed")=>{if(observed)return;observed=true;const elapsed=(at:number|undefined)=>at===undefined?null:Math.max(0,at-startedAt);
    try{deps.observe?.({captureId:auth.captureId,outcome,providerOpenMs:elapsed(providerReadyAt),firstAudioMs:elapsed(firstAudioAt),finalReceivedMs:elapsed(finalReceivedAt),finalPersistedMs:elapsed(finalPersistedAt),stopRequestedMs:elapsed(stopRequestedAt),totalMs:Math.max(0,Date.now()-startedAt)});}catch{/* observability is best effort */}};
  let failure:Promise<void>|null=null;
  const fail=(reason:typeof C.RealtimeAsrStreamError._type,credit?:typeof CreditRequiredBody._type):Promise<void>=>{
    if(failure)return failure;
    if(terminal)return Promise.resolve();
    terminal=true;stopping=true;upstream?.abort();upstream=null;pendingAudio.splice(0);pendingBytes=0;
    failure=(async()=>{try{await deps.repository.finishCapture({...auth,durationMs:Date.now()-startedAt,failed:true});}
      catch(error){process.stderr.write(`[personal-asr] capture cleanup failed: ${safeErrorDetail(error)}\n`);}
      finally{observeTerminal("failed");send({type:"error",captureId:auth.captureId,reason,...(credit?{credit}:{})});ws.close();}})();
    return failure;
  };
  ws.on("message",(raw,isBinary)=>{if(isBinary){try{const audio=new Uint8Array(raw as Buffer);
      if(upstream&&!stopping){firstAudioAt??=Date.now();upstream.pushAudio(audio);receivedPcmBytes+=audio.byteLength;}
      else if(starting){if(pendingBytes+audio.byteLength>MAX_PROVIDER_STARTUP_AUDIO_BYTES){void fail("AUDIO_BACKPRESSURE");return;}
        pendingBytes+=audio.byteLength;pendingAudio.push(audio);receivedPcmBytes+=audio.byteLength;}
      else void fail("PROTOCOL_ERROR");}catch{void fail("PROTOCOL_ERROR");}return;}
    const parsed=C.RealtimeAsrClientEvent.safeParse(safeJson(String(raw)));if(!parsed.success){void fail("PROTOCOL_ERROR");return;}
    if(parsed.data.type==="start"){
      if(upstream||starting){void fail("PROTOCOL_ERROR");return;} starting=true;
      const correction=parsed.data.correction;
      void deps.provider.open({
        onPartial:r=>{if(!terminal)send({type:"interim",captureId:auth.captureId,text:r.text});},
        onFinal:r=>{if(terminal)return;finalReceivedAt=Date.now();
          const text = correction ? C.applyPersonalTermCorrection(r.text, correction).text : r.text;
          const current=++ordinal,receivedMs=pcm16MonoDurationMs(receivedPcmBytes);
          // The next speaker may already be talking when a final arrives. Only trust a
          // complete, monotonic VAD range within this capture's accepted PCM.
          const range=r.speechRange;
          const {startMs,endMs}=range && Number.isSafeInteger(range.startMs) && Number.isSafeInteger(range.endMs)
            && range.startMs>=lastFinalEndMs && range.endMs>range.startMs && range.endMs<=receivedMs
            ? range : {startMs:lastFinalEndMs,endMs:receivedMs};
          lastFinalEndMs=endMs;writeChain=writeChain.then(()=>persistThenPublishFinal(async()=>{
          const segmentId=deps.ids.next("personal-segment");const cp=counterproofMode();if(cp==="drop-persist")throw new Error("counterproof drop-persist: the personal append port is deliberately broken");if(cp!=="noop-persist")await deps.repository.appendFinal({...auth,segmentId,ordinal:current,text,startMs,endMs});finalPersistedAt=Date.now();
          return{segmentId,ordinal:current};},stored=>send({type:"final",captureId:auth.captureId,...stored,text,startMs,endMs})))
          .catch(e=>{logFinishFailure("persist-final",e);return fail("FINISH_TIMEOUT");}).then(()=>undefined);},
        onFlow:flow=>{if(!terminal)send({type:"flow",captureId:auth.captureId,...flow});},
        onError:(reason,detail)=>{if(stopping)process.stderr.write(`[personal-asr] provider error while stopping: ${reason} / ${String(detail).slice(0,120)}\n`);void fail(asPersonalErrorReason(reason,detail,stopping));},
        onClosed:()=>undefined,
      },{sampleRate:16_000,channels:1,encoding:"pcm16le"},{turnDetection:"recording",accountingContext:{kind:'personal-capture',orgId:auth.orgId,ownerUserId:auth.ownerUserId,transcriptionId:auth.transcriptionId,captureId:auth.captureId}}).then(s=>{starting=false;
        if(terminal){s.abort();return;}providerReadyAt=Date.now();upstream=s;
          send({type:"ready",captureId:auth.captureId});
          for(const audio of pendingAudio.splice(0))s.pushAudio(audio);pendingBytes=0;
        }).catch(error=>{const billing=creditErrorGuidance(error);return billing?void fail(billing.reason,"credit" in billing?billing.credit:undefined):void fail("ASR_PROVIDER_UNAVAILABLE");});return;
    }
    if(!upstream||stopping||terminal){void fail("PROTOCOL_ERROR");return;} stopping=true;stopRequestedAt=Date.now();send({type:"stopping",captureId:auth.captureId});
    void atStage("upstream-finish",()=>upstream!.finish()).then(async()=>{
      await atStage("await-writes",()=>writeChain);
      if(terminal)return;
      const usage = {
        providerTaskId: providerSessionUsageId(auth.captureId,providerSessionId),
        orgId: auth.orgId, ownerUserId: auth.ownerUserId, captureId: auth.captureId,
        model: process.env.KERNEL_ASR_MODEL ?? "realtime-asr",
        durationSeconds: billedPcm16MonoDurationSeconds(receivedPcmBytes),
      };
      await atStage("completion", () => completePersonalCapture(
        auth.orgId, deps.withCompletionTransaction,
        () => atStage("usage-record", () => deps.usage.record(usage)),
        () => atStage("finish-capture", () => deps.repository.finishCapture({
          ...auth, durationMs: pcm16MonoDurationMs(receivedPcmBytes),
        })),
      ));
      if(terminal)return;terminal=true;observeTerminal("completed");send({type:"completed",captureId:auth.captureId});ws.close();
    }).catch(()=>void fail("FINISH_TIMEOUT"));
  });
  ws.on("close",()=>{if(!terminal)void fail("ASR_PROVIDER_UNAVAILABLE");});
}
/** 收尾失败统一对外报 FINISH_TIMEOUT；真正卡在哪一步只写服务端日志（只记阶段与错误类名——err.message 可能含 SQL 片段，不外露）。 */
function logFinishFailure(stage:string,error:unknown):void{
  process.stderr.write(`[personal-asr] ${stage} failed: ${safeErrorDetail(error)}\n`);
}
async function atStage<T>(stage:string,work:()=>Promise<T>):Promise<T>{
  try{return await work();}catch(error){logFinishFailure(stage,error);throw error;}
}
function safeJson(value:string):unknown{try{return JSON.parse(value);}catch{return null;}}
function safeErrorDetail(error:unknown):string{return error instanceof Error?error.name:"unknown";}
function asPersonalErrorReason(reason:string,detail:string,stopping:boolean):typeof C.RealtimeAsrStreamError._type{
  if(stopping&&reason==="ASR_PROVIDER_UNAVAILABLE"&&detail==="upstream did not settle the final segment in time")return "FINISH_TIMEOUT";
  const parsed=C.RealtimeAsrStreamError.safeParse(reason);
  return parsed.success?parsed.data:"ASR_PROVIDER_UNAVAILABLE";
}

const PCM16_MONO_16KHZ_BYTES_PER_SECOND=32_000;
export function pcm16MonoDurationSeconds(bytes:number):number{return bytes/PCM16_MONO_16KHZ_BYTES_PER_SECOND;}
/** `recording_sessions.duration_ms` 是 bigint：字节数不是 32 的倍数时 `秒*1000` 带小数，PG 会拒绝（整条收尾被误报成 FINISH_TIMEOUT）。必须取整。 */
export function pcm16MonoDurationMs(bytes:number):number{return Math.round(pcm16MonoDurationSeconds(bytes)*1000);}
export function billedPcm16MonoDurationSeconds(bytes:number):number{return Math.ceil(pcm16MonoDurationSeconds(bytes));}
export function providerSessionUsageId(captureId:string,providerSessionId:string):string{
  return `personal:${captureId}:${providerSessionId}`;
}
