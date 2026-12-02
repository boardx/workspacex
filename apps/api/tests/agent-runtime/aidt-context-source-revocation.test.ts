import { describe, expect, it } from "vitest";
import { revokedAidtInterviewIds } from "../../src/domain/chat/aidt-source-revocation";
import { chatPrivacyVisible, runPrivacyVisible } from "../../src/infrastructure/chat/aidt-chat-privacy";
const id = "11111111-1111-4111-8111-111111111111";
const card = {version:1,id,code:"U01",topicRevision:null,topic:"访谈",goal:"了解",original:"",adopted:"",guideConfirmed:true,
  consent:{observedAt:"2026-12-01T00:00:00.000Z",notes:true,photos:false}};
const fields = (notes=true) => ({[`interviewRecord:${id}`]:JSON.stringify({...card,consent:{...card.consent,notes}})});

describe("S2 source withdrawal selection", () => {
  it("revokes notes withdrawal, archive and source removal; keeps ordinary field corrections and new materials", () => {
    const old = fields();
    expect(revokedAidtInterviewIds(old,fields(false))).toEqual([id]);
    expect(revokedAidtInterviewIds(old,{})).toEqual([id]);
    expect(revokedAidtInterviewIds(old,{...old,[`interviewArchived:${id}`]:"true"})).toEqual([id]);
    expect(revokedAidtInterviewIds(old,{...old,unrelated:"changed"})).toEqual([]);
    expect(revokedAidtInterviewIds(old,{...old,[`interviewMaterial:${id}:new`]:"new source"})).toEqual([]);
    expect(revokedAidtInterviewIds({...old,[`interviewMaterial:${id}:old`]:"source"},old)).toEqual([id]);
    expect(revokedAidtInterviewIds({...old,[`discoveryFile:${id}`]:"source"},old)).toEqual([id]);
  });
  it.each(["notes","photos","audio","capture","asr"])("revokes a Chat-only %s permission withdrawal without material rows", scope => {
    const before: Record<string,unknown> = {...card.consent,[scope]:true};
    const after = {...before,[scope]:false};
    const record = (consent: Record<string,unknown>) => ({[`interviewRecord:${id}`]:JSON.stringify({...card,consent})});
    expect(revokedAidtInterviewIds(record(before),record(after))).toEqual([id]);
    if (scope === "capture" || scope === "asr") {
      const omitted = {...before};
      delete omitted[scope];
      expect(revokedAidtInterviewIds(record(before),record(omitted))).toEqual([id]);
    }
    expect(revokedAidtInterviewIds(record(after),record(before))).toEqual([]);
    expect(revokedAidtInterviewIds(record(after),record(after))).toEqual([]);
  });
  it("revokes archive when only a non-notes scope was allowed", () => {
    const old = {[`interviewRecord:${id}`]:JSON.stringify({...card,consent:{...card.consent,notes:false,photos:true}})};
    expect(revokedAidtInterviewIds(old,{...old,[`interviewArchived:${id}`]:"true"})).toEqual([id]);
  });
  it("does not revoke on consent regrant or repeated saves of already withdrawn fields", () => {
    expect(revokedAidtInterviewIds(fields(false),fields())).toEqual([]);
    expect(revokedAidtInterviewIds(fields(false),fields(false))).toEqual([]);
  });
  it("only permits hardcoded internal aliases in the shared SQL policy", () => {
    expect(() => chatPrivacyVisible("m;SELECT")).toThrow("invalid internal SQL alias");
    expect(() => runPrivacyVisible("r--")).toThrow("invalid internal SQL alias");
  });
});
