import { defineConfig } from "@playwright/test";
import workStack from "./playwright.work-stack-browser.config";

// Own result directory: a research slice must not erase the role/W029 evidence.
export default defineConfig({
  ...workStack,
  projects: [{ name: "work-stack-research", testMatch: ["w001-browser-journey.spec.ts"] }],
  outputDir: "test-results/work-stack-research",
  reporter: [["list"], ["json", { outputFile: "test-results/work-stack-research-summary.json" }]],
});
