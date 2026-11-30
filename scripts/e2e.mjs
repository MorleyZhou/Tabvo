import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

await mkdir('test-results', { recursive: true });
const extension = resolve('.output/chrome-mv3');
const profile = await mkdtemp(resolve('test-results/profile-'));
const errors = [];
const checks = [];
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: process.env.HEADED !== '1',
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  viewport: { width: 1280, height: 880 },
});
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
async function check(name, callback) {
  await callback();
  checks.push(name);
  console.log(`PASS ${name}`);
}
async function until(callback, message = 'Condition not met') {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (await callback()) return;
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw new Error(message);
}
async function has(locator) {
  return (await locator.count()) > 0 && (await locator.first().isVisible());
}
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  const base = `chrome-extension://${extensionId}`;
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  let rpcId = 0;
  const pending = new Map();
  cdp.on('Target.receivedMessageFromTarget', (event) => {
    const data = JSON.parse(event.message);
    const callback = pending.get(data.id);
    if (callback) {
      pending.delete(data.id);
      data.error
        ? callback.reject(new Error(JSON.stringify(data.error)))
        : callback.resolve(data.result);
    }
  });
  async function panelTarget() {
    const { targetInfos } = await cdp.send('Target.getTargets');
    return targetInfos.find(
      (target) => target.url === `${base}/sidepanel.html` && !target.attached,
    );
  }
  async function attachPanel() {
    let target;
    await until(async () => {
      target = await panelTarget();
      return !!target;
    }, 'Native panel did not open');
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId });
    const rpc = async (method, params = {}) => {
      const id = ++rpcId;
      const result = new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        setTimeout(() => {
          if (pending.delete(id)) reject(new Error(`CDP timeout: ${method}`));
        }, 10000).unref();
      });
      await cdp.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method, params }),
      });
      return result;
    };
    const evaluate = async (expression) => {
      const result = await rpc('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result?.value;
    };
    return { evaluate, rpc, targetId: target.targetId, sessionId };
  }
  async function closePanel() {
    if (native?.sessionId) {
      await cdp.send('Target.detachFromTarget', { sessionId: native.sessionId }).catch(() => {});
      native = null;
    }
    await page.evaluate(async () => {
      const win = await chrome.windows.getCurrent();
      await chrome.sidePanel.close({ windowId: win.id });
    });
    await page.waitForTimeout(350); // let native onClosed cleanup finish before opening a test fixture
  }

  await page.goto(`${base}/newtab.html`);
  await page.getByRole('button', { name: '新建便笺', exact: true }).waitFor();
  await check('new tab contains components and no favorite URLs', async () => {
    assert.equal(await page.locator('.favorite-row').count(), 0);
    await page.getByRole('button', { name: '查看与保存会话' }).waitFor();
    await until(() =>
      page
        .getByRole('button', { name: '个人空间' })
        .count()
        .then((n) => n > 0),
    );
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'test-results/newtab.png' });
  });

  let native;
  await check('new tab opens the real native sidebar in notes view', async () => {
    await page.getByRole('button', { name: '新建便笺', exact: true }).click();
    native = await attachPanel();
    await until(
      () => native.evaluate('!!document.querySelector(".note-body")'),
      'Native notes did not activate',
    );
    assert.equal(await native.evaluate('document.querySelector(".space-bar") === null'), true);
    await native.evaluate(`(() => {
      const input = document.querySelector('.note-title');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Tabvo 验收便笺');
      input.dispatchEvent(new Event('input',{bubbles:true}));
      const textarea = document.querySelector('.note-body');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(textarea,'全局便笺 · local encrypted note');
      textarea.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await until(() =>
      native.evaluate('document.querySelector(".note-status")?.innerText.includes("已加密保存")'),
    );
    const screenshot = await native.rpc('Page.captureScreenshot');
    await writeFile('test-results/sidebar-notes.png', Buffer.from(screenshot.data, 'base64'));
    await until(() =>
      page
        .getByRole('button', { name: 'Tabvo 验收便笺', exact: true })
        .count()
        .then((n) => n > 0),
    );
  });
  await check('native close and reopen defaults to favorites and preserves data', async () => {
    await closePanel();
    await page.getByRole('button', { name: '打开收藏侧栏', exact: true }).click();
    native = await attachPanel();
    await until(() => native.evaluate('!!document.querySelector(".space-bar")'));
    assert.equal(await native.evaluate('!!document.querySelector(".note-body")'), false);
    await closePanel();
  });

  // Same packaged sidebar document in a normal tab enables full Playwright UI
  // controls. Native opening/routing/closing was exercised separately above.
  const sidebar = await context.newPage();
  await sidebar.setViewportSize({ width: 360, height: 800 });
  await sidebar.goto(`${base}/sidepanel.html`);
  await sidebar.getByLabel('切换 Space').waitFor();
  await check('folder and favorite CRUD and encrypted cross-page state', async () => {
    await sidebar.getByRole('button', { name: '新建文件夹', exact: true }).click();
    await sidebar.getByLabel('标题', { exact: true }).fill('开发文档');
    await sidebar.getByRole('button', { name: '保存', exact: true }).click();
    await sidebar.getByRole('button', { name: '添加收藏', exact: true }).click();
    await sidebar.getByLabel('标题', { exact: true }).fill('MDN Web Docs');
    await sidebar.getByLabel('网址', { exact: true }).fill('https://developer.mozilla.org/');
    await sidebar.getByLabel('文件夹', { exact: true }).selectOption({ label: '开发文档' });
    await sidebar.getByRole('button', { name: '保存', exact: true }).click();
    await sidebar
      .getByRole('button', { name: /MDN Web Docs/ })
      .first()
      .waitFor();
    await sidebar.screenshot({ path: 'test-results/sidebar-favorites.png' });
    await sidebar.getByRole('button', { name: '管理 开发文档', exact: true }).click();
    await sidebar
      .getByRole('menuitem', { name: '删除文件夹，将收藏移到根目录', exact: true })
      .click();
    await until(() =>
      sidebar
        .locator('.favorite-folder')
        .count()
        .then((n) => n === 0),
    );
    assert.equal(await sidebar.locator('.favorite-row').count(), 1);
  });
  let originalSpace;
  await check('Space switching scopes only favorites; notes remain global', async () => {
    originalSpace = await sidebar.getByLabel('切换 Space').inputValue();
    await sidebar.getByRole('button', { name: '管理 Space', exact: true }).click();
    await sidebar.getByRole('menuitem', { name: '新建 Space', exact: true }).click();
    await sidebar.getByLabel('名称', { exact: true }).fill('项目');
    await sidebar.getByRole('button', { name: '#FF6A4D', exact: true }).click();
    await sidebar.getByRole('button', { name: '创建 Space', exact: true }).click();
    await until(
      async () => (await sidebar.getByLabel('切换 Space').inputValue()) !== originalSpace,
    );
    assert.equal(await sidebar.locator('.favorite-row').count(), 0);
    await sidebar.getByRole('button', { name: '打开便笺视图' }).click();
    await sidebar.getByRole('button', { name: /Tabvo 验收便笺/ }).waitFor();
    await sidebar.getByRole('button', { name: '返回', exact: true }).click();
    await sidebar.getByLabel('切换 Space').selectOption(originalSpace);
    await sidebar.locator('.favorite-row').waitFor();
  });
  await check('notes update, version history and restore save the current body first', async () => {
    await sidebar.getByRole('button', { name: '打开便笺视图' }).click();
    await sidebar.getByRole('button', { name: /Tabvo 验收便笺/ }).click();
    await sidebar.getByLabel('便笺正文', { exact: true }).fill('第二个版本');
    await sidebar.getByRole('button', { name: '保存', exact: true }).click();
    await until(() =>
      sidebar
        .locator('.note-status')
        .innerText()
        .then((s) => s.includes('已加密保存')),
    );
    await sidebar.getByRole('button', { name: '版本历史', exact: true }).click();
    await sidebar.locator('.history-item').first().waitFor();
    await sidebar.getByRole('button', { name: '恢复此版本', exact: true }).first().click();
    await until(() =>
      sidebar
        .getByLabel('便笺正文', { exact: true })
        .inputValue()
        .then((s) => s === '全局便笺 · local encrypted note'),
    );
    await sidebar.getByRole('button', { name: '返回', exact: true }).click();
  });
  await check('empty registered component mounts and returns without shell changes', async () => {
    await sidebar.getByRole('button', { name: '设置', exact: true }).click();
    await sidebar.getByRole('button', { name: '打开空组件', exact: true }).click();
    await until(() =>
      sidebar
        .locator('.view-heading')
        .innerText()
        .then((s) => s.includes('Empty component')),
    );
    assert.equal(await sidebar.locator('.view-container').innerText(), '');
    await sidebar.getByRole('button', { name: '返回', exact: true }).click();
    await sidebar.getByLabel('切换 Space').waitFor();
  });
  await check('session preview opens no tabs; restore retains the saved snapshot', async () => {
    await page.bringToFront();
    await page.getByRole('button', { name: '查看与保存会话', exact: true }).click();
    await page.getByLabel('会话名称', { exact: true }).fill('收藏快照验收');
    await page.getByRole('button', { name: '保存当前 Space 收藏', exact: true }).click();
    const session = page.getByRole('button', { name: /收藏快照验收/ });
    await session.waitFor();
    const count = context.pages().length;
    await session.click();
    await page.locator('.session-tabs').waitFor();
    assert.equal(context.pages().length, count);
    assert.match(await page.locator('.session-tabs').innerText(), /developer.mozilla.org/);
    await page.getByRole('button', { name: '关闭', exact: true }).last().click();
    await page.getByRole('button', { name: '恢复会话', exact: true }).click();
    assert.equal(context.pages().length, count);
    await page.getByRole('button', { name: '恢复', exact: true }).click();
    await until(() => Promise.resolve(context.pages().length === count + 1));
    assert.equal(await session.count(), 1);
    await page.getByRole('button', { name: '关闭', exact: true }).click();
  });
  await check('privacy check enumerates actual grants and locale changes immediately', async () => {
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '隐私自查', exact: true }).click();
    await page.locator('.permission-list').waitFor();
    const grants = await page.locator('.permission-list').innerText();
    assert.match(grants, /storage/);
    assert.match(grants, /sidePanel/);
    assert.doesNotMatch(grants, /history|<all_urls>/);
    await page.getByRole('button', { name: '通用', exact: true }).click();
    await page.getByLabel('界面语言', { exact: true }).selectOption('en');
    await page.getByRole('button', { name: 'Close', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
  });
  await check(
    'offline reload reconstructs components and notes from encrypted IndexedDB',
    async () => {
      await context.setOffline(true);
      await page.reload();
      await page.getByRole('button', { name: 'Tabvo 验收便笺', exact: true }).waitFor();
      await sidebar.reload();
      await sidebar.getByLabel('Switch Space').waitFor();
      await sidebar.locator('.favorite-row').waitFor();
      const storage = await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const r = indexedDB.open('tabvo-vault');
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        const transaction = db.transaction(['records', 'keys'], 'readonly');
        const [records, key] = await Promise.all([
          new Promise((resolve) => {
            const r = transaction.objectStore('records').getAll();
            r.onsuccess = () => resolve(r.result);
          }),
          new Promise((resolve) => {
            const r = transaction.objectStore('keys').get('device-key');
            r.onsuccess = () => resolve(r.result);
          }),
        ]);
        return {
          serialized: JSON.stringify(records),
          extractable: key.extractable,
          algorithm: key.algorithm,
          count: records.length,
        };
      });
      assert.equal(storage.extractable, false);
      assert.equal(storage.algorithm.length, 256);
      assert.ok(storage.count > 0);
      assert.doesNotMatch(storage.serialized, /全局便笺|MDN Web Docs|developer.mozilla/);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      await page.screenshot({ path: 'test-results/newtab-mobile.png' });
      await context.setOffline(false);
    },
  );
  await check('no page exceptions', async () => assert.deepEqual(errors, []));
  await writeFile(
    'test-results/e2e.json',
    JSON.stringify({ browser: await context.browser()?.version(), checks, errors }, null, 2),
  );
  console.log(`\n${checks.length} browser checks passed.`);
} catch (error) {
  await writeFile(
    'test-results/e2e.json',
    JSON.stringify({ checks, errors, failure: String(error) }, null, 2),
  );
  for (const [i, page] of context.pages().entries()) {
    try {
      await page.screenshot({ path: `test-results/failure-${i}.png` });
    } catch {}
  }
  throw error;
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
