const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");
const assert = require("assert/strict");

// This isolated browser fixture mocks all desktop APIs and blocks external HTTP.
const fixtureBase = "scripts/ui-test/.tmp-feature-fixture";
const out = path.resolve(".tmp-content-template-ui");
fs.mkdirSync(out, { recursive: true });
let fixture = fs.readFileSync("scripts/ui-test/fixture.tsx.template", "utf8")
  .split("// Test-only export comparison")[0]
  .replace(
    'if (!url.includes("159.75.139.210")) return realFetch(input, options);',
    `if (!url.includes("159.75.139.210")) {
      const resolved = new URL(url, location.href);
      if (["localhost", "127.0.0.1"].includes(resolved.hostname) || resolved.protocol === "data:") return realFetch(input, options);
      throw new Error("Unexpected external request in mocked UI check: " + resolved.origin);
    }`,
  );
fixture = fixture.replace(/chinese: "[^"\n]*"/, "chinese: " + JSON.stringify(
  "# 测试标题\n\n## 第一节\n\n测试正文。查看[官方参考](https://example.com/reference)。\n\n> 第一行引用\n> 第二行引用",
));
fixture += `\n(window as any).__templatesMeta = (await import("../../src/data/articleTemplates")).ARTICLE_TEMPLATES.map(template => ({ id: template.id, name: template.name, layout: template.layout, typography: template.typography }));\n`;
fs.writeFileSync(fixtureBase + ".tsx", fixture);
fs.writeFileSync(fixtureBase + ".html", fs.readFileSync("scripts/ui-test/fixture.html.template", "utf8")
  .replace(".tmp-fixture.tsx", ".tmp-feature-fixture.tsx"));

const cleanup = () => {
  for (const extension of ["tsx", "html"]) fs.rmSync(fixtureBase + "." + extension, { force: true });
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const report = { checks: [], viewports: [], screenshots: [] };

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440, height: 900, useContentSize: true, show: false,
    webPreferences: { partition: "content-template-ui-" + Date.now(), backgroundThrottling: false },
  });
  const errors = [];
  const blockedRequests = [];
  const attemptedNavigations = [];
  const openedWindows = [];
  win.webContents.on("will-navigate", (event, url) => {
    // The persistence check intentionally reloads this exact fixture URL.
    if (url === "http://127.0.0.1:5173/scripts/ui-test/.tmp-feature-fixture.html") return;
    attemptedNavigations.push(url);
    event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openedWindows.push(url);
    return { action: "deny" };
  });
  win.webContents.session.webRequest.onBeforeRequest((details, callback) => {
    const external = /^https?:/.test(details.url) && !["127.0.0.1", "localhost"].includes(new URL(details.url).hostname);
    if (external) blockedRequests.push(details.url);
    callback({ cancel: external });
  });
  win.webContents.on("console-message", (_event, level, message) => {
    if (level >= 2 && !message.includes("Electron Security Warning")) errors.push(message);
  });
  const js = (source) => win.webContents.executeJavaScript(source);
  const check = (description) => { report.checks.push(description); console.log("PASS:", description); };
  const waitFor = async (expression, description, timeout = 10000) => {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if (await js(expression)) return;
      await pause(100);
    }
    assert.fail(description);
  };
  const clickSelector = async (selector) => {
    const point = await js(`(()=>{const element=document.querySelector(${JSON.stringify(selector)});if(!element || !element.getClientRects().length)return null;element.scrollIntoView({block:'center',inline:'nearest'});const rect=element.getBoundingClientRect();const x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height/2),top=document.elementFromPoint(x,y);return {x,y,clear:!!top&&(top===element||element.contains(top)),top:top?.className,...(!top||!(top===element||element.contains(top))?{diagnostics:[element,...[element.closest('.template-preview-shell'),element.closest('.template-library-card'),element.closest('.template-library-list')].filter(Boolean)].map(el=>({name:el.getAttribute('aria-label')||el.className,rect:el.getBoundingClientRect().toJSON(),clientHeight:el.clientHeight,scrollHeight:el.scrollHeight,scrollTop:el.scrollTop,overflow:getComputedStyle(el).overflow,gridRows:getComputedStyle(el).gridTemplateRows}))}:{})};})()`);
    assert(point, "Missing clickable selector: " + selector);
    assert(point.clear, "Control is outside the visible scroll viewport or blocked: " + selector + " " + JSON.stringify(point));
    win.webContents.sendInputEvent({ type: "mouseMove", x: point.x, y: point.y });
    for (const type of ["mouseDown", "mouseUp"]) win.webContents.sendInputEvent({ type, button: "left", clickCount: 1, ...point });
    await pause(160);
  };
  const click = async (name) => {
    const selector = await js(`(()=>{const element=[...document.querySelectorAll('button')].find(el=>!el.closest('[inert]')&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden'&&(el.textContent.trim()===${JSON.stringify(name)}||el.getAttribute('aria-label')===${JSON.stringify(name)}));if(!element)return null;element.dataset.featureClick='target';return '[data-feature-click="target"]';})()`);
    assert(selector, "Missing button: " + name);
    await clickSelector(selector);
    await js(`document.querySelector('[data-feature-click="target"]')?.removeAttribute('data-feature-click')`);
  };
  const input = async (selector, value) => {
    await js(`(()=>{const element=document.querySelector(${JSON.stringify(selector)});if(!element)throw Error('Missing input '+${JSON.stringify(selector)});const prototype=element.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,${JSON.stringify(value)});element.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await pause(70);
  };
  const choose = async (fieldName, optionName) => {
    await js(`(()=>{const field=[...document.querySelectorAll('.creation-field')].find(el=>el.querySelector('label')?.textContent.trim()===${JSON.stringify(fieldName)});const trigger=field?.querySelector('[role="combobox"]');if(!trigger)throw Error('Missing choice field');trigger.dataset.featureChoice='target';})()`);
    await clickSelector('[data-feature-choice="target"]');
    await js(`document.querySelector('[data-feature-choice="target"]')?.removeAttribute('data-feature-choice')`);
    const option = await js(`(()=>{const el=[...document.querySelectorAll('[role="option"]')].find(el=>el.textContent.trim()===${JSON.stringify(optionName)});if(!el)return false;el.dataset.featureOption='target';return true;})()`);
    assert(option, "Missing option: " + optionName);
    await clickSelector('[data-feature-option="target"]');
  };
  const nativeLayout = async (value) => {
    await js(`(()=>{const select=document.querySelector('[aria-label="筛选模板版式骨架"]');select.value=${JSON.stringify(value)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await pause(100);
  };
  const closeDialog = async () => {
    win.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
    await pause(180);
  };
  const screenshot = async (name) => {
    await js(`(()=>{const style=document.createElement('style');style.id='test-screenshot-toast';style.textContent='[data-sonner-toaster]{visibility:hidden!important}';document.head.appendChild(style);})()`);
    // Force a compositor frame for hidden Windows BrowserWindows before capture.
    const [width, height] = win.getContentSize();
    win.setContentSize(width + 1, height);
    await pause(80);
    win.setContentSize(width, height);
    await pause(220);
    fs.writeFileSync(path.join(out, name + ".png"), (await win.capturePage()).toPNG());
    await js(`document.getElementById('test-screenshot-toast')?.remove()`);
    report.screenshots.push(name + ".png");
  };
  const bodyText = () => js(`document.querySelector('.creation-editor-stage .article-paper').innerText`);
  const cards = () => js(`document.querySelectorAll('.template-library-card').length`);
  const fixtureUrl = "http://127.0.0.1:5173/scripts/ui-test/.tmp-feature-fixture.html";

  try {
    await win.loadURL(fixtureUrl);
    await waitFor(`!!document.querySelector('.app-content') && !!window.__templatesMeta`, "Fixture loaded");
    await click("创作工坊");
    await waitFor(`!!document.querySelector('#creation-writing-domain')`, "Writing profile visible");
    await choose("写作场景", "资讯解读");
    const fields = {
      domain: "科技与企业服务", audience: "中小企业运营负责人", tone: "专业克制、解释必要术语",
      purpose: "帮助读者比较工具并制定试用计划", requirements: "保留产品名称，不编造价格和测试数据。",
    };
    for (const [field, value] of Object.entries(fields)) await input("#creation-writing-" + field, value);
    await choose("内容长度", "自定义");
    await input('[aria-label="自定义字数"]', "1800");
    await waitFor(`JSON.parse(localStorage.getItem('wangaohui:writingPreferences')||'{}').words===1800`, "Writing profile saved");
    await screenshot("1440-writing-profile");
    await win.loadURL(fixtureUrl);
    await waitFor(`!!document.querySelector('.app-content')`, "Reload completed");
    await click("创作工坊");
    for (const [field, value] of Object.entries(fields)) assert.equal(await js(`document.querySelector('#creation-writing-${field}').value`), value);
    assert.equal(await js(`document.querySelector('[aria-label="自定义字数"]').value`), "1800");
    check("Writing fields and custom word count survive reload");
    await input("#creation-topic", "企业团队如何评估内容创作工具：先验证需求，再比较成本与发布流程。");
    await click("上传图片");
    await click("生成内容");
    await waitFor(`document.querySelector('.creation-step-stage')?.dataset.step==='1'`, "Generated article enters style page");
    const calls = await js(`window.__calls.filter(call=>call.name==='generateArticle')`);
    assert.equal(calls.length, 1, "One generation request");
    assert.deepEqual(calls[0].args[0].writingBrief, { presetId: "news", ...fields });
    assert.equal(calls[0].args[0].words, 1800);
    assert.equal(calls[0].args[0].audience, fields.audience);
    assert.equal(calls[0].args[0].category, fields.tone);
    assert((await bodyText()).includes("测试正文"));
    check("Writing profile reaches the generation payload without a fixed content niche");
    await click("浏览排版模板");
    const templateCount = await js(`window.__templatesMeta.length`);
    assert(templateCount >= 36, "At least 36 built-in templates are present in the catalog");
    await waitFor(`document.querySelectorAll('.template-library-card').length===${templateCount}`, `All ${templateCount} template cards visible`);
    assert.equal(await cards(), templateCount);
    assert.equal(await js(`document.querySelector('.template-library-summary').innerText.includes('${templateCount}')`), true);
    const originalBody = await bodyText();
    check(`Auto layout opens the ${templateCount}-template library with an accurate count`);
    assert.equal(await js(`document.querySelectorAll('.creation-editor-stage .ae-quote').length`), 1);
    assert.equal(await js(`document.querySelectorAll('.creation-editor-stage .ae-quote br').length`), 1);
    assert((await js(`document.querySelector('.creation-editor-stage .ae-quote').innerText`)).includes("第一行引用\n第二行引用"));
    const beforeLinkUrl = win.webContents.getURL();
    await clickSelector('.creation-editor-stage .ae-p a[href="https://example.com/reference"]');
    assert.equal(win.webContents.getURL(), beforeLinkUrl);
    assert.equal(await js(`!!document.querySelector('.creation-editor-stage [contenteditable="true"]')`), true);
    assert.deepEqual(attemptedNavigations, []);
    assert.deepEqual(openedWindows, []);
    await js(`document.querySelector('.creation-editor-stage [contenteditable="true"]').focus()`);
    win.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
    await waitFor(`!document.querySelector('.creation-editor-stage [contenteditable="true"]')`, "Cancel link editing");
    assert.equal(await bodyText(), originalBody);
    check("Consecutive quote lines render a break and an editor link starts editing without navigating");
    await input('[aria-label="搜索排版模板"]', "科技");
    assert((await cards()) >= 2 && (await cards()) < templateCount);
    await nativeLayout("cards");
    assert.equal(await cards(), 2);
    assert((await js(`document.querySelector('.template-library-list').innerText`)).includes("科技快报"));
    assert.equal(await js(`[...document.querySelectorAll('.template-card-details')].every(el=>el.textContent.includes('分组卡片'))`), true);
    await input('[aria-label="搜索排版模板"]', "完全不存在的模板关键词");
    assert.equal(await cards(), 0);
    assert((await js(`document.querySelector('.template-library-empty').innerText`)).includes("没有匹配的模板"));
    await click("清除筛选");
    assert.equal(await cards(), templateCount);
    await click("科技");
    assert.equal(await cards(), 2);
    await click("清除筛选");
    check("Search, category, skeleton, empty-state and clearing work together");
    await click("收藏 科技快报");
    assert.equal(await js(`JSON.parse(localStorage.getItem('wangaohui:tplFav')||'[]').includes('t13')`), true, "Favorite click updates local state");
    await click("收藏");
    assert.equal(await cards(), 1);
    assert((await js(`document.querySelector('.template-library-card').innerText`)).includes("科技快报"));
    await click("清除筛选");
    await click("选择模板 课堂实操");
    assert.equal(await js(`document.querySelector('[aria-label="选择模板 课堂实操"]').getAttribute('aria-pressed')`), "true");
    assert.equal(await bodyText(), originalBody);
    assert.equal(await js(`getComputedStyle(document.querySelector('.creation-editor-stage .article-paper .ae-p')).fontSize`), "16px");
    assert.equal(await js(`document.querySelector('button button,[role="button"] button')!==null`), false);
    check("Favorites, accessible selection and new-template typography preserve article text");
    await click("手机预览");
    assert((await js(`document.querySelector('[role="dialog"]').innerText`)).includes("测试正文"));
    assert.equal(await js(`getComputedStyle([...document.querySelectorAll('[role="dialog"] p')].find(el=>el.textContent.includes('测试正文'))).fontSize`), "16px");
    await screenshot("1440-phone-preview");
    await closeDialog();
    await click("预览模板 课堂实操");
    assert((await js(`document.querySelector('[data-template-preview]').innerText`)).includes("测试正文"));
    assert.equal(await js(`document.querySelector('[data-template-preview]').dataset.templatePreview`), "t17");
    await screenshot("1440-template-current-article");
    await click("使用此模板");
    assert.equal(await bodyText(), originalBody);
    check("Phone and template previews render the current article with the selected typography");
    await click("主题生成器");
    await input('[placeholder="另存为名称"]', "验收自定义课堂模板");
    await click("另存为我的模板");
    await click("我的模板");
    assert.equal(await cards(), 1);
    assert((await js(`document.querySelector('.template-library-card').innerText`)).includes("验收自定义课堂模板"));
    assert.equal(await bodyText(), originalBody);
    assert.equal(await js(`getComputedStyle(document.querySelector('.creation-editor-stage .article-paper .ae-p')).fontSize`), "16px");
    await screenshot("1440-my-template");
    await click("清除筛选");
    check("A custom template keeps its inherited typography and appears under My Templates");
    for (const [width, height] of [[1440, 900], [1024, 768]]) {
      win.setContentSize(width, height);
      await pause(250);
      const sizes = await js(`(()=>{const main=document.querySelector('.app-content');const list=document.querySelector('.template-library-list');const panel=document.querySelector('.creation-template-panel');return {width:innerWidth,height:innerHeight,mainOverflow:main.scrollWidth-main.clientWidth,listOverflow:list.scrollWidth-list.clientWidth,listHeight:list.clientHeight,listScrollHeight:list.scrollHeight,panelWidth:panel.clientWidth};})()`);
      assert(sizes.mainOverflow <= 2, "Page horizontal overflow: " + JSON.stringify(sizes));
      assert(sizes.listOverflow <= 2, "Template list horizontal overflow: " + JSON.stringify(sizes));
      assert(sizes.listHeight > 80, "Template list must remain usable: " + JSON.stringify(sizes));
      assert(sizes.listScrollHeight > sizes.listHeight, `${templateCount} cards remain vertically scrollable`);
      report.viewports.push(sizes);
      await js(`document.querySelector('.template-library-list').scrollTop=0`);
      await screenshot(width + "-template-library");
      await js(`document.querySelector('.template-library-list').scrollTop=100000`);
      await screenshot(width + "-template-library-bottom");
    }
    check("1440×900 and 1024×768 keep the template list scrollable without horizontal overflow");
    assert.deepEqual(blockedRequests, [], "No real platform or external requests");
    assert.deepEqual(attemptedNavigations, [], "No fixture navigation");
    assert.deepEqual(openedWindows, [], "Editor links do not open external windows");
    assert.deepEqual(errors, [], "No browser console errors");
    fs.rmSync(path.join(out, "failure.png"), { force: true });
    fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
    console.log("PASS: content-template UI acceptance; " + report.checks.length + " groups; screenshots: " + out);
    cleanup();
    app.exit(0);
  } catch (error) {
    console.error(error);
    console.log('Template overflow diagnostics:', await js(`(()=>{const list=document.querySelector('.template-library-list');if(!list)return null;const right=list.getBoundingClientRect().right;return {list:{clientWidth:list.clientWidth,scrollWidth:list.scrollWidth,right},overflowing:[...list.querySelectorAll('.template-library-card,.tpl-meta,.template-card-heading,.template-card-details,.tpl-preview-frame,.ui-button')].filter(el=>el.getBoundingClientRect().right>right+1).slice(0,12).map(el=>({className:el.className,text:el.textContent.slice(0,60),clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,right:el.getBoundingClientRect().right}))};})()`).catch(()=>null));
    console.error("Browser errors:", errors, "Blocked external requests:", blockedRequests);
    console.log((await js("document.body.innerText").catch(() => "Page unavailable")).slice(0, 6500));
    await screenshot("failure").catch(() => {});
    fs.writeFileSync(path.join(out, "report.json"), JSON.stringify({ ...report, failure: String(error), errors, blockedRequests }, null, 2));
    cleanup();
    app.exit(1);
  }
}).catch((error) => { console.error(error); cleanup(); app.exit(1); });
