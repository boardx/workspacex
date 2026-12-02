import json
from types import SimpleNamespace
import pytest
from langchain_core.messages import AIMessage, ToolMessage
from deep_agent_service.aidt_transition_guard import AidtTransitionRequired

def runtime(): return SimpleNamespace(config={'configurable':{'run_control_callback':{'run_id':'run-current'}}})
def receipt(run='run-current',status='success',call='call-current'):
    return ToolMessage(name='wx_aidt_transition',tool_call_id=call,status=status,content=json.dumps({'applied':True,'runId':run,'chatMessageId':'input-current'}))
def call(): return AIMessage(content='',tool_calls=[{'id':'call-current','name':'wx_aidt_transition','args':{}}])
def test_requires_actual_successful_current_run_tool_receipt():
    guard=AidtTransitionRequired()
    with pytest.raises(RuntimeError):guard.after_model({'messages':[AIMessage(content='已保存。')]},runtime())
    for bad in [receipt('old-run'),receipt(status='error'),receipt(call='unmatched')]:
        with pytest.raises(RuntimeError):guard.after_model({'messages':[call(),bad,AIMessage(content='已保存。')]},runtime())
    assert guard.after_model({'messages':[call(),receipt(),AIMessage(content='请核对本轮内容。')]},runtime()) is None

def test_allows_dispatching_tool_but_not_forged_named_result():
    guard=AidtTransitionRequired()
    assert guard.after_model({'messages':[call()]},runtime()) is None
    with pytest.raises(RuntimeError):guard.after_model({'messages':[receipt(),AIMessage(content='已保存。')]},runtime())

def test_actual_agent_graph_uses_run_config_for_success_receipt():
    from langchain.agents import create_agent
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langchain_core.messages import HumanMessage
    from langchain_core.tools import tool
    class Scripted(GenericFakeChatModel):
        def bind_tools(self, tools, **kwargs): return self
    @tool
    def wx_aidt_transition() -> dict:
        """Return the actual bound graph receipt."""
        return {'applied':True,'runId':'run-current','chatMessageId':'input-current'}
    graph=create_agent(model=Scripted(messages=iter([call(),AIMessage(content='已核对本轮信息。')])),tools=[wx_aidt_transition],middleware=[AidtTransitionRequired()])
    result=graph.invoke({'messages':[HumanMessage(content='核对本轮信息')]},{'configurable':{'run_control_callback':{'run_id':'run-current'}}})
    assert result['messages'][-1].content=='已核对本轮信息。'

def test_actual_async_agent_graph_checks_receipt_before_final():
    import asyncio
    from langchain.agents import create_agent
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langchain_core.messages import HumanMessage
    from langchain_core.tools import tool
    class Scripted(GenericFakeChatModel):
        def bind_tools(self, tools, **kwargs): return self
    @tool
    def wx_aidt_transition() -> dict:
        """Return the current run's authorized receipt."""
        return {'applied':True,'runId':'run-current','chatMessageId':'input-current'}
    graph=create_agent(model=Scripted(messages=iter([call(),AIMessage(content='本轮信息已核对。')])),tools=[wx_aidt_transition],middleware=[AidtTransitionRequired()])
    result=asyncio.run(graph.ainvoke({'messages':[HumanMessage(content='核对本轮信息')]},{'configurable':{'run_control_callback':{'run_id':'run-current'}}}))
    assert result['messages'][-1].content=='本轮信息已核对。'


@pytest.mark.parametrize(
    ("round_state", "expected"),
    [
        ({"phase": "choosing"}, "直接结束"),
        ({"phase": "review", "mode": "direct"}, "确认"),
        ({"phase": "review", "mode": "infer"}, "推测"),
    ],
)
def test_pending_round_reply_comes_from_receipt_before_model_stream(round_state, expected):
    import asyncio
    from langchain.agents import create_agent
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langchain_core.messages import HumanMessage
    from langchain_core.tools import tool

    wrong = "本轮已经结束。"

    class Scripted(GenericFakeChatModel):
        def bind_tools(self, tools, **kwargs):
            return self

    @tool
    def wx_aidt_transition() -> dict:
        """Return the bound round awaiting a student decision."""
        return {"applied": True, "runId": "run-current", "state": {"round": round_state}}

    graph = create_agent(
        model=Scripted(disable_streaming=True, messages=iter([call(), AIMessage(content=wrong)])),
        tools=[wx_aidt_transition],
        middleware=[AidtTransitionRequired()],
    )

    async def collect():
        return [
            (mode, data)
            async for mode, data in graph.astream(
                {"messages": [HumanMessage(content="我要结束本轮")]},
                {"configurable": {"run_control_callback": {"run_id": "run-current"}}},
                stream_mode=["values", "messages"],
            )
        ]

    events = asyncio.run(collect())
    final = [data for mode, data in events if mode == "values"][-1]["messages"][-1]
    assert isinstance(final, AIMessage)
    assert expected in final.content
    assert all(
        wrong not in str(data[0].content)
        for mode, data in events
        if mode == "messages"
    )
