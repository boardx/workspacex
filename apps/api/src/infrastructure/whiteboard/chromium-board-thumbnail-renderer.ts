import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import type { BoardThumbnailRenderer } from '../../application/whiteboard/board-thumbnail';

const defaultBundle = fileURLToPath(new URL('../../../generated/board-thumbnail-renderer.js', import.meta.url));
const buildScript = fileURLToPath(new URL('../../../scripts/build-board-thumbnail-renderer.mjs', import.meta.url));
const run = promisify(execFile);

export function findBoardThumbnailChromium(): string | undefined {
  if (process.env.BOARD_THUMBNAIL_CHROMIUM || process.env.NODE_ENV === 'test') {
    return process.env.BOARD_THUMBNAIL_CHROMIUM;
  }
  return [
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', chromium.executablePath(),
  ].find(file => existsSync(file));
}

export class ChromiumBoardThumbnailRenderer implements BoardThumbnailRenderer {
  readonly enabled: boolean;
  private browser?: Browser;
  private bundle?: string;

  constructor(private readonly executable = findBoardThumbnailChromium(), private readonly bundlePath = defaultBundle) {
    this.enabled = Boolean(executable);
  }

  async render(input: Parameters<BoardThumbnailRenderer['render']>[0]): Promise<Buffer | null> {
    this.bundle ??= await readFile(this.bundlePath, 'utf8').catch(async (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT' || this.bundlePath !== defaultBundle) throw error;
      // Source-based hosts have the web workspace. Release images carry the prebuilt bundle.
      return (await run(process.execPath, [buildScript, '--stdout'], { timeout: 15_000, maxBuffer: 8 * 1024 * 1024 })).stdout;
    });
    if (!this.browser?.isConnected()) {
      this.browser = await chromium.launch({ executablePath: this.executable, timeout: 12_000, headless: true });
    }
    const context = await this.browser.newContext({ offline: true, serviceWorkers: 'block' });
    await context.route('**/*', route => route.abort());
    let renderTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const render = async () => {
        const page = await context.newPage();
        await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; img-src blob: data:; style-src \'unsafe-inline\'">');
        await page.addScriptTag({ content: this.bundle });
        const result = await page.evaluate(data => {
          const renderThumbnail = Reflect.get(window, 'renderBoardThumbnail') as (input: typeof data) => Promise<string | null>;
          return renderThumbnail(data);
        }, input);
        return result === null ? null : Buffer.from(result, 'base64');
      };
      return await Promise.race([render(), new Promise<never>((_, reject) => {
        renderTimeout = setTimeout(() => reject(new Error('BOARD_THUMBNAIL_RENDER_TIMEOUT')), 18_000);
      })]);
    } finally {
      clearTimeout(renderTimeout);
      await context.close();
    }
  }

  async close(): Promise<void> {
    await this.browser?.close();
    this.browser = undefined;
  }
}
