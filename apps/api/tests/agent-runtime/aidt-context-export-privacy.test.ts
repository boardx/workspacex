import { beforeEach, describe, expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import { getThreadMessagesFile, FileNotMaterializedError } from "../../src/application/chat/get-thread-messages-file";
import { ChatShareService, ShareUnavailableError } from "../../src/application/chat/share-chat";

vi.mock("../../src/application/chat/resolve-visibility", () => ({
  resolveVisibility: vi.fn(async () => ({ kind:"allow", actor:{projectRole:"facilitator"},thread:{},base:{} })),
}));
const actor = {orgId:toOrgId("privacy-unit"),userId:"owner",projectId:"project",threadId:"thread"};
// These tests prove ordering after the existing authorization seam, not real authorization or PostgreSQL RLS.
describe("governed S2 Chat exports fail closed before cached source content", () => {
  beforeEach(() => vi.clearAllMocks());
  it("does not read an already materialized Chat file when its source thread is governed", async () => {
    const findThreadFile = vi.fn();
    const dependencies = {chat:{sourcePrivacyGoverned:async()=>true,findThreadFile}};
    await expect(getThreadMessagesFile(dependencies as unknown as Parameters<typeof getThreadMessagesFile>[0],actor))
      .rejects.toBeInstanceOf(FileNotMaterializedError);
    expect(findThreadFile).not.toHaveBeenCalled();
  });
  it("does not copy any messages or attachments into a new public share", async () => {
    const findMessages = vi.fn(),attachmentsByMessage=vi.fn();
    const dependencies = {repo:{findOrganization:async()=>({kind:"organization"})},chat:{
      findThreadFacts:async()=>({createdBy:actor.userId}),sourcePrivacyGoverned:async()=>true,findMessages,
    },commands:{attachmentsByMessage}};
    const service = new ChatShareService(dependencies as unknown as ConstructorParameters<typeof ChatShareService>[0]);
    await expect(service.preview(actor)).rejects.toBeInstanceOf(ShareUnavailableError);
    await expect(service.create(actor,"old-preview")).rejects.toBeInstanceOf(ShareUnavailableError);
    expect(findMessages).not.toHaveBeenCalled();
    expect(attachmentsByMessage).not.toHaveBeenCalled();
  });
});
