const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const fixtureBase = 'scripts/ui-test/.tmp-studio-workflow';
const out = path.resolve('.tmp-studio-workflow-ui');
fs.mkdirSync(out, { recursive: true });
const bundled = JSON.parse(fs.readFileSync('skills/manifest.json', 'utf8')).map((item) => ({
  ...item, key: 'official:' + item.id, scope: 'official', bundled: true,
}));
const skillContents = Object.fromEntries(bundled.map((item) => [item.key,
  fs.readFileSync(path.join('skills', item.id, 'SKILL.md'), 'utf8')]));
assert.equal(bundled.length, 8, 'The bundled catalog exposes eight actual local Skills');
let fixture = fs.readFileSync('scripts/ui-test/fixture.tsx.template', 'utf8')
  .replace(/\r\n/g, '\n').split('// Test-only export comparison')[0];
fixture = fixture.replace('(window as any).__calls = [];', `
const mockCanvas = document.createElement('canvas'); mockCanvas.width = 720; mockCanvas.height = 480;
const mockContext = mockCanvas.getContext('2d')!;
const mockGradient = mockContext.createLinearGradient(0,0,720,480); mockGradient.addColorStop(0,'#e8f0e9'); mockGradient.addColorStop(1,'#b8d0c4');
mockContext.fillStyle=mockGradient; mockContext.fillRect(0,0,720,480);
mockContext.fillStyle='#416557'; mockContext.fillRect(100,110,160,260); mockContext.fillStyle='#e5eee8'; mockContext.fillRect(130,140,100,200);
mockContext.fillStyle='#6b8d7d'; mockContext.beginPath(); mockContext.arc(490,240,110,0,Math.PI*2); mockContext.fill();
const mockImage = mockCanvas.toDataURL('image/png');
const mockSkills: any[] = ${JSON.stringify(bundled)};
const mockSkillContents: Record<string,string> = ${JSON.stringify(skillContents)};
const mockMedia: any = Object.fromEntries(['generate','edit','analyze'].map(operation=>[operation,{provider:'openai',baseUrl:'https://example.invalid/v1',model:'mock-'+operation,timeout:180,auth:'none',hasApiKey:false,configured:true}]));
(window as any).__calls = []; (window as any).__mockImage = mockImage;
`);
fixture = fixture.replace('if (name.startsWith("on"))', `if (name === 'platform') return 'win32';
    if (name.startsWith("on"))`);
fixture = fixture.replace('if (name === "appVersion")', `
      if (name === 'skillsList' || name === 'skillsCheck') return {ok:true,skills:mockSkills,lastCheckedAt:Date.now(),results:[]};
      if (name === 'skillsRead') return {ok:true,skill:mockSkills.find(skill=>skill.key===args[0].key),content:mockSkillContents[args[0].key]||'# Local mock Skill',references:[]};
      if (name === 'skillsSaveCopy') { const source=mockSkills.find(skill=>skill.key===args[0].key);const skill={...source,id:'studio-custom-skill',key:'custom:studio-custom-skill',scope:'custom',bundled:false,name:args[0].name,themeId:args[0].themeId};mockSkills.push(skill);mockSkillContents[skill.key]=args[0].content;return {ok:true,skill}; }
      if (name === 'skillsRestore') return {ok:true};
      if (name === 'mediaConfigRead') return {ok:true,operations:structuredClone(mockMedia)};
      if (name === 'mediaConfigSave') { const {operation,apiKey,clearApiKey,...settings}=args[0];mockMedia[operation]={...settings,hasApiKey:!!apiKey&&!clearApiKey,configured:!!settings.baseUrl&&!!settings.model};return {ok:true,operations:structuredClone(mockMedia)}; }
      if (name === 'mediaRun') { const payload=args[0];if(!payload.confirmed||!payload.requestId)throw Error('Missing explicit media confirmation');return payload.operation==='analyze'?{ok:true,text:'Mock analysis: verify before use.'}:{ok:true,images:[{url:mockImage,caption:payload.prompt}]}; }
      if (name === 'mediaCancel') return {ok:true};
      if (name === 'selectImages') return {ok:true,images:[{name:'local-original.png',dataUrl:mockImage}]};
      if (name === 'saveImage') return {ok:true,url:args[0].dataUrl};
      if (name === 'downloadImage' || name === 'readImage') return {ok:true,dataUrl:mockImage};
      if (name === 'platformPublish') throw Error('Real publishing is outside the studio UI check');
      if (name === "appVersion")`);
fixture = fixture.replace('if (!url.includes("159.75.139.210")) return realFetch(input, options);', `if (!url.includes('159.75.139.210')) {
    const parsed = new URL(url, location.href);
    if (['127.0.0.1','localhost'].includes(parsed.hostname) || parsed.protocol==='data:') return realFetch(input, options);
    throw Error('External HTTP blocked in studio UI fixture: '+parsed.origin);
  }`);
// A DOM node can exist before the initial StrictMode effects have committed.
// Keep this readiness probe in the generated fixture, not in application code.
fixture = fixture.replace('const which =', `function StudioFixtureReady({children}: {children: React.ReactNode}) {
  React.useEffect(() => {
    (window as any).__studioMounted = true;
    return () => { (window as any).__studioMounted = false; };
  }, []);
  return <>{children}</>;
}
const which =`).replace('<App />', '<StudioFixtureReady><App /></StudioFixtureReady>');
fixture += `\n(window as any).__studioCatalog = (await import('../../src/data/articleTemplates')).ARTICLE_TEMPLATES.map(template=>({id:template.id,name:template.name,platforms:template.platforms,layout:template.layout}));\n`;
fs.writeFileSync(fixtureBase + '.tsx', fixture);
fs.writeFileSync(fixtureBase + '.html', fs.readFileSync('scripts/ui-test/fixture.html.template', 'utf8').replace('.tmp-fixture.tsx', '.tmp-studio-workflow.tsx'));
const cleanup = () => { for (const ext of ['tsx', 'html']) fs.rmSync(fixtureBase + '.' + ext, { force: true }); };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const report = { checks: [], viewports: [], screenshots: [] };

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, useContentSize: true, show: false,
    webPreferences: { partition: 'studio-workflow-ui-' + Date.now(), backgroundThrottling: false } });
  const errors = []; const externalRequests = []; const navigations = [];
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 2 && !message.includes('Electron Security Warning')) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest((details, callback) => {
    const external = /^https?:/.test(details.url) && !['127.0.0.1', 'localhost'].includes(new URL(details.url).hostname);
    if (external) externalRequests.push(details.url); callback({ cancel: external });
  });
  win.webContents.on('will-navigate', (event, url) => { navigations.push(url); event.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { navigations.push(url); return { action: 'deny' }; });
  const js = (source) => win.webContents.executeJavaScript(source);
  const check = (description) => { report.checks.push(description); console.log('PASS:', description); };
  const waitFor = async (expression, description, timeout = 15000) => {
    const until = Date.now() + timeout;
    while (Date.now() < until) { if (await js(expression)) return; await pause(100); }
    assert.fail(description);
  };
  const clickSelector = async (selector) => {
    let point;
    for (let attempt = 0; attempt < 15; attempt++) {
      point = await js(`(()=>{const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(el=>el.getClientRects().length&&!el.closest('[inert]'));if(!el)return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();const x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2),top=document.elementFromPoint(x,y);return {x,y,clear:!!top&&(top===el||el.contains(top))};})()`);
      if (point?.clear) break; await pause(80);
    }
    assert(point?.clear, 'Missing or blocked control: ' + selector);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
    for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: point.x, y: point.y });
    await pause(180);
  };
  const click = async (name) => {
    const found = await js(`(()=>{const el=[...document.querySelectorAll('button')].find(el=>el.getClientRects().length&&!el.closest('[inert]')&&(el.textContent.trim()===${JSON.stringify(name)}||el.getAttribute('aria-label')===${JSON.stringify(name)}));if(!el)return false;el.dataset.studioTestClick='target';return true;})()`);
    assert(found, 'Missing button: ' + name);
    await clickSelector('[data-studio-test-click="target"]');
    await js(`document.querySelector('[data-studio-test-click="target"]')?.removeAttribute('data-studio-test-click')`);
  };
  const input = async (selector, value) => {
    await js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing input');const prototype=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await pause(100);
  };
  const selectNative = async (selector, value) => {
    await js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await pause(150);
  };
  const selectOption = async (selector, label) => {
    await clickSelector(selector);
    const found = await js(`(()=>{const el=[...document.querySelectorAll('[role="option"]')].find(el=>el.textContent.trim()===${JSON.stringify(label)});if(!el)return false;el.dataset.studioTestOption='target';return true;})()`);
    assert(found, 'Missing option: ' + label);
    await clickSelector('[data-studio-test-option="target"]');
  };
  const screenshot = async (name) => {
    await js(`(()=>{const style=document.createElement('style');style.id='test-screenshot-toast';style.textContent='[data-sonner-toaster]{visibility:hidden!important}';document.head.appendChild(style);})()`);
    const [width, height] = win.getContentSize(); win.setContentSize(width + 1, height); await pause(60); win.setContentSize(width, height); await pause(200);
    fs.writeFileSync(path.join(out, name + '.png'), (await win.capturePage()).toPNG()); report.screenshots.push(name + '.png');
    await js(`document.getElementById('test-screenshot-toast')?.remove()`);
  };
  const pageIs = (name) => `document.querySelector('[data-slot="page-title"]')?.textContent===${JSON.stringify(name)}`;
  const navigate = async (name) => { await clickSelector(`nav[aria-label="主导航"] [aria-label="${name}"]`); await waitFor(pageIs(name), name + ' visible'); };
  const body = () => js(`document.querySelector('.creation-editor-stage .article-paper')?.innerText||''`);
  const loadFixture = async (description) => {
    await win.loadURL('http://127.0.0.1:5173/scripts/ui-test/.tmp-studio-workflow.html');
    await waitFor(`window.__studioMounted===true&&!!window.__studioCatalog&&${pageIs('工作台')}&&document.querySelector('nav[aria-label="主导航"] [aria-current="page"]')?.getAttribute('aria-label')==='工作台'&&document.querySelector('.workbench-system-status')?.textContent.includes('8 个本地 Skill')`, description);
    await js('document.fonts.ready.then(() => true)');
    // Hidden CI windows can finish loading before their input surface is ready.
    // Restore renderer focus and wait for actual frames/readback before clicking.
    win.webContents.focus();
    await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    await win.capturePage();
  };

  try {
    await loadFixture('Studio initialized');
    assert.equal(await js(`document.querySelector('[data-slot="page-title"]').textContent`), '工作台');
    await waitFor(`document.querySelector('.workbench-system-status')?.textContent.includes('8 个本地 Skill')`, 'Bundled Skills on dashboard');
    assert.equal(await js(`document.querySelectorAll('.workbench-workflow-card button').length`), 6);
    assert((await js(`document.querySelector('.workbench-metrics').textContent`)).includes('待完成作品'));
    assert.equal(await js(`window.__calls.filter(call=>['llmChat','generateArticle','mediaRun','platformPublish'].includes(call.name)).length`), 0);
    await screenshot('1440-workbench');
    check('Dashboard reads local work, six workflow stages and eight bundled Skills without model calls');

    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'K', modifiers: ['control'] });
    await waitFor(`!!document.querySelector('[aria-label="搜索功能或作品标题"]')`, 'Ctrl+K command search');
    await input('[aria-label="搜索功能或作品标题"]', '模板中心');
    await js(`(()=>{const el=[...document.querySelectorAll('[role="dialog"] .studio-command-results button')].find(el=>el.textContent.includes('模板中心'));if(!el)throw Error('Missing command result');el.dataset.studioTestCommand='target';})()`);
    await clickSelector('[data-studio-test-command="target"]');
    await waitFor(pageIs('模板中心'), 'Template center opened from command search');
    check('Ctrl+K searches functionality and navigates to the template center');

    assert.equal(await js(`Number(document.querySelector('.template-center-total b').textContent)`), 36);
    const catalog = await js(`window.__studioCatalog`);
    const expectedToutiao = catalog.filter((item) => !item.platforms?.length || item.platforms.includes('toutiao')).length;
    await selectNative('[aria-label="模板目标平台"]', 'toutiao');
    assert.equal(await js(`Number(document.querySelector('.template-center-count').textContent)`), expectedToutiao);
    await input('[aria-label="搜索模板中心"]', '头条净读');
    assert.equal(await js(`document.querySelectorAll('.template-center-card').length`), 1);
    assert.equal(await js(`document.querySelector('.template-center-card').dataset.templateId`), 't35');
    await selectNative('[aria-label="模板目标平台"]', 'wechat');
    assert.equal(await js(`document.querySelectorAll('.template-center-card').length`), 0);
    assert((await js(`document.querySelector('.template-center-empty').textContent`)).includes('没有匹配'));
    await click('重置筛选');
    assert.equal(await js(`Number(document.querySelector('.template-center-count').textContent)`), 36);
    await input('[aria-label="搜索模板中心"]', '公文公告');
    await click('查看模板 公文公告');
    assert((await js(`document.querySelector('.template-source-note').textContent`)).includes('doocs/md'));
    await screenshot('1440-template-provenance');
    await click('使用此模板');
    await waitFor(pageIs('创作工坊'), 'Applying a template opens article studio');
    check('36-template catalog supports platform filtering, empty-state reset, provenance and apply-to-article');

    await navigate('工作台');
    await js(`(()=>{const el=[...document.querySelectorAll('.workbench-document')].find(el=>el.textContent.includes('验收文章'));if(!el)throw Error('Seeded local work missing');el.dataset.studioTestDocument='target';})()`);
    await clickSelector('[data-studio-test-document="target"]');
    await waitFor(`document.querySelector('.creation-editor-stage .article-paper')?.innerText.includes('验收正文')`, 'Recent article loaded');
    const beforeMedia = await body();
    assert(beforeMedia.includes('验收文章'), 'Loading history must retain its explicit title');
    assert.equal(await js(`document.querySelector('.creation-editor-stage .ae-p')?.textContent`), '验收正文', 'A short first paragraph remains a paragraph');
    await navigate('AI 配置');
    await waitFor(`!!document.querySelector('[aria-label="图片模型名称"]')`, 'Media configuration loaded');
    await input('[aria-label="图片模型名称"]', 'mock-generated-layout');
    await click('保存图片接口');
    await waitFor(`document.body.innerText.includes('图片配置已保存，未发起图片调用')`, 'Media configuration saved locally');
    assert.equal(await js(`window.__calls.filter(call=>call.name==='mediaRun').length`), 0);
    check('Saving an independent image provider does not submit a model request');

    await navigate('图文工作台');
    await waitFor(`document.querySelector('[data-media-provider]')?.textContent.includes('mock-generated-layout')`, 'Saved provider visible');
    await click('上传原图');
    await click('应用本地处理');
    await waitFor(`!!document.querySelector('.media-result-preview img')`, 'Local image transform creates result');
    assert.equal(await js(`window.__calls.filter(call=>call.name==='mediaRun').length`), 0);
    await screenshot('1440-local-media');
    await click('用于文章');
    await waitFor(pageIs('创作工坊'), 'Local image handed to article');
    await waitFor(`document.querySelectorAll('.creation-editor-stage .article-paper img').length>0`, 'Image appears in article');
    assert((await body()).includes('验收正文'));
    assert((await body()).includes('验收文章'));
    check('Local crop uses zero AI calls and returns an image to the current article without losing text');

    await navigate('图文工作台');
    await input('[aria-label="图片提示词"]', '用于本地验收的清晰产品示意，保留大面积留白');
    assert.equal(await js(`window.__calls.filter(call=>call.name==='mediaRun').length`), 0);
    assert.equal(await js(`[...document.querySelectorAll('[data-media-workbench] button')].find(el=>el.textContent.trim()==='确认并图片生成').disabled`), true);
    await clickSelector('.media-confirm [role="checkbox"]');
    await click('确认并图片生成');
    await waitFor(`window.__calls.filter(call=>call.name==='mediaRun').length===1`, 'One explicitly confirmed mocked generation');
    const run = await js(`window.__calls.find(call=>call.name==='mediaRun').args[0]`);
    assert.equal(run.confirmed, true); assert.equal(run.operation, 'generate');
    assert.match(run.requestId, /^[0-9a-f-]{36}$/i);
    await click('保存到我的图库');
    await waitFor(`document.body.innerText.includes('已保存到图库')`, 'Generated image saved to library');
    assert.equal(await js(`window.__calls.filter(call=>call.name==='mediaRun').length`), 1);
    await screenshot('1440-confirmed-mock-media');
    await click('用于文章');
    await waitFor(pageIs('创作工坊'), 'Mock generated image used in current article');
    assert((await body()).includes('验收正文'));
    assert((await body()).includes('验收文章'));
    check('Image generation requires explicit confirmation and submits one mocked request; save/reuse never resubmits');

    await click('发布前审稿');
    await waitFor(`!!document.querySelector('[data-editorial-review]')`, 'Local editorial review visible');
    assert((await js(`document.querySelector('[data-editorial-review]').textContent`)).includes('不验证事实'));
    assert((await js(`document.querySelector('[data-editorial-review]').textContent`)).includes('不产生接口费用'));
    assert.equal(await js(`window.__calls.filter(call=>call.name==='generateArticle'||call.name==='llmChat').length`), 0);
    await screenshot('1440-local-review');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await waitFor(`!document.querySelector('[role="dialog"]')`, 'Review drawer closed before navigation');
    await navigate('模板中心');
    await input('[aria-label="搜索模板中心"]', '头条净读');
    await clickSelector('.template-center-card-meta button');
    await waitFor(pageIs('创作工坊'), 'Template changes return to article');
    assert((await body()).includes('验收正文'));
    assert((await body()).includes('验收文章'));
    check('Local editorial checks and template changes retain the article and do not call text models');

    await navigate('Skill 管理');
    await waitFor(`[...document.querySelectorAll('.app-content article')].filter(el=>el.getClientRects().length).length===8`, 'Eight bundled Skills listed');
    await js(`(()=>{const row=[...document.querySelectorAll('.app-content article')].find(el=>el.getClientRects().length&&el.textContent.includes('头条清晰阅读排版'));const button=[...row.querySelectorAll('button')].find(el=>el.textContent==='查看 / 定制');button.dataset.studioTestSkill='target';})()`);
    await clickSelector('[data-studio-test-skill="target"]');
    assert((await js(`document.querySelector('[aria-label="SKILL.md 内容"]').value`)).length > 50);
    await input('[aria-label="定制 Skill 名称"]', '验收定制主题规则');
    await selectOption('[aria-label="Skill 排版主题"]', '编辑红白');
    await click('保存为定制副本');
    await waitFor(`window.__calls.some(call=>call.name==='skillsSaveCopy')`, 'Skill copy saved through mocked API');
    assert.equal(await js(`window.__calls.find(call=>call.name==='skillsSaveCopy').args[0].themeId`), 'red-white');
    check('Local Skill source can be inspected and a copy records the actual selected layout theme');

    // A separate fresh draft validates image-first creation without disturbing
    // the earlier article's checks. Reloads retain the actual local draft state.
    let recordedCalls = await js('window.__calls');
    await js(`localStorage.removeItem('wangaohui:working-draft-v1')`);
    await loadFixture('Fresh draft fixture initialized');
    await js(`window.__calls.unshift(...${JSON.stringify(recordedCalls)})`);
    await navigate('图文工作台');
    await click('上传原图');
    await click('应用本地处理');
    await waitFor(`!!document.querySelector('.media-result-preview img')`, 'Image-first local crop ready');
    await click('用于文章');
    await waitFor(`!!document.querySelector('#creation-topic')`, 'Image-first creation returns to an empty source page');
    await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'{}').pendingImages?.length>0`, 'Pending image saved in the local working draft');
    recordedCalls = await js('window.__calls');
    await loadFixture('Image-first reload completed');
    await js(`window.__calls.unshift(...${JSON.stringify(recordedCalls)})`);
    await navigate('创作工坊');
    assert.equal(await js(`document.querySelectorAll('.creation-upload-image').length`), 1, 'Pending image survives reload');
    await input('#creation-topic', '整理一份有依据的工具使用说明，说明准备条件、操作步骤和结果检查。');
    await click('自动排版');
    await click('生成内容');
    await waitFor(`document.querySelector('.creation-step-stage')?.dataset.step==='1'`, 'Image-first generation enters the editor');
    assert((await body()).includes('测试正文'));
    assert.equal(await js(`document.querySelectorAll('.creation-editor-stage .article-paper img').length`), 1, 'Explicit image is attached even with auto layout');
    assert.equal(await js(`window.__calls.filter(call=>call.name==='generateArticle').length`), 1);
    assert.equal(await js(`window.__calls.filter(call=>call.name==='llmChat').length`), 0, 'An explicit image never starts an automatic image-matching model call');
    await screenshot('1440-image-first-auto-layout');
    check('An image prepared before writing survives reload and auto-layout generation without an extra model stage');

    for (const [width, height] of [[1440, 900], [1024, 768]]) {
      win.setContentSize(width, height); await pause(150);
      for (const page of ['工作台', '模板中心', '图文工作台', '创作工坊', 'Skill 管理']) {
        await navigate(page);
        const metrics = await js(`(()=>{const main=document.querySelector('.app-content');return {page:document.querySelector('[data-slot="page-title"]').textContent,width:innerWidth,height:innerHeight,contentOverflow:main.scrollWidth-main.clientWidth,bodyOverflow:document.documentElement.scrollWidth-innerWidth};})()`);
        assert(metrics.contentOverflow <= 2 && metrics.bodyOverflow <= 2, JSON.stringify(metrics));
        report.viewports.push(metrics);
        await screenshot(width + '-' + ({ 工作台: 'dashboard', 模板中心: 'templates', 图文工作台: 'media', 创作工坊: 'article', 'Skill 管理': 'skills' })[page]);
      }
    }
    check('Dashboard, template center, media, article and Skills fit both desktop viewport sizes');
    const allCalls = await js('window.__calls');
    assert.equal(allCalls.filter((call) => call.name === 'platformPublish').length, 0);
    assert.equal(allCalls.filter((call) => call.name === 'mediaRun').length, 1);
    assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); assert.deepEqual(navigations, []);
    fs.rmSync(path.join(out, 'failure.png'), { force: true });
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ ...report, externalRequests: 0, realPublishing: 0, mockedMediaRequests: 1 }, null, 2));
    console.log('PASS: studio workflow UI; ' + report.checks.length + ' groups; all services mocked');
    cleanup(); app.exit(0);
  } catch (error) {
    console.error(error, errors);
    console.log((await js('document.body.innerText').catch(() => 'Page unavailable')).slice(0, 9000));
    await screenshot('failure').catch(() => {});
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ ...report, failure: String(error), errors, externalRequests, navigations }, null, 2));
    cleanup(); app.exit(1);
  }
}).catch((error) => { console.error(error); cleanup(); app.exit(1); });
