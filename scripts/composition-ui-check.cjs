'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

app.disableHardwareAcceleration();
const fixtureBase = 'scripts/ui-test/.tmp-composition';
const out = path.resolve('.tmp-composition-ui');
fs.mkdirSync(out, { recursive: true });
const initialBlocks = [
  { id: 'composition-title', type: 'title', text: '图文编排验收稿' },
  { id: 'composition-intro', type: 'p', text: '这是一篇用于本机图文编排验收的稿件，所有操作都只针对隔离测试资料。' },
  { id: 'composition-section-a', type: 'h2', text: '准备与操作：先解释条件，再把截图放在读者需要查看的步骤旁边，长章节名称也应完整换行' },
  { id: 'composition-step-a', type: 'p', text: '第一步打开设置页，确认版本和当前模式，再查看对应的操作截图。' },
  { id: 'composition-step-a-two', type: 'p', text: '第二步核对设置项，图片应与相邻说明一致，而不是统一堆在文章末尾。' },
  { id: 'composition-section-b', type: 'h2', text: '完成与检查' },
  { id: 'composition-step-b', type: 'p', text: '完成后检查可观察结果，保留人工编辑的文字、章节顺序与来源说明。' },
];
const fixtureSeed = `
const compositionBlocks = ${JSON.stringify(initialBlocks)};
const compositionCanvas = document.createElement('canvas');compositionCanvas.width=240;compositionCanvas.height=160;
const compositionContext=compositionCanvas.getContext('2d')!;
compositionContext.fillStyle='#d8eee4';compositionContext.fillRect(0,0,240,160);
compositionContext.fillStyle='#18735e';compositionContext.fillRect(30,25,180,110);
const compositionImageOne=compositionCanvas.toDataURL('image/png');
compositionContext.fillStyle='#e3eafe';compositionContext.fillRect(0,0,240,160);
compositionContext.fillStyle='#4865b8';compositionContext.fillRect(45,35,150,90);
const compositionImageTwo=compositionCanvas.toDataURL('image/png');
(window as any).__compositionImageOne=compositionImageOne;(window as any).__compositionImageTwo=compositionImageTwo;
(window as any).__compositionStore=store;
if(!localStorage.getItem('composition-fixture-seeded')){
  store.saveArticleHistoryItem({id:'composition-history',title:'图文编排验收稿',time:'2026-12-11T08:00:00Z',tag:'隔离测试',sourceText:'自有操作记录：确认设置与完成结果。',templateId:'t33',layoutMode:'fixed',blocks:compositionBlocks,status:'待发布'});
  store.saveAsset({id:'composition-asset-one',kind:'图片',name:'图库文件名A不应成为图注.png',dataUrl:compositionImageOne,tags:['编排验收'],createdAt:'2026-12-11T08:00:00Z'});
  store.saveAsset({id:'composition-asset-two',kind:'图片',name:'图库文件名B不应成为图注.png',dataUrl:compositionImageTwo,tags:['编排验收'],createdAt:'2026-12-11T08:00:00Z'});
  localStorage.setItem('wangaohui:working-draft-v1',JSON.stringify({source:'自有操作记录：确认设置与完成结果。',blocks:compositionBlocks,coverImageUrl:'',pendingImages:[],contentType:'article',historyId:'composition-history',savedAt:'2026-12-11T08:00:00Z'}));
  localStorage.setItem('wangaohui:articleLayoutMode','fixed');localStorage.setItem('wangaohui:lastArticleTemplate','t33');
  localStorage.setItem('wangaohui:imagesMigrated','1');localStorage.setItem('composition-fixture-seeded','1');
}
function CompositionFixtureReady({children}:{children:React.ReactNode}){
  React.useEffect(()=>{(window as any).__compositionMounted=true;return()=>{(window as any).__compositionMounted=false}},[]);
  return <>{children}</>;
}
`;
let fixture = fs.readFileSync('scripts/ui-test/fixture.tsx.template', 'utf8')
  .replace(/\r\n/g, '\n').split('// Test-only export comparison')[0];
fixture = fixture.replace('(window as any).__calls = [];', `(window as any).__calls=JSON.parse(sessionStorage.getItem('composition-calls')||'[]');`);
fixture = fixture.replace('if (name.startsWith("on"))', `if(name==='platform')return 'win32';if (name.startsWith("on"))`);
fixture = fixture.replace('(window as any).__calls.push({ name, args });', `(window as any).__calls.push({name,args});sessionStorage.setItem('composition-calls',JSON.stringify((window as any).__calls));`);
fixture = fixture.replace('if (name === "appVersion")', `
      if(['generateArticle','llmChat','mediaRun','platformPublish'].includes(name))throw Error('Unexpected generation or publishing call during composition: '+name);
      if(name==='skillsList'||name==='skillsCheck')return {ok:true,skills:[],results:[]};
      if(name==='galleryConfigRead')return {ok:true,baseUrl:'',auth:'none',timeout:30,hasApiKey:false};
      if(name==='mediaConfigRead')return {ok:true,operations:{}};
      if(name==='saveImage'){
        if((window as any).__failSaveImage){(window as any).__failSaveImage=false;sessionStorage.setItem('composition-save-failures',String(Number(sessionStorage.getItem('composition-save-failures')||0)+1));return {ok:false,error:'模拟图片落盘失败'};}
        return {ok:true,url:args[0].dataUrl};
      }
      if(name==='selectImage'){
        if((window as any).__deferSelectImage){
          (window as any).__deferSelectImage=false;
          return await new Promise(resolve=>{(window as any).__releaseSelectImage=()=>{(window as any).__releaseSelectImage=null;resolve({ok:true,name:'迟到图片不可串入其他作品.png',dataUrl:(window as any).__compositionImageTwo});};});
        }
        return {ok:true,name:'本机上传文件名不可作为图注.png',dataUrl:(window as any).__compositionImageTwo};
      }
      if(name==='readImage')return {ok:true,dataUrl:args[0].src};
      if (name === "appVersion")`);
fixture = fixture.replace('if (!url.includes("159.75.139.210")) return realFetch(input, options);', `if (!url.includes('159.75.139.210')) {
    const target=new URL(url,location.href);if(['127.0.0.1','localhost'].includes(target.hostname)||target.protocol==='data:')return realFetch(input,options);
    throw Error('External HTTP blocked in composition fixture: '+target.origin);
  }`);
const seedStart = fixture.indexOf('store.saveAccount({');
const seedEnd = fixture.indexOf('const which =');
assert(seedStart >= 0 && seedEnd > seedStart, 'Fixture seed boundaries changed');
fixture = fixture.slice(0, seedStart) + fixtureSeed + fixture.slice(seedEnd);
fixture = fixture.replace('<App />', '<CompositionFixtureReady><App /></CompositionFixtureReady>');
fs.writeFileSync(fixtureBase + '.tsx', fixture);
fs.writeFileSync(fixtureBase + '.html', fs.readFileSync('scripts/ui-test/fixture.html.template', 'utf8').replace('.tmp-fixture.tsx', '.tmp-composition.tsx'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = { checks: [], viewports: [], screenshots: [], seededData: ['One isolated working draft/history with two chapters', 'Two generated canvas fixtures in the local gallery'], transport: 'Mock preload methods; actual React state and localStorage' };
const clean = () => {
  for (const ext of ['tsx', 'html']) {
    try { fs.rmSync(fixtureBase + '.' + ext, { force: true }); }
    catch (error) { console.warn('Fixture cleanup incomplete:', error.code || error.message); }
  }
};

app.whenReady().then(async () => {
  let win, exitCode = 0;
  const errors = [], externalRequests = [];
  const bounded = async (promise, label, timeout = 15000) => {
    let timer;
    try { return await Promise.race([promise, new Promise((_resolve, reject) => { timer = setTimeout(() => reject(Error('Timed out: ' + label)), timeout); })]); }
    finally { clearTimeout(timer); }
  };
  const js = source => bounded(win.webContents.executeJavaScript(source), 'renderer evaluation');
  const waitFor = async (expression, label) => {
    const until = Date.now() + 15000;
    while (Date.now() < until) { if (await js(`Boolean((${expression}))`)) return; await pause(100); }
    throw Error('Not ready: ' + label);
  };
  const check = description => { report.checks.push(description); console.log('PASS:', description); };
  const clickSelector = async selector => {
    let point;
    for (let attempt = 0; attempt < 15; attempt++) {
      point = await js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&!e.closest('[inert]')&&!e.closest('[aria-hidden="true"]'));if(!e)return null;e.scrollIntoView({block:'center',inline:'nearest'});const r=e.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2),top=document.elementFromPoint(x,y);return{x,y,clear:!!top&&(top===e||e.contains(top))}})()`);
      if (point?.clear) break; await pause(80);
    }
    assert(point?.clear, 'Missing or blocked control: ' + selector);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
    for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: point.x, y: point.y });
    await pause(180);
  };
  const click = async (text, scope = 'document') => {
    await js(`(()=>{const scope=${scope};const e=[...scope.querySelectorAll('button')].find(e=>e.getClientRects().length&&!e.closest('[inert]')&&!e.closest('[aria-hidden="true"]')&&(e.textContent.trim()===${JSON.stringify(text)}||e.getAttribute('aria-label')===${JSON.stringify(text)}));if(!e)throw Error('Missing button '+${JSON.stringify(text)});e.dataset.compositionClick='yes'})()`);
    await clickSelector('[data-composition-click="yes"]');
    await js(`document.querySelector('[data-composition-click]')?.removeAttribute('data-composition-click')`);
  };
  const input = async (selector, value) => {
    await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing input');Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await pause(100);
  };
  const select = async (selector, value) => {
    await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing select');if(![...e.options].some(option=>option.value===${JSON.stringify(value)}))throw Error('Missing option');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await pause(100);
  };
  const draft = () => js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'null')`);
  const waitDraft = async expression => waitFor(`(()=>{const draft=JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'{}');return ${expression}})()`, expression);
  const navigate = async name => {
    await clickSelector(`nav [aria-label=${JSON.stringify(name)}]`);
    await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent===${JSON.stringify(name)}`, name);
  };
  const showEditor = async () => {
    await navigate('创作工坊'); await clickSelector('.creation-stepper button:nth-child(2)');
    await waitFor(`document.querySelector('.creation-step-stage')?.dataset.step==='1'`, 'Editor step');
  };
  const showPanel = async () => { await click('图文编排'); await waitFor(`!!document.querySelector('.article-composition-drawer[data-state="open"]')`, 'Composition drawer'); };
  const switchHistory = async (title, id) => {
    await js(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true}))`);
    await waitFor(`!!document.querySelector('[aria-label="搜索功能或作品标题"]')`, 'Global search during composition');
    await input('[aria-label="搜索功能或作品标题"]', title);
    await js(`(()=>{const e=[...document.querySelectorAll('.studio-command-results button')].find(e=>e.textContent.includes(${JSON.stringify(title)}));if(!e)throw Error('Missing history search result');e.dataset.compositionCommand='yes'})()`);
    await clickSelector('[data-composition-command="yes"]');
    await waitDraft(`draft.historyId===${JSON.stringify(id)}`);
    await waitFor(`!document.querySelector('.article-composition-drawer[data-state="open"]')`, 'Composition closes on document switch');
  };
  const cardSelector = id => `[data-composition-image=${JSON.stringify(id)}]`;
  const cardScope = id => `document.querySelector(${JSON.stringify(cardSelector(id))})`;
  const screenshot = async name => {
    await js('document.fonts.ready.then(()=>true)');
    await js(`(()=>{if(!document.getElementById('composition-hide-toasts')){const style=document.createElement('style');style.id='composition-hide-toasts';style.textContent='[data-sonner-toaster]{visibility:hidden!important}';document.head.appendChild(style)}})()`);
    await pause(150);
    const image = await bounded(win.capturePage(), 'screenshot ' + name, 5000);
    fs.writeFileSync(path.join(out, name + '.png'), image.toPNG()); report.screenshots.push(name + '.png');
  };
  const load = async () => {
    await bounded(win.loadURL('http://127.0.0.1:5173/' + fixtureBase + '.html'), 'load fixture', 30000);
    await waitFor(`window.__compositionMounted&&document.querySelector('nav')`, 'Actual app mounted');
    win.webContents.focus();
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  };
  try {
    win = new BrowserWindow({ width: 1440, height: 900, useContentSize: true, show: false,
      webPreferences: { partition: 'composition-ui-' + Date.now(), backgroundThrottling: false, offscreen: true } });
    win.webContents.on('console-message', (_event, level, message) => { if (level >= 2 && !message.includes('Electron Security Warning')) errors.push(message); });
    win.webContents.on('render-process-gone', (_event, details) => errors.push('Renderer exited: ' + details.reason));
    win.webContents.session.webRequest.onBeforeRequest((details, callback) => {
      const external = /^https?:/.test(details.url) && !['localhost', '127.0.0.1'].includes(new URL(details.url).hostname);
      if (external) externalRequests.push(details.url); callback({ cancel: external });
    });
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await load(); await showEditor(); await showPanel();
    assert.equal(await js(`document.querySelectorAll('[data-composition-section]').length`), 3);
    assert.deepEqual((await draft()).blocks, initialBlocks);
    check('Real editor restores the seeded two-chapter working draft and shows its three reading sections');

    await select('[aria-label="正文插图位置"]', 'composition-step-a-two');
    await click('从图库选图', `document.querySelector('.article-composition-drawer')`);
    await waitFor(`!!document.querySelector('img[alt="图库文件名A不应成为图注.png"]')`, 'Actual local gallery picker');
    await clickSelector('[aria-label="选择图库文件名A不应成为图注.png"]'); await click('确定使用（1 张）');
    await waitDraft(`draft.blocks.filter(block=>block.type==='image').length===1`);
    const firstImage = (await draft()).blocks.find(block => block.type === 'image');
    assert.equal(firstImage.text, '');
    let current = await draft();
    assert.equal(current.blocks[current.blocks.findIndex(block => block.id === 'composition-step-a-two') + 1].id, firstImage.id);
    assert.equal(await js(`document.querySelector('.article-paper .ae-image-cap')?.textContent||''`), '');
    assert.deepEqual(current.blocks.filter(block => block.type !== 'image'), initialBlocks);
    check('Choosing a local gallery image inserts it after the selected paragraph with a fresh stable ID and an empty caption');

    await input(`${cardSelector(firstImage.id)} textarea`, '设置页截图：先确认当前模式，再继续操作。');
    await click('保存图注', cardScope(firstImage.id));
    await waitDraft(`draft.blocks.find(block=>block.id===${JSON.stringify(firstImage.id)})?.text==='设置页截图：先确认当前模式，再继续操作。'`);
    assert.equal(await js(`document.querySelector('.article-paper .ae-image-cap')?.textContent`), '设置页截图：先确认当前模式，再继续操作。');
    await click('清空图注', cardScope(firstImage.id));
    await waitDraft(`draft.blocks.find(block=>block.id===${JSON.stringify(firstImage.id)})?.text===''`);
    assert.equal(await js(`document.querySelector('.article-paper .ae-image-cap')?.textContent||''`), '');
    await input(`${cardSelector(firstImage.id)} textarea`, '完成后对照自己的设置页核对结果。'); await click('保存图注', cardScope(firstImage.id));
    await waitDraft(`draft.blocks.find(block=>block.id===${JSON.stringify(firstImage.id)})?.text==='完成后对照自己的设置页核对结果。'`);
    check('Caption save and explicit clearing update both the real draft and fixed-template reading view without using a filename as prose');

    await select(`${cardSelector(firstImage.id)} select`, 'composition-step-b'); await click('移动图片', cardScope(firstImage.id));
    await waitDraft(`draft.blocks[draft.blocks.findIndex(block=>block.id==='composition-step-b')+1]?.id===${JSON.stringify(firstImage.id)}`);
    current = await draft(); assert.deepEqual(current.blocks.filter(block => block.type !== 'image'), initialBlocks);
    assert.equal(current.blocks.filter(block => block.id === firstImage.id).length, 1);
    await click('设为封面', cardScope(firstImage.id)); await waitDraft(`draft.coverImageUrl===${JSON.stringify(firstImage.src)}`);
    check('Moving the original image between chapters preserves its ID, caption and all text; setting a separate cover retains its body position');

    const beforeFailedUpload = await draft();
    await select('[aria-label="正文插图位置"]', 'composition-step-a');
    await js('window.__failSaveImage=true'); await click('上传图片', `document.querySelector('.article-composition-drawer')`);
    await waitFor(`document.querySelector('.composition-error')?.textContent.includes('模拟图片落盘失败')`, 'Save-image failure reported');
    await pause(750);
    current = await draft(); assert.deepEqual(current.blocks, beforeFailedUpload.blocks); assert.equal(current.coverImageUrl, beforeFailedUpload.coverImageUrl);
    assert.equal(await js(`Number(sessionStorage.getItem('composition-save-failures'))`), 1);
    assert.equal(await js(`window.__calls.filter(call=>call.name==='selectImage').length`), 1);
    check('A single explicit local upload whose disk-save method fails reports the error and leaves the original draft and cover intact');

    await click('上传图片', `document.querySelector('.article-composition-drawer')`);
    await waitDraft(`draft.blocks.filter(block=>block.type==='image').length===2`);
    current = await draft();
    const secondImage = current.blocks.find(block => block.type === 'image' && block.id !== firstImage.id);
    assert.equal(secondImage.text, '');
    assert.equal(current.blocks[current.blocks.findIndex(block => block.id === 'composition-step-a') + 1].id, secondImage.id);
    assert.notEqual(firstImage.id, secondImage.id);
    const savedImages = current.blocks.filter(block => block.type === 'image');
    await load(); await showEditor(); await showPanel();
    current = await draft(); assert.deepEqual(current.blocks.filter(block => block.type === 'image'), savedImages);
    assert.equal(current.coverImageUrl, firstImage.src); assert.deepEqual(current.blocks.filter(block => block.type !== 'image'), initialBlocks);
    assert.equal(await js(`localStorage.getItem('wangaohui:articleLayoutMode')`), 'fixed');
    check('An explicit upload retry succeeds with an empty caption; image IDs, order, captions and the separate cover survive a complete renderer reload');

    // Distinct histories may legitimately carry the same legacy block IDs.
    // Seed history B without modifying the live A draft or bypassing its hook.
    const secondHistoryBlocks = [...initialBlocks.map(block => ({ ...block, text: block.type === 'title' ? '另一篇编排验收B' : block.text })),
      { ...firstImage, src: await js('window.__compositionImageTwo'), text: 'B作品独立图注，不得被A的编辑覆盖。' }];
    await js(`window.__compositionStore.saveArticleHistoryItem(${JSON.stringify({ id: 'composition-history-b', title: '另一篇编排验收B', time: '2026-12-11T08:01:00Z', tag: '隔离测试B', sourceText: 'B作品自己的事实记录。', blocks: secondHistoryBlocks, templateId: 't33', layoutMode: 'fixed', status: '待发布' })})`);
    report.seededData.push('A second isolated history with intentionally reused block IDs and a distinct caption');
    await input(`${cardSelector(firstImage.id)} textarea`, 'A的尚未保存图注，不得串写到B。');
    await switchHistory('另一篇编排验收B', 'composition-history-b'); await showPanel();
    assert.equal(await js(`document.querySelector(${JSON.stringify(cardSelector(firstImage.id) + ' textarea')}).value`), 'B作品独立图注，不得被A的编辑覆盖。');
    assert.equal((await draft()).blocks.find(block => block.id === firstImage.id).text, 'B作品独立图注，不得被A的编辑覆盖。');
    await switchHistory('图文编排验收稿', 'composition-history'); await showPanel();
    assert.equal(await js(`document.querySelector(${JSON.stringify(cardSelector(firstImage.id) + ' textarea')}).value`), firstImage.text || '完成后对照自己的设置页核对结果。');
    assert.equal((await draft()).blocks.find(block => block.id === firstImage.id).text, '完成后对照自己的设置页核对结果。');
    check('Ctrl+K switching between histories with reused block IDs closes the old drawer and keeps an unsaved A caption out of B and the saved A draft');

    const beforeDelayedSelection = await draft();
    const saveCallsBeforeDelay = await js(`window.__calls.filter(call=>call.name==='saveImage').length`);
    await select('[aria-label="正文插图位置"]', 'composition-step-a'); await js('window.__deferSelectImage=true');
    await click('上传图片', `document.querySelector('.article-composition-drawer')`);
    await waitFor(`typeof window.__releaseSelectImage==='function'`, 'Deferred native picker is pending');
    await switchHistory('另一篇编排验收B', 'composition-history-b');
    const bWhilePending = await draft();
    await switchHistory('图文编排验收稿', 'composition-history');
    await js('window.__releaseSelectImage()'); await pause(900);
    assert.deepEqual((await draft()).blocks, beforeDelayedSelection.blocks);
    assert.equal((await draft()).coverImageUrl, beforeDelayedSelection.coverImageUrl);
    const afterDelayedB = await js(`window.__compositionStore.loadArticleHistory().find(history=>history.id==='composition-history-b')`);
    assert.deepEqual(afterDelayedB.blocks, bWhilePending.blocks);
    assert.equal(await js(`window.__calls.filter(call=>call.name==='saveImage').length`), saveCallsBeforeDelay);
    await showPanel();
    check('A native picker resolved after A to B to A is rejected by the document epoch, leaving both histories and their covers unchanged without saving the stale image');

    for (const [width, height] of [[1440, 900], [1024, 768]]) {
      win.setContentSize(width, height); await pause(150);
      const metrics = await js(`(()=>{const drawer=document.querySelector('.article-composition-drawer'),body=drawer.querySelector('.ui-dialog-body');return{width:innerWidth,bodyOverflow:document.documentElement.scrollWidth-innerWidth,drawerOverflow:drawer.scrollWidth-drawer.clientWidth,drawerBodyOverflow:body.scrollWidth-body.clientWidth}})()`);
      assert(metrics.bodyOverflow <= 2 && metrics.drawerOverflow <= 2 && metrics.drawerBodyOverflow <= 2, JSON.stringify(metrics));
      report.viewports.push(metrics); await screenshot(width + '-composition');
    }
    check('The populated composition drawer and long chapter labels fit 1440px and 1024px viewports without horizontal overflow');

    await click('定位章节3');
    await waitFor(`document.activeElement?.dataset.articleBlockId==='composition-section-b'`, 'Fixed-template section focus');
    assert.equal(await js(`localStorage.getItem('wangaohui:articleLayoutMode')`), 'fixed');
    await clickSelector('.creation-stepper button:first-child'); await click('自动排版');
    await clickSelector('.creation-stepper button:nth-child(2)'); await showPanel(); await click('定位章节2');
    await waitFor(`document.activeElement?.dataset.articleBlockId==='composition-section-a'`, 'Automatic-layout section focus');
    assert.equal(await js(`localStorage.getItem('wangaohui:articleLayoutMode')`), 'auto');
    check('Section locate closes the drawer and focuses the actual block in both fixed and automatic layout without switching the chosen layout mode');

    await showPanel(); await click('移除正文图', cardScope(firstImage.id));
    await waitDraft(`!draft.blocks.some(block=>block.id===${JSON.stringify(firstImage.id)})`);
    current = await draft(); assert.equal(current.coverImageUrl, firstImage.src);
    assert.equal(current.blocks.filter(block => block.type === 'image').length, 1);
    assert.equal(current.blocks.find(block => block.id === secondImage.id)?.src, secondImage.src);
    assert.equal(await js('window.__compositionStore.listAssets().length'), 2);
    assert.deepEqual(current.blocks.filter(block => block.type !== 'image'), initialBlocks);
    check('Removing a body image leaves the gallery assets, another body image, all text and the separately specified cover unchanged');

    await clickSelector('.article-composition-drawer [data-slot="dialog-close"]');
    const beforeEmptyHistory = await draft();
    await js(`window.__compositionStore.saveArticleHistoryItem({id:'composition-empty-history',title:'空记录不得绑定当前正文',time:'2026-12-11T08:02:00Z',tag:'隔离空记录',blocks:[]})`);
    await js(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true}))`);
    await input('[aria-label="搜索功能或作品标题"]', '空记录不得绑定当前正文');
    await js(`(()=>{const e=[...document.querySelectorAll('.studio-command-results button')].find(e=>e.textContent.includes('空记录不得绑定当前正文'));e.dataset.compositionEmpty='yes'})()`);
    await clickSelector('[data-composition-empty="yes"]'); await pause(750);
    assert.equal((await draft()).historyId, beforeEmptyHistory.historyId);
    assert.deepEqual((await draft()).blocks, beforeEmptyHistory.blocks);
    assert.equal((await js(`window.__compositionStore.loadArticleHistory().find(h=>h.id==='composition-empty-history')`)).blocks.length, 0);
    check('Opening an empty legacy history leaves the current body and history identity intact instead of binding the old body to an empty record');

    await click('浏览排版模板');
    const beforeReplacement = await draft();
    const savesBeforeReplacement = await js(`window.__calls.filter(call=>call.name==='saveImage').length`);
    const replaceSelector = `[data-article-block-id=${JSON.stringify(secondImage.id)}] .block-img`;
    await js('window.__failSaveImage=true'); await clickSelector(replaceSelector);
    await waitFor(`window.__calls.filter(call=>call.name==='saveImage').length===${savesBeforeReplacement + 1}`, 'Canvas replacement tries to save the selected file');
    await pause(750); assert.deepEqual((await draft()).blocks, beforeReplacement.blocks);
    await clickSelector(replaceSelector);
    await waitFor(`window.__calls.filter(call=>call.name==='saveImage').length===${savesBeforeReplacement + 2}`, 'Canvas replacement persists through the image store before adopting');
    await waitDraft(`draft.blocks.find(block=>block.id===${JSON.stringify(secondImage.id)})?.src===window.__compositionImageTwo`);
    current = await draft(); assert.equal(current.coverImageUrl, firstImage.src);
    check('Replacing a canvas image uses the image store and preserves the original image on a disk-save failure before an explicit successful retry');

    const forbidden = await js(`window.__calls.filter(call=>['generateArticle','llmChat','mediaRun','platformPublish'].includes(call.name))`);
    assert.deepEqual(forbidden, []); assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []);
    report.ok = true; report.forbiddenCalls = forbidden.length; report.externalRequests = externalRequests.length; report.rendererErrors = errors;
    report.finalDraft = current;
    console.log('PASS: composition UI; actual hook/draft state, gallery and local upload, save failure, captions, move, cover, refresh, both layouts and two viewport widths. No model or publishing calls.');
  } catch (error) {
    exitCode = 1; report.ok = false; report.error = error.stack || String(error); report.rendererErrors = errors; report.externalRequests = externalRequests;
    console.error(error, errors);
    if (win && !win.isDestroyed()) {
      try { await screenshot('failure'); } catch (failure) { console.warn('Failure screenshot unavailable:', failure.message); }
      try { fs.writeFileSync(path.join(out, 'failure.txt'), await js('document.body.innerText')); } catch {}
    }
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    if (win && !win.isDestroyed()) win.destroy();
    clean(); app.exit(exitCode);
  }
}).catch(error => { console.error(error); clean(); app.exit(1); });
