import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Notification } from "@repo/contracts/notifications";
import { I18nProvider } from "@/lib/i18n/provider";
import {
  REPLYING_PHASE_LABEL,
  RUN_ERROR_GENERIC,
  RUN_ERROR_UNKNOWN,
  RUN_RECOVERED_NOTICE,
  RUN_RESTORE_PHASE_LABEL,
  TRANSPORT_ERROR_TEXT,
  getReplyingPhaseLabel,
  getRunErrorGeneric,
  getRunErrorUnknown,
  getRunRecoveredNotice,
  getRunRestorePhaseLabel,
  getTransportErrorText,
} from "@/lib/chat-runtime-labels";
import {
  AGENT_RUN_ERROR_TEXT,
  AGENT_RUN_FAILURE_REASON_TEXT,
  getAgentRunErrorText,
  getAgentRunFailureReasonText,
} from "@/lib/agent-run-error-labels";
import {
  AIDT_CONTEXT_ERROR_TEXT,
  AIDT_CONTEXT_ERROR_TEXT_EN,
  describeCopilotkitV2RunError,
} from "@/lib/copilotkit-v2-error-copy";
import { ownedRunError, renderChatDisplayText } from "@/lib/chat-runtime-display";
import { ChatRuntimeRouteBadge } from "@/components/chat/chat-runtime-route-badge";
import { TaskNotifications } from "@/components/chat/workbench/task-notifications";
import { AgentPicker } from "@/components/chat/chat-composer-pickers";
import {
  WORK_SKILL_NAMES,
  workSkillDisplayName,
} from "@/lib/work-skill-display-copy";
import {
  WORK_SKILL_DESCRIPTIONS_EN,
  skillCatalogDescription,
  skillCatalogTitle,
  skillSourceLabel,
  skillStatusLabel,
  skillVisibilityLabel,
} from "@/lib/skill-catalog-copy";
import { SkillOfflineReadinessBadge } from "@/components/skill/skill-offline-readiness-badge";
import { SkillEntryPoints } from "@/components/skill/skill-entry-points";
import { SkillCatalogLive } from "@/components/skill/skill-catalog-live";
import { WorkCatalogReadinessBadge } from "@/components/skill/work-skill-catalog";
import { CapabilityCatalogScreen } from "@/components/admin/capability-catalog-screen";
import { SkillUrlImportPanel } from "@/components/admin/skill-url-import-panel";
import {
  AGENT_ROLE_CATEGORIES,
  ROLE_CATEGORY_LABEL,
  agentDisplayName,
  agentSubtitle,
  officialRoleDuty,
  roleCategoryLabel,
  type AgentDirectoryCard,
  type OfficialRolePackOffer,
} from "@/lib/agent-directory";
import { AgentDirectory } from "@/components/agent/agent-directory";
import { AgentDetail, workflowPrefill } from "@/components/agent/agent-detail";
import { AgentTagEditor } from "@/components/agent/agent-tag-editor";
import { OfficialDigitalHumanPanel } from "@/components/admin/official-digital-human-panel";

const apiMocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  getOfficialOffer: vi.fn(),
  getDisplayOffer: vi.fn(),
}));

vi.mock("@/lib/api-client", async (original) => {
  const actual = await original<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    apiRequest: apiMocks.apiRequest,
  };
});

vi.mock("@/lib/agent-directory", async (original) => {
  const actual = await original<typeof import("@/lib/agent-directory")>();
  return {
    ...actual,
    getOfficialRolePackOffer: apiMocks.getOfficialOffer,
  };
});

vi.mock("@/lib/authored-display-update", async (original) => {
  const actual = await original<typeof import("@/lib/authored-display-update")>();
  return {
    ...actual,
    getDisplayUpdateOffer: apiMocks.getDisplayOffer,
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/skill",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    status: "authenticated",
    session: { currentOrgId: "org-r13-r14", sessionToken: "tok-r13-r14", userId: "usr-1" },
    identity: { org: { name: "Acme Org" }, orgRole: "admin" },
  }),
  useOptionalSession: () => ({
    status: "authenticated",
    session: { currentOrgId: "org-r13-r14", sessionToken: "tok-r13-r14", userId: "usr-1" },
    identity: { org: { name: "Acme Org" }, orgRole: "admin" },
  }),
}));

const CJK_OR_FULLWIDTH_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;

function assertZeroCjkInSubtree(root: HTMLElement): void {
  expect(root.textContent ?? "").not.toMatch(CJK_OR_FULLWIDTH_RE);
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];
  for (const el of elements) {
    for (const attr of ["aria-label", "placeholder", "title"]) {
      const val = el.getAttribute(attr);
      if (val) {
        expect(val, `attribute ${attr} on ${el.tagName} leaked CJK: ${val}`).not.toMatch(
          CJK_OR_FULLWIDTH_RE,
        );
      }
    }
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.apiRequest.mockImplementation(async () => ({
    items: [],
    notifications: [],
    unreadCount: 0,
  }));
  apiMocks.getDisplayOffer.mockResolvedValue({
    available: false,
    metadataVersion: "2.0.0",
  });
});

afterEach(() => {
  cleanup();
});

describe("R13 Chat v2 bilingual localization", () => {
  it("localizes chat runtime labels, agent run errors, and CopilotKit v2 error copy without altering zh-CN defaults", () => {
    for (const code of Object.keys(TRANSPORT_ERROR_TEXT) as (keyof typeof TRANSPORT_ERROR_TEXT)[]) {
      expect(getTransportErrorText(code)).toBe(TRANSPORT_ERROR_TEXT[code]);
      expect(getTransportErrorText(code, "en")).not.toMatch(CJK_OR_FULLWIDTH_RE);
    }
    expect(getRunRecoveredNotice()).toBe(RUN_RECOVERED_NOTICE);
    expect(getRunRestorePhaseLabel()).toBe(RUN_RESTORE_PHASE_LABEL);
    expect(getReplyingPhaseLabel()).toBe(REPLYING_PHASE_LABEL);
    expect(getRunErrorUnknown()).toBe(RUN_ERROR_UNKNOWN);
    expect(getRunErrorGeneric()).toBe(RUN_ERROR_GENERIC);

    for (const enCopy of [
      getRunRecoveredNotice("en"),
      getRunRestorePhaseLabel("en"),
      getReplyingPhaseLabel("en"),
      getRunErrorUnknown("en"),
      getRunErrorGeneric("en"),
    ]) {
      expect(enCopy.length).toBeGreaterThan(0);
      expect(enCopy).not.toMatch(CJK_OR_FULLWIDTH_RE);
    }

    for (const code of Object.keys(AGENT_RUN_ERROR_TEXT) as (keyof typeof AGENT_RUN_ERROR_TEXT)[]) {
      expect(getAgentRunErrorText(code)).toBe(AGENT_RUN_ERROR_TEXT[code]);
      const enText = getAgentRunErrorText(code, "en");
      expect(enText).not.toMatch(CJK_OR_FULLWIDTH_RE);
    }
    for (const reason of Object.keys(
      AGENT_RUN_FAILURE_REASON_TEXT,
    ) as (keyof typeof AGENT_RUN_FAILURE_REASON_TEXT)[]) {
      expect(getAgentRunFailureReasonText(reason)).toBe(AGENT_RUN_FAILURE_REASON_TEXT[reason]);
      const enReason = getAgentRunFailureReasonText(reason, "en");
      expect(enReason).not.toMatch(CJK_OR_FULLWIDTH_RE);
    }

    expect(describeCopilotkitV2RunError("AIDT_CONTEXT_UNAVAILABLE")).toBe(
      AIDT_CONTEXT_ERROR_TEXT.AIDT_CONTEXT_UNAVAILABLE,
    );
    expect(describeCopilotkitV2RunError("AIDT_CONTEXT_UNAVAILABLE", null, "en")).toBe(
      AIDT_CONTEXT_ERROR_TEXT_EN.AIDT_CONTEXT_UNAVAILABLE,
    );
    expect(
      renderChatDisplayText(
        ownedRunError(AIDT_CONTEXT_ERROR_TEXT.AIDT_CONTEXT_UNAVAILABLE),
        "en",
      ),
    ).toBe(AIDT_CONTEXT_ERROR_TEXT_EN.AIDT_CONTEXT_UNAVAILABLE);
    for (const enVal of Object.values(AIDT_CONTEXT_ERROR_TEXT_EN)) {
      expect(enVal).not.toMatch(CJK_OR_FULLWIDTH_RE);
    }
  });

  it("renders ChatRuntimeRouteBadge and AgentPicker in zh-CN and pure English", () => {
    const probe = {
      healthy: false,
      availableCapabilities: [] as const,
      readyTextModelId: null,
    };

    const zhRender = render(
      <I18nProvider initialLocale="zh-CN">
        <div data-testid="route-zh">
          <ChatRuntimeRouteBadge
            securityMode="local-only"
            hasAuthenticatedSession
            cloudAuthorized={false}
            initialProbe={probe}
            onSecurityModeChange={vi.fn()}
            onOpenModelManager={vi.fn()}
          />
          <AgentPicker
            agents={[
              {
                id: "ag-1",
                name: "Strategy Bot",
                abbr: "SB",
                duty: "Strategy",
                roleLabel: "Partner",
                presence: "present",
              },
            ]}
            selectedAgentId="ag-1"
            disabled={false}
            onSelect={vi.fn()}
          />
        </div>
      </I18nProvider>,
    );
    expect(within(zhRender.getByTestId("route-zh")).getByTestId("chat-runtime-policy-pill").textContent).toContain(
      "A·纯本地",
    );
    expect(within(zhRender.getByTestId("route-zh")).getByRole("button", { name: "配置本地模型" })).toBeTruthy();
    cleanup();

    const enRender = render(
      <I18nProvider initialLocale="en">
        <div data-testid="route-en">
          <ChatRuntimeRouteBadge
            securityMode="local-only"
            hasAuthenticatedSession
            cloudAuthorized={false}
            initialProbe={probe}
            onSecurityModeChange={vi.fn()}
            onOpenModelManager={vi.fn()}
          />
          <AgentPicker
            agents={[
              {
                id: "ag-1",
                name: "Strategy Bot",
                abbr: "SB",
                duty: "Strategy",
                roleLabel: "Partner",
                presence: "present",
              },
            ]}
            selectedAgentId="ag-1"
            disabled={false}
            onSelect={vi.fn()}
          />
        </div>
      </I18nProvider>,
    );
    const rootEn = enRender.getByTestId("route-en");
    expect(within(rootEn).getByTestId("chat-runtime-policy-pill").textContent).toContain(
      "A · Local Only",
    );
    expect(within(rootEn).getByRole("button", { name: "Setup Local Model" })).toBeTruthy();
    assertZeroCjkInSubtree(rootEn);
  });

  it("renders TaskNotifications popover, filters, AI digest, and preferences with zero CJK in English", async () => {
    const sampleNotifications = [
      Notification.parse({
        id: "00000000-0000-4000-8000-000000000011",
        kind: "mention",
        title: "Mentioned you in Sprint Planning",
        body: "Please check the action items.",
        threadId: "thr-1",
        actionable: true,
        createdAt: "2026-12-16T00:00:00Z",
        readAt: null,
      }),
      Notification.parse({
        id: "00000000-0000-4000-8000-000000000012",
        kind: "task",
        title: "Weekly Brief completed",
        body: "Ready for review.",
        threadId: "thr-2",
        actionable: false,
        createdAt: "2026-12-16T00:05:00Z",
        readAt: null,
      }),
    ];
    apiMocks.apiRequest.mockImplementation(async (path: string) =>
      path === "/notifications"
        ? { notifications: sampleNotifications, unreadCount: 2 }
        : { items: [], notifications: [] },
    );

    render(
      <I18nProvider initialLocale="en">
        <div data-testid="notifications-en">
          <TaskNotifications
            variant="rail"
            sessionToken="tok-r13-r14"
            onOpenThread={vi.fn()}
          />
        </div>
      </I18nProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("task-notifications-trigger")).toHaveAccessibleName(
        "Notifications, 2 unread",
      ),
    );
    fireEvent.click(screen.getByTestId("task-notifications-trigger"));
    const dialog = screen.getByRole("dialog", { name: "Notifications" });
    fireEvent.click(within(dialog).getByRole("button", { name: "AI notification digest" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Notification preferences" }));

    expect(within(dialog).getByText(/AI Unread Digest/)).toBeTruthy();
    expect(within(dialog).getByText("Do Not Disturb (DND)")).toBeTruthy();
    assertZeroCjkInSubtree(screen.getByTestId("notifications-en"));
  });
});

describe("R14 Skills catalog, badges, entry points, and URL import bilingual localization", () => {
  it("provides localized English titles and descriptions for all 86 built-in Work Skills while preserving zh-CN defaults", () => {
    const ids = Object.keys(WORK_SKILL_NAMES);
    expect(ids.length).toBeGreaterThanOrEqual(86);
    for (const id of ids) {
      const zhTitle = workSkillDisplayName(id);
      const enTitle = workSkillDisplayName(id, "en");
      expect(zhTitle).toBe(WORK_SKILL_NAMES[id]);
      expect(enTitle).toBeTruthy();
      expect(enTitle).not.toMatch(CJK_OR_FULLWIDTH_RE);
      expect(skillCatalogTitle(WORK_SKILL_NAMES[id]!, id, "en")).toBe(enTitle);

      const enDesc = skillCatalogDescription(id, null, "en");
      expect(enDesc).toBe(WORK_SKILL_DESCRIPTIONS_EN[id]);
      expect(enDesc).not.toMatch(CJK_OR_FULLWIDTH_RE);
    }

    expect(skillVisibilityLabel("org-wide")).toBe("组织可见");
    expect(skillVisibilityLabel("org-wide", "en")).toBe("Organization-wide");
    expect(skillSourceLabel("自建", "en")).toBe("Custom");
    expect(skillSourceLabel("晋升生成", "en")).toBe("Promoted");
    expect(skillStatusLabel("已启用", "en")).toBe("Enabled");
    expect(skillStatusLabel("待审核", "en")).toBe("Pending Review");
  });

  it("renders SkillOfflineReadinessBadge, WorkCatalogReadinessBadge, SkillEntryPoints, and SkillUrlImportPanel with zero CJK in English", () => {
    const samplePlatformRow = {
      skillId: "sk-s006",
      name: "S006",
      workSkillId: "S006",
      platformStableName: "meeting-minutes",
      duty: "Synthesize meeting summaries",
      source: "自建" as const,
      status: "已启用" as const,
      visibility: "org-wide" as const,
      currentVersionId: "v1",
      satisfaction: 0.95,
      tags: [] as string[],
    };

    const zhView = render(
      <I18nProvider initialLocale="zh-CN">
        <div data-testid="skills-zh">
          <SkillOfflineReadinessBadge
            deviceTier="standard-16gb"
            availableCapabilities={["text.generate"]}
            requirements={{
              offlineSupported: true,
              minHardwareTier: "lite-8gb",
              requiredCapabilities: ["text.generate"],
              optionalCapabilities: [],
            }}
          />
          <WorkCatalogReadinessBadge readiness={{ overall: "not_ready", missingRequired: 2 }} />
          <SkillEntryPoints rows={[samplePlatformRow]} hrefOf={(r) => `/skill/${r.skillId}`} />
          <SkillUrlImportPanel onImported={async () => true} />
        </div>
      </I18nProvider>,
    );
    expect(within(zhView.getByTestId("skills-zh")).getByTestId("skill-offline-readiness-badge").textContent).toBe(
      "离线可用",
    );
    expect(within(zhView.getByTestId("skills-zh")).getByTestId("work-catalog-readiness-badge").textContent).toBe(
      "缺 2 项",
    );
    expect(within(zhView.getByTestId("skills-zh")).getByText("查资料·读材料")).toBeTruthy();
    expect(within(zhView.getByTestId("skills-zh")).getByText("从 URL 导入 Skill")).toBeTruthy();
    cleanup();

    const enView = render(
      <I18nProvider initialLocale="en">
        <div data-testid="skills-en">
          <SkillOfflineReadinessBadge
            deviceTier="standard-16gb"
            availableCapabilities={["text.generate"]}
            requirements={{
              offlineSupported: true,
              minHardwareTier: "lite-8gb",
              requiredCapabilities: ["text.generate"],
              optionalCapabilities: [],
            }}
          />
          <WorkCatalogReadinessBadge readiness={{ overall: "not_ready", missingRequired: 2 }} />
          <SkillEntryPoints rows={[samplePlatformRow]} hrefOf={(r) => `/skill/${r.skillId}`} />
          <SkillUrlImportPanel onImported={async () => true} />
        </div>
      </I18nProvider>,
    );
    const rootEn = enView.getByTestId("skills-en");
    expect(within(rootEn).getByTestId("skill-offline-readiness-badge").textContent).toBe(
      "Offline Ready",
    );
    expect(within(rootEn).getByTestId("work-catalog-readiness-badge").textContent).toBe(
      "Missing 2",
    );
    expect(within(rootEn).getByText("Research & Reading")).toBeTruthy();
    expect(within(rootEn).getByText("Meeting Summary")).toBeTruthy();
    expect(within(rootEn).getByText("Import Skill from URL")).toBeTruthy();
    assertZeroCjkInSubtree(rootEn);
  });

  it("renders SkillCatalogLive and CapabilityCatalogScreen with zero CJK in English", async () => {
    apiMocks.apiRequest.mockImplementation(async (path: string) => {
      if (path === "/skills") {
        return {
          items: [
            {
              skillId: "sk-s003",
              name: "企业内部检索",
              workSkillId: "S003",
              duty: "查看/编辑源码请点卡片上的「编辑源码」",
              taskDescription: null,
              source: "自建",
              status: "已启用",
              visibility: "org-wide",
              currentVersionId: "sv-1",
              satisfaction: 0.92,
              tags: ["Search"],
            },
          ],
          total: 1,
        };
      }
      if (path === "/capabilities") {
        return [
          {
            id: "cap-s003",
            orgId: "org-r13-r14",
            kind: "skill",
            name: "企业内部检索",
            workSkillId: "S003",
            taskDescription: null,
            scope: "org-wide",
            enabled: true,
            endpoint: null,
            abbr: null,
            duty: null,
            disabledReason: null,
          },
        ];
      }
      return { items: [], notifications: [], unreadCount: 0 };
    });

    render(
      <I18nProvider initialLocale="en">
        <div data-testid="catalogs-en">
          <SkillCatalogLive />
          <CapabilityCatalogScreen kind="skill" />
        </div>
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("admin-skill-list")).toBeTruthy());

    const root = screen.getByTestId("catalogs-en");
    expect(within(root).getAllByText("Enterprise Search").length).toBeGreaterThanOrEqual(2);
    assertZeroCjkInSubtree(root);
  });
});

describe("R14 Digital Experts directory, detail, tag editor, and official roles bilingual localization", () => {
  const OFFICIAL_EXPERTS: readonly {
    readonly id: string;
    readonly avatarKey: NonNullable<AgentDirectoryCard["avatar"]>["key"];
    readonly category: NonNullable<AgentDirectoryCard["roleCategory"]>;
    readonly expectedZh: string;
    readonly expectedEn: string;
  }[] = [
    {
      id: "D001",
      avatarKey: "dh-01-executive-strategy-partner",
      category: "executive",
      expectedZh: "高管与战略伙伴",
      expectedEn: "Executive / Strategy Partner",
    },
    {
      id: "D002",
      avatarKey: "dh-02-research-knowledge-analyst",
      category: "research",
      expectedZh: "研究与知识分析师",
      expectedEn: "Research & Knowledge Analyst",
    },
    {
      id: "D003",
      avatarKey: "dh-03-product-manager",
      category: "product",
      expectedZh: "产品经理",
      expectedEn: "Product Manager",
    },
    {
      id: "D005",
      avatarKey: "dh-05-sales-representative",
      category: "sales",
      expectedZh: "销售代表",
      expectedEn: "Sales Representative",
    },
    {
      id: "D006",
      avatarKey: "dh-06-customer-success-specialist",
      category: "customer_success",
      expectedZh: "客户成功专员",
      expectedEn: "Customer Success Specialist",
    },
    {
      id: "D007",
      avatarKey: "dh-07-project-operations-manager",
      category: "operations",
      expectedZh: "项目与运营经理",
      expectedEn: "Project / Operations Manager",
    },
    {
      id: "D011",
      avatarKey: "dh-11-design-thinking-expert",
      category: "design",
      expectedZh: "设计思维专家",
      expectedEn: "Design Thinking Expert",
    },
  ];

  it("returns localized titles, duties, subtitles, and categories for all 7 Official Digital Experts", () => {
    for (const cat of AGENT_ROLE_CATEGORIES) {
      expect(roleCategoryLabel(cat)).toBe(ROLE_CATEGORY_LABEL[cat]);
      expect(roleCategoryLabel(cat, "en")).not.toMatch(CJK_OR_FULLWIDTH_RE);
    }

    for (const expert of OFFICIAL_EXPERTS) {
      const card: AgentDirectoryCard = {
        agentId: `ag-${expert.id.toLowerCase()}`,
        versionId: "v1",
        name: expert.expectedZh,
        initials: expert.expectedEn.slice(0, 1),
        roleLabel: expert.expectedEn,
        avatar: { kind: "illustration", key: expert.avatarKey, alt: expert.expectedEn },
        roleCategory: expert.category,
        tags: [],
        catalogSource: "official",
        workflows: [{ stableId: "W001", name: "Research-to-Brief" }],
        readiness: "ready",
      };

      expect(agentDisplayName(card)).toBe(expert.expectedZh);
      expect(agentDisplayName(card, "en")).toBe(expert.expectedEn);

      const zhDuty = officialRoleDuty(card);
      const enDuty = officialRoleDuty(card, "en");
      expect(zhDuty).toBeTruthy();
      expect(enDuty).toBeTruthy();
      expect(enDuty).not.toMatch(CJK_OR_FULLWIDTH_RE);

      const enSubtitle = agentSubtitle(card, null, "en");
      expect(enSubtitle).toBe(enDuty);
      expect(enSubtitle).not.toMatch(CJK_OR_FULLWIDTH_RE);
    }
  });

  it("renders AgentDirectory, card modal, AgentDetail, AgentTagEditor, and OfficialDigitalHumanPanel with zero CJK in English", async () => {
    const salesCard: AgentDirectoryCard = {
      agentId: "ag-d005",
      versionId: "v1",
      name: "销售代表",
      initials: "S",
      roleLabel: "Sales Representative",
      avatar: { kind: "illustration", key: "dh-05-sales-representative", alt: "Sales Representative" },
      roleCategory: "sales",
      tags: [],
      catalogSource: "official",
      workflows: [{ stableId: "W001", name: "Research-to-Brief" }],
      readiness: "missing",
    };

    const sampleOffer: OfficialRolePackOffer = {
      packId: "official-role-pack",
      packVersion: "2.0.0",
      canEnable: true,
      requiredSkillPacks: [{ packId: "work-sales", packVersion: "1.1.0" }],
      pending: [
        {
          roleRef: "D001",
          name: "高管与战略伙伴",
          roleLabel: "Executive / Strategy Partner",
          avatar: { kind: "illustration", key: "dh-01-executive-strategy-partner", alt: "Executive" },
          roleCategory: "executive",
          tags: [],
          workflowAllowlist: ["W003"],
        },
      ],
      upgrades: [
        {
          agentId: "ag-d003",
          expectedPublishedVersionId: "ver-1",
          name: "产品经理",
          currentVersion: "1.0.0",
          targetVersion: "2.0.0",
          readySkillCount: 4,
          pendingSkillCount: 1,
        },
      ],
    };
    apiMocks.getOfficialOffer.mockResolvedValue(sampleOffer);

    render(
      <I18nProvider initialLocale="en">
        <div data-testid="agents-en">
          <AgentDirectory
            fetchDirectory={async () => [salesCard]}
            officialRoles={<OfficialDigitalHumanPanel layout="cards" onEnabled={vi.fn()} />}
            canManageOfficial
          />
          <AgentDetail
            agentId="ag-d005"
            onStartChat={vi.fn()}
            fetchCard={async () => ({ ...salesCard, readiness: "ready" })}
            fetchExtras={async () => ({
              duty: null,
              skillSource: "agent",
              skills: [
                {
                  skillId: "sk-s005",
                  versionId: "sv-1",
                  name: workSkillDisplayName("S005", "en") ?? "Meeting Prep",
                  duty: "Prepare pre-meeting account briefings.",
                },
              ],
              pendingSkills: [],
              delegationTargets: [
                {
                  agentId: "ag-d003",
                  name: "产品经理",
                  initials: "P",
                  roleLabel: "Product Manager",
                  avatar: { kind: "illustration", key: "dh-03-product-manager", alt: "PM" },
                },
              ],
              requireApprovalForHandoff: true,
            })}
          />
          <AgentTagEditor tags={["Sales", "Enterprise"]} editable disabled={false} onChange={vi.fn()} />
          <AgentTagEditor tags={[]} editable={false} disabled={false} onChange={vi.fn()} />
          <OfficialDigitalHumanPanel layout="cards" onEnabled={vi.fn()} />
        </div>
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("agent-card-ag-d005")).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("agent-detail-name").textContent).toBe("Sales Representative"));
    await waitFor(() => expect(screen.getByTestId("official-role-card-D001")).toBeTruthy());

    expect(screen.getByTestId("agent-detail-handoff-target").textContent).toBe("Product Manager");
    expect(workflowPrefill("Research to Brief", "en")).toBe(
      'Please help me start the "Research to Brief" workflow. My goal is: ',
    );

    fireEvent.click(screen.getByTestId("agent-card-ag-d005"));
    const modal = await screen.findByTestId("agent-card-details");
    assertZeroCjkInSubtree(modal);
    assertZeroCjkInSubtree(screen.getByTestId("agents-en"));
  });
});
