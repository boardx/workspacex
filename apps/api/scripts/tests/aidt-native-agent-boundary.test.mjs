import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { AIDT_NATIVE_AGENT_PATH, checkAidtNativeAgent } from "../lib/aidt-native-agent-boundary.mjs";

const source = readFileSync(new URL("../../" + AIDT_NATIVE_AGENT_PATH, import.meta.url), "utf8");
const controller = readFileSync(new URL("../../src/interface/controllers/aidt-stages.controller.ts", import.meta.url), "utf8");
test("only scoped Agent trust metadata after entity authorization is admitted", () => {
  assert.deepEqual(checkAidtNativeAgent(source, controller), []);
});
for (const [name, before, after] of [
  ["cross tenant", "v.org_id IS NOT DISTINCT FROM a.org_id", "true"],
  ["unpublished Skill", "pub.version_id=v.id", "true"],
  ["wrong tenant mount", "m.version_id = ANY(v.skill_version_ids)", "true"],
  ["wrong pinned Agent", "v.agent_id=a.id", "true"],
  ["unpublished Agent", "a.published_version_id IS NOT NULL", "true"],
  ["cross thread", "m.thread_id=$2", "true"],
  ["Skill content disclosure", "SELECT m.version_id", "SELECT m.version_id,v.instructions"],
  ["unscoped access", "this.db.withTenant(toOrgId(orgId)", "this.db.withoutTenant(toOrgId(orgId)"],
  ["extra tenant table", "JOIN skills sk", "JOIN chat_messages c ON true JOIN skills sk"],
]) test("refuses " + name, () => {
  assert.notEqual(source.replace(before, after), source);
  assert.ok(checkAidtNativeAgent(source.replace(before, after), controller).length);
});
test("refuses provisioning without prior project/entity authorization", () => {
  assert.ok(checkAidtNativeAgent(source, controller.replace("await this.service.entityThread(", "await skipped(")).length);
});
