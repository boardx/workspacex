import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {zodToJsonSchema} from 'zod-to-json-schema';
import {STANDARD_AIDT_LIMITS,AIDT_TRANSITION_TOOL,AidtTransitionInput,AidtTransitionOutput,StandardAidtInvocation} from '../src/standard-aidt-tool';
const opts={target:'jsonSchema7',$refStrategy:'none'} as const;
const content=JSON.stringify({limits:STANDARD_AIDT_LIMITS,input:zodToJsonSchema(StandardAidtInvocation,opts),tools:Object.fromEntries(Object.entries({[AIDT_TRANSITION_TOOL]:{input:AidtTransitionInput,output:AidtTransitionOutput}}).map(([k,v])=>[k,{input:zodToJsonSchema(v.input,opts),output:zodToJsonSchema(v.output,opts)}]))},null,2)+'\n';
const path=resolve(import.meta.dirname,'../../../apps/deep-agent-service/src/deep_agent_service/generated/standard_aidt_schema.json');
if(process.argv.includes('--check')){if(readFileSync(path,'utf8')!==content)throw new Error('standard aidt schema stale');}else writeFileSync(path,content);
