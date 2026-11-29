const {chromium} = require('../../node_modules/playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {hashes} = require('./audit-source.cjs');

const out = process.env.MENU_AUDIT_OUT || '/private/tmp/board-import-audit';
async function settle(surface) {
  await surface.evaluate(element => Promise.all(element.getAnimations({subtree: true})
    .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => {}))));
}
async function run() {
  fs.mkdirSync(out, {recursive: true});
  const manifest = hashes();
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage();
    const errors = [], receipts = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const width of [1440, 390, 320]) {
      const height = width === 1440 ? 1000 : 844;
      await page.setViewportSize({width, height});
      await page.goto('http://127.0.0.1:33755/import-shell.html');
      const title = page.getByTestId('board-title-menu');
      await title.click();
      const field = page.getByRole('textbox', {name: '白板名称'});
      const newName = '改名后仍可从手机导入的白板';
      await field.fill(newName);
      await field.press('Enter');
      await page.keyboard.press('Escape');
      await page.getByRole('menu').waitFor({state: 'hidden'});
      assert.equal(await title.innerText(), newName);
      const header = page.getByTestId('board-editor-header');
      const more = page.getByRole('button', {name: '更多白板操作', exact:true});
      if (width < 1280) await more.click();
      await page.getByRole('button', {name:'跟随Grace（成员）', exact:true}).click();
      if (width < 1280) await page.keyboard.press('Escape');
      const stop = header.getByRole('button', {name:'退出跟随 Grace', exact:true});
      await stop.waitFor();
      assert(await stop.getByText('Grace', {exact:true}).isVisible());
      await page.screenshot({path: path.join(out, `following-${width}.png`)});
      const buttons = await header.getByRole('button').all();
      for (const button of buttons) {
        if (!await button.isVisible()) continue;
        const bounds = await button.boundingBox();
        assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width, JSON.stringify(bounds));
      }
      await stop.click();
      await stop.waitFor({state:'hidden'});
      assert(await more.evaluate(button => document.activeElement === button));
      const share = page.getByTestId('board-share-open');
      await share.click();
      const shareDialog = page.getByTestId('board-share-dialog');
      await shareDialog.waitFor();
      assert(await shareDialog.getByTestId('board-share-copy').isEnabled());
      await shareDialog.press('Escape');
      await shareDialog.waitFor({state:'hidden'});
      await page.locator('[data-testid="board-share-open"]:focus').waitFor();
      await page.getByTestId('board-help-open').click();
      const help = page.getByRole('dialog', {name: '白板帮助'});
      await help.getByRole('heading', {name: '工具快捷键'}).waitFor();
      const toolKeys = help.locator('section').filter({has: help.getByRole('heading', {name:'工具快捷键',exact:true})}).locator('kbd');
      assert.deepEqual(await toolKeys.allTextContents(), ['V','H','N','T','S','P','L','E','I']);
      await help.getByRole('heading', {name:'编辑与对象',exact:true}).waitFor();
      await help.getByRole('heading', {name:'导航与菜单',exact:true}).waitFor();
      await settle(help);
      await page.screenshot({path: path.join(out, `help-${width}.png`)});
      await help.press('Escape');
      await help.waitFor({state: 'hidden'});
      await page.locator('[data-testid="board-help-open"]:focus').waitFor();
      if (width < 640) {
        await more.click();
        const history = page.getByRole('region', {name: '编辑历史'});
        for (const name of ['撤销', '重做']) {
          await history.getByRole('button', {name, exact:true}).waitFor();
        }
        await settle(page.getByRole('dialog', {name: '白板操作'}));
        await page.screenshot({path: path.join(out, `history-${width}.png`)});
        await page.keyboard.press('Escape');
      }
      await title.click();
      await page.getByTestId('board-import-open').click();
      const panel = page.getByTestId('board-import-panel');
      await panel.waitFor();
      await panel.getByTestId('board-import-source').selectOption('mural');
      await panel.getByTestId('board-import-file').setInputFiles({
        name: 'audit.json', mimeType: 'application/json', buffer: Buffer.from('{"widgets":[]}')
      });
      const bounds = await panel.boundingBox();
      assert(bounds && bounds.x >= 15 && bounds.y >= 0 && bounds.x + bounds.width <= width - 15 &&
        bounds.y + bounds.height <= height - 15, JSON.stringify(bounds));
      assert.equal(await panel.getByTestId('board-import-source').inputValue(), 'mural');
      assert.equal(await panel.getByTestId('board-import-submit').isEnabled(), true);
      await page.screenshot({path: path.join(out, `import-panel-${width}.png`)});
      await panel.getByRole('button', {name:'关闭', exact:true}).click();
      await panel.waitFor({state:'hidden'});
      receipts.push({width, bounds, sourceSelected:'mural', fileSelected:true, submitEnabled:true, renamed:true, helpFocusReturned:true, shareFocusReturned:true, followedPeer:'Grace', stoppedFollowing:true});
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(hashes(), manifest);
    fs.writeFileSync(path.join(out, 'source-manifest.json'), JSON.stringify(manifest, null, 2));
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({
      ok:true, receipts, closed:true, narrowEntryHidden:false, errors,
      limits:'Production header and import panel with in-memory title. No server import submitted.'
    }, null, 2));
    console.log(JSON.stringify({ok:true, out}));
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
