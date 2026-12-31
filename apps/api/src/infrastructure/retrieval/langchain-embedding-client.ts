import {throwPrivateCreditError} from "./private-credit-error";
import {CreditConsumptionError} from "../../application/billing/credit-consumption";
import {EmbeddingAccountingContext} from "@repo/contracts/retrieval-accounting";
import {RETRIEVAL_EMBEDDING_LIMITS as L,RetrievalEmbeddingRequest,RetrievalEmbeddingResponse} from '@repo/contracts/retrieval-embedding';
import type {EmbeddingPort} from '../../application/retrieval/ports';
/** Trusted service configuration only. Provider credentials remain in the Python service. */
export class LangChainEmbeddingClient implements EmbeddingPort {
 readonly model:string;
 readonly modelVersion:string;
 #url:string;#key:string;
 constructor(config:{baseUrl:string;internalKey:string;model:string;modelVersion:string}){
  let url:URL;try{url=new URL(config.baseUrl);}catch{throw new Error('embedding_configuration_invalid');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||!config.internalKey||!config.model||!config.modelVersion)throw new Error('embedding_configuration_invalid');
  this.#url=config.baseUrl.replace(/\/$/,'')+'/internal/retrieval/embeddings';this.#key=config.internalKey;this.model=config.model;this.modelVersion=config.modelVersion;
 }
 async embed(text:string,accounting?:EmbeddingAccountingContext):Promise<readonly number[]>{
  if(Buffer.byteLength(text)>L.maxTextBytes)throw new Error('embedding_input_too_large');
  const body=JSON.stringify(RetrievalEmbeddingRequest.parse({texts:[text],...this.accounting(accounting)}));
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),L.deadlineMs);timer.unref();
  try{
   const response=await fetch(this.#url,{method:'POST',redirect:'error',signal:abort.signal,headers:{'content-type':'application/json','x-deep-agent-internal-key':this.#key},body});
   if(!response.body)throw new Error('embedding_unavailable');
   const chunks:Uint8Array[]=[];let bytes=0;
   for await(const chunk of response.body){bytes+=chunk.length;if(bytes>L.maxResponseBytes){abort.abort();throw new Error('embedding_unavailable');}chunks.push(chunk);}
   const parsed:unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(!response.ok){throwPrivateCreditError(parsed,accounting!.orgId);throw new Error("embedding_unavailable");}
   const output=RetrievalEmbeddingResponse.parse(parsed);
   if(output.model!==this.model||output.modelVersion!==this.modelVersion||output.vectors.length!==1)throw new Error('embedding_unavailable');
   return output.vectors[0]!;
  }catch(error){if(error instanceof CreditConsumptionError)throw error;throw new Error('embedding_unavailable');}finally{clearTimeout(timer);}
 }
 private accounting(value:EmbeddingAccountingContext|undefined){
  if(!value)throw new Error("retrieval_accounting_owner_required");
  return {accounting:EmbeddingAccountingContext.parse(value)};
 }

}

export class LocalOllamaEmbeddingClient implements EmbeddingPort {
 readonly model:string;
 readonly modelVersion:string;
 #url:string;
 constructor(config:{modelBaseUrl:string;model:string;modelVersion:string}){
  let url:URL;try{url=new URL(config.modelBaseUrl);}catch{throw new Error('embedding_configuration_invalid');}
  const host=url.hostname.toLowerCase().replace(/^\[|\]$/g,'');
  const isLoopback=host==='127.0.0.1'||host==='localhost'||host==='::1';
  if(url.protocol!=='http:'||!isLoopback||url.username||url.password||url.search||url.hash||!config.model||!config.modelVersion){
   throw new Error('embedding_configuration_invalid');
  }
  const base=config.modelBaseUrl.replace(/\/+$/,'');
  this.#url=base.endsWith('/v1')?`${base}/embeddings`:`${base}/v1/embeddings`;
  this.model=config.model;
  this.modelVersion=config.modelVersion;
 }
 async embed(text:string,_accounting?:EmbeddingAccountingContext):Promise<readonly number[]>{
  if(Buffer.byteLength(text)>L.maxTextBytes)throw new Error('embedding_input_too_large');
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),L.deadlineMs);timer.unref();
  try{
   const response=await fetch(this.#url,{
    method:'POST',
    redirect:'error',
    signal:abort.signal,
    headers:{'content-type':'application/json'},
    body:JSON.stringify({model:this.model,input:[text]}),
   });
   if(!response.ok||!response.body)throw new Error('embedding_unavailable');
   const chunks:Uint8Array[]=[];let bytes=0;
   for await(const chunk of response.body){bytes+=chunk.length;if(bytes>L.maxResponseBytes){abort.abort();throw new Error('embedding_unavailable');}chunks.push(chunk);}
   const parsed=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {data?:Array<{embedding?:unknown}>};
   const vector=parsed.data?.[0]?.embedding;
   if(!Array.isArray(vector)||vector.length===0||vector.length>L.maxDimensions||vector.some(v=>typeof v!=='number'||!Number.isFinite(v))){
    throw new Error('embedding_unavailable');
   }
   return vector as readonly number[];
  }catch{throw new Error('embedding_unavailable');}finally{clearTimeout(timer);}
 }
}

export function langChainEmbeddingClientFromEnv():EmbeddingPort|null{
 const model=process.env.KERNEL_EMBEDDING_MODEL_ID??'',modelVersion=process.env.KERNEL_EMBEDDING_MODEL_VERSION??'';
 if(!model&&!modelVersion)return null;
 const deepAgentBase=(process.env.KERNEL_DEEP_AGENT_BASE_URL??'').trim();
 if(!deepAgentBase&&process.env.WORKSPACEX_EDITION==='local'&&(process.env.KERNEL_MODEL_PROVIDER??'').trim()==='ollama'){
  return new LocalOllamaEmbeddingClient({modelBaseUrl:process.env.KERNEL_MODEL_BASE_URL??'',model,modelVersion});
 }
 return new LangChainEmbeddingClient({baseUrl:deepAgentBase,internalKey:process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY??'',model,modelVersion});
}
