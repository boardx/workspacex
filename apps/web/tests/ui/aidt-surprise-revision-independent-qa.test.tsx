import * as React from "react";
import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {SharedStage} from "@repo/contracts/aidt-stages";
import {AidtDefinitionChatArtifact} from "@/features/aidt/components/aidt-definition";
import {isAidtSurpriseConfirmed} from "@/features/aidt/lib/aidt-surprise-reflection";
import {emptyAidtUiDrafts,type AidtUiStageDraft} from "@/features/aidt/lib/aidt-ui-drafts";
const mocks=vi.hoisted(()=>({api:vi.fn(),save:vi.fn()}));
vi.mock("@/lib/api-client",()=>({apiRequest:mocks.api}));
vi.mock("@/components/session/session-provider",()=>({useOptionalSession:()=>({session:{currentOrgId:"qa-org",userId:"qa-member",sessionToken:"synthetic-token"}})}));
const id="11111111-1111-4111-8111-111111111111",card={id,participantCode:"U01",headline:"懂口味仍犹豫",headlineKind:"student-summary" as const,context:"合成测试记录",quote:"知道口味但想稳妥",sourceRef:"U01.txt 第2行",photoRef:""};
const fields={['interviewConfirmed:'+id]:"true",['interviewRecord:'+id]:JSON.stringify({version:1,id,code:"U01",topicRevision:1,topic:"点单",goal:"了解过程",original:"上次如何点单",adopted:"上次如何点单",guideConfirmed:true,consent:{notes:true,audio:false,photos:false,observedAt:"2026-11-22T00:00:00.000Z"}})};
const evidence=SharedStage.parse({projectId:"qa-project",stageId:2,revision:2,updatedBy:"qa-member",updatedAt:"2026-11-22T00:00:00.000Z",sourceStageRevisions:[],content:{schemaVersion:1,draft:{fields,ideas:[],selectedIdeaId:"",discoveryCards:[card]}}});
let snapshot:AidtUiStageDraft,persisted:AidtUiStageDraft;
function initial():AidtUiStageDraft{return {...emptyAidtUiDrafts()[3]!,fields:{definitionPrimaryEntity:"true",definitionEvidenceRevision:"2",surpriseStatus:"none",surpriseConfirmed:"true"}};}
function Host({readOnly=false}:{readOnly?:boolean}){const[draft,setDraft]=React.useState(snapshot);const update=(change:(old:AidtUiStageDraft)=>AidtUiStageDraft)=>{snapshot=change(snapshot);setDraft(snapshot);};return <AidtDefinitionChatArtifact projectId="qa-project" entityId="primary-surprise" draft={draft} savedDraft={persisted} update={update} readOnly={readOnly} availableCards={[card]} availableCardsRevision={2} discoveryCardFields={fields} definitionRevision={3} messages={[]} loading={false} running={false} requestSave={()=>{mocks.save(snapshot);persisted=structuredClone(snapshot);}}/>;}
beforeEach(()=>{vi.clearAllMocks();snapshot=initial();persisted=structuredClone(snapshot);mocks.api.mockImplementation(async(url:string)=>{if(url.endsWith("/aidt/stages/2")||url.endsWith("/aidt/stages/2/revision/2"))return {stage:evidence};throw new Error("unexpected scoped QA request");});});afterEach(cleanup);
async function edit(){const button=await screen.findByRole("button",{name:"修订记录"});await waitFor(()=>expect(button).toBeEnabled());fireEvent.click(button);}
it("opens the confirmed none record for revision without mutating or saving it",async()=>{render(<Host/>);await edit();expect(screen.getByRole("radio",{name:"暂无意外发现"})).toBeChecked();expect(snapshot).toEqual(persisted);expect(mocks.save).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"收起编辑区"}));expect(screen.queryByRole("radio",{name:"暂无意外发现"})).toBeNull();expect(snapshot).toEqual(persisted);});
it("requires evidence and a fresh explicit confirmation before saving none to found", async () => {
  render(<Host />);
  await edit();
  fireEvent.click(screen.getByRole("radio", { name: "有意外发现" }));
  expect(snapshot.fields.surpriseConfirmed).toBe("");
  expect(screen.queryByRole("button", { name: "确认当前产物" })).toBeNull();
  expect(screen.getByText(/请填写原先判断、具体发现/)).toBeInTheDocument();
  expect(mocks.save).not.toHaveBeenCalled();

  fireEvent.change(screen.getByRole("textbox", { name: "原先我们怎么想" }), { target: { value: "原以为不了解口味" } });
  fireEvent.change(screen.getByRole("textbox", { name: "实际看到或听到了什么" }), { target: { value: "懂口味仍犹豫" } });
  expect(screen.queryByRole("button", { name: "确认当前产物" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: /U01 · 懂口味仍犹豫/ }));
  expect(mocks.save).not.toHaveBeenCalled();

  const before = mocks.api.mock.calls.length;
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "确认当前产物" })); });
  expect(mocks.api.mock.calls.length).toBeGreaterThan(before);
  expect(mocks.save).toHaveBeenCalledOnce();
  expect(persisted.fields.surpriseStatus).toBe("found");
  expect(persisted.fields.surpriseSourceRevision).toBe("2");
  expect(isAidtSurpriseConfirmed(persisted, [card], 2)).toBe(true);
});
it("has no edit control in read-only mode and blocks the control if source access is revoked",async()=>{const view=render(<Host readOnly/>);expect(screen.queryByRole("button",{name:"修订记录"})).toBeNull();view.unmount();mocks.api.mockRejectedValue(new Error("403 source access revoked"));render(<Host/>);await act(async()=>undefined);expect(screen.getByRole("button",{name:"修订记录"})).toBeDisabled();expect(snapshot).toEqual(persisted);expect(mocks.save).not.toHaveBeenCalled();});

it("keeps an explicit save path after locally confirming a changed historical record",async()=>{render(<Host/>);await edit();fireEvent.click(screen.getByRole("radio",{name:"有意外发现"}));fireEvent.change(screen.getByRole("textbox",{name:"原先我们怎么想"}),{target:{value:"原以为不了解口味"}});fireEvent.change(screen.getByRole("textbox",{name:"实际看到或听到了什么"}),{target:{value:"懂口味仍犹豫"}});fireEvent.click(screen.getByRole("checkbox",{name:/U01 · 懂口味仍犹豫/}));fireEvent.click(screen.getByRole("button",{name:"确认本组反思"}));expect(mocks.save).not.toHaveBeenCalled();expect(persisted.fields.surpriseStatus).toBe("none");const save=screen.getByRole("button",{name:"重试保存确认"});const before=mocks.api.mock.calls.length;await act(async()=>{fireEvent.click(save);});expect(mocks.api.mock.calls.length).toBeGreaterThan(before);expect(mocks.save).toHaveBeenCalledOnce();expect(persisted.fields.surpriseStatus).toBe("found");expect(isAidtSurpriseConfirmed(persisted,[card],2)).toBe(true);});
