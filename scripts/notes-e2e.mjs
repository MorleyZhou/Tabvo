import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

await mkdir('test-results/notes', { recursive: true });
const extension = resolve('.output/chrome-mv3');
const profile = await mkdtemp(resolve('test-results/notes-profile-'));
const checks = [];
const errors = [];
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: process.env.HEADED !== '1',
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  viewport: { width: 1280, height: 880 },
});
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
async function until(callback, message = 'Condition not met') {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await callback()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(message);
}
async function check(name, callback) {
  await callback();
  checks.push(name);
  console.log(`PASS ${name}`);
}
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const base = `chrome-extension://${new URL(worker.url()).host}`;
  const page = await context.newPage();
  await page.goto(`${base}/newtab.html`);
  await page.getByRole('button', { name: '新建便笺', exact: true }).waitFor();
  const cdp = await context.newCDPSession(page);
  let serial = 0;
  const pending = new Map();
  cdp.on('Target.receivedMessageFromTarget', (event) => {
    const data = JSON.parse(event.message);
    const response = pending.get(data.id);
    if (response) {
      pending.delete(data.id);
      data.error
        ? response.reject(new Error(JSON.stringify(data.error)))
        : response.resolve(data.result);
    }
  });
  async function attachPanel() {
    let target;
    await until(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      target = targetInfos.find((item) => item.url === `${base}/sidepanel.html`);
      return !!target;
    }, 'Native side panel did not open');
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId });
    async function rpc(method, params = {}) {
      const id = ++serial;
      const response = new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        setTimeout(() => {
          if (pending.delete(id)) reject(new Error(`CDP timeout: ${method}`));
        }, 15000).unref();
      });
      await cdp.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method, params }),
      });
      return response;
    }
    return {
      rpc,
      targetId: target.targetId,
      async evaluate(expression) {
        const result = await rpc('Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise: true,
        });
        if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
        return result.result?.value;
      },
      async detach() {
        await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
      },
    };
  }
  async function closePanel(native) {
    await native.detach();
    await page.evaluate(async () => {
      const window = await chrome.windows.getCurrent();
      await chrome.sidePanel.close({ windowId: window.id });
    });
    // Let the native onClosed reset reach any surviving panel document before
    // creating the normal-tab sidebar fixture used by later checks.
    await page.waitForTimeout(250);
  }
  let native;
  const title = '关闭即保存验收';
  const body = '此正文在 input 事件后立即关闭原生侧栏，未等保存确认。';
  await check(
    'native sidebar input survives immediate close before save acknowledgement',
    async () => {
      await page.getByRole('button', { name: '新建便笺', exact: true }).click();
      native = await attachPanel();
      await until(() => native.evaluate('!!document.querySelector(".note-body")'));
      // Hold the vault transaction so no write can acknowledge until after the
      // editor document has gone. The lock is owned by this separate new-tab page.
      await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const open = indexedDB.open('tabvo-vault');
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        const tx = db.transaction(['records', 'meta'], 'readwrite');
        let holding = true;
        window.__tabvoNotesReviewRelease = () => {
          holding = false;
        };
        await new Promise((resolve) => {
          let first = true;
          function pump() {
            const read = tx.objectStore('meta').get('__notes_review_lock__');
            read.onsuccess = () => {
              if (first) {
                first = false;
                resolve();
              }
              if (holding) pump();
            };
          }
          pump();
        });
        tx.oncomplete = () => {
          db.close();
          delete window.__tabvoNotesReviewRelease;
        };
      });
      await native.evaluate(`(() => {
      const input = document.querySelector('.note-title');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(title)});
      input.dispatchEvent(new Event('input',{bubbles:true}));
      const textarea = document.querySelector('.note-body');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(textarea,${JSON.stringify(body)});
      textarea.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
      assert.equal(
        await native.evaluate('document.querySelector(".note-status").dataset.saveStatus'),
        'saving',
      );
      // No acknowledgement is possible while the transaction above is held.
      await closePanel(native);
      // Chromium may retain a closed panel document. Discard it too, exercising
      // the browser's allowed teardown rather than relying on a hidden page.
      await cdp.send('Target.closeTarget', { targetId: native.targetId }).catch(() => {});
      await page.evaluate(() => window.__tabvoNotesReviewRelease());
      await page.getByRole('button', { name: title, exact: true }).waitFor();
      await page.getByRole('button', { name: title, exact: true }).click();
      native = await attachPanel();
      await until(() => native.evaluate('!!document.querySelector(".note-body")'));
      assert.equal(await native.evaluate('document.querySelector(".note-body").value'), body);
      assert.equal(await native.evaluate('document.querySelector(".note-title").value'), title);
      await closePanel(native);
    },
  );

  // A normal extension tab lets Playwright interact with the exact same packaged
  // sidebar document. The native panel path was tested above.
  const sidebarCreated = context.waitForEvent('page');
  await page.evaluate((url) => chrome.windows.create({ url }), `${base}/sidepanel.html`);
  const sidebar = await sidebarCreated;
  await sidebar.setViewportSize({ width: 360, height: 800 });
  await sidebar.goto(`${base}/sidepanel.html`);
  await sidebar.getByRole('button', { name: '打开便笺视图', exact: true }).click();
  await sidebar.getByRole('button', { name: new RegExp(title) }).click();
  const textarea = sidebar.getByLabel('便笺正文', { exact: true });
  const tooLargeLength = 768 * 1024 + 1;
  await check(
    'older successful acknowledgement cannot mark a newer rejected draft as saved',
    async () => {
      await textarea.evaluate((element, length) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(element, '之前的有效版本');
        element.dispatchEvent(new Event('input', { bubbles: true }));
        setter.call(element, 'x'.repeat(length));
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }, tooLargeLength);
      await until(
        async () =>
          (await sidebar.locator('.note-status').count()) > 0 &&
          (await sidebar.locator('.note-status').getAttribute('data-save-status')) === 'error',
      );
      await sidebar.waitForTimeout(300);
      assert.equal(await sidebar.locator('.note-status').getAttribute('data-save-status'), 'error');
      assert.equal((await textarea.inputValue()).length, tooLargeLength);
    },
  );
  await check(
    'failed save keeps the draft and blocks editor Back and version-history navigation',
    async () => {
      await sidebar.getByRole('button', { name: '全部便笺', exact: true }).click();
      assert.equal(await textarea.count(), 1);
      assert.equal((await textarea.inputValue()).length, tooLargeLength);
      await sidebar.getByRole('button', { name: '版本历史', exact: true }).click();
      assert.equal(await sidebar.locator('.history-list').count(), 0);
      await sidebar.screenshot({ path: 'test-results/notes/rejected-draft.png' });
    },
  );
  await check('rejected draft survives host-view navigation inside the sidebar', async () => {
    await sidebar.getByRole('button', { name: '返回', exact: true }).click();
    await sidebar.getByRole('button', { name: '打开便笺视图', exact: true }).click();
    await sidebar.getByRole('button', { name: new RegExp(title) }).click();
    assert.equal((await textarea.inputValue()).length, tooLargeLength);
  });
  const recoveredBody = '缩减后可以正常保存和重新打开。';
  await check('reducing an oversized draft recovers saving and persists after reload', async () => {
    await textarea.fill(recoveredBody);
    await until(() =>
      sidebar
        .locator('.note-status')
        .getAttribute('data-save-status')
        .then((status) => status === 'saved'),
    );
    await sidebar.reload();
    await sidebar.getByRole('button', { name: '打开便笺视图', exact: true }).click();
    await sidebar.getByRole('button', { name: new RegExp(title) }).click();
    assert.equal(await textarea.inputValue(), recoveredBody);
  });
  await check(
    'cross-page updates refresh clean editors and preserve rejected active drafts',
    async () => {
      const second = await context.newPage();
      await second.goto(`${base}/sidepanel.html`);
      await second.getByRole('button', { name: '打开便笺视图', exact: true }).click();
      await second.getByRole('button', { name: new RegExp(title) }).click();
      await textarea.fill('本页面先前保存的版本');
      await until(() =>
        second
          .getByLabel('便笺正文', { exact: true })
          .inputValue()
          .then((value) => value === '本页面先前保存的版本'),
      );
      await second.getByLabel('便笺正文', { exact: true }).fill('另一个页面更新的正文');
      await until(() => textarea.inputValue().then((value) => value === '另一个页面更新的正文'));
      await second.getByLabel('便笺正文', { exact: true }).fill('本页面先前保存的版本');
      await until(() => textarea.inputValue().then((value) => value === '本页面先前保存的版本'));
      await textarea.fill('z'.repeat(tooLargeLength));
      await until(() =>
        sidebar
          .locator('.note-status')
          .getAttribute('data-save-status')
          .then((status) => status === 'error'),
      );
      await second
        .getByLabel('便笺正文', { exact: true })
        .fill('另一页面的新版本，不能覆盖尚未保存的输入');
      await until(() =>
        sidebar
          .locator('.note-editor .hint')
          .innerText()
          .then((text) => text.includes('其他页面有更新')),
      );
      assert.equal((await textarea.inputValue()).length, tooLargeLength);
      await textarea.fill('我正在输入并保留的草稿');
      await until(() =>
        sidebar
          .locator('.note-status')
          .getAttribute('data-save-status')
          .then((status) => status === 'saved'),
      );
      await second.close();
    },
  );
  await check('no page exceptions', async () => assert.deepEqual(errors, []));
  await writeFile(
    'test-results/notes/e2e.json',
    JSON.stringify({ browser: await context.browser()?.version(), checks, errors }, null, 2),
  );
  console.log(`\n${checks.length} note persistence checks passed.`);
} catch (error) {
  await writeFile(
    'test-results/notes/e2e.json',
    JSON.stringify({ checks, errors, failure: String(error) }, null, 2),
  );
  for (const [i, page] of context.pages().entries()) {
    try {
      await page.screenshot({ path: `test-results/notes/failure-${i}.png` });
    } catch {}
  }
  throw error;
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
