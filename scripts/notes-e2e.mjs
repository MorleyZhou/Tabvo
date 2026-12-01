import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

// The draft-entry assertions below follow the current explicit-save model.
// This source adaptation has not been run against a browser in this change;
// earlier e2e.json files are historical, not acceptance of this flow.
// Card entry now automatically links the native sidebar. This script checks
// draft/persistence only; it does not attach to or validate the native panel,
// its selected list, or independent sidebar Back behavior.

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
async function saved(page) {
  await until(() =>
    page
      .locator('.note-status')
      .getAttribute('data-save-status')
      .then((value) => value === 'saved'),
  );
}
async function rejected(page) {
  await until(() =>
    page
      .locator('.note-status')
      .getAttribute('data-save-status')
      .then((value) => value === 'error'),
  );
}
async function editExisting(page) {
  await page.locator('.note-reader-body').waitFor();
  assert.equal(await page.locator('.note-title, .note-body').count(), 0);
  await page.getByRole('button', { name: '编辑便笺', exact: true }).click();
  await page.getByLabel('便笺正文', { exact: true }).waitFor();
}
const noteRoutePath = (page) => new URL(page.url()).hash.split('?')[0];
async function storedNoteCount(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open('tabvo-vault');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const request = database.transaction('records').objectStore('records').getAll();
          request.onerror = () => {
            database.close();
            reject(request.error);
          };
          request.onsuccess = () => {
            database.close();
            resolve(request.result.filter((record) => record.namespace === 'notes').length);
          };
        };
      }),
  );
}
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const base = `chrome-extension://${new URL(worker.url()).host}`;
  let page = await context.newPage();
  await page.goto(`${base}/newtab.html`);
  await page.getByRole('button', { name: '新建便笺', exact: true }).waitFor();
  let noteId;
  const title = '关闭工作台即保存验收';
  const body = '此正文在 input 事件后立即关闭工作台标签，未等保存确认。';
  await check(
    'blank note entry, typing, blur and returning home create no record before explicit Save',
    async () => {
      const count = await storedNoteCount(page);
      await page.getByRole('button', { name: '打开便笺工作台', exact: true }).click();
      await page.getByLabel('便笺正文', { exact: true }).waitFor();
      assert.equal(noteRoutePath(page), '#components/notes/new');
      assert.equal(await page.getByLabel('便笺标题', { exact: true }).inputValue(), '');
      assert.equal(await page.getByLabel('便笺正文', { exact: true }).inputValue(), '');
      assert.equal(await storedNoteCount(page), count);
      await page.getByLabel('便笺标题', { exact: true }).fill('未保存草稿');
      await page.getByLabel('便笺正文', { exact: true }).fill('输入与失焦不应创建便笺');
      await page.getByRole('button', { name: '保存', exact: true }).focus();
      await page.waitForTimeout(250);
      assert.equal(await storedNoteCount(page), count);
      await page.getByRole('button', { name: '返回工作台', exact: true }).click();
      await page.getByLabel('工作台网格', { exact: true }).waitFor();
      assert.equal(await storedNoteCount(page), count);
    },
  );
  await check('workspace input survives closing its tab before save acknowledgement', async () => {
    await page.getByRole('button', { name: '新建便笺', exact: true }).click();
    await page.getByLabel('便笺正文', { exact: true }).waitFor();
    await page.getByLabel('便笺标题', { exact: true }).fill('已显式创建的测试便笺');
    await page.getByLabel('便笺正文', { exact: true }).fill('首次保存后的已有记录');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await until(() =>
      Promise.resolve(
        /^#components\/notes\/(?!new$)[A-Za-z0-9_-]{1,100}$/.test(noteRoutePath(page)),
      ),
    );
    noteId = decodeURIComponent(noteRoutePath(page).slice('#components/notes/'.length));
    await until(async () => {
      if (await page.locator('.note-reader-body').count()) {
        await editExisting(page);
        return true;
      }
      return (
        (await page.locator('.note-status').count()) > 0 &&
        (await page.locator('.note-status').getAttribute('data-save-status')) === 'saved'
      );
    });
    await saved(page);

    // A separate extension document owns the transaction. Closing the actual
    // editor tab must neither release this lock nor keep its React page alive.
    const lockPage = await context.newPage();
    await lockPage.goto(`${base}/options.html`);
    await lockPage.getByLabel('界面语言', { exact: true }).waitFor();
    await lockPage.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('tabvo-vault');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const transaction = db.transaction(['records', 'meta'], 'readwrite');
      let holding = true;
      const released = new Promise((resolve, reject) => {
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error ?? new Error('Review lock aborted'));
        };
      });
      window.__tabvoNotesReviewRelease = () => {
        holding = false;
        return released;
      };
      await new Promise((resolve) => {
        let first = true;
        function pump() {
          const read = transaction.objectStore('meta').get('__notes_review_lock__');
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
    });
    await page.bringToFront();
    await page.getByLabel('便笺标题', { exact: true }).fill(title);
    await page.getByLabel('便笺正文', { exact: true }).fill(body);
    assert.equal(await page.locator('.note-status').getAttribute('data-save-status'), 'saving');
    const closedEditor = page;
    await page.close();
    assert.equal(closedEditor.isClosed(), true);
    await lockPage.evaluate(() => window.__tabvoNotesReviewRelease());

    page = await context.newPage();
    await page.goto(`${base}/newtab.html#components/notes/${encodeURIComponent(noteId)}`);
    await page.locator('.note-reader-body').waitFor();
    await until(() =>
      page
        .locator('.note-reader-body')
        .innerText()
        .then((value) => value === body),
    );
    assert.equal(await page.locator('.note-reader-title').innerText(), title);
    assert.equal(await page.locator('.note-title, .note-body').count(), 0);
    await lockPage.close();
    await editExisting(page);
    assert.equal(await page.getByLabel('便笺正文', { exact: true }).inputValue(), body);
  });

  const textarea = page.getByLabel('便笺正文', { exact: true });
  const tooLargeLength = 768 * 1024 + 1;
  await check(
    'older acknowledgements cannot mark a newer rejected workspace draft as saved',
    async () => {
      await textarea.evaluate((element, length) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(element, '之前的有效版本');
        element.dispatchEvent(new Event('input', { bubbles: true }));
        setter.call(element, 'x'.repeat(length));
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }, tooLargeLength);
      await rejected(page);
      await page.waitForTimeout(300);
      assert.equal(await page.locator('.note-status').getAttribute('data-save-status'), 'error');
      assert.equal((await textarea.inputValue()).length, tooLargeLength);
    },
  );
  await check(
    'failed saves keep the draft and block workspace Back, Done, and history',
    async () => {
      const route = new URL(page.url()).hash;
      await page.getByRole('button', { name: '返回工作台', exact: true }).click();
      await rejected(page);
      assert.equal(new URL(page.url()).hash, route);
      assert.equal((await textarea.inputValue()).length, tooLargeLength);
      await page.getByRole('button', { name: '完成编辑', exact: true }).click();
      await rejected(page);
      assert.equal(await textarea.count(), 1);
      assert.equal(await page.locator('.note-reader-body').count(), 0);
      await page.getByRole('button', { name: '版本历史', exact: true }).click();
      await rejected(page);
      assert.equal(await page.locator('.notes-history-list').count(), 0);
      await page.screenshot({ path: 'test-results/notes/rejected-draft.png' });
    },
  );
  await check(
    'rejected drafts reopen in edit mode after forced in-document hash navigation',
    async () => {
      // A browser/history action can change the hash outside the editor buttons.
      // This deliberately bypasses their save guard and checks in-document drafts.
      await page.evaluate(() => {
        location.hash = '#/';
      });
      await page.getByLabel('工作台网格', { exact: true }).waitFor();
      // The card opens a blank draft. Reopen this existing record through an
      // explicit document route to exercise forced navigation and draft recovery.
      await page.evaluate((id) => {
        location.hash = `#components/notes/${encodeURIComponent(id)}`;
      }, noteId);
      await page.getByLabel('便笺正文', { exact: true }).waitFor();
      assert.equal(await page.locator('.note-reader-body').count(), 0);
      await rejected(page);
      assert.equal((await textarea.inputValue()).length, tooLargeLength);
    },
  );
  const recoveredBody = '缩减后可以正常保存和重新打开。';
  await check('reducing an oversized workspace draft saves it and survives reload', async () => {
    await textarea.fill(recoveredBody);
    await saved(page);
    await page.reload();
    await page.locator('.note-reader-body').waitFor();
    assert.equal(await page.locator('.note-reader-body').innerText(), recoveredBody);
    await editExisting(page);
    assert.equal(await textarea.inputValue(), recoveredBody);
  });
  await check(
    'multiple workspace tabs refresh clean editors and preserve rejected active input',
    async () => {
      const second = await context.newPage();
      await second.goto(`${base}/newtab.html#components/notes/${encodeURIComponent(noteId)}`);
      await editExisting(second);
      const secondBody = second.getByLabel('便笺正文', { exact: true });
      await textarea.fill('本页面先前保存的版本');
      await saved(page);
      await until(() => secondBody.inputValue().then((value) => value === '本页面先前保存的版本'));
      await secondBody.fill('另一个页面更新的正文');
      await saved(second);
      await until(() => textarea.inputValue().then((value) => value === '另一个页面更新的正文'));
      await secondBody.fill('本页面先前保存的版本');
      await saved(second);
      await until(() => textarea.inputValue().then((value) => value === '本页面先前保存的版本'));
      await textarea.fill('z'.repeat(tooLargeLength));
      await rejected(page);
      await secondBody.fill('另一页面的新版本，不能覆盖尚未保存的输入');
      await saved(second);
      await until(() =>
        page
          .locator('.document-paper .hint')
          .innerText()
          .then((value) => value.includes('其他页面有更新')),
      );
      assert.equal((await textarea.inputValue()).length, tooLargeLength);
      await textarea.fill('我正在输入并保留的草稿');
      await saved(page);
      await second.close();
      await page.reload();
      await until(() =>
        page
          .locator('.note-reader-body')
          .innerText()
          .then((value) => value === '我正在输入并保留的草稿'),
      );
    },
  );
  await check('no workspace page exceptions', async () => assert.deepEqual(errors, []));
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
  for (const [index, page] of context.pages().entries()) {
    try {
      await page.screenshot({ path: `test-results/notes/failure-${index}.png` });
    } catch {}
  }
  throw error;
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
