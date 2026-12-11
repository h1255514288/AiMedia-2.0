'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
app.disableHardwareAcceleration();
const fixture = path.resolve('scripts/ui-test/.tmp-editorial-rewrite');
const out = path.resolve('.tmp-rewrite-ui');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync('scripts/ui-test/editorial-rewrite.tsx.template', fixture + '.tsx');
fs.writeFileSync(fixture + '.html', '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="./.tmp-editorial-rewrite.tsx"></script></body></html>');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = { checks: [], screenshots: [], viewports: [], seededData: 'Two isolated article histories and an actual working draft, with shared text IDs, a local image, card, list, divider, tip, cover and fixed template.' };
const clean = () => { for (const extension of ['tsx', 'html']) { try { fs.rmSync(fixture + '.' + extension, { force: true }); } catch (error) { console.warn('Fixture cleanup incomplete:', error.code); } } };
app.whenReady().then(async () => {
  let win, code = 0;
  const errors = [], externalRequests = [];
  const bounded = async (promise, label, timeout = 15000) => {
    let timer;
    try { return await Promise.race([promise, new Promise((_resolve, reject) => { timer = setTimeout(() => reject(Error('Timed out: ' + label)), timeout); })]); }
    finally { clearTimeout(timer); }
  };
  const js = expression => bounded(win.webContents.executeJavaScript(expression), 'renderer evaluation');
  const waitFor = async (expression, label) => { const until = Date.now() + 15000; while (Date.now() < until) { if (await js(`Boolean((${expression}))`)) return; await pause(100); } throw Error('Not ready: ' + label); };
  const check = text => { report.checks.push(text); console.log('PASS:', text); };
  const clickSelector = async selector => {
    let point;
    for (let attempt = 0; attempt < 15; attempt++) {
      point = await js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&!e.closest('[inert]')&&!e.closest('[aria-hidden="true"]'));if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2),top=document.elementFromPoint(x,y);return{x,y,clear:!!top&&(top===e||e.contains(top))}})()`);
      if (point?.clear) break; await pause(80);
    }
    assert(point?.clear, 'Missing or blocked control: ' + selector);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
    for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: point.x, y: point.y });
    await pause(160);
  };
  const click = async label => {
    await js(`(()=>{const scope=[...document.querySelectorAll('[role="dialog"][data-state="open"]')].at(-1)||document;const e=[...scope.querySelectorAll('button')].find(e=>e.getClientRects().length&&!e.closest('[inert]')&&e.textContent.trim()===${JSON.stringify(label)});if(!e)throw Error('Missing button '+${JSON.stringify(label)});e.dataset.rewriteClick='yes'})()`);
    await clickSelector('[data-rewrite-click="yes"]'); await js(`document.querySelector('[data-rewrite-click]')?.removeAttribute('data-rewrite-click')`);
  };
  const draft = () => js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'))`);
  const show = async () => { await click('去 AI / 降低 AI 痕迹'); await waitFor(`document.querySelector('[data-editorial-rewrite]')?.innerText.includes('configured-local-fixture-model')`, 'Configured custom model appears'); };
  const countCalls = name => js(`window.__calls.filter(call=>call.name===${JSON.stringify(name)}).length`);
  const capture = async name => {
    await js('document.fonts.ready.then(()=>true)');
    const image = await bounded(win.capturePage(), 'screenshot ' + name, 5000);
    fs.writeFileSync(path.join(out, name + '.png'), image.toPNG()); report.screenshots.push(name + '.png');
  };
  const load = async () => {
    await bounded(win.loadURL('http://127.0.0.1:5173/scripts/ui-test/.tmp-editorial-rewrite.html'), 'load fixture', 30000);
    await waitFor(`window.__rewriteReady&&window.__editor?.blocks.length===9`, 'Actual article workspace');
    await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'))?.blocks.length===9`, 'Initial autosave');
    win.webContents.focus(); await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  };
  try {
    win = new BrowserWindow({ width: 1440, height: 900, useContentSize: true, show: false,
      webPreferences: { partition: 'rewrite-ui-' + Date.now(), offscreen: true, backgroundThrottling: false } });
    win.webContents.on('console-message', (_event, level, message) => { if (level >= 2 && !message.includes('Electron Security Warning')) errors.push(message); });
    win.webContents.on('render-process-gone', (_event, details) => errors.push('Renderer exited: ' + details.reason));
    win.webContents.session.webRequest.onBeforeRequest((details, callback) => { const external = /^https?:/.test(details.url) && !['localhost', '127.0.0.1'].includes(new URL(details.url).hostname); if (external) externalRequests.push(details.url); callback({ cancel: external }); });
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await load();
    const initial = await draft();
    await show();
    assert.equal(await countCalls('editorialRewrite'), 0);
    assert.equal(await countCalls('qilingRemovePrice'), 0);
    assert.equal(await countCalls('qilingRemoveGet'), 0);
    await click('生成修订候选'); await waitFor(`document.querySelector('[data-rewrite-state="candidate"]')`, 'Structured candidate preview');
    assert.equal(await countCalls('editorialRewrite'), 1);
    assert.deepEqual((await draft()).blocks, initial.blocks);
    const firstPayload = await js(`window.__calls.find(call=>call.name==='editorialRewrite').payload`);
    assert(firstPayload.confirmed && firstPayload.requestId);
    assert(!firstPayload.blocks.some(block => ['image', 'divider'].includes(block.type)));
    assert.equal(await js(`document.querySelector('[aria-label="修订候选 1"]').readOnly`), true);
    assert((await js(`document.querySelector('[aria-label="修订候选 1"]').value`)).includes('先把资料'));
    check('A configured custom text model needs no Qiling authorization or price lookup; one explicit request opens a comparison without changing the actual draft');
    await click('放弃候选');

    await js(`window.__mode='unchanged'`); await click('生成修订候选'); await waitFor(`document.querySelector('[data-rewrite-state="unchanged"]')`, 'Unchanged candidate detected');
    assert(await js(`[...document.querySelectorAll('button')].find(e=>e.textContent==='采用修订').disabled`));
    assert((await js(`document.querySelector('[data-editorial-rewrite]').innerText`)).includes('未发现可采用的文字变化'));
    assert.deepEqual((await draft()).blocks, initial.blocks); await click('放弃候选');
    check('An unchanged model response is reported explicitly and cannot be adopted as a successful rewrite');

    const failedBefore = await countCalls('editorialRewrite'); await js(`window.__mode='failure'`); await click('生成修订候选');
    await waitFor(`document.querySelector('[data-editorial-rewrite] [role="alert"]')?.textContent.includes('测试文字接口拒绝')`, 'Provider failure is visible');
    await pause(650); assert.equal(await countCalls('editorialRewrite'), failedBefore + 1); assert.deepEqual((await draft()).blocks, initial.blocks);
    check('A rejected text request preserves the article and is never retried automatically');

    await js(`window.__mode='deferred'`); await click('生成修订候选'); await waitFor(`typeof window.__releaseRewrite==='function'`, 'Deferred request pending');
    const cancellationBefore = await countCalls('cancelGeneration'); await click('停止等待'); await js(`window.__releaseRewrite()`); await pause(250);
    assert.equal(await countCalls('cancelGeneration'), cancellationBefore + 1); assert.deepEqual((await draft()).blocks, initial.blocks);
    assert.equal(await js(`document.querySelectorAll('[data-rewrite-state="candidate"]').length`), 0);
    await click('生成修订候选'); await waitFor(`typeof window.__releaseRewrite==='function'`, 'Second deferred request pending');
    await click('关闭'); await js(`window.__releaseRewrite()`); await pause(250); assert.deepEqual((await draft()).blocks, initial.blocks);
    assert.equal(await js(`document.querySelectorAll('[data-editorial-rewrite]').length`), 0);
    check('Stopping or closing a pending request cancels it and ignores a late response without silently adopting text');

    await show(); await click('生成修订候选'); await waitFor(`typeof window.__releaseRewrite==='function'`, 'Edit-conflict request pending');
    await js(`window.__editor.startEdit(window.__editor.blocks.find(block=>block.id==='rewrite-p'))`); await pause(80);
    await js(`window.__editor.setEditValue('用户在等待期间写下的新正文，必须保留。')`); await pause(80);
    await js(`window.__releaseRewrite()`); await waitFor(`document.querySelector('[data-rewrite-state="candidate"]')`, 'Candidate after edit');
    assert(await js(`[...document.querySelectorAll('button')].find(e=>e.textContent==='采用修订').disabled`));
    assert((await js(`document.querySelector('[data-editorial-rewrite]').innerText`)).includes('此候选已失效'));
    assert((await js('window.__editor.removeAiText')).includes('用户在等待期间'));
    await click('关闭');
    await js(`window.__editor.setEditValue(${JSON.stringify(initial.blocks.find(block => block.id === 'rewrite-p').text)})`); await pause(80); await js(`window.__editor.saveEdit()`); await pause(750);
    assert.deepEqual((await draft()).blocks, initial.blocks);
    check('Changes to an in-progress text edit invalidate the candidate and block adoption; restoring the original edit does not require a model call');

    await show(); await click('生成修订候选'); await waitFor(`typeof window.__releaseRewrite==='function'`, 'Document-switch request pending');
    const a = await js(`window.__store.loadArticleHistory().find(item=>item.id==='rewrite-a')`);
    await js(`window.__editor.loadArticle(window.__store.loadArticleHistory().find(item=>item.id==='rewrite-b'))`); await pause(150);
    assert.equal(await js(`document.querySelectorAll('[data-editorial-rewrite]').length`), 0);
    await js(`window.__editor.loadArticle(${JSON.stringify(a)})`); await pause(150);
    await js(`window.__releaseRewrite()`); await pause(750);
    assert.deepEqual((await draft()).blocks, initial.blocks); assert.equal(await js(`document.querySelectorAll('[data-editorial-rewrite]').length`), 0);
    check('An A to B to A document switch invalidates the original session even when histories reuse the same block IDs');

    await js(`window.__mode='changed'`); await show(); await click('生成修订候选'); await waitFor(`document.querySelector('[data-rewrite-state="candidate"]')`, 'Candidate for storage failure');
    const beforeQuota = await js(`({history:localStorage.getItem('wangaohui:articleHistory'),draft:localStorage.getItem('wangaohui:working-draft-v1')})`);
    await js(`(()=>{const write=Storage.prototype.setItem;window.__restoreWrite=()=>{Storage.prototype.setItem=write};Storage.prototype.setItem=function(key,value){if(key==='wangaohui:articleHistory')throw new DOMException('测试历史存储配额不足','QuotaExceededError');return write.call(this,key,value)}})()`);
    await click('采用修订'); await waitFor(`document.querySelector('[data-editorial-rewrite] [role="alert"]')?.textContent.includes('测试历史存储配额不足')`, 'History quota error displayed');
    assert.deepEqual(await js(`({history:localStorage.getItem('wangaohui:articleHistory'),draft:localStorage.getItem('wangaohui:working-draft-v1')})`), beforeQuota);
    assert.deepEqual(await js('window.__editor.blocks'), initial.blocks);
    assert(await js(`!!document.querySelector('[data-rewrite-state="candidate"]')`)); await js('window.__restoreWrite()');
    check('If atomic history-and-backup storage fails, the original editor/history/draft remain unchanged and the candidate stays available');

    const writesBefore = await js('window.__historyWrites'); const callsBeforeAdopt = await countCalls('editorialRewrite');
    await js(`(()=>{const e=[...document.querySelectorAll('.editorial-rewrite-dialog button')].find(e=>e.textContent==='采用修订');e.click();e.click()})()`);
    await waitFor(`!document.querySelector('[data-editorial-rewrite]')`, 'Candidate adopted');
    await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')).blocks.find(block=>block.id==='rewrite-p').text.includes('先把资料')`, 'Adopted working draft');
    const adopted = await draft();
    assert.equal(await js('window.__historyWrites'), writesBefore + 1, 'One atomic history write even on a double click');
    assert.equal(await countCalls('editorialRewrite'), callsBeforeAdopt);
    assert.deepEqual(adopted.blocks.filter(block => block.id !== 'rewrite-p'), initial.blocks.filter(block => block.id !== 'rewrite-p'));
    assert.equal(adopted.blocks.findIndex(block => block.type === 'image'), initial.blocks.findIndex(block => block.type === 'image'));
    assert.equal(adopted.coverImageUrl, initial.coverImageUrl); assert.equal(await js('window.__editor.templateId'), 't33');
    const history = await js(`window.__store.loadArticleHistory()`); const backup = history.find(item => item.tag === '修订前备份');
    assert.equal(history.length, 3); assert(backup); assert.deepEqual(backup.blocks, initial.blocks);
    assert.deepEqual(history.find(item => item.id === 'rewrite-a').blocks, adopted.blocks);
    assert.equal(history.find(item => item.id === 'rewrite-a').status, '待发布');
    assert.equal(history.find(item => item.id === 'rewrite-a').error, undefined);
    assert.equal(backup.status, '发布失败'); assert.equal(backup.error, '上一轮测试发布失败');
    check('Explicit adoption saves one revision with one original backup, preserving block IDs, cards, lists, image position, image caption, cover and template without another model call');

    await load(); const restored = await draft(); assert.deepEqual(restored.blocks, adopted.blocks); assert.equal(restored.coverImageUrl, adopted.coverImageUrl);
    assert.equal(await js('window.__editor.templateId'), 't33');
    await js(`window.__revisionText='先核对资料，再让工具帮助梳理表达。版本 2.0.8 的操作记录已经保留。'`); await show(); await click('生成修订候选'); await waitFor(`document.querySelector('[data-rewrite-state="candidate"]')`, 'Display-only candidate after refresh');
    for (const [width, height] of [[1440, 900], [1024, 768]]) {
      win.setContentSize(width, height); await pause(150);
      const metrics = await js(`(()=>{const d=document.querySelector('.editorial-rewrite-dialog'),body=d.querySelector('.ui-dialog-body');return{width:innerWidth,bodyOverflow:document.documentElement.scrollWidth-innerWidth,dialogOverflow:d.scrollWidth-d.clientWidth,dialogBodyOverflow:body.scrollWidth-body.clientWidth}})()`);
      assert(metrics.bodyOverflow <= 2 && metrics.dialogOverflow <= 2 && metrics.dialogBodyOverflow <= 2, JSON.stringify(metrics)); report.viewports.push(metrics); await capture(width + '-rewrite-candidate');
    }
    assert.deepEqual((await draft()).blocks, restored.blocks);
    await click('关闭');
    assert.equal(await countCalls('qilingRemovePrice'), 0); assert.equal(await countCalls('qilingRemoveStart'), 0);
    assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []);
    report.ok = true; report.externalRequests = 0; report.rendererErrors = errors; report.callCount = await countCalls('editorialRewrite');
    check('The adopted article survives a complete renderer reload, and comparison panels fit 1440px and 1024px widths without Qiling, external requests or automatic adoption');
    console.log('PASS: editorial rewrite UI (' + report.checks.length + ' groups); actual React editor and storage with isolated mocked text responses.');
  } catch (error) {
    code = 1; report.ok = false; report.error = error.stack || String(error); report.rendererErrors = errors; report.externalRequests = externalRequests;
    console.error(error, errors);
    if (win && !win.isDestroyed()) {
      try { await capture('failure'); } catch (captureError) { console.warn(captureError.message); }
      try { fs.writeFileSync(path.join(out, 'failure.txt'), await js('document.body.innerText')); } catch {}
    }
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    if (win && !win.isDestroyed()) win.destroy(); clean(); app.exit(code);
  }
}).catch(error => { console.error(error); clean(); app.exit(1); });
