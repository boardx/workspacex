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
call = {'id': 'native-s010-probe', 'name': 'call_skill',
        'args': {'skill_stable_name': 'risk-assessment', 'task': 'Synthetic version ambiguity refusal'}}
results = []
for asynchronous in (False, True):
    dispatched = []
    middleware = module.NativeToolAuthority(module.HttpNativeToolAuthority())
    request = SimpleNamespace(tool_call=call)
    def handler(req):
        dispatched.append(req.tool_call)
        return 'UNEXPECTED_DISPATCH'
    async def ahandler(req):
        return handler(req)
    try:
        if asynchronous:
            asyncio.run(middleware.awrap_tool_call(request, ahandler))
        else:
            middleware.wrap_tool_call(request, handler)
        raise AssertionError('Denial did not stop dispatch')
    except module.ToolAuthorityError as error:
        assert str(error) == 'Tool execution denied: skill_version_ambiguous', str(error)
        assert dispatched == [], dispatched
        results.append({'mode': 'async' if asynchronous else 'sync',
                        'reason': 'skill_version_ambiguous', 'dispatched': len(dispatched)})
print(json.dumps({'scope': 'Real Python middleware and HTTP transport to isolated live Node API/PG; no model or tool execution', 'results': results}))
