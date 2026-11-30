import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { skills, wave2Runtime } from "@repo/contracts";
import { bearerOf } from "../chat-v2-send";

type Pack = { packId: string; packVersion: string; packDigest: string };
type ExactPin = { skillId: string; versionId: string };

export async function importExactChatSkill(admin: Page, apiBaseUrl: string, pack: Pack): Promise<ExactPin> {
  const response = await admin.request.post(new URL("/admin/skills/starter-pack-imports", apiBaseUrl).href, {
    headers: { Authorization: `Bearer ${await bearerOf(admin)}` },
    data: { packId: pack.packId, packVersion: pack.packVersion, expectedPackDigest: pack.packDigest, idempotencyKey: randomUUID() },
  });
  expect([200, 201], await response.text()).toContain(response.status());
  const imported = wave2Runtime.SkillStarterImportResult.parse(await response.json());
  expect(imported).toMatchObject(pack);
  expect(imported.skillIds).toHaveLength(1);
  expect(imported.versionIds).toHaveLength(1);
  return { skillId: imported.skillIds[0]!, versionId: imported.versionIds[0]! };
}

export async function mountExactChatSkill(
  page: Page,
  apiBaseUrl: string,
  threadId: string,
  pin: ExactPin,
  previous?: ExactPin,
): Promise<void> {
  if (previous) {
    if (pin.skillId === previous.skillId) throw new Error("The successor requires a different installed Skill");
    const remover = page.getByTestId(`chat-skill-unmount-${previous.skillId}`);
    await expect(remover).toBeVisible();
    await remover.click();
    await expect(page.getByTestId(`chat-skill-mounted-${previous.skillId}`)).toHaveCount(0);
  }
  await page.getByTestId("chat-skill-mount").click();
  await page.getByTestId(`chat-skill-mount-option-${pin.skillId}`).click();
  await expect(page.getByTestId(`chat-skill-mounted-${pin.skillId}`)).toBeVisible();

  const path = skills.operations.listThreadDeviations.path.replace(":threadId", encodeURIComponent(threadId));
  const response = await page.request.get(new URL(path, apiBaseUrl).href, { headers: { Authorization: `Bearer ${await bearerOf(page)}` } });
  expect(response.status(), await response.text()).toBe(200);
  const view = skills.operations.listThreadDeviations.out.parse(await response.json());
  const active = view.temporary.filter(mount => mount.removedAt === null);
  expect(active.filter(mount => mount.skillId === pin.skillId)).toMatchObject([pin]);
  if (previous) expect(active.some(mount => mount.skillId === previous.skillId)).toBe(false);
}
