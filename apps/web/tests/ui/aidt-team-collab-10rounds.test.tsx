import { beforeEach, describe, expect, it } from "vitest";
import { getCloudAidtStore } from "@/lib/aidt/cloud-aidt-store";
import {
  AidtCollabError,
  getAidtCloudCollab,
  type AidtActorContext,
} from "@/lib/aidt/aidt-cloud-collab";

const ALICE: AidtActorContext = {
  userId: "u-alice",
  name: "Alice（组长）",
  email: "alice@aidt.edu",
};
const BOB: AidtActorContext = {
  userId: "u-bob",
  name: "Bob（研究员）",
  email: "bob@aidt.edu",
};
const CAROL: AidtActorContext = {
  userId: "u-carol",
  name: "Carol（观察员）",
  email: "carol@aidt.edu",
};
const DAVE: AidtActorContext = {
  userId: "u-dave",
  name: "Dave（外部访客）",
  email: "dave@external.org",
};

describe("AIDT Multi-User Cloud Collaboration: 10-Round Invite, Accept, Admin Edit & Data Sharing Audit", () => {
  beforeEach(() => {
    getAidtCloudCollab().resetForTests();
  });

  it("executes all 10 rounds of multi-user AIDT online collaboration cleanly", () => {
    const store = getCloudAidtStore();
    const collab = getAidtCloudCollab();

    // Round 1: Admin Alice creates workshop & authors Step 1-2 data
    const { workshop: wsA } = store.create({
      title: "智慧校园减碳工作坊",
      teamName: "第 3 创新小组",
      members: "Alice（组长）",
      tags: ["Design Thinking", "Cloud"],
    });
    store.applyStepAction(wsA.id, 0, {
      action: "save_fields",
      fields: { problem: "食堂高峰期剩菜率高达 22%" },
    });
    store.addStepMessage(wsA.id, 1, "访谈 12 位同学发现菜量不可选是主因");
    const snap1 = collab.getSnapshot(wsA, ALICE);
    expect(snap1.myRole).toBe("admin");
    expect(snap1.canManageTeam).toBe(true);
    expect(snap1.members).toHaveLength(1);

    // Round 2: Admin Alice invites Bob (member) & Carol (viewer); validates invalid email & idempotency
    expect(() =>
      collab.sendInvitation(wsA, ALICE, { email: "not-an-email", role: "member" }),
    ).toThrow(AidtCollabError);
    const invBob = collab.sendInvitation(wsA, ALICE, {
      email: BOB.email,
      name: BOB.name,
      role: "member",
    });
    expect(invBob.invitation.inviteCode).toHaveLength(6);
    expect(invBob.invitation.status).toBe("pending");
    const invBobResend = collab.sendInvitation(wsA, ALICE, {
      email: BOB.email,
      name: BOB.name,
      role: "member",
    });
    expect(invBobResend.invitation.id).toBe(invBob.invitation.id);

    const invCarol = collab.sendInvitation(wsA, ALICE, {
      email: CAROL.email,
      name: CAROL.name,
      role: "viewer",
    });
    expect(collab.listMyInvitations(BOB)).toHaveLength(1);
    expect(collab.listMyInvitations(CAROL)).toHaveLength(1);

    // Round 3: Bob accepts invitation via 6-char code -> immediately receives Alice's live workshop data
    const bobAccepted = collab.acceptInvitation(
      invBob.invitation.inviteCode,
      BOB,
      (id) => store.get(id),
    );
    expect(bobAccepted.invitation.status).toBe("accepted");
    expect(bobAccepted.workshop.steps[0]?.fields.problem).toContain("剩菜率高达 22%");
    expect(bobAccepted.workshop.steps[1]?.notes[0]?.value).toContain("12 位同学");
    expect(bobAccepted.workshop.members).toContain("Bob（研究员）");
    expect(collab.listMyInvitations(BOB)).toHaveLength(0);

    // Round 4: Cross-member live data sharing: Bob edits Step 2 & generates report -> Alice sees immediately
    store.addStepMessage(wsA.id, 2, "HMW：如何让同学在 5 秒内按食量自由选配半份菜？");
    collab.recordDataUpdate(wsA, BOB, "在第 3 步提交了 HMW 问题重构");
    store.generateReport(wsA.id);
    const aliceSeesBob = store.get(wsA.id)!;
    expect(aliceSeesBob.steps[2]?.notes[0]?.value).toContain("半份菜");
    expect(aliceSeesBob.report.markdown).toContain("智慧校园减碳工作坊");
    expect(collab.getSnapshot(wsA, ALICE).activityFeed[0]?.actorName).toBe(BOB.name);

    // Round 5: Carol accepts as viewer -> RBAC blocks Carol from inviting/editing members; Admin Alice edits Bob
    collab.acceptInvitation(invCarol.invitation.token, CAROL, (id) => store.get(id));
    expect(() =>
      collab.sendInvitation(wsA, CAROL, { email: DAVE.email, role: "member" }),
    ).toThrow(AidtCollabError);
    expect(() =>
      collab.updateSharePolicy(wsA, CAROL, { mode: "link_edit" }),
    ).toThrow(AidtCollabError);

    const bobMember = collab
      .getSnapshot(wsA, ALICE)
      .members.find((m) => m.email === BOB.email)!;
    const afterEdit = collab.updateMember(wsA, ALICE, bobMember.id, {
      name: "Bob（联合组长）",
      role: "admin",
    });
    expect(afterEdit.members.find((m) => m.id === bobMember.id)?.role).toBe("admin");
    expect(wsA.members).toContain("Bob（联合组长）");

    // Round 6: Last-admin safety gate (demote Alice -> ok while Bob is admin; then Bob cannot demote/remove himself)
    const aliceMember = afterEdit.members.find((m) => m.email === ALICE.email)!;
    collab.updateMember(wsA, ALICE, aliceMember.id, { role: "member" });
    expect(() =>
      collab.updateMember(wsA, BOB, bobMember.id, { role: "member" }),
    ).toThrow(/至少需要保留一位管理员/);
    expect(() => collab.removeMember(wsA, BOB, bobMember.id)).toThrow(
      /不能移除小组最后一位管理员/,
    );
    // Restore Alice as admin & remove Carol cleanly
    collab.updateMember(wsA, BOB, aliceMember.id, { role: "admin" });
    const carolMember = collab
      .getSnapshot(wsA, ALICE)
      .members.find((m) => m.email === CAROL.email)!;
    const afterRemove = collab.removeMember(wsA, ALICE, carolMember.id);
    expect(afterRemove.members.some((m) => m.email === CAROL.email)).toBe(false);

    // Round 7: Revoke & Decline lifecycle for Dave
    const invDave1 = collab.sendInvitation(wsA, ALICE, {
      email: DAVE.email,
      name: DAVE.name,
      role: "viewer",
    });
    collab.revokeInvitation(wsA, ALICE, invDave1.invitation.id);
    expect(() =>
      collab.acceptInvitation(invDave1.invitation.token, DAVE, (id) => store.get(id)),
    ).toThrow(/撤回/);

    const invDave2 = collab.sendInvitation(wsA, ALICE, {
      email: DAVE.email,
      name: DAVE.name,
      role: "viewer",
    });
    const declined = collab.declineInvitation(invDave2.invitation.token, DAVE);
    expect(declined.status).toBe("declined");

    // Round 8: Share link data sharing (`team` -> blocked; `link_read` -> read; `link_edit` -> join & collaborate)
    const shareCode = collab.getSnapshot(wsA, ALICE).sharePolicy.shareCode;
    expect(() =>
      collab.accessByShareCode(shareCode, DAVE, (id) => store.get(id), false),
    ).toThrow(/仅小组成员可见/);

    collab.updateSharePolicy(wsA, ALICE, { mode: "link_read" });
    const readAccess = collab.accessByShareCode(
      shareCode,
      DAVE,
      (id) => store.get(id),
      false,
    );
    expect(readAccess.permission).toBe("read");
    expect(readAccess.joined).toBe(false);
    expect(readAccess.workshop.steps[0]?.fields.problem).toContain("剩菜率高达 22%");

    collab.updateSharePolicy(wsA, ALICE, { mode: "link_edit" });
    const editJoin = collab.accessByShareCode(
      shareCode,
      DAVE,
      (id) => store.get(id),
      true,
    );
    expect(editJoin.permission).toBe("edit");
    expect(editJoin.joined).toBe(true);
    expect(editJoin.collab.members.some((m) => m.email === DAVE.email)).toBe(true);

    // Round 9 & 10: Multi-workshop isolation — Workshop B stays completely isolated from Workshop A's members
    const { workshop: wsB } = store.create({
      title: "独立机密项目 B",
      teamName: "机密组",
      members: "Carol（观察员）",
    });
    const snapB = collab.getSnapshot(wsB, CAROL);
    expect(snapB.myRole).toBe("admin");
    expect(snapB.members.some((m) => m.email === BOB.email)).toBe(false);
    expect(snapB.sharePolicy.shareCode).not.toBe(shareCode);
  });
});
