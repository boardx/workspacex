import { setShellLocale } from "./shell-locale";
import { expect, test, type Response } from "@playwright/test";
import { knowledgeGraph as C } from "@repo/contracts/chat-knowledge-graph";
import { FULLSTACK_E2E as F } from "./fullstack-smoke-fixture";
const paths = [C.getPersonalKnowledge.path, C.getBrainOverview.path, C.getOrgKnowledge.path];
function responseFor(path: string) { return (response: Response) => new URL(response.url()).pathname === `/__fullstack_api${path}` && response.request().method() === "GET"; }

test("brain shell and session/shared views retain real empty API state across locale and reload", async ({ page }, info) => {
 await info.attach("verification-boundary", {body:Buffer.from("Dedicated consultant, real API/PG empty personal and conversation reads plus organization memory. Does not prove nonempty conversation extraction, mutations, models, or localization of personal/About me/consolidation views."),contentType:"text/plain"});
 const reads: string[]=[]; page.on("request", r=>{if(r.method()==="GET"&&paths.some(path=>new URL(r.url()).pathname===`/__fullstack_api${path}`)) reads.push(new URL(r.url()).pathname);});
 await page.setViewportSize({width:1280,height:1000}); await page.goto("/login");
 await page.getByTestId("login-email").fill(F.brainEmail); await page.getByTestId("login-password").fill(F.brainPassword); await page.getByTestId("login-submit").click(); await expect(page).toHaveURL(/\/home$/);
 const [personalResponse,overviewResponse]=await Promise.all([page.waitForResponse(responseFor(C.getPersonalKnowledge.path)),page.waitForResponse(responseFor(C.getBrainOverview.path)),page.goto("/brain")]);
 expect(personalResponse.status()).toBe(200); expect(overviewResponse.status()).toBe(200);
 const personal=C.getPersonalKnowledge.out.parse(await personalResponse.json()); const overview=C.getBrainOverview.out.parse(await overviewResponse.json());
 expect(personal.claims).toHaveLength(0); expect(personal.scope).toEqual({kind:"personal",id:F.brainUserId}); expect(overview.threads).toHaveLength(0);
 await setShellLocale(page, "en");
 await expect(page.getByRole("heading",{name:"Brain",exact:true})).toBeVisible(); await page.getByTestId("brain-tab-sessions").click();
 await expect(page.getByTestId("brain-sessions")).toContainText("No conversation memories yet");
 const count=reads.length; await setShellLocale(page, "zh-CN"); await expect(page.getByTestId("brain-tab-sessions")).toHaveAttribute("data-state","active"); await setShellLocale(page, "en"); expect(reads).toHaveLength(count);
 await page.getByTestId("brain-tab-shared").click();
 await expect(page.getByRole("link", { name: "View organization memory" })).toHaveAttribute("href", "/brain?tab=organization");
 const beforeOrganization = reads.length;
 const [orgResponse] = await Promise.all([
  page.waitForResponse(responseFor(C.getOrgKnowledge.path)),
  page.getByRole("link", { name: "View organization memory" }).click(),
 ]);
 await expect(page).toHaveURL(/\/brain\?tab=organization$/);
 expect(orgResponse.status()).toBe(200);
 const org = C.getOrgKnowledge.out.parse(await orgResponse.json());
 expect(org.scope.kind).toBe("org");
 await expect(page.getByRole("heading", { name: "Organization brain" })).toBeVisible();
 expect(reads.slice(beforeOrganization)).toEqual([`/__fullstack_api${C.getOrgKnowledge.path}`]);
 if (org.claims.length === 0) {
  await expect(page.getByText("No organization memories yet.", { exact: false })).toBeVisible();
 } else {
  for (const claim of org.claims) await expect(page.getByTestId(`brain-org-claim-${claim.id}`)).toContainText(claim.statement);
 }
 const orgCount = reads.length;
 await setShellLocale(page, "zh-CN");
 await expect(page.getByRole("heading", { name: "组织大脑" })).toBeVisible();
 await setShellLocale(page, "en");
 expect(reads).toHaveLength(orgCount);

 for (const width of [1280, 375]) {
  await page.setViewportSize({ width, height: 1000 });
  for (const element of [page.getByRole("heading", { name: "Organization brain" }), page.getByRole("link", { name: "Back to my brain" })]) {
   const box = await element.boundingBox();
   expect(box!.x).toBeGreaterThanOrEqual(0);
   expect(box!.x + box!.width).toBeLessThanOrEqual(width);
   await expect(element).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(`brain-organization-${width}-en.png`) });
 }
 await page.setViewportSize({ width: 1280, height: 1000 });
 const [reloaded] = await Promise.all([page.waitForResponse(responseFor(C.getOrgKnowledge.path)), page.reload()]);
 expect(C.getOrgKnowledge.out.parse(await reloaded.json())).toEqual(org);
 await expect(page.getByRole("heading", { name: "Organization brain" })).toBeVisible();
 await page.getByRole("link", { name: "Back to my brain" }).click();
 await expect(page.getByRole("heading", { name: "Brain", exact: true })).toBeVisible();
});
