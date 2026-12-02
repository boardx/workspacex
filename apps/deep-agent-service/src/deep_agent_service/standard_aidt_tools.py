"""Standard tools call an authorized gateway; fetched text is untrusted source material."""
import asyncio
import json
from pathlib import Path
from urllib.parse import quote,urlsplit
import httpx
from jsonschema import Draft7Validator,FormatChecker
from langchain.tools import ToolRuntime
from langchain_core.messages import ToolMessage
from langchain_core.tools import StructuredTool
_SCHEMA=json.loads((Path(__file__).parent/'generated/standard_aidt_schema.json').read_text())
class StandardAidtError(RuntimeError):pass
async def _invoke(name,args,runtime):
    try:
        callback=runtime.config['configurable']['run_control_callback']
        base=callback['base_url'].rstrip('/');parsed=urlsplit(base)
        if parsed.scheme not in ('https','http') or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:raise ValueError()
        body={'orgId':callback['org_id'],'attemptId':callback['attempt_id'],'leaseEpoch':callback['lease_epoch'],'toolCallId':runtime.tool_call_id,'toolName':name,'toolArgs':args}
        if callback.get('permission_request_id') is not None:body['permissionRequestId']=callback['permission_request_id']
        Draft7Validator(_SCHEMA['input'],format_checker=FormatChecker()).validate(body)
        url=f"{base}/internal/agent-runs/{quote(callback['run_id'],safe='')}/standard-aidt/invoke"
        deadline=_SCHEMA['limits']['deadlineMs']/1000+2
        async with asyncio.timeout(deadline):
            async with httpx.AsyncClient(timeout=deadline,follow_redirects=False,trust_env=False) as client:
                async with client.stream('POST',url,headers={'x-deep-agent-internal-key':callback['key'],'accept-encoding':'identity'},json=body) as response:
                    if response.status_code==503:
                        return ToolMessage(content='Workspace context unavailable or request refused; no content confirmed. Do not automatically retry.',tool_call_id=runtime.tool_call_id,name=name,status='error')
                    if response.status_code!=200 or response.headers.get('content-encoding','identity')!='identity':raise ValueError()
                    content=bytearray()
                    async for chunk in response.aiter_raw():
                        if len(content)+len(chunk)>_SCHEMA['limits']['maxResponseBytes']:raise ValueError()
                        content.extend(chunk)
                    result=json.loads(content)
                    Draft7Validator(_SCHEMA['tools'][name]['output'],format_checker=FormatChecker()).validate(result)
                    return result
    except Exception:raise StandardAidtError('Workspace context unavailable or request refused; no content confirmed') from None

def standard_aidt_tools():
    async def invoke(runtime:ToolRuntime,**kwargs): return await _invoke('wx_aidt_transition',kwargs,runtime)
    def sync(runtime:ToolRuntime,**kwargs): return asyncio.run(_invoke('wx_aidt_transition',kwargs,runtime))
    return [StructuredTool(name='wx_aidt_transition', description='Submit this actual student turn to the authorized AIDT step graph before your final reply. Use revisions from trusted StepInfo. Answers must reflect only this turn, never invent fieldwork evidence. Pass missing speculative suggestions separately. Never confirm a round or operate uploads/consent/recording. Return the next question or round choices from the actual tool state.',args_schema=_SCHEMA['tools']['wx_aidt_transition']['input'],func=sync,coroutine=invoke)]
