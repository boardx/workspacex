"""A managed AIDT run cannot finish without its own successful graph transition."""
import json
from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import ToolMessage
from langgraph.config import get_config

class AidtTransitionRequired(AgentMiddleware):
    def after_model(self, state, runtime):
        messages=state.get('messages', [])
        if messages and getattr(messages[-1], 'tool_calls', None): return None
        config=getattr(runtime,'config',None) or get_config()
        run_id=config.get('configurable', {}).get('run_control_callback', {}).get('run_id')
        calls={call.get('id'):call.get('name') for message in messages for call in (getattr(message,'tool_calls',None) or [])}
        for message in reversed(messages):
            if not isinstance(message, ToolMessage) or message.name!='wx_aidt_transition' or getattr(message,'status','success')!='success': continue
            if calls.get(message.tool_call_id)!='wx_aidt_transition': continue
            try: result=json.loads(message.content) if isinstance(message.content,str) else message.content
            except (ValueError, TypeError): continue
            if isinstance(result,dict) and result.get('applied') is True and result.get('runId')==run_id: return None
        raise RuntimeError('AIDT transition required before final response')
