import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { setShellLocale } from "./shell-locale";
import { FULLSTACK_E2E as F } from "./fullstack-smoke-fixture";

const citedText = "北极星项目的总预算为 380 万元";
const uncitedText = "青松项目的验收时间为星期四";

function seedCompletedTurn(threadId: string, answerId: string, runId: string) {
  const database = process.env.PGDATABASE ?? "";
  const stack = process.env.COMPOSE_PROJECT_NAME ?? "";
  if (!/^wsx_[0-9a-f]+$/.test(database) || stack !== database.replace("_", "-")) {
    throw new Error("This fixture requires its own full-stack test database");
  }
  const found = ["uncited", "cited"].map((suffix) => ({
    claimId: `${threadId}-${suffix}`,
    channels: ["fts"],
    retrievalReasons: ["recall"],
    score: 0.02,
    graphPath: null,
  }));
  execFileSync("docker", [
    "compose", "-f", "../api/docker-compose.dev.yml", "-p", stack, "exec", "-T",
    "postgres", "psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1",
    "-v", `org=${F.orgId}`, "-v", `owner=${F.leadUserId}`, "-v", `agent=${F.agentId}`,
    "-v", `thread=${threadId}`, "-v", `question=${randomUUID()}`, "-v", `answer=${answerId}`, "-v", `run=${runId}`,
    "-v", `cited=${citedText}`, "-v", `uncited=${uncitedText}`, "-v", `found=${JSON.stringify(found)}`,
  ], { input: `
    BEGIN;
    INSERT INTO chat_threads
      (id, org_id, project_id, visibility_scope, phase, created_by, title)
    VALUES (:'thread', :'org', NULL, 'private', 'onsite', :'owner', '引用核对');
    INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body)
    VALUES (:'question', :'org', :'thread', 'human', :'owner', '北极星项目的预算是多少？');
    INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, agent_id, body, agent_run_id, reply_to_message_id)
    VALUES (:'answer', :'org', :'thread', 'agent', :'agent', :'agent', :'cited', :'run', :'question');
    INSERT INTO claims
      (id, org_id, statement, status, tsv, claim_kind, confidence, created_by, reviewed_by, scope_kind, scope_id, valid_from)
    VALUES
      (:'thread' || '-uncited', :'org', :'uncited', 'accepted', to_tsvector('simple', :'uncited'), 'fact', 1, 'human', :'owner', 'chat_session', :'thread', now()),
      (:'thread' || '-cited', :'org', :'cited', 'accepted', to_tsvector('simple', :'cited'), 'fact', 1, 'human', :'owner', 'chat_session', :'thread', now());
    INSERT INTO kg_turn_recalls (run_id, org_id, thread_id, requester_user_id, items, graph_degraded, degraded_channels)
    VALUES (:'run', :'org', :'thread', :'owner', :'found'::jsonb, true, ARRAY['graph']);
    COMMIT;
  ` });
}

test("Chat reconciles persisted recall and citations and explains a failed retrieval channel", async ({ page }, info) => {
  const threadId = `thr-recall-${randomUUID()}`;
  seedCompletedTurn(threadId, randomUUID(), randomUUID());
  await page.goto("/login");
  await page.getByTestId("login-email").fill(F.leadEmail);
  await page.getByTestId("login-password").fill(F.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await setShellLocale(page, "zh-CN");
  await page.goto(`/chat/${threadId}`);

  const cited = page.getByTestId(`kg-citation-${threadId}-cited`);
  await expect(cited).toContainText("[2]");
  await expect(cited).toHaveAttribute("title", citedText);
  await expect(page.getByTestId(`kg-citation-${threadId}-uncited`)).toHaveCount(0);
  const degraded = page.getByTestId("kg-recall-degraded");
  await expect(degraded).toContainText("可能缺少部分背景");
  await page.getByTestId("kg-why-recall-toggle").click();
  await expect(degraded).toContainText("关联");
  const uncited = page.getByTestId(`kg-recall-reason-${threadId}-uncited`);
  await expect(uncited).toContainText(uncitedText);
  await expect(uncited).toContainText("未引用");
  await expect(page.getByTestId(`kg-recall-reason-${threadId}-cited`)).toContainText("已引用");
  await uncited.getByRole("button", { name: "查看出处" }).click();
  await expect(page.getByTestId("kg-source-statement")).toContainText(uncitedText);
  await page.screenshot({ path: info.outputPath("memory-retrieval-details.png") });
});
