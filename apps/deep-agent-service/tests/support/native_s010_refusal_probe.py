"""Real middleware -> supplied isolated API -> PG denial; never dispatch a tool.
Run only with trusted synthetic test context, never production credentials.
"""
import asyncio
import json
import os
from types import SimpleNamespace
from deep_agent_service import native_tool_authority as module

callback = json.loads(os.environ['WORK_STACK_NATIVE_CONTEXT'])
module.get_config = lambda: {'configurable': {'run_control_callback': callback}}
source_task=os.environ.get('WORK_STACK_NATIVE_TASK','Synthetic version ambiguity refusal')
expected_task=os.environ.get('WORK_STACK_NATIVE_EXPECT')
refusal_reason=os.environ.get('WORK_STACK_NATIVE_REFUSAL_REASON','skill_version_ambiguous')
class Request(SimpleNamespace):
    def override(self, **changes):
        return Request(**{**vars(self), **changes})

call = {'id': 'native-s010-probe', 'name': 'call_skill',
        'args': {'skill_stable_name': 'risk-assessment', 'task': source_task}}
results = []
for asynchronous in (False, True):
    dispatched = []
    middleware = module.NativeToolAuthority(module.HttpNativeToolAuthority())
    request = Request(tool_call=call)
    def handler(req):
        dispatched.append(req.tool_call)
        assert expected_task is not None
        assert req.tool_call['args']['task']==expected_task
        return 'PREPARED_TASK_RECEIVED'
    async def ahandler(req):
        return handler(req)
    try:
        if asynchronous:
            returned=asyncio.run(middleware.awrap_tool_call(request, ahandler))
        else:
            returned=middleware.wrap_tool_call(request, handler)
        assert expected_task is not None and returned=='PREPARED_TASK_RECEIVED'
        assert len(dispatched)==1 and call['args']['task']==source_task
        results.append({'mode':'async' if asynchronous else 'sync','reason':'prepared-task-accepted','dispatched':1,'task':dispatched[0]['args']['task']})
    except module.ToolAuthorityError as error:
        assert expected_task is None
        assert str(error) == 'Tool execution denied: '+refusal_reason, str(error)
        assert dispatched == [], dispatched
        results.append({'mode': 'async' if asynchronous else 'sync',
                        'reason': refusal_reason, 'dispatched': len(dispatched)})
print(json.dumps({'scope': 'Real Python middleware and HTTP transport to isolated live Node API/PG; no model or Skill method execution; positive handler only captures prepared task', 'results': results}))
