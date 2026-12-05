import { defineConfig, devices } from '@playwright/test';
import fullstack from './playwright.fullstack-smoke.config';
const executable = process.env.BOARD_THUMBNAIL_CHROMIUM;
const servers = Array.isArray(fullstack.webServer) ? fullstack.webServer : fullstack.webServer ? [fullstack.webServer] : [];

export default defineConfig({
  ...fullstack,
  webServer: servers.map(server => ({
    ...server,
    command: process.env.BOARD_THUMBNAIL_E2E_WEB === 'dev' && server.command.includes('next build')
      ? `next dev -p ${process.env.WORKSPACEX_WEB_PORT}`
      : server.command,
    env: { ...server.env, ...(executable && { BOARD_THUMBNAIL_CHROMIUM: executable }) },
    stdout: 'pipe',
    stderr: 'pipe',
  })),
  use: { ...fullstack.use, ...(executable && { launchOptions: { executablePath: executable } }) },
  testMatch: ['board-library-thumbnail.spec.ts'],
  projects: [{ name: 'board-library-thumbnail', use: { ...devices['Desktop Chrome'] }, testMatch: ['board-library-thumbnail.spec.ts'] }],
  expect: { ...fullstack.expect, timeout: 20_000 },
  workers: 1,
  retries: 0,
  outputDir: 'test-results/board-library-thumbnail',
});
