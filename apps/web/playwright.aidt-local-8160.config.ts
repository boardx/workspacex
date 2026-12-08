import { defineConfig } from "@playwright/test";
import config from "./playwright.aidt-native-round.config";
export default defineConfig({
  ...config,
  projects: config.projects?.map(project => ({ ...project, testMatch: "aidt-local-round-8160.spec.ts" })),
  expect: { ...config.expect, timeout: 60000 },
  webServer: (Array.isArray(config.webServer) ? config.webServer : []).map(server =>
    server.command.includes("next build")
      ? { ...server, command: server.command.replace(/.*next start/, "next dev"), env: { ...server.env, NEXT_DIST_DIR: ".next-aidt-local-8160" } }
      : server),
});
