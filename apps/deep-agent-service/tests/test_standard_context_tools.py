import asyncio
import json
from types import SimpleNamespace
import httpx
import pytest
from deep_agent_service import standard_context_tools as web

def runtime():
 return SimpleNamespace(tool_call_id='actual-call',config={'configurable':{'run_control_callback':{'base_url':'http://gateway','key':'service-secret','org_id':'org','run_id':'run','attempt_id':'run:0','lease_epoch':2}}})

def test_official_tool_schemas_hide_runtime_identity():
 for tool in web.standard_context_tools():
  assert 'runtime' not in tool.args
  assert 'orgId' not in tool.args
  assert 'token' not in tool.args
 assert [tool.name for tool in web.standard_context_tools()]==['wx_knowledge_search','wx_knowledge_read','wx_project_list','wx_project_read','wx_document_review_draft_read','wx_task_gates_draft_read','wx_decision_screen_draft_read','wx_process_map_draft_read','wx_support_draft_read','wx_decision_framing','wx_process_input_inspection','wx_board_task_snapshot','wx_cite']

@pytest.mark.parametrize('failure',['unauthorized','forbidden','status','redirect','oversize','invalid'])
def test_gateway_failures_are_bounded_and_secret_free(monkeypatch,failure):
 seen=[]
 def handle(request):
  seen.append(request)
  status={'unauthorized':401,'forbidden':403,'status':502,'redirect':302}.get(failure,200)
  return httpx.Response(status,stream=httpx.ByteStream(b'x'*(web._SCHEMA['limits']['maxResponseBytes']+1) if failure=='oversize' else b'{}'))
 original=httpx.AsyncClient
 monkeypatch.setattr(web.httpx,'AsyncClient',lambda **kwargs:original(transport=httpx.MockTransport(handle),**kwargs))
 with pytest.raises(web.StandardContextError) as error:asyncio.run(web._invoke('wx_project_list',{},runtime()))
 assert 'service-secret' not in str(error.value)
 assert len(seen)==1
 assert json.loads(seen[0].content)['toolCallId']=='actual-call'
 assert json.loads(seen[0].content)['orgId']=='org'

def test_project_context_refusal_returns_a_tool_result(monkeypatch):
 original=httpx.AsyncClient
 monkeypatch.setattr(web.httpx,'AsyncClient',lambda **kwargs:original(transport=httpx.MockTransport(lambda _:httpx.Response(503,stream=httpx.ByteStream(b'{"message":"private dependency details"}'))),**kwargs))
 result=asyncio.run(web._invoke('wx_project_read',{'projectId':'project'},runtime()))
 assert result.content=='Workspace context unavailable or request refused; no content confirmed. Do not automatically retry.'
 assert result.tool_call_id=='actual-call'
 assert result.name=='wx_project_read'
 assert result.status=='error'
 assert 'private dependency details' not in result.content


def test_unsupported_time_filter_never_dispatches(monkeypatch):
 monkeypatch.setattr(web.httpx,'AsyncClient',lambda **_:pytest.fail('must not dispatch'))
 with pytest.raises(web.StandardContextError):asyncio.run(web._invoke('wx_knowledge_search',{'query':'a','timeRange':{'from':'2020'}},runtime()))

def test_success_preserves_real_source_identity_and_scope(monkeypatch):
 result={'items':[{'sourceId':'chat-attachment:record','versionId':'sha256:'+'a'*64,'title':'Actual','excerpt':'Evidence','citationAnchor':{'kind':'chat-attachment','sourceRecordId':'record','threadId':'thread','messageId':'message','projectId':'project'}}],'scopeMode':'existing-file-retrieval','truncated':False}
 seen=[]
 def handle(request):
  seen.append(json.loads(request.content))
  return httpx.Response(200,stream=httpx.ByteStream(json.dumps(result).encode()))
 original=httpx.AsyncClient
 monkeypatch.setattr(web.httpx,'AsyncClient',lambda **kwargs:original(transport=httpx.MockTransport(handle),**kwargs))
 assert asyncio.run(web._invoke('wx_knowledge_search',{'query':'evidence','projectId':'project'},runtime()))==result
 assert seen[0]['toolArgs']=={'query':'evidence','projectId':'project'}
 assert len(seen)==1

def test_project_read_accepts_real_null_duration_but_rejects_zero(monkeypatch):
 segment={'id':'segment','workshopId':'project','agendaSegmentDefinitionId':'definition','ordinal':0,'title':'Undated','duration':None,'state':'active','mergedInto':None,'acceptedSources':[]}
 result={'overview':{'projectId':'project','name':'Supply chain','kind':'workshop','status':'active','currentAgendaSegment':segment,'roleCounts':{'facilitator':1,'groupLead':0,'member':1,'observer':0},'backflow':[],'blueprint':None},'observedAt':'2026-09-13T00:00:00Z','sourceRefs':[{'kind':'project-overview','projectId':'project'}]}
 original=httpx.AsyncClient
 monkeypatch.setattr(web.httpx,'AsyncClient',lambda **kwargs:original(transport=httpx.MockTransport(lambda _:httpx.Response(200,stream=httpx.ByteStream(json.dumps(result).encode()))),**kwargs))
 assert asyncio.run(web._invoke('wx_project_read',{'projectId':'project'},runtime()))==result
 result['overview']['currentAgendaSegment']['duration']=0
 with pytest.raises(web.StandardContextError):asyncio.run(web._invoke('wx_project_read',{'projectId':'project'},runtime()))


def test_organization_index_scope_and_canonical_segment_citation(monkeypatch):
 result={'items':[{'sourceId':'segment:s','versionId':'v1@sha256:'+'a'*64,'title':'Indexed file','excerpt':'Evidence','citationAnchor':{'kind':'indexed-segment','segmentId':'s','artifactId':'a','artifactVersionId':'v1','projectId':None,'anchor':{'kind':'page','locator':'3'}}}],'scopeMode':'organization-index-fts','coverage':'primary-file-index','truncated':False}
 seen=[]
 def handle(request):
  seen.append(json.loads(request.content))
  return httpx.Response(200,stream=httpx.ByteStream(json.dumps(result).encode()))
 original=httpx.AsyncClient
 monkeypatch.setattr(web.httpx,'AsyncClient',lambda **kwargs:original(transport=httpx.MockTransport(handle),**kwargs))
 assert asyncio.run(web._invoke('wx_knowledge_search',{'query':'evidence','scope':'organization-index'},runtime()))==result
 assert seen[0]['toolArgs']['scope']=='organization-index'
 assert seen[0]['orgId']=='org'


def test_w002_private_progress_and_legacy_receipt_use_the_same_read_tool(monkeypatch):
    progress = {"progress": {
        "requestId": "123e4567-e89b-42d3-a456-426614174000", "notesTrialId": "notes-trial",
    }}
    receipt = {"trialRunId": "gates-trial", "versionId": "gates-version", "expectedSha256": "a" * 64}
    seen = []

    def handle(request):
        body = json.loads(request.content)
        seen.append(body)
        result = {"status": "progress", "stage": "gates", "state": "not-queued"} \
            if "progress" in body["toolArgs"] else {"status": "unavailable"}
        return httpx.Response(200, stream=httpx.ByteStream(json.dumps(result).encode()))

    original = httpx.AsyncClient
    monkeypatch.setattr(web.httpx, "AsyncClient", lambda **kwargs: original(transport=httpx.MockTransport(handle), **kwargs))
    assert asyncio.run(web._invoke("wx_task_gates_draft_read", progress, runtime())) == {
        "status": "progress", "stage": "gates", "state": "not-queued",
    }
    assert asyncio.run(web._invoke("wx_task_gates_draft_read", receipt, runtime())) == {"status": "unavailable"}
    for invalid in [{**progress, **receipt}, {}, {"progress": {**progress["progress"], "orgId": "another"}}]:
        with pytest.raises(web.StandardContextError):
            asyncio.run(web._invoke("wx_task_gates_draft_read", invalid, runtime()))
    with_draft = {"progress": {**progress["progress"], "includeDraft": True}}
    assert asyncio.run(web._invoke("wx_task_gates_draft_read", with_draft, runtime())) == {
        "status": "progress", "stage": "gates", "state": "not-queued",
    }
    assert [row["toolArgs"] for row in seen] == [progress, receipt, with_draft]
    assert all(row["toolCallId"] == "actual-call" and row["orgId"] == "org" for row in seen)
