import {createHash,randomBytes} from "node:crypto";
import {resolve} from "node:path";
import {defineConfig} from "@playwright/test";
import {FULLSTACK_E2E} from "./e2e/fullstack-smoke-fixture";
import native from "./playwright.aidt-native.config";

const scope = createHash("sha256").update(process.env.WORKSPACEX_ISOLATION_ID ?? "playwright-list").digest("hex").slice(0,16);
const socket = "/tmp/wsx-aidt-round-" + scope + ".sock";
const outputDir = process.env.AIDT_E2E_OUTPUT_DIR ?? "test-results/aidt-native-round";
const webServers = Array.isArray(native.webServer) ? native.webServer : native.webServer ? [native.webServer] : [];
export default defineConfig({
  ...native, outputDir,
  reporter:[["list"],["json",{outputFile:outputDir + "/results.json"}]],
  projects:native.projects?.map(project=>({...project,testMatch:"aidt-native-guide-round.spec.ts"})),
  webServer:[{
    command:"pnpm --filter @repo/skill-sandbox start", wait:{stdout:/skill-sandbox listening on unix:/},
    env:{SKILL_SANDBOX_SESSIONS_ONLY:"1",SKILL_SANDBOX_SOCKET:socket,SKILL_SANDBOX_MODULES_DIR:resolve(__dirname,"../skill-sandbox/node_modules")},
  }, ...webServers.map(server=> server.command.includes("start-fullstack-smoke-api") ? {...server,env:{...server.env,
    ENABLE_AIDT_MODULE:"1", KERNEL_DEFAULT_AGENT_MODEL_ID:FULLSTACK_E2E.agentModelId, KERNEL_NATIVE_RUNTIME:"1",NATIVE_SESSION_SOCKET:socket,NATIVE_SESSION_BINDING_KEY:randomBytes(32).toString("hex")}} : server)],
});
