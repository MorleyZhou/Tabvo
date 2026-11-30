import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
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
async function workspaceMenu(page, name) {
  await page.bringToFront();
  await page
    .getByLabel('工作台网格', { exact: true })
    .click({ button: 'right', position: { x: 4, y: 4 } });
  await page.getByRole('menuitem', { name, exact: true }).click();
}
async function encryptedSettings(page) {
  return page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('tabvo-vault');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const record = await new Promise((resolve, reject) => {
        const request = database
          .transaction('records', 'readonly')
          .objectStore('records')
          .get('settings:settings');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return {
        iv: Array.from(record.iv),
        ciphertext: Array.from(new Uint8Array(record.ciphertext)),
      };
    } finally {
      database.close();
    }
  });
}
async function holdVault(context, base) {
  const holder = await context.newPage();
  await holder.goto(`${base}/options.html`);
  await holder.getByLabel('界面语言', { exact: true }).waitFor();
  await holder.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open('tabvo-vault');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const transaction = database.transaction(['records', 'meta'], 'readwrite');
    let holding = true;
    const released = new Promise((resolve, reject) => {
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error ?? new Error('Test lock aborted'));
      };
    });
    window.__tabvoGridReviewRelease = () => {
      holding = false;
      return released;
    };
    await new Promise((resolve) => {
      let first = true;
      function pump() {
        const request = transaction.objectStore('meta').get('__grid_review_lock__');
        request.onsuccess = () => {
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
  return async () => {
    await holder.evaluate(() => window.__tabvoGridReviewRelease());
    await holder.close();
  };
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
  await check(
    'home contains only clock, search, and notes without browser chrome or extra cards',
    async () => {
      assert.equal(await page.locator('.favorite-row').count(), 0);
      assert.equal(
        await page
          .locator('.workbench-header, .workbench-footer, .command-card, .sessions-card')
          .count(),
        0,
      );
      await page.getByLabel('工作台网格', { exact: true }).waitFor();
      assert.deepEqual(
        await page
          .locator('[data-widget-id]')
          .evaluateAll((items) => items.map((item) => item.dataset.widgetId).sort()),
        ['clock', 'notes', 'search'],
      );
      assert.equal(await page.getByRole('button', { name: '搜索', exact: true }).count(), 0);
      assert.equal(
        await page.locator('[data-widget-id="search"] button[type="submit"]').count(),
        0,
      );
      await page.waitForTimeout(150);
      await page.screenshot({ path: 'test-results/newtab.png' });
    },
  );
  await check(
    'the workbench grid fills large and narrow viewports without persisting responsive projection',
    async () => {
      const before = await encryptedSettings(page);
      for (const viewport of [
        { width: 1637, height: 1315 },
        { width: 1280, height: 880 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(viewport);
        await page.waitForTimeout(150);
        const geometry = await page.getByLabel('工作台网格', { exact: true }).evaluate((grid) => {
          const bounds = grid.getBoundingClientRect();
          return {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
            viewportWidth: innerWidth,
            viewportHeight: innerHeight,
            documentWidth: document.documentElement.scrollWidth,
            documentHeight: document.documentElement.scrollHeight,
            widgets: Array.from(grid.querySelectorAll('[data-widget-id]')).map((item) => {
              const rect = item.getBoundingClientRect();
              return {
                id: item.dataset.widgetId,
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
              };
            }),
          };
        });
        assert.ok(
          Math.abs(geometry.width - viewport.width) <= 1,
          'Grid spans the viewport rather than a centered maximum width',
        );
        assert.ok(Math.abs(geometry.x) <= 1 && Math.abs(geometry.y) <= 1);
        assert.ok(geometry.height >= viewport.height - 1);
        assert.ok(geometry.documentWidth <= viewport.width + 1, 'No horizontal document overflow');
        if (viewport.width >= 1280)
          assert.ok(
            geometry.documentHeight <= viewport.height + 1,
            'Wide workbench fits the requested viewport',
          );
        for (const widget of geometry.widgets)
          assert.ok(
            widget.left >= 0 && widget.right <= viewport.width + 1,
            `${widget.id} stays within horizontal bounds`,
          );
        for (const [index, first] of geometry.widgets.entries())
          for (const second of geometry.widgets.slice(index + 1)) {
            assert.equal(
              first.left < second.right - 1 &&
                first.right > second.left + 1 &&
                first.top < second.bottom - 1 &&
                first.bottom > second.top + 1,
              false,
              'Responsive cards do not overlap',
            );
          }
        if (viewport.width === 1280) {
          const reference = {
            clock: { left: 384, top: 48, width: 512, height: 144 },
            search: { left: 384, top: 208, width: 512, height: 144 },
            notes: { left: 912, top: 208, width: 336, height: 144 },
          };
          for (const widget of geometry.widgets) {
            const expected = reference[widget.id];
            assert.ok(
              Math.abs(widget.left - expected.left) <= 1 &&
                Math.abs(widget.top - expected.top) <= 1 &&
                Math.abs(widget.right - widget.left - expected.width) <= 1 &&
                Math.abs(widget.bottom - widget.top - expected.height) <= 1,
              `${widget.id} matches the design slot at 1280 × 880`,
            );
          }
          const search = await page.locator('.search-widget').boundingBox();
          assert.ok(
            Math.abs(search.x - 384) <= 1 &&
              Math.abs(search.y - 254) <= 1 &&
              Math.abs(search.height - 52) <= 1,
            'Search form matches the reference inside its slot',
          );
        }
        if (viewport.width === 1637)
          await page.screenshot({ path: 'test-results/newtab-grid-1637.png' });
      }
      assert.deepEqual(
        await encryptedSettings(page),
        before,
        'Responsive projection must not write a new canonical layout',
      );
      await page.setViewportSize({ width: 1280, height: 880 });
    },
  );
  await check(
    'loading grids cannot be edited and pending engine changes cannot submit an older engine',
    async () => {
      const release = await holdVault(context, base);
      const loading = await context.newPage();
      await loading.goto(`${base}/newtab.html`);
      await loading.getByLabel('工作台网格', { exact: true }).waitFor();
      assert.equal(
        await loading.getByRole('button', { name: '搜索引擎', exact: true }).isDisabled(),
        true,
      );
      assert.equal(
        await loading
          .getByLabel('工作台网格', { exact: true })
          .evaluate((element) => element.inert),
        true,
        'The browser blocks input to the entire grid before the snapshot is available',
      );
      assert.equal(await loading.locator('.workspace-grid.is-editing').count(), 0);
      assert.equal(await loading.getByRole('button', { name: '完成', exact: true }).count(), 0);
      await loading.close();
      await page.bringToFront();
      await page.getByLabel('搜索网页', { exact: true }).fill('等待引擎保存时禁止搜索');
      await page.route('https://www.google.com/search**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><title>Unexpected old engine</title>',
        }),
      );
      await page.getByRole('button', { name: '搜索引擎', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Bing', exact: true }).click();
      const before = page.url();
      assert.equal(
        await page.getByRole('button', { name: '搜索引擎', exact: true }).isDisabled(),
        true,
      );
      assert.equal(await page.getByLabel('搜索网页', { exact: true }).isDisabled(), true);
      await page.getByRole('search').evaluate((form) => form.requestSubmit());
      await page.waitForTimeout(100);
      assert.equal(
        page.url(),
        before,
        'Even a direct submit event cannot navigate using the old engine while its replacement is pending',
      );
      await release();
      await until(() => page.getByRole('button', { name: '搜索引擎', exact: true }).isEnabled());
    },
  );
  await check(
    'search engine selection persists and Enter navigates queries and URLs in the current tab',
    async () => {
      await page.getByRole('button', { name: '搜索引擎', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Bing', exact: true }).click();
      await page.getByRole('button', { name: '搜索引擎', exact: true }).click();
      await until(() =>
        page
          .getByRole('menuitemradio', { name: 'Bing', exact: true })
          .getAttribute('aria-checked')
          .then((value) => value === 'true'),
      );
      await page.keyboard.press('Escape');
      await page.reload();
      await page.getByRole('button', { name: '搜索引擎', exact: true }).click();
      assert.equal(
        await page
          .getByRole('menuitemradio', { name: 'Bing', exact: true })
          .getAttribute('aria-checked'),
        'true',
      );
      const engineMenu = await page.locator('.search-engine-menu').boundingBox();
      assert.ok(
        Math.abs(engineMenu.width - 164) <= 1 && Math.abs(engineMenu.height - 56) <= 1,
        'Engine selector matches the 164 × 56 design',
      );
      await page.screenshot({ path: 'test-results/newtab-engine-menu.png' });
      await page.keyboard.press('Escape');
      const pagesBefore = context.pages().length;
      const query = 'Tabvo 本机搜索';
      await page.route('https://www.bing.com/search**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><title>Tabvo search fixture</title>',
        }),
      );
      await page.getByLabel('搜索网页', { exact: true }).fill(query);
      await page.getByLabel('搜索网页', { exact: true }).press('Enter');
      await page.waitForURL(
        (url) =>
          url.origin === 'https://www.bing.com' &&
          url.pathname === '/search' &&
          url.searchParams.get('q') === query,
      );
      assert.equal(context.pages().length, pagesBefore);
      await page.goto(`${base}/newtab.html`);
      await page.getByLabel('搜索网页', { exact: true }).waitFor();
      const destination = 'https://tabvo-e2e.invalid/entered?source=workspace#local';
      await page.route('https://tabvo-e2e.invalid/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><title>Tabvo URL fixture</title>',
        }),
      );
      await page.getByLabel('搜索网页', { exact: true }).fill(destination);
      await page.getByLabel('搜索网页', { exact: true }).press('Enter');
      await page.waitForURL(destination);
      assert.equal(context.pages().length, pagesBefore);
      await page.goto(`${base}/newtab.html`);
      await page.getByLabel('工作台网格', { exact: true }).waitFor();
    },
  );

  await check(
    'grid editing resizes and drags notes with the result retained after reload',
    async () => {
      await workspaceMenu(page, '编辑组件');
      const grid = page.getByLabel('工作台网格', { exact: true });
      const notes = page.locator('[data-widget-id="notes"]');
      assert.equal(
        await page
          .locator('.widget-content')
          .evaluateAll((items) => items.every((item) => item.inert)),
        true,
      );
      await page.getByRole('button', { name: '移动日期时间', exact: true }).focus();
      for (let index = 0; index < 6; index += 1) {
        await page.keyboard.press('Tab');
        assert.equal(
          await page.evaluate(() => document.activeElement?.closest('.widget-content') === null),
          true,
          'Editing makes widget inputs and note buttons unreachable by Tab',
        );
      }
      await page.screenshot({ path: 'test-results/newtab-grid-editing.png' });
      await notes.click({ button: 'right', position: { x: 16, y: 16 } });
      const sizeMenu = page.getByRole('menuitem', { name: '组件尺寸', exact: true });
      await sizeMenu.hover();
      const large = page.getByRole('menuitemradio', { name: /^大型/ });
      await large.waitFor();
      const trigger = await sizeMenu.boundingBox();
      const submenu = await large.evaluate((element) => {
        const bounds = element.closest('[role="menu"]').getBoundingClientRect();
        return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
      });
      await page.mouse.move(
        submenu.x < trigger.x ? submenu.x + submenu.width - 4 : submenu.x + 4,
        Math.max(
          submenu.y + 4,
          Math.min(submenu.y + submenu.height - 4, trigger.y + trigger.height / 2),
        ),
        { steps: 10 },
      );
      await large.click();
      await until(() => notes.getAttribute('data-grid-height').then((value) => value === '2'));
      assert.equal(await notes.getAttribute('data-grid-width'), '2');
      const before = await notes.boundingBox();
      const target = await grid.evaluate((element) => {
        const style = getComputedStyle(element);
        const left = parseFloat(style.paddingLeft),
          right = parseFloat(style.paddingRight);
        const top = parseFloat(style.paddingTop),
          bottom = parseFloat(style.paddingBottom);
        const columnGap = parseFloat(style.columnGap) || 0,
          rowGap = parseFloat(style.rowGap) || 0;
        const width = (element.clientWidth - left - right - 6 * columnGap) / 7;
        const height = (element.clientHeight - top - bottom - 4 * rowGap) / 5;
        return { x: left + width / 2, y: top + 3 * (height + rowGap) + height / 2 };
      });
      const handle = page.getByRole('button', { name: '移动便笺', exact: true });
      const handleBounds = await handle.boundingBox();
      const start = {
        x: handleBounds.x + handleBounds.width / 2,
        y: handleBounds.y + handleBounds.height / 2,
      };
      const gridBounds = await grid.boundingBox();
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(gridBounds.x + target.x, gridBounds.y + target.y, { steps: 8 });
      await until(async () => {
        const current = await notes.boundingBox();
        return Math.abs(current.x - before.x) > 5 || Math.abs(current.y - before.y) > 5;
      });
      await page.mouse.move(start.x, start.y, { steps: 8 });
      await page.mouse.up();
      await until(async () => {
        const current = await notes.boundingBox();
        return Math.abs(current.x - before.x) <= 1 && Math.abs(current.y - before.y) <= 1;
      }, 'Dragging back to the start rolls the temporary move back');
      await handle.dragTo(grid, { targetPosition: target });
      await until(async () => {
        const after = await notes.boundingBox();
        return Math.abs(after.x - before.x) > 5 || Math.abs(after.y - before.y) > 5;
      }, 'Dragging must move the note widget');
      const moved = await notes.boundingBox();
      await page.getByRole('button', { name: '完成', exact: true }).click();
      await page.locator('.layout-done').waitFor({ state: 'hidden' });
      await page.reload();
      await notes.waitFor();
      await until(() => notes.getAttribute('data-grid-height').then((value) => value === '2'));
      const reopened = await notes.boundingBox();
      assert.ok(
        Math.abs(reopened.x - moved.x) <= 1 && Math.abs(reopened.y - moved.y) <= 1,
        'Canonical position survives reload',
      );
      await page.screenshot({ path: 'test-results/newtab-grid-edited.png' });
    },
  );
  await check(
    'an intentionally empty grid persists and right-click can restore every P0 component',
    async () => {
      await workspaceMenu(page, '编辑组件');
      for (const [id, label] of [
        ['clock', '移除日期时间'],
        ['search', '移除搜索'],
        ['notes', '移除便笺'],
      ]) {
        await page.getByRole('button', { name: label, exact: true }).click();
        await until(() =>
          page
            .locator(`[data-widget-id="${id}"]`)
            .count()
            .then((value) => value === 0),
        );
      }
      await page.getByRole('button', { name: '完成', exact: true }).click();
      await page.locator('.layout-done').waitFor({ state: 'hidden' });
      await page.reload();
      await page.getByLabel('工作台网格', { exact: true }).waitFor();
      await until(() =>
        page
          .locator('[data-widget-id]')
          .count()
          .then((value) => value === 0),
      );
      await page.screenshot({ path: 'test-results/newtab-grid-empty.png' });
      await page
        .getByLabel('工作台网格', { exact: true })
        .click({ button: 'right', position: { x: 4, y: 4 } });
      for (const name of ['添加组件…', '编辑组件', '设置', '打开收藏侧栏', '本机会话', '快速命令'])
        await page.getByRole('menuitem', { name, exact: true }).waitFor();
      await page.keyboard.press('Escape');
      for (const name of ['添加日期时间', '添加搜索', '添加便笺']) {
        await workspaceMenu(page, '添加组件…');
        const gallery = page.getByRole('dialog', { name: '添加组件', exact: true });
        await gallery.getByRole('button', { name, exact: true }).click();
        if (await gallery.isVisible())
          await gallery.getByRole('button', { name: '关闭', exact: true }).click();
      }
      await until(() =>
        page
          .locator('[data-widget-id]')
          .count()
          .then((value) => value === 3),
      );
      await page.getByRole('button', { name: '完成', exact: true }).click();
      await page.locator('.layout-done').waitFor({ state: 'hidden' });
      await page.reload();
      await page.getByRole('button', { name: '新建便笺', exact: true }).waitFor();
      assert.deepEqual(
        await page
          .locator('[data-widget-id]')
          .evaluateAll((items) => items.map((item) => item.dataset.widgetId).sort()),
        ['clock', 'notes', 'search'],
      );
      for (const id of ['clock', 'search']) {
        assert.equal(
          await page.locator(`[data-widget-id="${id}"]`).getAttribute('data-grid-width'),
          '3',
        );
        assert.equal(
          await page.locator(`[data-widget-id="${id}"]`).getAttribute('data-grid-height'),
          '1',
        );
      }
      assert.equal(
        await page.locator('[data-widget-id="notes"]').getAttribute('data-grid-width'),
        '2',
      );
      assert.equal(
        await page.locator('[data-widget-id="notes"]').getAttribute('data-grid-height'),
        '1',
      );
      await workspaceMenu(page, '快速命令');
      await page.getByRole('dialog', { name: '快速命令', exact: true }).waitFor();
      await page.getByRole('button', { name: '关闭', exact: true }).click();
    },
  );

  let native;
  let noteId;
  const noteTitle = 'Tabvo 验收便笺';
  const noteBody = '全局便笺 · local encrypted note';
  const noNativePanel = async () => {
    const { targetInfos } = await cdp.send('Target.getTargets');
    return !targetInfos.some((target) => target.url === `${base}/sidepanel.html`);
  };
  await check(
    'new-tab note creation stays in the workspace and does not open a sidebar',
    async () => {
      const pagesBefore = context.pages().length;
      const historyBefore = await page.evaluate(() => {
        window.__tabvoE2ENoteRoutes = [];
        window.addEventListener('hashchange', (event) => {
          window.__tabvoE2ENoteRoutes.push(new URL(event.newURL || location.href).hash);
        });
        return history.length;
      });
      await page.getByRole('button', { name: '新建便笺', exact: true }).click();
      await page.getByLabel('便笺正文', { exact: true }).waitFor();
      await until(() => Promise.resolve(/^#notes\/(?!new$)[^/]+$/.test(new URL(page.url()).hash)));
      noteId = decodeURIComponent(new URL(page.url()).hash.slice('#notes/'.length));
      assert.equal(
        await page.evaluate(() => window.__tabvoE2ENoteRoutes.includes('#notes/new')),
        true,
      );
      assert.equal(
        await page.evaluate(() => history.length),
        historyBefore + 1,
        'Creation replaces the temporary new route instead of adding another history entry',
      );
      assert.equal(context.pages().length, pagesBefore);
      assert.equal(await noNativePanel(), true);
      await page.getByLabel('便笺标题', { exact: true }).fill(noteTitle);
      await page.getByLabel('便笺正文', { exact: true }).fill(noteBody);
      await until(() =>
        page
          .locator('.note-status')
          .getAttribute('data-save-status')
          .then((value) => value === 'saved'),
      );
      await page.screenshot({ path: 'test-results/newtab-note-editor.png' });
      await page.getByRole('button', { name: '返回工作台', exact: true }).click();
      await until(() => Promise.resolve(new URL(page.url()).hash === '#/'));
      await page.getByRole('button', { name: noteTitle, exact: true }).waitFor();
    },
  );
  await check(
    'note cards open a same-tab reader and edit only after an explicit click',
    async () => {
      const pagesBefore = context.pages().length;
      await page.getByRole('button', { name: noteTitle, exact: true }).click();
      await page.locator('.note-reader-body').waitFor();
      assert.equal(new URL(page.url()).hash, `#notes/${noteId}`);
      assert.equal(context.pages().length, pagesBefore);
      assert.equal(await noNativePanel(), true);
      assert.equal(await page.locator('.note-body, .note-title').count(), 0);
      assert.equal(await page.locator('.note-reader-title').innerText(), noteTitle);
      assert.equal(await page.locator('.note-reader-body').innerText(), noteBody);
      await page.getByRole('button', { name: '编辑便笺', exact: true }).click();
      assert.equal(await page.getByLabel('便笺正文', { exact: true }).inputValue(), noteBody);
      await page.getByRole('button', { name: '完成编辑', exact: true }).click();
      await page.locator('.note-reader-body').waitFor();
      assert.equal(await page.locator('.note-body, .note-title').count(), 0);
      await page.screenshot({ path: 'test-results/newtab-note-reader.png' });
      await page.getByRole('button', { name: '返回工作台', exact: true }).click();
      await page.getByLabel('工作台网格', { exact: true }).waitFor();
    },
  );
  await check(
    'reader commands can create another note and workspace deletion asks for confirmation',
    async () => {
      await page.getByRole('button', { name: noteTitle, exact: true }).click();
      await page.locator('.note-reader-body').waitFor();
      await page.keyboard.press('Control+k');
      await page.getByRole('button', { name: '新建便笺', exact: true }).click();
      await page.getByLabel('便笺正文', { exact: true }).waitFor();
      await until(() => Promise.resolve(/^#notes\/(?!new$)[^/]+$/.test(new URL(page.url()).hash)));
      const nextId = decodeURIComponent(new URL(page.url()).hash.slice('#notes/'.length));
      assert.notEqual(nextId, noteId, 'New → existing note → new creates a distinct note');
      const temporaryTitle = '命令创建后删除验收';
      await page.getByLabel('便笺标题', { exact: true }).fill(temporaryTitle);
      await page
        .getByLabel('便笺正文', { exact: true })
        .fill('从阅读页的命令入口创建，删除前必须确认。');
      await until(() =>
        page
          .locator('.note-status')
          .getAttribute('data-save-status')
          .then((value) => value === 'saved'),
      );
      await page.getByRole('button', { name: '完成编辑', exact: true }).click();
      await page.locator('.note-reader-body').waitFor();
      await page.getByRole('button', { name: '管理便笺', exact: true }).click();
      page.once('dialog', (dialog) => dialog.dismiss());
      await page.getByRole('menuitem', { name: '删除便笺与历史', exact: true }).click();
      assert.equal(new URL(page.url()).hash, `#notes/${nextId}`);
      assert.equal(await page.locator('.note-reader-title').innerText(), temporaryTitle);
      await page.getByRole('button', { name: '管理便笺', exact: true }).click();
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('menuitem', { name: '删除便笺与历史', exact: true }).click();
      await until(() => Promise.resolve(new URL(page.url()).hash === '#/'));
      await page.getByRole('button', { name: noteTitle, exact: true }).waitFor();
      assert.equal(
        await page.getByRole('button', { name: temporaryTitle, exact: true }).count(),
        0,
      );
      assert.equal(await noNativePanel(), true);
    },
  );
  await check(
    'sidebar notes contain only titles and times and reuse the existing workspace tab',
    async () => {
      await workspaceMenu(page, '打开收藏侧栏');
      native = await attachPanel();
      await until(() => native.evaluate('!!document.querySelector(".space-bar")'));
      const currentTabId = await page.evaluate(() =>
        chrome.tabs.getCurrent().then((tab) => tab.id),
      );
      const tabCount = await page.evaluate(() =>
        chrome.tabs.query({ currentWindow: true }).then((tabs) => tabs.length),
      );
      await native.evaluate(`document.querySelector('button[aria-label="打开便笺视图"]').click()`);
      await until(() => native.evaluate('!!document.querySelector(".note-list-row")'));
      assert.equal(await native.evaluate('document.querySelector(".space-bar") === null'), true);
      assert.equal(
        await native.evaluate(
          'document.querySelectorAll(".note-body, .note-title, textarea").length',
        ),
        0,
      );
      assert.equal(
        await native.evaluate(`document.body.innerText.includes(${JSON.stringify(noteBody)})`),
        false,
      );
      const rows = await native.evaluate(
        `Array.from(document.querySelectorAll('.note-list-row')).map(row => ({ title: row.querySelector('strong')?.textContent, time: row.querySelector('time, small')?.textContent, preview: !!row.querySelector('pre, .note-preview, .note-body') }))`,
      );
      assert.equal(
        rows.some((row) => row.title === noteTitle && row.time && !row.preview),
        true,
      );
      const screenshot = await native.rpc('Page.captureScreenshot');
      await writeFile('test-results/sidebar-notes.png', Buffer.from(screenshot.data, 'base64'));
      await native.evaluate(
        `Array.from(document.querySelectorAll('.note-list-row > button')).find(button => button.querySelector('strong')?.textContent === ${JSON.stringify(noteTitle)}).click()`,
      );
      await page.locator('.note-reader-body').waitFor();
      assert.equal(new URL(page.url()).hash, `#notes/${noteId}`);
      assert.equal(
        await page.evaluate(() =>
          chrome.tabs.query({ currentWindow: true }).then((tabs) => tabs.length),
        ),
        tabCount,
      );
      assert.equal(
        await page.evaluate(() =>
          chrome.tabs.query({ currentWindow: true, active: true }).then((tabs) => tabs[0]?.id),
        ),
        currentTabId,
      );
      assert.equal(
        await native.evaluate('document.querySelectorAll(".note-body, .note-title").length'),
        0,
      );
      assert.equal(await native.evaluate('!!document.querySelector(".note-list-row")'), true);
      await page.getByRole('button', { name: '返回工作台', exact: true }).click();
    },
  );
  await check('native close and reopen defaults to favorites and preserves data', async () => {
    await closePanel();
    await workspaceMenu(page, '打开收藏侧栏');
    native = await attachPanel();
    await until(() => native.evaluate('!!document.querySelector(".space-bar")'));
    assert.equal(await native.evaluate('!!document.querySelector(".note-body")'), false);
    await closePanel();
    await page.getByRole('button', { name: noteTitle, exact: true }).waitFor();
  });
  await check(
    'native notes prefer the active workspace when older workspace tabs also exist',
    async () => {
      const activeWorkspace = await context.newPage();
      await activeWorkspace.goto(`${base}/newtab.html`);
      await activeWorkspace.getByLabel('工作台网格', { exact: true }).waitFor();
      const activeId = await activeWorkspace.evaluate(() =>
        chrome.tabs.getCurrent().then((tab) => tab.id),
      );
      const countBefore = await activeWorkspace.evaluate(() =>
        chrome.tabs.query({ currentWindow: true }).then((tabs) => tabs.length),
      );
      await workspaceMenu(activeWorkspace, '打开收藏侧栏');
      native = await attachPanel();
      await until(() => native.evaluate('!!document.querySelector(".space-bar")'));
      await native.evaluate(`document.querySelector('button[aria-label="打开便笺视图"]').click()`);
      await until(() => native.evaluate('!!document.querySelector(".note-list-row")'));
      await native.evaluate(
        `Array.from(document.querySelectorAll('.note-list-row > button')).find(button => button.querySelector('strong')?.textContent === ${JSON.stringify(noteTitle)}).click()`,
      );
      await activeWorkspace.locator('.note-reader-body').waitFor();
      assert.equal(new URL(activeWorkspace.url()).hash, `#notes/${noteId}`);
      assert.equal(
        new URL(page.url()).hash,
        '#/',
        'The older inactive workbench is not repurposed',
      );
      assert.equal(
        await activeWorkspace.evaluate(() =>
          chrome.tabs.query({ currentWindow: true }).then((tabs) => tabs.length),
        ),
        countBefore,
      );
      assert.equal(
        await activeWorkspace.evaluate(() =>
          chrome.tabs.query({ currentWindow: true, active: true }).then((tabs) => tabs[0]?.id),
        ),
        activeId,
      );
      await closePanel();
      await activeWorkspace.close();
      await page.bringToFront();
    },
  );
  await check(
    'workspace routing leaves the fixed sidebar component context unchanged',
    async () => {
      const source = await readFile(resolve('src/host/types.ts'), 'utf8');
      const contextBody = /export interface ViewContext\s*\{([\s\S]*?)^\}/m.exec(source)?.[1];
      assert.ok(contextBody, 'ViewContext contract was not found');
      const members = [
        ...contextBody.matchAll(/^\s*(?:readonly\s+)?([A-Za-z_$][\w$]*)\s*[:(]/gm),
      ].map((match) => match[1]);
      assert.deepEqual(members, ['currentSpaceId', 'openView', 'goBack']);
    },
  );

  // Same packaged sidebar document in a normal tab enables full Playwright UI
  // controls. Native opening/routing/closing was exercised separately above.
  let sidebar = await context.newPage();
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
  await check(
    'workspace notes update, restore history, and preserve the replaced body',
    async () => {
      await page.bringToFront();
      await page.getByRole('button', { name: noteTitle, exact: true }).click();
      await page.getByRole('button', { name: '编辑便笺', exact: true }).click();
      await page.getByLabel('便笺正文', { exact: true }).fill('第二个版本');
      await page.getByRole('button', { name: '保存', exact: true }).click();
      await until(() =>
        page
          .locator('.note-status')
          .getAttribute('data-save-status')
          .then((value) => value === 'saved'),
      );
      await page.getByRole('button', { name: '版本历史', exact: true }).click();
      await page.locator('.history-item').first().waitFor();
      await page.getByRole('button', { name: '恢复此版本', exact: true }).first().click();
      await until(() =>
        page
          .getByLabel('便笺正文', { exact: true })
          .inputValue()
          .then((value) => value === noteBody),
      );
      await page.getByRole('button', { name: '版本历史', exact: true }).click();
      assert.match(await page.locator('.history-item').first().innerText(), /第二个版本/);
      await page.getByRole('button', { name: '关闭', exact: true }).click();
      await page.getByRole('button', { name: '完成编辑', exact: true }).click();
      await page.locator('.note-reader-body').waitFor();
      await page.getByRole('button', { name: '返回工作台', exact: true }).click();
    },
  );
  await check(
    'empty registered component mounts in the native host and returns without shell changes',
    async () => {
      await sidebar.getByRole('button', { name: '设置', exact: true }).click();
      await page.getByRole('button', { name: '打开空组件', exact: true }).waitFor();
      assert.equal(new URL(page.url()).hash, '#settings');
      // The normal-tab sidebar is only a Playwright fixture. Close it before a
      // native routing request so it cannot consume the real panel's inbox.
      await sidebar.close();
      await page.getByRole('button', { name: '打开空组件', exact: true }).click();
      native = await attachPanel();
      await until(() =>
        native.evaluate(
          'document.querySelector(".view-heading")?.textContent.includes("Empty component")',
        ),
      );
      assert.equal(
        await native.evaluate('document.querySelector(".view-container").textContent'),
        '',
      );
      await native.evaluate(
        `document.querySelector('.view-heading button[aria-label="返回"]').click()`,
      );
      await until(() => native.evaluate('!!document.querySelector(".space-bar")'));
      await closePanel();
      sidebar = await context.newPage();
      await sidebar.setViewportSize({ width: 360, height: 800 });
      await sidebar.goto(`${base}/sidepanel.html`);
      await sidebar.getByLabel('切换 Space').waitFor();
    },
  );
  await check('session preview opens no tabs; restore retains the saved snapshot', async () => {
    await page.bringToFront();
    await workspaceMenu(page, '本机会话');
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
    await workspaceMenu(page, '设置');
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
