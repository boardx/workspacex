import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { knowledgeGraph } from "@repo/contracts/chat-knowledge-graph";
import { FULLSTACK_E2E as F } from "./fullstack-smoke-fixture";
import { setShellLocale } from "./shell-locale";

const statement = `${F.publishedMemoryFixturePrefix}要求交付团队提前两个工作日完成上线复核`;
const question = `按照${F.publishedMemoryFixturePrefix}，上线复核要提前多久完成？`;
const title = "灯塔交付材料";

async function createProject(page: Page): Promise<string> {
  const creation = await page.evaluate(async ({ orgId, name }) => {
    const response = await fetch("/__fullstack_api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${window.localStorage.getItem("wsx.sessionToken")}` },
      body: JSON.stringify({ orgId, name, kind: "general", blueprintVersionId: null }),
    });
    return { status: response.status, data: await response.json() } as { status: number; data: { id: string } };
  }, { orgId: F.orgId, name: title });
  expect(creation.status).toBe(201);
  return creation.data.id;
}

function executeJourneySql(variables: Record<string, string>, sql: string): void {
  const database = process.env.PGDATABASE ?? "";
  const stack = process.env.COMPOSE_PROJECT_NAME ?? "";
  if (!/^wsx_[0-9a-f]+$/.test(database) || stack !== database.replace("_", "-")) {
    throw new Error("This fixture requires its own full-stack test database");
  }
  execFileSync("docker", ["compose", "-f", "../api/docker-compose.dev.yml", "-p", stack, "exec", "-T", "postgres",
    "psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1",
    "-v", `org=${F.orgId}`,
    ...Object.entries(variables).flatMap(([key, value]) => ["-v", `${key}=${value}`]),
  ], { input: sql });
}

function seedBoardKnowledge(projectId: string, evidenceId: string, claimId: string): void {
  executeJourneySql({ project: projectId, evidence: evidenceId, claim: claimId, owner: F.brainPublicationUserId, statement, title }, `
    BEGIN;
    INSERT INTO project_evidence (id, org_id, project_id, source_kind, resource_id, source_ref, excerpt, locator, resource_title)
    VALUES (:'evidence', :'org', :'project', 'whiteboard_note', :'evidence', :'evidence' || ':note', :'statement', '{"ordinal":4}', :'title');
    INSERT INTO claims (id, org_id, scope_kind, scope_id, status, statement, tsv, claim_kind, created_by, reviewed_by)
    VALUES (:'claim', :'org', 'project', :'project', 'accepted', :'statement', wsx_tsvector(:'statement'), 'fact', 'human', :'owner');
    INSERT INTO claim_project_evidence (claim_id, org_id, evidence_id, stance, source_kind, source_ref, excerpt)
    VALUES (:'claim', :'org', :'evidence', 'supporting', 'whiteboard_note', :'evidence' || ':note', :'statement');
    COMMIT;
  `);
}

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await setShellLocale(page, "zh-CN");
}

test("adopts project evidence, publishes the decision, and cites it in a separate Chat", async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await login(page, F.brainPublicationEmail, F.brainPublicationPassword);

  const projectId = await createProject(page);
  const evidenceId = `ev_${randomUUID()}`;
  const claimId = `clm-${randomUUID()}`;
  seedBoardKnowledge(projectId, evidenceId, claimId);
  await page.goto("/brain?tab=organization");
  await page.getByRole("link", { name: "建立组织大脑" }).click();
  await expect(page.getByRole("heading", { name: "选择知识来源项目" })).toBeVisible();
  await expect(page.getByText("当前还没有可查看的共享知识。发布后回到这里核对。")).toBeVisible();
  const projectLink = page.locator(`a[href="/projects/${projectId}?tab=brain"]`);
  await expect(projectLink).toBeVisible();
  await page.screenshot({ path: info.outputPath("11-01-organization-setup.png") });
  await projectLink.click();
  await expect(page.getByTestId(`project-evidence-${evidenceId}`)).toContainText(statement);
  await page.getByTestId(`project-brain-adopt-${claimId}`).click();
  await page.getByTestId(`project-brain-adopt-rationale-${claimId}`).fill("把上线前的复核提前量纳入交付验收");
  const [adoption] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith(`/knowledge-graph/projects/${projectId}/decisions`) && response.request().method() === "POST"),
    page.getByTestId(`project-brain-adopt-confirm-${claimId}`).click(),
  ]);
  expect(adoption.ok()).toBe(true);
  const { decisionClaimId } = knowledgeGraph.adoptProjectDecision.out.parse(await adoption.json());
  const decisionGroup = page.getByTestId("project-brain-group-decision");
  await expect(decisionGroup.getByTestId(`project-brain-adopted-from-${decisionClaimId}`)).toContainText("把上线前的复核提前量纳入交付验收");
  const decisionLink = decisionGroup.getByRole("link", { name: `打开项目决策：${statement}` });
  const decisionUrl = `/projects/${projectId}?tab=brain#project-brain-decision-${decisionClaimId}`;
  await expect(decisionLink).toHaveAttribute("href", decisionUrl);
  await page.goto(decisionUrl);
  await expect(decisionGroup.getByTestId(`project-brain-claim-${decisionClaimId}`)).toBeFocused();
  await page.screenshot({ path: info.outputPath("14-01-project-decision-record.png") });
  await decisionGroup.getByTestId(`project-brain-sources-${decisionClaimId}`).click();
  const sourceLink = page.getByTestId(`kg-evidence-jump-${evidenceId}`);
  await expect(sourceLink).toHaveAttribute("href", `/projects/${projectId}?tab=brain&evidence=${evidenceId}`);
  await sourceLink.click();
  await expect(page.getByTestId("project-evidence-reference-item")).toContainText(statement);
  await page.getByTestId("project-evidence-reference").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("01-project-decision-evidence.png") });

  const launch = page.getByTestId(`project-brain-promote-org-${decisionClaimId}`);
  await launch.click();
  await expect(page.getByTestId(`project-brain-publish-review-${decisionClaimId}`)).toContainText("打开项目原材料仍需项目权限");
  await page.screenshot({ path: info.outputPath("02-organization-publication-review.png") });
  const [publication] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith(`/knowledge-graph/projects/${projectId}/promote-to-org`) && response.request().method() === "POST"),
    page.getByTestId(`project-brain-publish-confirm-${decisionClaimId}`).click(),
  ]);
  expect(publication.ok()).toBe(true);
  const [result] = knowledgeGraph.promoteToOrg.out.parse(await publication.json()).results;
  if (result?.outcome !== "promoted") throw new Error(`Expected a new publication, received ${result?.outcome}`);
  const publishedId = result.personalClaimId;
  await page.getByRole("link", { name: "查看组织记忆" }).click();
  await expect(page.getByTestId(`brain-org-claim-${publishedId}`)).toContainText(statement);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath("03-organization-knowledge-mobile.png") });
  await page.getByRole("link", { name: "查看全部组织知识" }).click();
  await page.getByLabel("使用状态").selectOption("current");
  await expect(page.getByTestId(`brain-org-claim-${publishedId}`)).toBeVisible();
  await page.getByLabel("使用状态").selectOption("expired");
  await expect(page.getByText("没有符合条件的组织知识。")).toBeVisible();
  await page.getByRole("button", { name: "重置筛选" }).click();
  await page.screenshot({ path: info.outputPath("12-01-organization-review-mobile.png") });
  await page.getByRole("link", { name: `打开知识记录：${statement}` }).click();
  await expect(page.getByText(/项目原材料须凭项目权限核对/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("12-02-organization-record-scope-mobile.png") });
  await page.getByRole("link", { name: "查看全部组织知识" }).click();
  await page.getByRole("link", { name: "建立组织大脑" }).click();
  await expect(page.getByText("当前组织中可查看 1 条共享知识。")).toBeVisible();
  await page.screenshot({ path: info.outputPath("11-02-organization-setup-published-mobile.png") });

  await page.setViewportSize({ width: 1280, height: 1000 });
  const organizationUrl = `/brain?tab=organization&claim=${publishedId}`;
  await page.goto(organizationUrl);
  const handoff = page.getByRole("link", { name: "帮我做决策" });
  await expect(handoff).toHaveAttribute("href", `/chat?decisionClaim=${publishedId}`);
  await page.screenshot({ path: info.outputPath("15-01-organization-decision-handoff.png") });
  await handoff.click();
  await expect(page.getByText("已关联组织知识。")).toBeVisible();
  const composer = page.getByTestId("copilotkit-v2-input");
  await composer.fill("我的复核安排要兼顾交付时间。");
  await page.getByRole("button", { name: "帮我做决策" }).click();
  const decisionBrief = page.getByRole("dialog", { name: "帮我做决策" });
  await decisionBrief.getByRole("button", { name: "用这条知识起草问题" }).click();
  await expect(decisionBrief.getByLabel("你要决定什么？")).toHaveValue(new RegExp(statement));
  await decisionBrief.getByLabel("你要决定什么？").fill(question);
  await decisionBrief.getByLabel("备选方案（可选）").fill("提前两个工作日，或在上线当天复核");
  await decisionBrief.getByLabel("目标和约束（可选）").fill("按团队准则安排，保留可调时间");
  await page.screenshot({ path: info.outputPath("13-01-personal-decision-brief.png") });
  await decisionBrief.getByRole("button", { name: "写入消息草稿" }).click();
  await expect(composer).toHaveValue(/我的复核安排要兼顾交付时间。/);
  await expect(composer).toBeFocused();
  await expect(page.getByTestId("chat-ai-markdown")).toHaveCount(0);
  await page.getByTestId("copilotkit-v2-send").click();
  const citation = page.getByTestId(`kg-citation-${publishedId}`);
  await expect(citation).toBeVisible({ timeout: 35_000 });
  await expect(citation).toHaveAttribute("href", `/brain?tab=organization&claim=${publishedId}`);
  await expect(page.getByTestId("chat-ai-markdown").getByText(`${statement} 根据查询结果回答你`, { exact: false })).toBeVisible();
  await page.getByTestId("kg-why-recall-toggle").click();
  await expect(page.getByTestId(`kg-recall-reason-${publishedId}`)).toContainText("来自组织记忆");
  await page.screenshot({ path: info.outputPath("13-02-personal-decision-citation.png") });
  await citation.click();
  await expect(page.getByTestId(`brain-org-claim-${publishedId}`)).toContainText(statement);

  const member = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const outsider = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await login(member, F.brainEmail, F.brainPassword);
    await member.goto(organizationUrl);
    await expect(member.getByTestId(`brain-org-claim-${publishedId}`)).toBeVisible();
    await member.getByRole("link", { name: "帮我做决策" }).click();
    await expect(member.getByText("已关联组织知识。")).toBeVisible();
    await member.getByTestId("chat-context-toggle").click();
    await expect(member.getByTestId("chat-task-workbench-context-chip-memory")).toHaveText("记忆按访问权限检索");
    await member.keyboard.press("Escape");
    await member.screenshot({ path: info.outputPath("15-02-member-handoff-mobile.png") });

    await login(outsider, F.workflowRunsEmail, F.workflowRunsPassword);
    await outsider.goto(`/chat?decisionClaim=${publishedId}`);
    await expect(outsider.getByText(/这条组织知识当前不可用于决策/)).toBeVisible();
    await expect(outsider.getByText(statement)).toHaveCount(0);

    executeJourneySql({ claim: publishedId }, `
      UPDATE claims SET revoked_at = now(), status = 'superseded'
       WHERE org_id = :'org' AND scope_kind = 'org' AND id = :'claim';
    `);
    await page.getByRole("button", { name: "刷新" }).click();
    await expect(page.getByText(/当前组织中找不到这条知识/)).toBeVisible();
    await expect(page.getByText(statement)).toHaveCount(0);
    await member.reload();
    await expect(member.getByText(/这条组织知识当前不可用于决策/)).toBeVisible();
    await member.screenshot({ path: info.outputPath("15-03-withdrawn-handoff-mobile.png") });
  } finally {
    await member.close();
    await outsider.close();
  }
});
