"use strict";
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./packaged-tests/harness.cjs');

const out = path.resolve('.tmp-composition-packaged', new Date().toISOString().replace(/[:.]/g, '-'));
let context;
(async () => {
  context = await launch({ out, executable: process.argv[2] && path.resolve(process.argv[2]) });
  const { js, command, waitFor, navigate, button, click, input, select, check, screenshot, report } = context;
  const png = 'data:image/png;base64,' + fs.readFileSync('build/icon.png').toString('base64');
  const saved = await js(`window.wangaohui.saveImage(${JSON.stringify({ dataUrl: png, kind: 'library' })})`);
  assert(saved.ok && saved.url.startsWith('wgh-image://'));
  const blocks = [
    { id: 'b100', type: 'title', text: '章节配图本机验收稿' },
    { id: 'b100', type: 'p', text: '开篇记录使用同一旧标识，用于验证恢复不丢内容。' },
    { id: 'one-h', type: 'h2', text: '准备条件' },
    { id: 'one-p', type: 'p', text: '第一节正文：解释需要的材料与截图。' },
    { id: 'two-h', type: 'h2', text: '完成核对' },
    { id: 'two-p', type: 'p', text: '第二节正文：核对操作结果与图片说明。' },
  ];
  const work = { id: 'composition-native-fixture', title: blocks[0].text, blocks, source: 'studio', kind: 'article', templateId: 't33', layoutMode: 'auto', status: '待发布', time: new Date().toISOString(), tag: '明确播种的本机验收稿', sourceText: '本机人工编排验收资料，未调用模型。' };
  const draft = { source: work.sourceText, blocks, contentType: 'article', historyId: work.id, savedAt: new Date().toISOString(), coverImageUrl: '', articleSourceText: work.sourceText };
  const asset = { id: 'composition-library-fixture', kind: '图片', name: '测试文件名不应成为图注.png', dataUrl: saved.url, tags: ['本机验收'], createdAt: new Date().toISOString() };
  await js(`localStorage.setItem('wangaohui:working-draft-v1',${JSON.stringify(JSON.stringify(draft))});localStorage.setItem('wangaohui:articleHistory',${JSON.stringify(JSON.stringify([work]))});localStorage.setItem('wangaohui:assets',${JSON.stringify(JSON.stringify([asset]))});localStorage.setItem('wangaohui:articleLayoutMode','auto');true`);
  report.seededData.push('A six-block working draft/history with duplicate legacy IDs and one locally saved fixture image; no real article or account used.');
  const reload = async () => {
    await command('Page.reload');
    await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent==='工作台'`, 'Reloaded application');
    await navigate('创作工坊');
    await click('.creation-stepper button:nth-child(2)');
    await waitFor(`document.querySelector('.article-paper')?.innerText.includes('第一节正文')`, 'Restored article editor');
  };
  const working = () => js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'))`);
  await reload();
  await waitFor(`(()=>{const d=JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'));return new Set(d.blocks.map(b=>b.id)).size===6})()`, 'Legacy IDs repaired and persisted');
  assert.equal((await working()).blocks.length, 6);
  check('实际EXE恢复旧稿重复ID时保留全部正文，仅修复冲突标识');

  await button('图文编排'); await select('正文插图位置', 'one-p'); await button('从图库选图');
  await click(`[aria-label="选择${asset.name}"]`); await button('确定使用（1 张）');
  await waitFor(`document.querySelectorAll('[data-composition-image]').length===1`, 'Selected image inserted');
  await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')).blocks.some(b=>b.type==='image')`, 'Image autosaved');
  let current = await working();
  const image = current.blocks.find(block => block.type === 'image');
  assert.equal(image.text, ''); assert.equal(image.src, saved.url);
  assert.equal(current.blocks[current.blocks.findIndex(block => block.id === 'one-p') + 1].id, image.id);
  check('真实图库选图在所选段落后插入，文件名不写成图注，图片保持磁盘地址');

  await input('正文图1图注', '本机截图：展示准备条件，版本以正文记录为准。'); await click('[aria-label="保存正文图1图注"]');
  await select('正文图1移动位置', 'two-p'); await click('[aria-label="移动正文图1"]');
  await click('[aria-label="正文图1设为封面"]');
  await waitFor(`(()=>{const d=JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'));return d.blocks.at(-1).id===${JSON.stringify(image.id)}&&d.blocks.at(-1).text.includes('本机截图')&&d.coverImageUrl===${JSON.stringify(saved.url)}})()`, 'Reordered image/caption and cover persisted');
  current = await working();
  assert.deepEqual(current.blocks.filter(block => block.type !== 'image').map(block => block.text), blocks.map(block => block.text));
  await screenshot('automatic-composition');
  check('图片跨章节移动保留原ID、文件与图注；指定封面不移动或删除正文');

  await click('[aria-label="定位章节3"]');
  await waitFor(`document.activeElement?.dataset.articleBlockId==='two-h'`, 'Automatic layout locates the correct section');
  assert.equal(await js(`localStorage.getItem('wangaohui:articleLayoutMode')`), 'auto');
  await reload(); await button('图文编排');
  assert.equal(await js(`document.querySelector('[aria-label="正文图1图注"]').value`), current.blocks.at(-1).text);
  assert.equal((await working()).blocks.at(-1).id, image.id);
  await click('[aria-label="清空正文图1图注"]');
  await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')).blocks.find(b=>b.type==='image').text===''`, 'Explicitly empty caption saved');
  await context.escape();
  await button('浏览排版模板');
  await button('图文编排'); await click('[aria-label="定位正文图1"]');
  await waitFor(`document.activeElement?.dataset.articleBlockId===${JSON.stringify(image.id)}`, 'Fixed layout image location');
  assert.equal(await js(`localStorage.getItem('wangaohui:articleLayoutMode')`), 'fixed');
  check('刷新恢复章节位置、稳定ID与图注；自动和固定排版均可定位且保持原模式');

  for (const width of [1440, 1024]) {
    await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await button('图文编排');
    const dimensions = await js(`(()=>{const d=document.querySelector('.article-composition-drawer');return{body:document.documentElement.scrollWidth-innerWidth,panel:d.scrollWidth-d.clientWidth}})()`);
    assert(dimensions.body <= 2 && dimensions.panel <= 2, JSON.stringify(dimensions));
    await screenshot(width + '-composition'); await context.escape();
  }
  await button('图文编排'); await click('[aria-label="移除正文图1"]');
  await waitFor(`!document.querySelector('[data-composition-image]')`, 'Body image removed');
  await waitFor(`!JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')).blocks.some(b=>b.type==='image')`, 'Removal persisted');
  assert.equal((await working()).coverImageUrl, saved.url);
  assert.equal((await js(`JSON.parse(localStorage.getItem('wangaohui:assets'))`)).length, 1);
  assert((await js(`window.wangaohui.readImage({src:${JSON.stringify(saved.url)}})`)).ok);
  check('两种窗口宽度无横向溢出；移除正文图保留图库文件和指定封面');
  assert.deepEqual(report.rendererErrors, []); assert.deepEqual(report.consoleErrors, []);
  report.limitations.push('No model, platform or image provider was configured. Only explicit local test data, packaged UI, real preload/IPC and local files were exercised. Native picker acceptance is covered separately.');
  report.ok = true; report.completedAt = new Date().toISOString();
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log('PASS: packaged composition (' + report.checks.length + ' groups): ' + path.join(out, 'report.json'));
})().catch(async error => {
  console.error(error); process.exitCode = 1;
  if (context) {
    context.report.ok = false; context.report.error = error.stack;
    await context.screenshot('failure').catch(() => {});
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(context.report, null, 2));
  }
}).finally(async () => { if (context) await context.close(); });
