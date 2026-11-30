"""DA-02 的反证套件（rubric D1/D4/D8/D10）。

纪律：写完门控立刻造反证（本仓九次「全绿但空转」）。每条断言先确认
「缺了对应配置时它会红」，才有资格相信它绿的时候说明了什么——
test_todo_tool_absent_without_middleware 就是那条反向对照。
"""
from __future__ import annotations

import re
import tomllib
from pathlib import Path

from langchain_core.language_models.fake_chat_models import FakeListChatModel

from deep_agent_service.harness import (
    TASK_CATEGORY_MULTI_STEP_HIGH_RISK,
    TASK_CATEGORY_MULTI_STEP_LOW_RISK,
    TASK_CATEGORY_NO_PLAN,
    TASK_MODE_MARKER,
    ExplicitBrowserNavigationMiddleware,
    PlanFirstToolChoiceMiddleware,
    TaskClassifierMiddleware,
    _classify_task_text,
    build_checkpointer,
    build_middleware,
)

SERVICE_ROOT = Path(__file__).resolve().parents[1]


def _tool_names(graph) -> set[str]:
    node = graph.nodes["tools"]
    bound = getattr(node, "bound", node)
    return set(getattr(bound, "tools_by_name", {}).keys())


def _fake_model():
    return FakeListChatModel(responses=["ok"])


def test_write_todos_present_with_harness_middleware():
    """D1：挂上 harness middleware 后，规划工具必须真实存在于编译图中。"""
    from deepagents import create_deep_agent

    graph = create_deep_agent(model=_fake_model(), middleware=build_middleware(_fake_model()))
    assert "write_todos" in _tool_names(graph)


def test_todo_tool_absent_without_middleware():
    """反向对照：0.7 起裸调用没有 write_todos——这正是基线 D1=0 的机械复现。

    如果未来某个版本把 TodoList 改回默认自带，这条会红，提醒我们移除冗余挂载
    并回评 rubric，而不是让「我们的配置」与「库的默认」悄悄叠加成两份。
    """
    from deepagents import create_deep_agent

    graph = create_deep_agent(model=_fake_model())
    assert "write_todos" not in _tool_names(graph)


def test_plan_first_tool_choice_middleware_wired_into_build_middleware():
    """DA-11（issue #2220 方案 B，重做见 issue #2417）：确定性 write_todos 强制必须
    真的接进生产 middleware 清单，不能只是定义了类却忘记挂——同 D1 基线那次
    "TodoListMiddleware 存在但没挂"的教训（见本文件模块注释）。行为细节（何时强制/
    何时不强制/同步异步两条路径）由
    `tests/golden/test_tc6_task_mode_plan_first_forced_write_todos.py` 用假模型跑
    完整 graph（含异步 `ainvoke()` 路径）断言，这里只看守"接线没被遗漏"。
    """
    mw = build_middleware(_fake_model())
    assert any(isinstance(m, PlanFirstToolChoiceMiddleware) for m in mw), (
        "PlanFirstToolChoiceMiddleware 必须出现在 build_middleware() 的返回列表里"
    )


def test_explicit_browser_navigation_middleware_wired_outside_task_classifier():
    """LangChain 首项是外层；浏览器路由必须先于分类器收窄工具。"""
    middleware = build_middleware(_fake_model())
    classifier_index = next(
        index for index, item in enumerate(middleware) if isinstance(item, TaskClassifierMiddleware)
    )
    browser_index = next(
        index
        for index, item in enumerate(middleware)
        if isinstance(item, ExplicitBrowserNavigationMiddleware)
    )
    assert browser_index + 1 == classifier_index


def test_task_mode_marker_matches_web_panel_literal():
    """DA-11（issue #2220 方案 B）：机械看守 TASK_MODE_MARKER 与 web 侧字面量不漂移。

    graph.py 的 SYSTEM_PROMPT 已经从 harness.py 导入这个常量（同一 Python 进程，
    单一事实源）。web 侧因跨语言边界仍是独立字面量——issue #2417 的幂等拼接修复把
    这句前缀从 `copilotkit-v2-panel-body.tsx` 收敛进 `apps/web/lib/copilotkit-v2-
    task-mode.ts` 的 `TASK_MODE_PREFIX`（单一事实源，面板组件不再直接持有这句字面
    量），这里改看后者——两边各写一份字面量正是本仓 AGENTS.md 点名的"同一事实不得
    声明在两处"反模式（五次真实漂移事故的成因）。这条测试就是那道机械门控：web 侧
    文案一旦改动（换措辞/做 i18n）导致不再包含 TASK_MODE_MARKER，这里必须先红，而
    不是任由 PlanFirstToolChoiceMiddleware 与 SYSTEM_PROMPT 的匹配同时静默失效、
    任务模式又退回 #2220 的空账本故障。
    """
    web_task_mode_lib = SERVICE_ROOT.parent / "web" / "lib" / "copilotkit-v2-task-mode.ts"
    assert web_task_mode_lib.is_file(), f"任务模式前缀单一事实源文件已不存在或已改名：{web_task_mode_lib}"
    content = web_task_mode_lib.read_text(encoding="utf-8")
    assert TASK_MODE_MARKER in content, (
        f"web 侧任务模式前缀文案已与 TASK_MODE_MARKER（{TASK_MODE_MARKER!r}）不一致——"
        "PlanFirstToolChoiceMiddleware 与 SYSTEM_PROMPT 都靠这个常量识别任务模式，"
        "web 侧文案改动必须同步更新 harness.py 的 TASK_MODE_MARKER"
    )


def _model_request(messages):  # noqa: ANN001, ANN201
    """构造一个够用的 `ModelRequest`：只有 `messages`/`tools` 会被
    `PlanFirstToolChoiceMiddleware.wrap_model_call` 读取，`model`/`state`/`runtime`
    随便填一个满足类型的占位值即可——这里不走真实 handler，只捕获传给它的 request。

    ⚠ 故意只挂 `write_todos`、不挂 `confirm_task_intent`——`_prepare_auto_classified_
    request`（issue #3455）在这种"配置漂移"形状下退回旧行为（只强制 write_todos），
    这正是本文件里手动 marker 路径（`PlanFirstToolChoiceMiddleware`，从未改过）与
    "confirm_task_intent 未挂载"防御分支两类既有测试共用这个 helper 仍然全绿的原因。
    真正测"两个工具都挂载时" widened 行为的用例改用下面的 `_model_request_with_hitl`。"""
    from langchain.agents.middleware import ModelRequest

    return ModelRequest(
        model=_fake_model(),
        messages=messages,
        tools=[{"name": "write_todos"}],
        state={"messages": messages},
    )


def _model_request_with_hitl(messages):  # noqa: ANN001, ANN201
    """同 `_model_request`，但同时挂 `write_todos` 与 `confirm_task_intent`——
    逐字对应生产环境 `build_middleware()`/`build_tools()` 拼出来的真实工具集合形状
    （issue #3455：生产环境两个工具确实都挂载，`_model_request` 那份"只挂
    write_todos"的精简集合会让 `_prepare_auto_classified_request` 走进"配置漂移"
    防御分支而不是它真正要测的那条路径）。"""
    from langchain.agents.middleware import ModelRequest

    return ModelRequest(
        model=_fake_model(),
        messages=messages,
        tools=[{"name": "write_todos"}, {"name": "confirm_task_intent"}],
        state={"messages": messages},
    )


def _browser_model_request(messages):  # noqa: ANN001, ANN201
    """生产路由所需的最小工具集合；handler 直接观察最终 ModelRequest。"""
    from langchain.agents.middleware import ModelRequest

    return ModelRequest(
        model=_fake_model(),
        messages=messages,
        tools=[
            {"name": "fetch_url"},
            {"name": "browser_navigate"},
            {"name": "browser_snapshot"},
            {"name": "write_todos"},
            {"name": "confirm_task_intent"},
        ],
        state={"messages": messages},
    )


def _browser_routing_middlewares():
    """取生产栈中会改 tool_choice/tools 的三层，并保留生产顺序。"""
    return [
        item
        for item in build_middleware(_fake_model())
        if isinstance(
            item,
            (
                PlanFirstToolChoiceMiddleware,
                ExplicitBrowserNavigationMiddleware,
                TaskClassifierMiddleware,
            ),
        )
    ]


def _capture_composed_browser_request(messages, *, asynchronous=False):  # noqa: ANN001, ANN201
    """用 LangChain 自己的 middleware 组合器捕获生产顺序下的最终 ModelRequest。"""
    import asyncio

    from langchain.agents.factory import (
        _chain_async_model_call_handlers,
        _chain_model_call_handlers,
    )
    from langchain.agents.middleware import ModelResponse
    from langchain_core.messages import AIMessage

    captured: dict = {}
    middleware = _browser_routing_middlewares()
    request = _browser_model_request(messages)

    if asynchronous:
        composed = _chain_async_model_call_handlers(
            [item.awrap_model_call for item in middleware]
        )

        async def handler(final_request):  # noqa: ANN001, ANN202
            captured["tool_choice"] = final_request.tool_choice
            captured["tools"] = [_tool.get("name") for _tool in final_request.tools]
            return ModelResponse(result=[AIMessage(content="stub")])

        assert composed is not None
        asyncio.run(composed(request, handler))
    else:
        composed = _chain_model_call_handlers([item.wrap_model_call for item in middleware])

        def handler(final_request):  # noqa: ANN001, ANN202
            captured["tool_choice"] = final_request.tool_choice
            captured["tools"] = [_tool.get("name") for _tool in final_request.tools]
            return ModelResponse(result=[AIMessage(content="stub")])

        assert composed is not None
        composed(request, handler)

    return captured


def test_production_middleware_chain_routes_original_t45_to_browser_sync_and_async(caplog):  # noqa: ANN001
    """回归复审发现的组合缺陷：分类器不得先移除 browser_navigate。"""
    from langchain_core.messages import HumanMessage

    messages = [
        HumanMessage(
            content=(
                "打开 https://zh.wikipedia.org/wiki/人工智能 并总结要点，"
                "并告诉我这个页面第一段的原话"
            )
        )
    ]
    expected = {"tool_choice": "browser_navigate", "tools": ["browser_navigate"]}
    assert _capture_composed_browser_request(messages) == expected
    assert _capture_composed_browser_request(messages, asynchronous=True) == expected
    assert "工具未挂载" not in caplog.text


def test_production_middleware_chain_preserves_manual_task_mode_behavior():
    """手动任务模式由原有规划层处理，不能被浏览器路由改成直接导航。"""
    from langchain_core.messages import HumanMessage

    messages = [
        HumanMessage(content=f"{TASK_MODE_MARKER}：打开 https://example.com 并总结")
    ]
    expected = {
        "tool_choice": "required",
        "tools": ["write_todos", "confirm_task_intent"],
    }
    assert _capture_composed_browser_request(messages) == expected
    assert _capture_composed_browser_request(messages, asynchronous=True) == expected


def test_production_middleware_chain_restores_full_tools_after_navigation():
    """导航结束后的下一次模型调用可直接 snapshot/click/截图，不被规划层再次收窄。"""
    from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

    messages = [
        HumanMessage(
            content=(
                "打开 https://zh.wikipedia.org/wiki/人工智能 并总结要点，"
                "并告诉我这个页面第一段的原话"
            )
        ),
        AIMessage(
            content="",
            tool_calls=[
                {
                    "id": "nav-1",
                    "name": "browser_navigate",
                    "args": {"url": "https://zh.wikipedia.org/wiki/人工智能"},
                }
            ],
        ),
        ToolMessage(content="page opened", tool_call_id="nav-1"),
    ]
    expected = {
        "tool_choice": None,
        "tools": [
            "fetch_url",
            "browser_navigate",
            "browser_snapshot",
            "write_todos",
            "confirm_task_intent",
        ],
    }
    assert _capture_composed_browser_request(messages) == expected
    assert _capture_composed_browser_request(messages, asynchronous=True) == expected


def test_explicit_open_url_forces_browser_navigate_for_original_t45_request():
    """#3582：用原始 T45 请求验证传给模型的真实工具选择，而非只查提示词。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [
        HumanMessage(
            content=(
                "打开 https://zh.wikipedia.org/wiki/人工智能 并总结要点，"
                "并告诉我这个页面第一段的原话"
            )
        )
    ]
    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        captured["tools"] = [_tool.get("name") for _tool in request.tools]
        return AIMessage(content="stub")

    ExplicitBrowserNavigationMiddleware().wrap_model_call(_browser_model_request(messages), handler)

    assert captured == {
        "tool_choice": "browser_navigate",
        "tools": ["browser_navigate"],
    }


def test_explicit_open_url_forces_browser_navigate_on_async_runtime():
    """langgraph dev 使用异步入口；它必须与同步入口采用同一确定性路由。"""
    import asyncio

    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="打开 https://zh.wikipedia.org/wiki/人工智能 并总结")]
    captured: dict = {}

    async def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        captured["tools"] = [_tool.get("name") for _tool in request.tools]
        return AIMessage(content="stub")

    asyncio.run(
        ExplicitBrowserNavigationMiddleware().awrap_model_call(
            _browser_model_request(messages), handler
        )
    )
    assert captured == {
        "tool_choice": "browser_navigate",
        "tools": ["browser_navigate"],
    }


def test_ordinary_research_url_keeps_fetch_url_available_without_forcing_browser():
    """普通来源调研不应被 #3582 扩成浏览器高风险授权。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="调研 https://example.com/report 的主要观点并与行业数据比较")]
    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        captured["tools"] = [_tool.get("name") for _tool in request.tools]
        return AIMessage(content="stub")

    ExplicitBrowserNavigationMiddleware().wrap_model_call(_browser_model_request(messages), handler)

    assert captured["tool_choice"] is None
    assert captured["tools"] == [
        "fetch_url",
        "browser_navigate",
        "browser_snapshot",
        "write_todos",
        "confirm_task_intent",
    ]


def test_explicit_browser_route_only_forces_first_navigation_in_current_user_turn():
    """导航完成后恢复全工具集，让模型继续 snapshot/click/总结。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [
        HumanMessage(content="打开 https://example.com 并截图"),
        AIMessage(
            content="",
            tool_calls=[
                {
                    "id": "nav-1",
                    "name": "browser_navigate",
                    "args": {"url": "https://example.com"},
                }
            ],
        ),
    ]
    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        captured["tools"] = [_tool.get("name") for _tool in request.tools]
        return AIMessage(content="stub")

    ExplicitBrowserNavigationMiddleware().wrap_model_call(_browser_model_request(messages), handler)

    assert captured["tool_choice"] is None
    assert captured["tools"] == [
        "fetch_url",
        "browser_navigate",
        "browser_snapshot",
        "write_todos",
        "confirm_task_intent",
    ]


def test_negated_open_url_does_not_trigger_browser_authorization():
    """“不要打开”不能因包含关键词而触发高风险浏览器授权。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="不要打开 https://example.com，只解释这个 URL 的结构")]
    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    ExplicitBrowserNavigationMiddleware().wrap_model_call(_browser_model_request(messages), handler)
    assert captured["tool_choice"] is None


def test_english_negated_browser_open_does_not_trigger_authorization():
    """英文“don't use a browser to open”同样必须保持非浏览器路径。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [
        HumanMessage(
            content="Don't use a browser to open https://example.com; just explain the URL."
        )
    ]
    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    ExplicitBrowserNavigationMiddleware().wrap_model_call(_browser_model_request(messages), handler)
    assert captured["tool_choice"] is None


def test_manual_task_mode_keeps_plan_first_contract_for_explicit_url():
    """手动任务模式是更明确的用户选择，浏览器路由不能跳过计划确认。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [
        HumanMessage(content=f"{TASK_MODE_MARKER}：打开 https://example.com 并总结")
    ]
    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    ExplicitBrowserNavigationMiddleware().wrap_model_call(_browser_model_request(messages), handler)
    assert captured["tool_choice"] is None


def test_new_task_mode_turn_is_forced_again_after_earlier_completed_plan_in_same_thread():
    """PR #2410 review finding①：更早一次任务已经调用过 write_todos 不应该永久
    关闭后续新任务模式请求的强制——首版实现按"本次 run 整份 transcript 里
    write_todos 有没有出现过"判断，长线程/多轮对话里一旦任何一次任务用过
    write_todos，同一线程后续所有新任务模式请求都不会再被强制。判断窗口必须
    收窄到"最新一条人类消息之后"，不是"整份历史"。"""
    from langchain_core.messages import AIMessage, HumanMessage

    older_turn = [
        HumanMessage(content=f"{TASK_MODE_MARKER}：第一个任务"),
        AIMessage(content="", tool_calls=[{"id": "1", "name": "write_todos", "args": {"todos": []}}]),
        AIMessage(content="第一个任务的计划已完成"),
    ]
    newer_human = HumanMessage(content=f"{TASK_MODE_MARKER}：第二个、完全不同的任务")
    messages = [*older_turn, newer_human]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    PlanFirstToolChoiceMiddleware().wrap_model_call(_model_request(messages), handler)

    assert captured["tool_choice"] == "write_todos", (
        "更早一轮任务已经调用过 write_todos 不应该抑制新一轮任务模式请求的强制；"
        f"实际 tool_choice={captured.get('tool_choice')!r}"
    )


def test_ordinary_turn_not_falsely_forced_by_stale_marker_earlier_in_thread():
    """PR #2410 review finding①（反向场景）：任务模式判据只应该看**最新一条人类
    消息**——summarization 裁掉旧的 write_todos 工具调用之后，如果仍然拿"历史里
    出现过标记"当判据，一条完全普通的后续提问会被误判成任务模式并被强制。这里
    故意让 AIMessage 不含 write_todos 工具调用（模拟那次调用已被裁剪），验证
    判据看的是"最新人类消息里有没有标记"而不是"历史某处有没有出现过标记"。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [
        HumanMessage(content=f"{TASK_MODE_MARKER}：第一个任务"),
        AIMessage(content="第一个任务的计划已完成"),  # 模拟 write_todos 那次调用已被 summarization 裁掉
        HumanMessage(content="顺便问一下，今天星期几"),  # 完全普通的后续提问，不含标记
    ]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    PlanFirstToolChoiceMiddleware().wrap_model_call(_model_request(messages), handler)

    assert captured["tool_choice"] is None, (
        "最新一条人类消息没有任务模式标记时绝不能被强制，即使更早的历史里出现过——"
        f"实际 tool_choice={captured.get('tool_choice')!r}"
    )


def test_summarization_settings_pinned():
    """D8：trigger/keep 显式固定，不吃库默认（升级时默认值漂移不得改变上下文策略）。"""
    mw = build_middleware(_fake_model())
    summarizer = next(m for m in mw if type(m).__name__ == "SummarizationMiddleware")
    assert summarizer.trigger == ("tokens", 60000)
    assert summarizer.keep == ("messages", 20)
    # DA-09（#2051）：这一项此前吃库默认 4000，被 TC-4 抓出来是「静默丢弃老内容」的
    # 真原因（一次压缩丢四万多 token，只有最后 4000 进摘要器）。钉成与触发线同值，
    # 理由见 harness.py 的注释；把它改回小值会让 D8 悄悄退回「只有截断」。
    assert summarizer.trim_tokens_to_summarize == 60000, (
        "摘要输入预算必须覆盖一次压缩可能丢掉的全部内容，否则老内容根本进不了摘要"
    )


def test_precompletion_checklist_uses_official_middleware():
    """D7 退出前自检：用的是 deepagents 官方 `RubricMiddleware`，不是自建私有件。

    上游核实（2026-08-25，读 .venv 里锁定的 0.7.6 源码）：langchain 的 middleware
    导出里没有 completion/checklist 语义的件；deepagents 公开导出的
    `RubricMiddleware` 语义逐字对应「本来要结束时先对照清单评一遍，不合格就带着
    差距说明跳回模型」。这条断言同时是升级看守：哪天它从 `deepagents` 消失，
    这里当场红，而不是我们悄悄换成手写 hack。
    """
    from deepagents import RubricMiddleware

    from deep_agent_service.harness import RUBRIC_MAX_ITERATIONS

    mw = build_middleware(_fake_model())
    rubric = next((m for m in mw if isinstance(m, RubricMiddleware)), None)
    assert rubric is not None, "退出前自检必须挂在 middleware 栈上"
    # max_iterations 显式钉死（库默认 3），同 trigger/keep 的纪律。
    assert rubric.max_iterations == RUBRIC_MAX_ITERATIONS == 2


def test_precompletion_checklist_seed_is_unconditional(monkeypatch):
    """Phase 14 F02（R6）：默认清单的播种此前由 `DEEP_AGENT_PRECOMPLETION_CHECKLIST=1`
    这个灰度开关控制，验证稳定后按 R6 要求默认开启且开关本身移除——现在无论环境变量
    是否设置，播种件都必须出现，且排在 `RubricMiddleware` 之前（before_agent 按列表
    顺序串）。
    """
    from deep_agent_service.harness import build_precompletion_middleware

    monkeypatch.delenv("DEEP_AGENT_PRECOMPLETION_CHECKLIST", raising=False)
    mw = [type(m).__name__ for m in build_precompletion_middleware(_fake_model())]
    # issue #2836：挂的是子类 CurrentTurnRubricMiddleware（仍是 RubricMiddleware 实例，
    # 见 test_current_turn_rubric_*），顺序不变。
    assert mw == ["_DefaultCompletionChecklistMiddleware", "CurrentTurnRubricMiddleware"], (
        f"播种件必须无条件出现且排在 RubricMiddleware 之前，实际 {mw}"
    )


def test_default_checklist_does_not_override_caller_rubric():
    """播种只在调用方没给 rubric 时发生——`rubric` 是库声明的公开 I/O 字段，
    调用方传了自己的判据，我们不能用默认清单把它盖掉。"""
    from deep_agent_service.harness import (
        DEFAULT_COMPLETION_CHECKLIST,
        _DefaultCompletionChecklistMiddleware,
    )

    seeder = _DefaultCompletionChecklistMiddleware()
    assert seeder.before_agent({}, None) == {"rubric": DEFAULT_COMPLETION_CHECKLIST}
    assert seeder.before_agent({"rubric": "调用方自己的判据"}, None) is None


def test_checkpointer_none_without_dsn(monkeypatch):
    """D4 分环境：平台托管（无 DSN）时图上不带 checkpointer——带了会 GraphLoadError，
    见 guided_research_graph.py:226 的原始实测记录。"""
    monkeypatch.delenv("DEEP_AGENT_CHECKPOINT_DB", raising=False)
    assert build_checkpointer() is None


def test_checkpointer_fails_closed_on_bad_dsn(monkeypatch):
    """D4 fail-closed：DSN 设了但连不上必须在建图时炸，不许静默降级成无持久化。"""
    monkeypatch.setenv("DEEP_AGENT_CHECKPOINT_DB", "postgresql://nobody@127.0.0.1:1/void")
    import pytest

    with pytest.raises(Exception):
        build_checkpointer()


def test_version_floor_matches_lock():
    """D10：pyproject 地板与 uv.lock 锁定版本的 major.minor 必须一致。

    基线时地板 >=0.0.5、锁 0.7.6，差 15 个 minor——按地板装到的是另一个库。
    这条测试就是 backlog 承诺的「CI 门」：deep-agent-service 的测试在门控链上，
    地板漂移当场红，不需要新的 CI 配置。
    """
    pyproject = tomllib.loads((SERVICE_ROOT / "pyproject.toml").read_text())
    floor_spec = next(d for d in pyproject["project"]["dependencies"] if d.startswith("deepagents"))
    m = re.search(r">=(\d+)\.(\d+)", floor_spec)
    assert m, f"deepagents 依赖必须写明 >=major.minor 地板：{floor_spec}"
    floor = (int(m.group(1)), int(m.group(2)))

    lock_text = (SERVICE_ROOT / "uv.lock").read_text()
    lm = re.search(r'\[\[package\]\]\nname = "deepagents"\nversion = "(\d+)\.(\d+)\.', lock_text)
    assert lm, "uv.lock 里找不到 deepagents 锁定版本"
    locked = (int(lm.group(1)), int(lm.group(2)))

    assert floor == locked, (
        f"pyproject 地板 {floor} != uv.lock 锁定 {locked}——按地板安装会装到不同 minor 的库；"
        "升级 lock 时必须同步提地板（反之亦然）。"
    )


# ── DA-07（rubric D6）：人在环中断 + 恢复的活体反证（进程内真图，MemorySaver）──


def _hitl_graph(monkeypatch, *, calls: list[str] | None = None):  # noqa: ANN001, ARG001 -- 保留签名，调用方仍传入夹具
    """带 interrupt_on 的真编译图。模型是脚本化假模型：第一轮发起 `call_skill`
    调用（`build_interrupt_on()` 固定清单里的四个工具名之一，Phase 14 F02 起不再
    可配置），第二轮直接作答——这样中断/恢复的全链路不需要任何网络或凭据。

    `calls`：传入一个列表时，`call_skill` 每次真实执行都会把收到的 payload
    追加进去——reject/edit 测试靠这份记录断言「有没有真的跑」「跑的是谁的参数」，
    不是只看消息文本（消息断言 + 副作用记录双证，同 test_tool_call_limit_injects_correction
    的纪律）。"""
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langchain_core.messages import AIMessage
    from langchain_core.tools import tool
    from langgraph.checkpoint.memory import MemorySaver

    from deepagents import create_deep_agent
    from deep_agent_service.harness import build_interrupt_on

    sink = calls if calls is not None else []

    @tool
    def call_skill(payload: str) -> str:
        """A tool that must not run without approval."""
        sink.append(payload)
        return f"EXECUTED:{payload}"

    class ScriptedToolCallingModel(GenericFakeChatModel):
        """GenericFakeChatModel 的基类 bind_tools 抛 NotImplementedError（实测）——
        deepagents 建图时要 bind 全套 harness 工具。脚本已定死要发什么调用，
        bind 在这里就是个 no-op：返回自身即可。"""

        def bind_tools(self, tools, **kwargs):  # noqa: ANN001, ANN003
            return self

    model = ScriptedToolCallingModel(messages=iter([
        AIMessage(content="", tool_calls=[{"id": "c1", "name": "call_skill", "args": {"payload": "x"}}]),
        AIMessage(content="done after approval"),
    ]))
    return create_deep_agent(
        model=model,
        tools=[call_skill],
        interrupt_on=build_interrupt_on(),
        checkpointer=MemorySaver(),
    )


def test_hitl_interrupts_before_sensitive_tool(monkeypatch):
    """D6 正向：列入 DEEP_AGENT_HITL_TOOLS 的工具调用前，run 必须停在 interrupt——
    工具没有执行（消息里没有 EXECUTED），状态里挂着待裁决的中断。"""
    graph = _hitl_graph(monkeypatch)
    config = {"configurable": {"thread_id": "hitl-1"}}
    result = graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    assert "__interrupt__" in result, "run 应停在 interrupt 等人裁决"
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert not any("EXECUTED" in t for t in texts), "工具在批准前绝不能执行"


def test_hitl_resume_approve_runs_tool(monkeypatch):
    """D6 恢复：Command(resume=[approve]) 后工具真实执行、run 走到终稿。"""
    from langgraph.types import Command

    graph = _hitl_graph(monkeypatch)
    config = {"configurable": {"thread_id": "hitl-2"}}
    graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    # resume 形状是 {"decisions": [...]}，不是裸列表——0.7.6 的
    # HumanInTheLoopMiddleware.after_model 源码实测（interrupt(...)["decisions"]），
    # 传裸列表会 TypeError。这条注释就是那次红的存档。
    result = graph.invoke(Command(resume={"decisions": [{"type": "approve"}]}), config)
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert any("EXECUTED:x" in t for t in texts), "批准后工具必须真实执行"
    assert "__interrupt__" not in result


def test_hitl_resume_reject_tool_not_executed(monkeypatch):
    """D6 拒绝：Command(resume=[reject]) 后被拒的工具调用绝不能真实执行，
    run 必须优雅收尾（走到终稿的 AIMessage，不是挂死或裸异常）——不是只看
    消息文本里没有 EXECUTED，副作用计数（call_skill 的调用次数）必须是 0，
    这才是「没有真实执行」的硬证据。

    langchain 0.7.6 HumanInTheLoopMiddleware._process_decision 源码实测
    （human_in_the_loop.py）：reject 分支把原始 tool_call 连同一条
    status="error" 的合成 ToolMessage 一起放回状态——进程内实测（本注释旁的
    反证）确认 ToolNode 遇到已有匹配 tool_call_id 的 ToolMessage 时不会重跑，
    call_skill 真实调用次数钉在 0。"""
    from langgraph.types import Command

    calls: list[str] = []
    graph = _hitl_graph(monkeypatch, calls=calls)
    config = {"configurable": {"thread_id": "hitl-reject"}}
    graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    result = graph.invoke(Command(resume={"decisions": [{"type": "reject"}]}), config)

    assert calls == [], f"被拒绝的工具绝不能真实执行，实际记录到调用 {calls}"
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert not any("EXECUTED" in t for t in texts), "拒绝后消息里不该出现工具执行结果"
    assert any("rejected" in t.lower() for t in texts), "必须有明确的拒绝通告，不是静默丢弃"
    assert "__interrupt__" not in result, "拒绝后 run 必须走到终稿，不能停在半途"
    assert any(getattr(m, "content", "") == "done after approval" for m in result["messages"]), (
        "run 必须优雅收尾到脚本的下一轮回答，不是挂死或裸异常"
    )


# ── #2252：三个具名虚拟工具的真编译图反证（build_tools() 注册 + interrupt_on 真中断）──
#
# 与上面 `_hitl_graph`（合成的 `call_skill`）不同，这里用的是
# `deep_agent_service.tools.build_tools()` 真实注册的
# `confirm_task_intent`/`fill_run_params`/`choose_execution_option`——证明的不是
# "HumanInTheLoopMiddleware 机制通"（那件事上面已经证过），而是"这三个具名工具
# 真的在 `tools` 列表里、真的会被真实图拦下、真的能用 resume 载荷推进"，也就是
# #2252 判定"永远不会被触发"这件事已经被堵上。


def _named_tool_graph(monkeypatch, tool_name: str, proposed_args: dict):  # noqa: ARG001 -- 保留签名，调用方仍传入夹具
    """带 `build_interrupt_on()`（Phase 14 F02 起固定返回四个工具名，`tool_name`
    必须是其中之一）+ `build_tools()`（真实注册的三个 #2252 工具，连同既有的
    `list_org_skills`/`call_skill`）的真编译图。脚本化模型第一轮提议对指定工具的
    调用，第二轮直接作答。"""
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langchain_core.messages import AIMessage
    from langgraph.checkpoint.memory import MemorySaver

    from deepagents import create_deep_agent
    from deep_agent_service.harness import DEFAULT_HITL_TOOL_NAMES, build_interrupt_on
    from deep_agent_service.tools import build_tools

    assert tool_name in DEFAULT_HITL_TOOL_NAMES, (
        f"{tool_name} 不在 build_interrupt_on() 的固定清单里，测试对不上真实默认值"
    )

    class ScriptedToolCallingModel(GenericFakeChatModel):
        def bind_tools(self, tools, **kwargs):  # noqa: ANN001, ANN003
            return self

    model = ScriptedToolCallingModel(messages=iter([
        AIMessage(content="", tool_calls=[{"id": "c1", "name": tool_name, "args": proposed_args}]),
        AIMessage(content="done after decision"),
    ]))
    tools = build_tools(model)
    assert tool_name in {t.name for t in tools}, f"{tool_name} 必须真实存在于 build_tools() 返回的工具列表里"
    return create_deep_agent(
        model=model,
        tools=tools,
        interrupt_on=build_interrupt_on(),
        checkpointer=MemorySaver(),
    )


def test_confirm_task_intent_registered_and_interrupts(monkeypatch):
    """`confirm_task_intent` 真实注册进 `tools`，且列入 `DEEP_AGENT_HITL_TOOLS` 后
    模型一发起调用 run 就真的停在 interrupt——这正是 #2252 报告"模型没有东西可调用，
    三张卡片永远不会被触发"的反面：现在模型有东西可调用，且真的会被拦下。"""
    graph = _named_tool_graph(
        monkeypatch,
        "confirm_task_intent",
        {"requestId": "req-1", "understanding": "生成复盘", "assumptions": ["a", "b"]},
    )
    config = {"configurable": {"thread_id": "confirm-interrupt"}}
    result = graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    assert "__interrupt__" in result, "confirm_task_intent 必须在真实图里真的触发中断"
    interrupt_payload = str(result["__interrupt__"])
    assert "confirm_task_intent" in interrupt_payload
    assert "生成复盘" in interrupt_payload


def test_confirm_task_intent_resume_approve_uses_original_understanding(monkeypatch):
    from langgraph.types import Command

    graph = _named_tool_graph(
        monkeypatch,
        "confirm_task_intent",
        {"requestId": "req-1", "understanding": "生成复盘", "assumptions": ["同比", "截至7月底"]},
    )
    config = {"configurable": {"thread_id": "confirm-approve"}}
    graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    result = graph.invoke(Command(resume={"decisions": [{"type": "approve"}]}), config)
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert any("用户已确认对任务的理解：生成复盘" in t for t in texts)


def test_confirm_task_intent_resume_edit_uses_edited_assumptions_only(monkeypatch):
    """前端只会带回 `{assumptions}`（`ConfirmIntentDecision.editedArgs`，无
    `understanding`/`requestId`）——真实图上 resume 的是这个精简形状，不是完整原始参数。"""
    from langgraph.types import Command

    graph = _named_tool_graph(
        monkeypatch,
        "confirm_task_intent",
        {"requestId": "req-1", "understanding": "生成复盘", "assumptions": ["同比", "截至7月底"]},
    )
    config = {"configurable": {"thread_id": "confirm-edit"}}
    graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    result = graph.invoke(
        Command(resume={"decisions": [{
            "type": "edit",
            "edited_action": {"name": "confirm_task_intent", "args": {"assumptions": ["环比", "只看付费渠道"]}},
        }]}),
        config,
    )
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert any("用户修改了假设为：环比；只看付费渠道" in t for t in texts)


def test_fill_run_params_registered_and_interrupts(monkeypatch):
    graph = _named_tool_graph(
        monkeypatch,
        "fill_run_params",
        {"requestId": "req-2", "fields": [
            {"name": "region", "label": "地区", "aiGuess": "华东", "rationale": "上次提到过", "required": True, "currentValue": None},
        ]},
    )
    config = {"configurable": {"thread_id": "fill-interrupt"}}
    result = graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    assert "__interrupt__" in result, "fill_run_params 必须在真实图里真的触发中断"
    assert "fill_run_params" in str(result["__interrupt__"])


def test_fill_run_params_resume_edit_uses_name_value_pairs_only(monkeypatch):
    """前端 `full-rerun` 分支只带回 `{fields:[{name,value}]}`
    （`planFillParamsResume` 的 `resume-with-edits`），不是完整 `ParamField`。"""
    from langgraph.types import Command

    graph = _named_tool_graph(
        monkeypatch,
        "fill_run_params",
        {"requestId": "req-2", "fields": [
            {"name": "region", "label": "地区", "aiGuess": "华东", "rationale": "上次提到过", "required": True, "currentValue": None},
        ]},
    )
    config = {"configurable": {"thread_id": "fill-edit"}}
    graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    result = graph.invoke(
        Command(resume={"decisions": [{
            "type": "edit",
            "edited_action": {"name": "fill_run_params", "args": {"fields": [{"name": "region", "value": "华南"}]}},
        }]}),
        config,
    )
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert any("region='华南'" in t for t in texts)


def test_choose_execution_option_registered_and_interrupts(monkeypatch):
    graph = _named_tool_graph(
        monkeypatch,
        "choose_execution_option",
        {"requestId": "req-3", "options": [
            {"optionId": "opt-1", "title": "方案A", "effort": "低", "timeToValue": "1周", "expectedReturn": "小幅提升"},
            {"optionId": "opt-2", "title": "方案B", "effort": "高", "timeToValue": "1月", "expectedReturn": "大幅提升"},
        ]},
    )
    config = {"configurable": {"thread_id": "choose-interrupt"}}
    result = graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    assert "__interrupt__" in result, "choose_execution_option 必须在真实图里真的触发中断"
    assert "choose_execution_option" in str(result["__interrupt__"])


def test_choose_execution_option_resume_edit_selected_option_id_only(monkeypatch):
    """`choose_execution_option` 没有 approve 分支——唯一真正会重新调用工具的路径是
    `edit`，且只带回 `{selectedOptionId}`（`ChooseOptionDecision.editedArgs`）——**实测**：
    真编译图 resume 时 `edited_action.args` 就是这个精简载荷本身，`options` 不会跟着
    一起送回来，所以工具只能按 id 原样回显（与 `test_tools.py` 的
    `test_choose_execution_option_without_options_falls_back_to_the_raw_id` 同一事实，
    这里是它在真图 resume 路径上的反证）。"""
    from langgraph.types import Command

    graph = _named_tool_graph(
        monkeypatch,
        "choose_execution_option",
        {"requestId": "req-3", "options": [
            {"optionId": "opt-1", "title": "方案A", "effort": "低", "timeToValue": "1周", "expectedReturn": "小幅提升"},
            {"optionId": "opt-2", "title": "方案B", "effort": "高", "timeToValue": "1月", "expectedReturn": "大幅提升"},
        ]},
    )
    config = {"configurable": {"thread_id": "choose-edit"}}
    graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    result = graph.invoke(
        Command(resume={"decisions": [{
            "type": "edit",
            "edited_action": {"name": "choose_execution_option", "args": {"selectedOptionId": "opt-2"}},
        }]}),
        config,
    )
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert any("opt-2" in t for t in texts)


def test_choose_execution_option_reject_never_re_invokes_the_tool(monkeypatch):
    """`reject` 是「都不要」的逃生口——run 必须优雅收尾，工具绝不能带着模型最初提议的
    参数被重新执行（`ChooseOptionDecision` 判别联合根本没有 approve 分支）。"""
    from langgraph.types import Command

    graph = _named_tool_graph(
        monkeypatch,
        "choose_execution_option",
        {"requestId": "req-3", "options": [
            {"optionId": "opt-1", "title": "方案A", "effort": "低", "timeToValue": "1周", "expectedReturn": "小幅提升"},
        ]},
    )
    config = {"configurable": {"thread_id": "choose-reject"}}
    graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    result = graph.invoke(Command(resume={"decisions": [{"type": "reject"}]}), config)
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert not any("方案A" in t for t in texts), "拒绝后不能出现工具真实执行的确认文案"
    assert "__interrupt__" not in result, "拒绝后 run 必须走到终稿"


def test_hitl_resume_edit_uses_edited_args(monkeypatch):
    """D6 改参数放行：这条能力存在的核心价值——人改过的参数必须是实际执行时
    用的参数，不是模型原始提议的参数。

    resume 形状实测（HumanInTheLoopMiddleware._process_decision，edit 分支）：
    `Command(resume={"decisions": [{"type": "edit", "edited_action":
    {"name": <工具名>, "args": <完整参数 dict，不是 patch>}}]})`——`edited_action`
    直接构成新的 ToolCall(name=edited_action["name"], args=edited_action["args"])，
    args 整体替换而非合并，这与 apps/api 侧 #1848 实测的字段命名
    （edited_action.name / edited_action.args，args 是完整对象）一致，
    这里以 deep-agent-service 自己对 langchain.agents.middleware 的 inspect
    结果为准。"""
    from langgraph.types import Command

    calls: list[str] = []
    graph = _hitl_graph(monkeypatch, calls=calls)
    config = {"configurable": {"thread_id": "hitl-edit"}}
    graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    result = graph.invoke(
        Command(resume={"decisions": [{
            "type": "edit",
            "edited_action": {"name": "call_skill", "args": {"payload": "edited-by-human"}},
        }]}),
        config,
    )

    assert calls == ["edited-by-human"], (
        f"实际执行必须用人改过的参数，模型原始提议是 payload='x'，实际记录到 {calls}"
    )
    texts = [str(getattr(m, "content", "")) for m in result.get("messages", [])]
    assert any("EXECUTED:edited-by-human" in t for t in texts), "工具结果必须体现改过的参数"
    assert not any("EXECUTED:x" in t for t in texts), "模型原始提议的参数绝不能被执行"
    assert "__interrupt__" not in result


def test_hitl_on_by_default_with_fixed_tool_set():
    """Phase 14 F02（R6）：`DEEP_AGENT_HITL_TOOLS` 这个灰度开关已移除，
    `build_interrupt_on()` 现在无条件返回固定的四工具清单，不再受环境变量影响。

    issue #2767：`call_skill` 这一项从 2026-09 起不再是裸 `True`——它按目标 skill
    的风险等级决定要不要 interrupt（见 `_call_skill_requires_hitl`），所以这里只
    断言另外三个具名虚拟工具仍是无条件 `True`，`call_skill` 单独断言其形状（下面
    `test_call_skill_interrupt_on_is_conditional_by_skill` 断言其真实行为）。"""
    from deep_agent_service.harness import DEFAULT_HITL_TOOL_NAMES, build_interrupt_on

    result = build_interrupt_on()
    assert DEFAULT_HITL_TOOL_NAMES == (
        "call_skill",
        "confirm_task_intent",
        "fill_run_params",
        "choose_execution_option",
    )
    for name in DEFAULT_HITL_TOOL_NAMES:
        if name == "call_skill":
            continue
        assert result[name] is True, f"{name} 应仍是无条件 True"
    assert result["call_skill"] is not True, "call_skill 应已改为带 when 谓词的 InterruptOnConfig"
    assert callable(result["call_skill"]["when"])
    assert result["call_skill"]["allowed_decisions"] == ["approve", "edit", "reject", "respond"], (
        "allowed_decisions 必须与库对 `True` 的默认展开逐字相同，只是要素显式写出——"
        "否则四选一裁决的可用决策集会在这一项工具上悄悄收窄"
    )


def test_call_skill_interrupt_on_is_conditional_by_skill():
    """issue #2767 —— `_call_skill_requires_hitl` 三种输入形状的真实行为，直接调用
    这个谓词（不需要真编译图）：
    - `configurable` 缺 `hitl_skill_names` 键 ⇒ True（fail-closed，老网关/未投影
      时行为与本 feature 之前逐字相同）；
    - 键存在且目标 skill 在名单内 ⇒ True；
    - 键存在但目标 skill 不在名单内（含名单为空数组）⇒ False——真正被放行的分支。
    """
    from langgraph.prebuilt.tool_node import ToolCallRequest

    from deep_agent_service.harness import _call_skill_requires_hitl

    def request(skill_stable_name: str | None, name_field: str) -> ToolCallRequest:
        args = {} if skill_stable_name is None else {name_field: skill_stable_name}
        return ToolCallRequest(
            tool_call={"id": "c1", "name": "call_skill", "args": args, "type": "tool_call"},
            tool=None,
            state={"messages": []},
            runtime=None,
        )

    import deep_agent_service.harness as harness_module

    def call(configurable: dict, skill_stable_name: str | None, name_field: str = "skill_stable_name") -> bool:
        original = harness_module.get_config
        harness_module.get_config = lambda: {"configurable": configurable}
        try:
            return harness_module._call_skill_requires_hitl(request(skill_stable_name, name_field))
        finally:
            harness_module.get_config = original

    assert call({}, "pdf-create") is True, "键缺席必须 fail-closed 成 True"
    assert call({"hitl_skill_names": ["send-report"]}, "pdf-create") is False, (
        "目标 skill 不在名单内必须放行（False）——这正是 pdf-create 不再弹审批的机制"
    )
    assert call({"hitl_skill_names": []}, "pdf-create") is False, "空名单同样是『没有 L2 skill』"
    assert call({"hitl_skill_names": ["pdf-create"]}, "pdf-create") is True, "目标 skill 在名单内必须仍然 interrupt"
    assert call({"hitl_skill_names": ["pdf-create"]}, None) is True
    assert call({"hitl_skill_names": []}, "   ") is True
    # Compatibility with accepted tool argument spelling must not vary by tier.
    for name_field in ("skill", "skill_name", "name"):
        assert call({"hitl_skill_names": ["pdf-create"]}, "pdf-create", name_field) is True
        assert call({"hitl_skill_names": []}, "pdf-create", name_field) is False
    assert call({"hitl_skill_names": "not-a-list"}, "pdf-create") is True, "形状不对按最保守处理"


# ── DA-08（rubric D8②）：大工具结果驱逐到虚拟文件系统的活体反证 ──


def _offload_graph(payload_chars: int, monkeypatch=None, evict_tokens: int = 1000):
    """驱逐阈值通过 `KERNEL_DEEP_AGENT_TOOL_EVICT_TOKENS` 显式压到 1000（默认已是 8000），
    让 8000 字符的探针稳定越线——测的是"越线就驱逐"这条机制，不是默认值本身。"""
    if monkeypatch is not None:
        monkeypatch.setenv("KERNEL_DEEP_AGENT_TOOL_EVICT_TOKENS", str(evict_tokens))
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langchain_core.messages import AIMessage
    from langchain_core.tools import tool

    from deepagents import create_deep_agent
    from deep_agent_service.harness import build_middleware

    @tool
    def probe_tool() -> str:
        """Returns a payload of a controlled size."""
        return "X" * payload_chars

    class ScriptedModel(GenericFakeChatModel):
        def bind_tools(self, tools, **kwargs):  # noqa: ANN001, ANN003
            return self

    model = ScriptedModel(messages=iter([
        AIMessage(content="", tool_calls=[{"id": "c1", "name": "probe_tool", "args": {}}]),
        AIMessage(content="done"),
    ]))
    return create_deep_agent(model=model, tools=[probe_tool], middleware=build_middleware(model))


def test_large_tool_result_evicted_to_file(monkeypatch):
    """超过阈值（env 压到 1000 token ≈ 4KB）的工具输出必须被驱逐：正文只留文件引用，
    完整内容一字不丢地落在 state files——两半都断言，缺一半就是丢数据。"""
    out = _offload_graph(payload_chars=8000, monkeypatch=monkeypatch).invoke({"messages": [{"role": "user", "content": "go"}]})
    tool_msgs = [m for m in out["messages"] if type(m).__name__ == "ToolMessage"]
    assert len(tool_msgs) == 1
    body = str(tool_msgs[0].content)
    # 驱逐后的正文 = 文件引用 + 一段截断预览（实测 ~1600 字符）。断言口径：
    # 本体绝大部分已搬走（正文远小于 8000）且引用在场——不断言"一个 X 都没有"，
    # 预览是设计行为，帮模型不用 read_file 就知道结果大概长什么样。
    assert len(body) < 4000, f"正文应远小于本体（实际 {len(body)}）——驱逐没生效"
    assert "/large_tool_results/" in body, "正文必须留下文件引用路径"
    files = out.get("files") or {}
    stored = next((v for k, v in files.items() if "/large_tool_results/" in k), None)
    assert stored is not None, "完整结果必须落在虚拟文件系统里"
    content = stored if isinstance(stored, str) else str(stored)
    assert content.count("X") == 8000, "落盘内容必须一字不丢"


def test_small_tool_result_stays_inline(monkeypatch):
    """反向：不超限的输出保持原样内联——驱逐不是无差别搬家，小结果搬走只会
    多一次 read_file 往返。"""
    out = _offload_graph(payload_chars=200, monkeypatch=monkeypatch).invoke({"messages": [{"role": "user", "content": "go"}]})
    tool_msgs = [m for m in out["messages"] if type(m).__name__ == "ToolMessage"]
    assert "X" * 200 in str(tool_msgs[0].content)
    assert not (out.get("files") or {}), "小结果不该产生任何落盘文件"


def test_evict_threshold_pinned(monkeypatch):
    """阈值显式固定为默认 8000（2026-09-06 由 1000 提高，见 harness.py 注释），不吃库默认
    20000——升级时默认值漂移不得悄悄改变上下文策略（与 Summarization 同一条纪律）。"""
    from deep_agent_service.harness import TOOL_RESULT_EVICT_TOKENS, build_middleware
    from langchain_core.language_models.fake_chat_models import FakeListChatModel

    monkeypatch.delenv("KERNEL_DEEP_AGENT_TOOL_EVICT_TOKENS", raising=False)
    assert TOOL_RESULT_EVICT_TOKENS == 8000
    mw = build_middleware(FakeListChatModel(responses=["ok"]))
    fs = next(m for m in mw if type(m).__name__ == "FilesystemMiddleware")
    assert getattr(fs, "_tool_token_limit_before_evict", None) == 8000  # 私有名，实测 vars() 确认


def test_evict_threshold_env_override(monkeypatch):
    """`KERNEL_DEEP_AGENT_TOOL_EVICT_TOKENS` 覆盖默认；非法值（非正整数）回落默认而不是炸。"""
    from deep_agent_service.harness import TOOL_RESULT_EVICT_TOKENS, build_middleware, tool_result_evict_tokens
    from langchain_core.language_models.fake_chat_models import FakeListChatModel

    monkeypatch.setenv("KERNEL_DEEP_AGENT_TOOL_EVICT_TOKENS", "1234")
    assert tool_result_evict_tokens() == 1234
    mw = build_middleware(FakeListChatModel(responses=["ok"]))
    fs = next(m for m in mw if type(m).__name__ == "FilesystemMiddleware")
    assert getattr(fs, "_tool_token_limit_before_evict", None) == 1234
    for bad in ("", "0", "-5", "abc"):
        monkeypatch.setenv("KERNEL_DEEP_AGENT_TOOL_EVICT_TOKENS", bad)
        assert tool_result_evict_tokens() == TOOL_RESULT_EVICT_TOKENS


# ── DA-07d（rubric D7）：预算熔断 + 死循环纠偏 + 失败重试的活体反证 ──


def _looping_graph(n_tool_rounds: int, tool_fn=None):
    """脚本化模型连发 n 轮工具调用再收尾——模拟会循环的任务。"""
    import itertools
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langchain_core.messages import AIMessage
    from langchain_core.tools import tool

    from deepagents import create_deep_agent
    from deep_agent_service.harness import build_middleware

    calls = {"n": 0}

    @tool
    def spin_tool() -> str:
        """A tool the model keeps calling."""
        calls["n"] += 1
        if tool_fn is not None:
            return tool_fn(calls["n"])
        return f"round {calls['n']}"

    class ScriptedModel(GenericFakeChatModel):
        def bind_tools(self, tools, **kwargs):  # noqa: ANN001, ANN003
            names = [t.get("function", {}).get("name", t.get("name"))
                     if isinstance(t, dict) else getattr(t, "name", getattr(t, "__name__", None))
                     for t in tools]
            if names == ["GraderResponse"]:
                # The rubric grader is a separate agent, not another main-loop
                # turn. Sharing gen() consumed spin calls and then fed it infinite
                # plain text, which can never satisfy ToolStrategy output.
                from deepagents.middleware.rubric import GraderResponse
                verdict = GraderResponse(result="satisfied", explanation="Budget/retry fixture; content grading is tested separately.")
                response = AIMessage(content="", tool_calls=[{
                    "id": "fixture-grade", "name": "GraderResponse", "args": verdict.model_dump(),
                }])
                return ScriptedModel(messages=itertools.repeat(response))
            return self

    def gen():
        for i in range(n_tool_rounds):
            yield AIMessage(content="", tool_calls=[{"id": f"c{i}", "name": "spin_tool", "args": {}}])
        while True:
            yield AIMessage(content="finally done")

    model = ScriptedModel(messages=gen())
    return create_deep_agent(model=model, tools=[spin_tool], middleware=build_middleware(model)), calls


def test_model_call_budget_ends_run_with_notice():
    """D7③ 熔断：模型调用到 25 次预算时 run 必须**优雅终止且带明确通告**——
    不是裸异常（那是崩溃不是熔断），也不是静默截断（rubric 点名禁止）。"""
    graph, _ = _looping_graph(n_tool_rounds=100)
    result = graph.invoke({"messages": [{"role": "user", "content": "go"}]},
                          {"recursion_limit": 300})
    texts = " ".join(str(getattr(m, "content", "")) for m in result["messages"])
    assert "finally done" not in texts, "100 轮循环的剧本不该自然走完——熔断必须先触发"
    assert "limit" in texts.lower(), "终止时必须有 limit 通告消息，静默截断不算熔断"


def test_tool_call_limit_injects_correction():
    """D7② 纠偏：工具调用超 40 次后，后续调用被拦截并注入超限消息（模型被迫收尾），
    真实工具执行次数被钉在阈值——纠偏不是计数器装饰。"""
    graph, calls = _looping_graph(n_tool_rounds=60)
    result = graph.invoke({"messages": [{"role": "user", "content": "go"}]},
                          {"recursion_limit": 300})
    from deep_agent_service.harness import RUN_TOOL_CALL_LIMIT
    assert calls["n"] <= RUN_TOOL_CALL_LIMIT, (
        f"真实执行 {calls['n']} 次，超过 {RUN_TOOL_CALL_LIMIT}——拦截没生效"
    )


def test_tool_retry_recovers_transient_failure():
    """D7① 重试：工具前两次抛错、第三次成功——run 必须拿到成功结果走到终稿，
    而不是把瞬时失败当终局。"""
    def flaky(n: int) -> str:
        if n <= 2:
            raise RuntimeError(f"transient failure {n}")
        return "recovered"

    graph, calls = _looping_graph(n_tool_rounds=1, tool_fn=flaky)
    result = graph.invoke({"messages": [{"role": "user", "content": "go"}]},
                          {"recursion_limit": 50})
    texts = " ".join(str(getattr(m, "content", "")) for m in result["messages"])
    assert calls["n"] == 3, f"应重试到第 3 次成功，实际执行 {calls['n']} 次"
    assert "recovered" in texts, "重试成功的结果必须回到对话"


def test_budget_thresholds_pinned():
    """阈值钉死（25/40），不吃库默认——升级漂移不得悄悄改变预算策略。"""
    from deep_agent_service.harness import RUN_MODEL_CALL_LIMIT, RUN_TOOL_CALL_LIMIT, build_middleware
    from langchain_core.language_models.fake_chat_models import FakeListChatModel

    assert (RUN_MODEL_CALL_LIMIT, RUN_TOOL_CALL_LIMIT) == (25, 40)
    mw = build_middleware(FakeListChatModel(responses=["ok"]))
    names = [type(m).__name__ for m in mw]
    for required in ["ToolCallLimitMiddleware", "ModelCallLimitMiddleware", "ToolRetryMiddleware"]:
        assert required in names


# ── DA-05（#1838，rubric D5）：具名研究子代理——委托真实发生的活体反证 ──
#
# task 工具实测参数形状（deepagents 0.7.6，进程内 t.args 直读，不是猜的）：
#   {"description": <给子代理的任务全文>, "subagent_type": <SubAgent["name"]>}
# SubAgent TypedDict 必填字段：name / description / system_prompt（⚠ 不是 prompt）。
# 下一个人照抄这个形状即可，不用再 inspect。


def _recording_model(script):
    """脚本化 + 记录每次模型调用收到的消息——「子代理真实执行」的证据就来自
    这份记录：它的第二轮输入必须包含 list_org_skills 的 ToolMessage。"""
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel

    class RecordingScriptedModel(GenericFakeChatModel):
        seen: list = []

        def bind_tools(self, tools, **kwargs):  # noqa: ANN001, ANN003
            return self

        def _generate(self, messages, stop=None, run_manager=None, **kwargs):  # noqa: ANN001, ANN003
            type(self).seen.append(list(messages))
            return super()._generate(messages, stop=stop, run_manager=run_manager, **kwargs)

    # 每次构造独立的记录容器（类属性默认共享，覆盖掉）
    model = RecordingScriptedModel(messages=iter(script))
    type(model).seen = []
    return model


def test_subagents_present_by_default():
    """Phase 14 F02（R6）：此前由 `DEEP_AGENT_SUBAGENTS_ENABLED=1` 这个灰度开关
    控制，验证稳定后按 R6 要求默认开启且开关本身移除——build_subagents 现在无条件
    返回子代理清单。"""
    from deep_agent_service.harness import build_subagents

    assert len(build_subagents(_fake_model())) == 3


def test_subagent_config_pinned():
    """配置钉死：名字/职责/system_prompt 指令/工具集/模型全部显式，不吃库默认。"""
    from deep_agent_service.harness import build_subagents

    model = _fake_model()
    subagents = build_subagents(model)
    # #2664：从 1 个扩到 3 个具名子代理——org-skill-researcher 原样保留，
    # 新增 research/generic 两个通用类型（见 build_subagents 自己的文档）。
    assert subagents is not None and len(subagents) == 3
    by_name = {sa["name"]: sa for sa in subagents}
    assert set(by_name) == {"org-skill-researcher", "research", "generic"}

    sa = by_name["org-skill-researcher"]
    assert "调研" in sa["description"] and "汇总" in sa["description"]
    assert "list_org_skills" in sa["system_prompt"]
    assert [t.name for t in sa["tools"]] == ["list_org_skills", "call_skill"]
    assert sa["model"] is model, "子代理模型显式钉为主模型，不吃「继承」的库默认"

    for name in ("research", "generic"):
        entry = by_name[name]
        assert entry["name"] and entry["description"] and entry["system_prompt"]
        assert entry["model"] is model, f"{name} 子代理模型也必须显式钉为主模型"
        # spawn_async_task/HITL 虚拟工具不该混进任何子代理（本文件头注同一条纪律）。
        assert entry["tools"] == []


def test_task_tool_advertises_named_subagent():
    """主图 task 工具的描述里必须出现具名子代理——这是主模型「知道可以
    委托给谁」的唯一渠道；不出现，子代理就还是守着空气。"""
    from deepagents import create_deep_agent
    from deep_agent_service.harness import build_subagents

    model = _fake_model()
    graph = create_deep_agent(model=model, subagents=build_subagents(model))
    task_tool = _task_tool(graph)
    assert "org-skill-researcher" in task_tool.description
    # 反向对照：不接 subagents 时 task 工具只有内建 general-purpose——基线 D5=0.3 的机械复现
    bare = create_deep_agent(model=_fake_model())
    assert "org-skill-researcher" not in _task_tool(bare).description


def _task_tool(graph):
    node = graph.nodes["tools"]
    bound = getattr(node, "bound", node)
    return getattr(bound, "tools_by_name", {})["task"]


def test_subagent_delegation_really_happens():
    """D5 正证：主模型发 task 调用 → 具名子代理真实执行——三份互相独立的证据：
    ① 子代理自己的脚本模型被消费（seen 非空，且轮数与剧本一致）；
    ② 子代理第二轮输入里有 list_org_skills 的 ToolMessage，内容是本次运行
       config 里种的技能清单——工具真实执行在子代理上下文内，config 真实透传；
    ③ 子代理的最终答案归并回主线程（task 的 ToolMessage 里有它的结论），
       主模型据此收尾。缺任何一份都可能是「task 工具执行了但子代理是空转」。"""
    from langchain_core.messages import AIMessage
    from deepagents import create_deep_agent
    from deep_agent_service.harness import build_subagents

    sub_model = _recording_model([
        AIMessage(content="", tool_calls=[{"id": "s1", "name": "list_org_skills", "args": {}}]),
        AIMessage(content="RESEARCH_DONE: 本次运行挂载 skill-a（做甲事）"),
    ])
    main_model = _recording_model([
        AIMessage(content="", tool_calls=[{
            "id": "m1",
            "name": "task",
            # 实测形状：description + subagent_type（= SubAgent["name"]）
            "args": {"description": "调研本组织技能库并汇总", "subagent_type": "org-skill-researcher"},
        }]),
        AIMessage(content="主线程收尾：已拿到研究员结论"),
    ])

    subagents = build_subagents(sub_model)
    graph = create_deep_agent(model=main_model, subagents=subagents)
    result = graph.invoke(
        {"messages": [{"role": "user", "content": "组织里有哪些技能可用？"}]},
        {"configurable": {"org_skills": [
            {"stable_name": "skill-a", "name": "甲技能", "content": "做甲事"},
        ]}},
    )

    # ① 子代理的脚本模型被真实消费：两轮（发工具调用 + 汇总收尾）
    assert len(type(sub_model).seen) == 2, (
        f"子代理模型应被调用 2 轮，实际 {len(type(sub_model).seen)}——委托没有真实发生"
    )
    # ② 第二轮输入包含 list_org_skills 的真实执行结果（config 里种的技能清单）
    second_round = " ".join(str(getattr(m, "content", "")) for m in type(sub_model).seen[1])
    assert "skill-a" in second_round and "甲技能" in second_round, (
        "子代理内 list_org_skills 必须真实执行且读到本次运行 config 的 org_skills"
    )
    # ③ 子代理结论归并回主线程：task 的 ToolMessage 带回 RESEARCH_DONE
    tool_msgs = [m for m in result["messages"] if type(m).__name__ == "ToolMessage"]
    task_results = [str(m.content) for m in tool_msgs if "RESEARCH_DONE" in str(m.content)]
    assert task_results, "子代理的最终答案必须归并回主线程的 task ToolMessage"
    final_texts = " ".join(str(getattr(m, "content", "")) for m in result["messages"])
    assert "主线程收尾" in final_texts, "主模型必须在拿到子代理结论后继续走到终稿"


# DA-13（issue #2662）：任务自动判类——不依赖手动 marker，根据最新一条人类消息
# 自动判定「要不要出计划」。两段覆盖：①启发式判类函数本身（简单/多步低风险/多步
# 高风险三选一）；②确实会把 tool_choice 钉成 write_todos（同步 + 异步两条入口，
# 同 #2417 的教训——只测同步会漏掉生产实际使用的异步 runtime）。Phase 14 F02
# （R6）移除全局灰度后，唯一还存在的"关闭"路径是 per-run
# `disable_task_auto_classify` 覆盖（issue #2667，见下方专门的覆盖测试）。


def test_classify_task_text_no_plan_for_short_single_action_instruction():
    """验收标准①：简单指令（如"改个错别字"）判为一步到位，不需要计划。"""
    assert _classify_task_text("改个错别字") == TASK_CATEGORY_NO_PLAN
    assert _classify_task_text("把标题改成《周报》") == TASK_CATEGORY_NO_PLAN


def test_classify_task_text_multi_step_low_risk_for_research_and_report_instruction():
    """验收标准②：复杂指令（"调研三个方向分别给出结论并写一份对比报告"）判为多步，
    且这句话本身不含任何有外部副作用的动作 —— 低风险、可自动执行。"""
    text = "帮我调研这三个方向分别给出结论并写一份对比报告"
    assert _classify_task_text(text) == TASK_CATEGORY_MULTI_STEP_LOW_RISK


def test_classify_task_text_multi_step_high_risk_when_external_impact_keyword_present():
    """类别 2 vs 3：多步任务里出现有外部影响的动作（创建 issue/发邮件/删除等）
    时必须升级为高风险，需要确认。"""
    text = "先帮我调研一下这个问题，然后创建一个issue把结论发出去"
    assert _classify_task_text(text) == TASK_CATEGORY_MULTI_STEP_HIGH_RISK


def test_classify_task_text_empty_text_is_no_plan():
    """空文本（取不到人类可读内容）不制造第四种"无法判断"状态，退化为不强制。"""
    assert _classify_task_text("") == TASK_CATEGORY_NO_PLAN
    assert _classify_task_text("   ") == TASK_CATEGORY_NO_PLAN


# issue #2786：逗号/顿号并列两个动作（无显式连接词、不满 20 字）的判类盲区。
# 真实复现原话（devapp 实测截图）18 字、不含 `_MULTI_STEP_CONNECTORS` 任何一个
# 连接词，此前恒判 `no_plan`，账本全程为空，`PlanPhaseIndicator` 因此按设计
# 正确渲染成"什么都不显示"——根因见 issue #2786 评论 5552330409。


def test_classify_task_text_multi_step_low_risk_for_enumerated_short_request():
    """真实复现用例：必须命中多步（低风险，两个动作都不涉及外部副作用）。"""
    assert (
        _classify_task_text("生成一个 pdf，总结你可以做的事情")
        == TASK_CATEGORY_MULTI_STEP_LOW_RISK
    )
    assert _classify_task_text("写一份周报、发给王总") == TASK_CATEGORY_MULTI_STEP_LOW_RISK


def test_classify_task_text_multi_step_high_risk_for_enumerated_request_with_external_impact():
    """逗号并列的两个动作里，第二个动作命中外部影响关键词（发邮件）时同样要
    升级为高风险，与连接词路径的类别 2 vs 3 判据保持一致。"""
    assert (
        _classify_task_text("整理一下会议纪要，发送邮件通知大家")
        == TASK_CATEGORY_MULTI_STEP_HIGH_RISK
    )


def test_classify_task_text_enumeration_marker_without_verb_on_both_sides_is_no_plan():
    """真负例：逗号只是语气停顿或问候语，不是两个动作并列——分隔符只有一侧
    （或两侧都没有）动词命中时不应误判成多步，这是新增信号本身的边界，不是
    对已有判据的回归。"""
    assert (
        _classify_task_text("这份文档，我觉得写得还不错") == TASK_CATEGORY_NO_PLAN
    ), "只有后半句有动词，不算两个动作并列"
    assert _classify_task_text("你好，最近怎么样") == TASK_CATEGORY_NO_PLAN, (
        "两侧都没有动词，只是问候语"
    )


def test_classify_task_text_short_single_action_with_connector_still_no_plan():
    """回归护栏（issue #2786 评论 5552330409 明确点名的反例）：单动作长句里
    带了连接词字符（"然后""再"）但不满 20 字阈值时，仍然不能被新增的逗号信号
    绕过——这句话本身没有逗号/顿号，新信号不应对它生效。"""
    assert (
        _classify_task_text("我把这份文档发给王总看看然后再讨论")
        == TASK_CATEGORY_NO_PLAN
    )


def test_classify_task_text_greeting_and_weather_summary_not_falsely_forced():
    """真负例：单动作的短请求（问候/单一总结）不应因为新信号而被误判——新信号
    要求逗号/顿号两侧都有动词，这两句都没有逗号，压根不会进入新信号的判断。"""
    assert _classify_task_text("你好") == TASK_CATEGORY_NO_PLAN
    assert _classify_task_text("总结一下今天天气") == TASK_CATEGORY_NO_PLAN


def test_task_classifier_middleware_wired_into_build_middleware_unconditionally():
    """接线看守：`TaskClassifierMiddleware` 必须真实出现在 `build_middleware()`
    返回列表里，不能只是定义了类却忘记挂（同 D1 基线的教训）。Phase 14 F02（R6）
    起不再是灰度开关——此前 `DEEP_AGENT_TASK_AUTO_CLASSIFY=1` 才让它出现，验证
    稳定后默认开启且开关本身移除，现在无条件出现在列表里。"""
    mw = build_middleware(_fake_model())
    assert any(isinstance(m, TaskClassifierMiddleware) for m in mw), (
        "TaskClassifierMiddleware 必须无条件出现在 build_middleware() 的返回列表里"
    )


def test_task_classifier_middleware_forces_write_todos_for_complex_instruction_sync():
    """验收标准①（同步，配置漂移防御分支）：`confirm_task_intent` 未挂载时，复杂
    指令仍然退回只强制 `tool_choice="write_todos"`——`_model_request` 只挂
    `write_todos` 一个工具，模拟这种漂移形状。生产环境两个工具都挂载时的真实行为见
    `test_task_classifier_middleware_widens_choice_to_write_todos_or_confirm_task_intent_sync`
    （issue #3455）。这条同时是 `before_model` 产出可观测分类结果的反证
    （`test_task_classifier_middleware_produces_observable_classification`）。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="帮我调研这三个方向分别给出结论并写一份对比报告")]
    assert TASK_MODE_MARKER not in messages[0].content, "本用例必须不含手动任务模式标记"

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request(messages), handler)
    assert captured["tool_choice"] == "write_todos", (
        f"复杂指令应被自动判类强制 write_todos；实际 tool_choice={captured.get('tool_choice')!r}"
    )


def test_task_classifier_middleware_forces_write_todos_for_complex_instruction_async():
    """同一断言的异步入口（issue #2417 教训：只测同步覆盖不了 `langgraph dev`
    实际使用的异步 runtime，`awrap_model_call` 没实现会在业务逻辑跑之前直接
    NotImplementedError）。同上，`confirm_task_intent` 未挂载的配置漂移场景。"""
    import asyncio

    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="帮我调研这三个方向分别给出结论并写一份对比报告")]

    captured: dict = {}

    async def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    asyncio.run(
        TaskClassifierMiddleware().awrap_model_call(_model_request(messages), handler)
    )
    assert captured["tool_choice"] == "write_todos", (
        f"异步入口也必须强制；实际 tool_choice={captured.get('tool_choice')!r}"
    )


def test_task_classifier_middleware_forces_write_todos_for_issue_2786_repro_message():
    """issue #2786 端到端反证：devapp 实测原话（"生成一个 pdf，总结你可以做的
    事情"，18 字、不含任何 `_MULTI_STEP_CONNECTORS` 连接词，此前恒判 `no_plan`）
    现在必须被自动判类命中——同上，`confirm_task_intent` 未挂载的配置漂移场景，
    退回只强制 write_todos，账本才会有内容、`PlanPhaseIndicator` 才有东西可渲染
    （组件本身早已接进 `/chat`，见该 issue 评论 5552330409——这条只补判类这一半）。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="生成一个 pdf，总结你可以做的事情")]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request(messages), handler)
    assert captured["tool_choice"] == "write_todos", (
        "issue #2786 复现原话必须被判类命中，不再落进连接词/长度判据的盲区；"
        f"实际 tool_choice={captured.get('tool_choice')!r}"
    )


def test_task_classifier_middleware_widens_choice_to_write_todos_or_confirm_task_intent_sync():
    """issue #3455 核心反证（同步）：生产环境 `confirm_task_intent` 与 `write_todos`
    都挂载时（`_model_request_with_hitl`，逐字对应真实 `build_tools()`/
    `build_middleware()` 拼出来的工具集合），命中多步分类不再把候选收窄到唯一的
    `write_todos`——那正是本 issue 复现的根因：devapp 实测「研究一下 2024 年 AI
    大模型发展趋势，生成一份分析报告」被判为多步任务后，第一次模型调用被强制只能
    选 write_todos，`confirm_task_intent` 连被考虑的机会都没有；write_todos 执行完
    后 `SYSTEM_PROMPT` 又要求模型只说一句话就停、不再调用任何工具，于是
    confirm_task_intent 在这一整轮里永远没有窗口——与 T52（技能创建，判为一步到位，
    不进这条分支）行为正常构成的对比，见 graph.py 同一 issue 的模块注释。

    修法：把这次模型调用能看到的工具收窄到 {write_todos, confirm_task_intent} 两个、
    `tool_choice="required"` 强制必须选其中一个——不再退化回唯一工具名的旧写法。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="研究一下2024年AI大模型发展趋势，生成一份分析报告")]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        captured["tool_names"] = {getattr(t, "name", None) or t.get("name") for t in request.tools}
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request_with_hitl(messages), handler)
    assert captured["tool_choice"] == "required", (
        "两个工具都挂载时不应该再钉死单一 write_todos，必须收窄成"
        f"tool_choice=\"required\"；实际 {captured.get('tool_choice')!r}"
    )
    assert captured["tool_names"] == {"write_todos", "confirm_task_intent"}, (
        "这次模型调用能看到的工具必须恰好收窄到这两个，不多不少；"
        f"实际 {captured.get('tool_names')!r}"
    )


def test_task_classifier_middleware_widens_choice_to_write_todos_or_confirm_task_intent_async():
    """同上，异步入口（同 #2417 那条"同步/异步必须都覆盖"的既有纪律）。"""
    import asyncio

    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="研究一下2024年AI大模型发展趋势，生成一份分析报告")]

    captured: dict = {}

    async def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        captured["tool_names"] = {getattr(t, "name", None) or t.get("name") for t in request.tools}
        return AIMessage(content="stub")

    asyncio.run(
        TaskClassifierMiddleware().awrap_model_call(_model_request_with_hitl(messages), handler)
    )
    assert captured["tool_choice"] == "required"
    assert captured["tool_names"] == {"write_todos", "confirm_task_intent"}


def test_task_classifier_middleware_does_not_force_when_confirm_task_intent_already_called_this_turn():
    """反证方向：本轮已经调用过 `confirm_task_intent`（而不是 write_todos）同样应该
    停止强制——与既有"已调用过 write_todos 就不再强制"是同一条纪律的另一半，
    否则模型选了 confirm_task_intent 之后，恢复继续执行时会被立刻逼着再选一次。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [
        HumanMessage(content="研究一下2024年AI大模型发展趋势，生成一份分析报告"),
        AIMessage(
            content="",
            tool_calls=[{"id": "1", "name": "confirm_task_intent", "args": {"assumptions": ["示例假设"]}}],
        ),
    ]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request_with_hitl(messages), handler)
    assert captured["tool_choice"] is None, (
        "本轮已经调用过 confirm_task_intent，不应该再被强制选 write_todos/"
        f"confirm_task_intent 中的一个；实际 tool_choice={captured.get('tool_choice')!r}"
    )


def test_task_classifier_middleware_does_not_force_for_simple_instruction():
    """验收标准①：简单指令不触发强制——判类命中"一步到位"。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content="改个错别字")]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request(messages), handler)
    assert captured["tool_choice"] is None, (
        f"简单指令不应该被强制；实际 tool_choice={captured.get('tool_choice')!r}"
    )


def test_task_classifier_middleware_produces_observable_classification():
    """判类结果要能被后续 gate 消费：`before_model` 无条件把结果写进
    `state["task_classification"]`。"""
    from langchain_core.messages import HumanMessage

    messages = [HumanMessage(content="帮我调研这三个方向分别给出结论并写一份对比报告")]
    update = TaskClassifierMiddleware().before_model({"messages": messages}, runtime=None)
    assert update == {
        "task_classification": {
            "category": TASK_CATEGORY_MULTI_STEP_LOW_RISK,
            "source": "heuristic",
        }
    }


def test_manual_marker_path_unaffected_by_task_classifier_middleware():
    """回归测试：手动 marker 路径（`PlanFirstToolChoiceMiddleware`）的行为不受
    `TaskClassifierMiddleware` 影响——两者独立判断，各自可能触发同一个强制结果，
    互不干扰。"""
    from langchain_core.messages import AIMessage, HumanMessage

    messages = [HumanMessage(content=f"{TASK_MODE_MARKER}：改个错别字")]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    PlanFirstToolChoiceMiddleware().wrap_model_call(_model_request(messages), handler)
    assert captured["tool_choice"] == "write_todos", (
        "手动 marker 命中时必须强制，不受 TaskClassifierMiddleware 影响"
    )


# issue #2667（"保留手动『每次都先计划』开关"）：per-run
# `config.configurable.disable_task_auto_classify` 必须能把这一次 run 的自动判类
# 关掉——覆盖前端"每次都先给我看计划"设置打开、用户坚持要退回手动任务模式这条路径。
# graph 是进程级单例（见 `harness.py` `_run_disables_auto_classify` 头注），这个覆盖
# 只能是运行时读 config，不是重新构建 middleware 列表，所以这里用 `get_config()`
# 的 monkeypatch 模拟"当次 run 携带了这个 configurable 键"，不依赖真的经过一次
# 完整 graph 调用（同文件里其它用例的一贯做法：直接调中间件方法 + 假 handler）。


def _fake_run_config(disable_task_auto_classify: bool | None):
    return {"configurable": {} if disable_task_auto_classify is None else {
        "disable_task_auto_classify": disable_task_auto_classify,
    }}


def test_run_level_override_disables_auto_classify(monkeypatch):
    """验收标准：设置打开（per-run `disable_task_auto_classify=True`）时，即使
    消息内容明显是多步任务，也不应该强制 tool_choice——行为与 #2662 之前完全
    一致，只走手动 marker 路径。这是 Phase 14 F02（R6）移除全局灰度后唯一还
    存在的"关闭"路径。"""
    from langchain_core.messages import AIMessage, HumanMessage

    monkeypatch.setattr(
        "deep_agent_service.harness.get_config",
        lambda: _fake_run_config(True),
    )

    messages = [HumanMessage(content="帮我调研这三个方向分别给出结论并写一份对比报告")]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request(messages), handler)
    assert captured["tool_choice"] is None, (
        "per-run 覆盖打开时不应该被自动判类强制 write_todos"
    )

    update = TaskClassifierMiddleware().before_model({"messages": messages}, runtime=None)
    assert update is None, "per-run 覆盖打开时也不应该产出分类结果写入 state"


def test_run_level_override_absent_keeps_default_behavior(monkeypatch):
    """反向对照：configurable 里完全没有这个键（未透传）时，默认行为（无条件
    判类）不受影响——覆盖是"加一层"，不是默认收紧。"""
    from langchain_core.messages import AIMessage, HumanMessage

    monkeypatch.setattr(
        "deep_agent_service.harness.get_config",
        lambda: _fake_run_config(None),
    )

    messages = [HumanMessage(content="帮我调研这三个方向分别给出结论并写一份对比报告")]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request(messages), handler)
    assert captured["tool_choice"] == "write_todos", (
        "没有 per-run 覆盖时，默认判类行为必须逐字保留"
    )


def test_run_level_override_false_keeps_default_behavior(monkeypatch):
    """`disable_task_auto_classify=False`（前端设置关闭，显式透传 false 或压根不
    透传都算"未覆盖"）与缺席等价——不应该意外把它当成"命中了就是关闭"处理。"""
    from langchain_core.messages import AIMessage, HumanMessage

    monkeypatch.setattr(
        "deep_agent_service.harness.get_config",
        lambda: _fake_run_config(False),
    )

    messages = [HumanMessage(content="帮我调研这三个方向分别给出结论并写一份对比报告")]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request(messages), handler)
    assert captured["tool_choice"] == "write_todos"


def test_run_level_override_outside_runnable_context_fails_open(monkeypatch):
    """防御性兜底：`get_config()` 在 runnable 执行上下文之外被调用会抛
    `RuntimeError`（真实库行为，未 monkeypatch）——`_run_disables_auto_classify`
    必须吞掉它、按"没有覆盖"处理，不能让一次判类调用因为这个防御性分支直接崩溃。"""
    from langchain_core.messages import AIMessage, HumanMessage

    # 不 monkeypatch get_config——用真实实现，测试进程本身不在任何 runnable 执行
    # 上下文里，真实会抛 RuntimeError。

    messages = [HumanMessage(content="帮我调研这三个方向分别给出结论并写一份对比报告")]

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    TaskClassifierMiddleware().wrap_model_call(_model_request(messages), handler)
    assert captured["tool_choice"] == "write_todos", (
        "get_config() 在非 runnable 上下文里抛错时应按未覆盖处理，不应该让判类失效"
    )


# ── Phase 14 后续 A（#2755）：InterjectionMiddleware 的判断窗口（直接构造 ModelRequest）──
#
# 真图路径（注入 + 强制 + HITL resume + 去重 + 反证）在 `tests/golden/test_tc7_interjection_replan.py`；
# 这里只覆盖 `_prepare_replan_request` 的判断窗口本身，与上面 PlanFirst 的两条多轮反证同一手法。


def _interjection_request(messages):  # noqa: ANN001, ANN201
    return _model_request(messages)


def _captured_tool_choice(messages) -> object:  # noqa: ANN001
    from langchain_core.messages import AIMessage

    from deep_agent_service.harness import InterjectionMiddleware

    captured: dict = {}

    def handler(request):  # noqa: ANN001, ANN202
        captured["tool_choice"] = request.tool_choice
        return AIMessage(content="stub")

    InterjectionMiddleware().wrap_model_call(_interjection_request(messages), handler)
    return captured.get("tool_choice")


def test_interjection_replan_forced_only_while_latest_human_is_the_interjection():
    from langchain_core.messages import AIMessage, HumanMessage

    from deep_agent_service.harness import _interjection_human_message

    raw = {"interjectionId": "itj-9", "text": "换成 PPT", "classification": "direction_change", "receivedAt": "t"}
    injected = _interjection_human_message(raw)
    assert injected.id == "interjection:itj-9"
    assert injected.additional_kwargs["interjection"] == raw

    # ① 最新人类消息是插话、其后还没调 write_todos ⇒ 强制。
    assert _captured_tool_choice([HumanMessage(content="go"), AIMessage(content="ok"), injected]) == "write_todos"
    # ② 插话之后已经调过 write_todos ⇒ 不再强制。
    assert _captured_tool_choice([
        injected,
        AIMessage(content="", tool_calls=[{"id": "1", "name": "write_todos", "args": {"todos": []}}]),
    ]) is None
    # ③ 插话之后又来了一条普通人类消息 ⇒ 判断窗口只看最新一轮，不强制。
    assert _captured_tool_choice([injected, AIMessage(content="ok"), HumanMessage(content="顺便问一下")]) is None
    # ④ 普通人类消息（不是插话）⇒ 不强制。
    assert _captured_tool_choice([HumanMessage(content="go")]) is None


def test_interjection_replan_not_forced_when_write_todos_not_mounted():
    from langchain.agents.middleware import ModelRequest
    from langchain_core.messages import AIMessage

    from deep_agent_service.harness import InterjectionMiddleware, _interjection_human_message

    injected = _interjection_human_message(
        {"interjectionId": "itj-10", "text": "x", "classification": "adjustment", "receivedAt": "t"}
    )
    request = ModelRequest(model=_fake_model(), messages=[injected], tools=[], state={"messages": [injected]})
    captured: dict = {}

    def handler(r):  # noqa: ANN001, ANN202
        captured["tool_choice"] = r.tool_choice
        return AIMessage(content="stub")

    InterjectionMiddleware().wrap_model_call(request, handler)
    assert captured["tool_choice"] is None, "write_todos 未挂载时不强行指向不存在的工具"


# ── issue #2836：每轮对话窗口 + 判类工作动词 ────────────────────────


def test_turn_window_middleware_is_first_in_build_middleware():
    """它的 before_agent 要先于所有按 messages 判断的中间件跑，所以必须排第一。"""
    from deep_agent_service.harness import TurnWindowMiddleware, build_middleware

    mw = build_middleware(_fake_model())
    assert type(mw[0]) is TurnWindowMiddleware, [type(m).__name__ for m in mw][:3]


def test_turn_window_prefix_literal_matches_ts_side():
    """前缀字面量与 `deep-agent-model-provider.ts` 的 `TURN_MESSAGE_ID_PREFIX` 逐字相同
    （TS 侧由 deep-agent-model-provider.test.ts 钉）。改一侧不改另一侧 ⇒ 远端窗口静默失效。"""
    from deep_agent_service.harness import TURN_MESSAGE_ID_PREFIX

    assert TURN_MESSAGE_ID_PREFIX == "wsx-turn:"


def test_turn_window_removes_everything_before_the_latest_turn():
    """上一轮的 system/user + 模型自己产生的 AI/Tool 消息全部删除；本轮的一条不动。"""
    from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

    from deep_agent_service.harness import TurnWindowMiddleware

    msgs = [
        SystemMessage("s", id="wsx-turn:run-1:system"),
        HumanMessage("u1", id="wsx-turn:run-1:user"),
        AIMessage("a1", id="ai-1"),
        ToolMessage("t", tool_call_id="c1", id="tool-1"),
        SystemMessage("s", id="wsx-turn:run-2:system"),
        HumanMessage("u1", id="wsx-turn:run-2:h0"),
        AIMessage("a1", id="wsx-turn:run-2:h1"),
        HumanMessage("u2", id="wsx-turn:run-2:user"),
    ]
    update = TurnWindowMiddleware().before_agent({"messages": msgs, "todos": [{"content": "旧待办", "status": "pending"}]}, None)
    assert update is not None
    assert [r.id for r in update["messages"]] == ["wsx-turn:run-1:system", "wsx-turn:run-1:user", "ai-1", "tool-1"]
    # 上一轮的待办同样不带进新的一轮（否则 grader 按"todo 未终态"打回、模型再去更新旧待办）。
    assert update["todos"] == []


def test_turn_window_noop_without_prefixed_messages_or_on_first_turn():
    """不打 id 的调用方（旧 TS / golden 裸输入）与首轮：找不到"更旧的一轮" ⇒ no-op，
    行为与改动前逐字相同。`command.resume` 续跑不带新输入，也落在这个分支。"""
    from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

    from deep_agent_service.harness import TurnWindowMiddleware

    mw = TurnWindowMiddleware()
    assert mw.before_agent({"messages": [HumanMessage("x", id="plain"), AIMessage("y", id="ai")]}, None) is None
    assert mw.before_agent({"messages": []}, None) is None
    first_turn = [SystemMessage("s", id="wsx-turn:run-1:system"), HumanMessage("u", id="wsx-turn:run-1:user")]
    assert mw.before_agent({"messages": first_turn}, None) is None
    # 本轮之内模型产生的无前缀消息（resume 时 before_agent 再跑一次会看到它们）不删。
    mid_run = [*first_turn, AIMessage("a", id="ai-1")]
    assert mw.before_agent({"messages": mid_run}, None) is None


def test_classify_task_text_connector_needs_a_work_verb():
    """2026-09-06 真栈取证的两句纯问答（"并简要说明""各自怎么解释"）不再被判成多步任务；
    真有动作的连接词句（调研…并写报告）判定不变。"""
    from deep_agent_service.harness import TASK_CATEGORY_NO_PLAN, _classify_task_text

    assert _classify_task_text("人类目前还没有解决的最重要的科学难题有哪些？请按领域分类，每个领域列 3-4 条，并简要说明。") == TASK_CATEGORY_NO_PLAN
    assert _classify_task_text("第四类里的意识的困难问题具体是什么意思？主流的几种理论各自怎么解释？") == TASK_CATEGORY_NO_PLAN
    assert _classify_task_text("调研三个方向分别给出结论并写一份对比报告") == TASK_CATEGORY_MULTI_STEP_LOW_RISK


def test_current_turn_rubric_grades_only_the_current_turn():
    """grader 的 transcript 从最后一条 `wsx-turn:…:user` 起——TS 重发的旧轮历史（普通
    user/assistant 消息）与更早的工具往返不进评分；返工 HumanMessage 在其后，照常可见。"""
    from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

    from deepagents import RubricMiddleware
    from deep_agent_service.harness import CurrentTurnRubricMiddleware, _current_turn_messages

    msgs = [
        SystemMessage("s", id="wsx-turn:run-2:system"),
        HumanMessage("上一轮：做个 pptx", id="wsx-turn:run-2:h0"),
        AIMessage("我已经生成了 PPT，请查看附件 ⚠ 脚本执行失败", id="wsx-turn:run-2:h1"),
        HumanMessage("这一轮：画一张 adlib 画布", id="wsx-turn:run-2:user"),
        AIMessage("```canvas …```", id="ai-now"),
        HumanMessage("A grader reviewed your work …", id="revision-1"),
    ]
    scoped = _current_turn_messages(msgs)
    assert [m.id for m in scoped] == ["wsx-turn:run-2:user", "ai-now", "revision-1"]
    rubric = CurrentTurnRubricMiddleware(model=_fake_model(), max_iterations=2)
    assert isinstance(rubric, RubricMiddleware)
    payload = rubric._build_grader_payload({"rubric": "清单", "messages": msgs}, 0)
    assert "画一张 adlib 画布" in payload and "```canvas" in payload
    assert "做个 pptx" not in payload and "脚本执行失败" not in payload
    # 没有带前缀的用户消息（golden 测试 / 旧调用方）⇒ 整段，与库行为相同。
    plain = [HumanMessage("q", id="a"), AIMessage("我接下来打算…", id="b")]
    assert _current_turn_messages(plain) is plain
    assert "我接下来打算" in rubric._build_grader_payload({"rubric": "清单", "messages": plain}, 0)


def test_current_turn_rubric_skips_grading_for_tool_free_turns_option_a():
    """人类 2026-09-06 裁决（#2836 选项 A）：本轮没有 ToolMessage ⇒ `_prepare_evaluation`
    返回 None（库的 after_agent 据此 no-op，grader 一次模型调用都不发）；有工具 ⇒ 照常。"""
    from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

    from deep_agent_service.harness import CurrentTurnRubricMiddleware

    class _Runtime:
        stream_writer = None

    rubric = CurrentTurnRubricMiddleware(model=_fake_model(), max_iterations=2)
    text_only = [HumanMessage("q", id="wsx-turn:r:user"), AIMessage("a")]
    assert rubric._prepare_evaluation({"rubric": "清单", "messages": text_only}, _Runtime()) is None
    # 上一轮调过工具、本轮没有 ⇒ 仍跳过（只看本轮）。
    prev_tool = [HumanMessage("q1", id="wsx-turn:r1:user"), ToolMessage("t", tool_call_id="c"), AIMessage("a1"),
                 HumanMessage("q2", id="wsx-turn:r2:user"), AIMessage("a2")]
    assert rubric._prepare_evaluation({"rubric": "清单", "messages": prev_tool}, _Runtime()) is None
    with_tool = [HumanMessage("q", id="wsx-turn:r:user"), AIMessage("calling"), ToolMessage("r", tool_call_id="c"), AIMessage("done")]
    prep = rubric._prepare_evaluation({"rubric": "清单", "messages": with_tool}, _Runtime())
    assert prep is not None and prep[1] == 0


def test_confirm_intent_empty_assumptions_still_requires_approval(monkeypatch):
    from langgraph.types import Command
    graph = _named_tool_graph(monkeypatch, "confirm_task_intent", {
        "requestId": "zero", "understanding": "整理报告", "assumptions": [],
    })
    config = {"configurable": {"thread_id": "confirm-zero"}}
    paused = graph.invoke({"messages": [{"role": "user", "content": "go"}]}, config)
    assert "__interrupt__" in paused
    result = graph.invoke(Command(resume={"decisions": [{"type": "approve"}]}), config)
    assert any("用户已确认对任务的理解：整理报告" in str(m.content)
               for m in result.get("messages", []))


def test_revision_prompt_tells_the_model_the_feedback_is_invisible_to_the_user():
    """issue #3386 第二层：返工提示词必须带「收件人是用户」的输出契约。

    库的 `_revision_prompt`（`deepagents/middleware/rubric.py`）通篇是第二人称返工请求，
    没有一个字说明这条消息用户看不到——模型于是把它当用户发言，用「感谢 grading 反馈…
    以下是修正后的完整回复」这种对话口吻回它（2026-09-11 devapp 实测原话）。

    判据不匹配任何一句具体措辞：验的是①库原文仍在（没把评分信息弄丢）②追加段落存在
    且明确声明「用户看不到它」与「不要提及这次检查」。TS 侧 `joinTurnAssistantBodies`
    的来源分段管旧草稿不进正文（确定性），这一层管返工稿自身不带内部旁白。
    """
    from deepagents.middleware.rubric import RubricMiddleware

    from deep_agent_service.harness import CurrentTurnRubricMiddleware

    evaluation = {
        "grading_run_id": "g1",
        "iteration": 0,
        "result": "needs_revision",
        "explanation": "数字缺来源标注",
        "criteria": [{"name": "证据支撑", "passed": False, "gap": "没有指明段落"}],
    }
    library_text = RubricMiddleware._revision_prompt(evaluation)
    ours = CurrentTurnRubricMiddleware._revision_prompt(evaluation)

    # ① 库原文一个字不少——评分信息照常传给模型。
    assert ours.startswith(library_text)
    assert "数字缺来源标注" in ours
    # ② 追加的输出契约在，且说清了收件人不是用户 / 不许提及本次检查。
    contract = ours[len(library_text):]
    assert "用户看不到它" in contract
    assert "原样呈现给用户" in contract
    assert "不要致谢、回应、复述或以任何方式提及这次检查" in contract


def test_runtime_injected_human_is_not_read_as_the_user_latest_ask():
    """issue #3386 第三层：内部注入的 human 消息不得被当成「用户最新的诉求」。

    `_latest_human_turn_index` 是任务分类、插话重规划、模型请求轮边界共用的唯一入口。
    grader 的返工反馈以 `HumanMessage(lc_source="rubric_grader")` 进 `messages`，若被
    这里读成用户新说的一段话，任务分类器就按**它的措辞**重新分类、插话重规划再强制
    一次 `write_todos`——返工轮在 write_todos ↔ 返工之间打转直到撞 recursion limit
    （`tests/golden/test_tc3_precompletion_checklist_forces_a_revision` 是这条的活体反证：
    去掉本跳过后它 `GraphRecursionError`，grader 只被调用一次）。

    判据是**来源标记**（`lc_source`），不是措辞、也不是某个 middleware 的名字。
    """
    from langchain_core.messages import AIMessage, HumanMessage

    from deep_agent_service.harness import _is_runtime_injected_human, _latest_human_turn_index

    user = HumanMessage(content="给我一个可执行的建议")
    draft = AIMessage(content="我接下来打算查一下资料。")
    injected = HumanMessage(
        content="A grader reviewed your work against the rubric and asked for revisions.",
        name="rubric_grader",
        additional_kwargs={"lc_source": "rubric_grader"},
    )

    assert _is_runtime_injected_human(injected) is True
    assert _is_runtime_injected_human(user) is False
    # 注入之后，「用户最新的诉求」仍然是用户那条，不是 grader 那条。
    assert _latest_human_turn_index([user, draft, injected]) == 0
    # 用户真的又说了一句 ⇒ 边界照常前移。
    follow_up = HumanMessage(content="再补一个风险清单")
    assert _latest_human_turn_index([user, draft, injected, follow_up]) == 3
