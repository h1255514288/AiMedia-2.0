"use strict";

const assert = require("node:assert/strict");

// Real production frontend + real preload/IPC. Model responses come only from
// the coordinator's loopback HTTP fixture; no bridge is replaced or publishing done.
module.exports = async function creation(ctx) {
  const { js, waitFor, click, button, input, navigate, screenshot, check, fixture } = ctx;
  const pause = ctx.pause || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const escape = ctx.escape || (async () => {
    await ctx.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await ctx.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await pause(150);
  });
  const markByText = async (selector, text, marker) => {
    await js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&!e.closest('[inert]')&&e.textContent.includes(${JSON.stringify(text)}));if(!e)throw Error('Missing target '+${JSON.stringify(text)});e.dataset.creationTarget=${JSON.stringify(marker)}})()`);
  };
  const ownMaterial = "本机验收记录：软件版本2.0.8，内置模板36套。记录日期2026-12-09。已完成真实软件启动和本地图库检查；尚未进行平台发布。";
  const referenceText = "# 参考标题\n\n这篇参考的独特原话标识ZXQ891不能进入新稿事实。文章开头先交代读者目标与使用条件，然后解释资料收集、检查记录和任务推进的关系，提醒读者先确认哪些条件已经满足。\n\n## 检查材料\n\n中间章节分别展示资料如何分类、如何找到自己的证据、怎样判断某一步已经完成，避免只列口号而没有说明。\n\n## 完成核对\n\n结尾回到最初的任务，给出完成后的检查方法，并保留未能取得资料时需要继续补充的内容。";
  const referenceObservation = "仅作测试的未核实观察标识METRIC771，不能推断真实阅读表现。";
  const title = "全功能验收教程";
  const editedParagraph = "编辑后验收记录：软件版本2.0.8，模板36套；尚未发布文章。修改只发生在本机测试草稿。";
  const historyContext = { id: "full-test-creation-context", title: "上下文切换检查稿", time: new Date().toISOString(), source: "studio", sourceText: "独立上下文记录，仅供本机验收切换使用。", tag: "本机验收", templateId: "t1", kind: "article", status: "待发布", blocks: [{ id: "context-title", type: "title", text: "上下文切换检查稿" }, { id: "context-body", type: "p", text: "独立上下文记录，仅供本机验收切换使用。" }] };

  fixture.kind = "chat"; fixture.mode = "ok";
  const saved = await js(`window.wangaohui.saveAiConfig(${JSON.stringify({ baseUrl: fixture.baseUrl + "/v1", apiPath: "/chat/completions", model: "full-test-local-text", apiKey: fixture.apiKey || "local-full-test-text-only", timeout: 10 })})`);
  assert(saved.ok && saved.hasApiKey && !saved.apiKey, "Text fixture configuration is stored without exposing its key");

  await navigate("选题与对标");
  assert.equal(await js(`document.querySelectorAll('.research-blueprints button').length`), 6);
  await input("研究创作主题", "全功能创作验收：资料怎样整理成可核对的教程");
  await input("研究目标读者", "首次使用软件的本机验收人员");
  await input("研究内容领域", "内容工具验收");
  await input("自己的事实素材", ownMaterial);
  if (!await js(`document.querySelector('.research-checkbox input').checked`)) await click(".research-checkbox input");
  await click(".research-tabs [role=tab]:nth-child(2)");
  const hasReference = await js(`!!document.querySelector('[aria-label="参考文章标题"]')`);
  if (!hasReference) await button("新增第一篇参考");
  await input("参考文章标题", "结构拆解本机测试参考");
  await input("参考原文链接", "https://example.invalid/local-reference-only");
  await input("参考正文", referenceText);
  await input("参考指标记录", referenceObservation);
  await input("可复用结构笔记", "人工结构笔记：先核对条件，再解释检查方法。");
  await ctx.command("Page.reload"); await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent==='工作台'`, "Creation persistence reload");
  await navigate("选题与对标");
  assert.equal(await js(`document.querySelector('[aria-label="自己的事实素材"]').value`), ownMaterial);
  await click(".research-tabs [role=tab]:nth-child(2)");
  assert.equal(await js(`document.querySelector('[aria-label="参考正文"]').value`), referenceText);
  assert.equal(await js(`document.querySelector('[aria-label="参考指标记录"]').value`), referenceObservation);
  check("选题、六类计划、自己的事实素材和参考记录经真实软件刷新完整恢复", { transport: "real packaged frontend/localStorage", seeded: false });

  fixture.kind = "structure"; fixture.mode = "ok";
  const structureStart = fixture.requests.length;
  await button("AI 提炼结构");
  await waitFor(`!!document.querySelector('[aria-label="结构提炼候选"]')`, "Structure candidate through real IPC");
  assert.equal(fixture.requests.length - structureStart, 1, "An explicit analysis uses one loopback model request");
  assert.notEqual(fixture.requests[structureStart].authorized, false, "The real request carries the configured loopback credential");
  assert.equal(await js(`document.querySelector('[aria-label="可复用结构笔记"]').value`), "人工结构笔记：先核对条件，再解释检查方法。");
  await input("参考正文", referenceText + "\n修订后的材料。");
  assert.equal(await js(`[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='采用结构笔记').disabled`), true);
  await input("参考正文", referenceText); await button("采用结构笔记");
  const notes = await js(`document.querySelector('[aria-label="可复用结构笔记"]').value`);
  assert(notes.trim() && notes !== "人工结构笔记：先核对条件，再解释检查方法。");
  check("AI结构经真实HTTP与IPC返回独立候选，保留人工笔记、阻止变更源采用并支持主动采用", { transport: "loopback HTTP fixed response; not a real model", requests: 1 });

  await click(".research-tabs [role=tab]:first-child"); await button("带入创作工坊");
  await waitFor(`document.querySelector('#creation-topic')?.value.includes('软件版本2.0.8')`, "Research handoff to generation");
  assert((await js(`document.querySelector('#creation-writing-requirements').value`)).includes("自然表达："));
  assert((await js(`document.querySelector('#creation-topic').value`)).includes("模板36套"));
  await button("自动排版");
  fixture.article = `# ${title}\n\n## 核对已有记录\n\n验收记录：软件版本2.0.8，模板数量36套。写作前先保留来源、日期和适用条件，再将事实按任务重新组织。\n\n## 写清完成检查\n\n记录日期2026-12-09。图片应解释相邻内容；尚未进行平台发布，不能把本机验收写成已经上线。\n\n- 核对自己的事实记录\n- 逐项检查文中条件\n\n最后回到具体任务，明确哪些内容已完成、哪些仍需真实配置验收。`;
  fixture.kind = "article"; const articleStart = fixture.requests.length;
  const generator = await js(`[...document.querySelectorAll('.creation-navigation button')].find(e=>['生成内容','重新生成'].includes(e.textContent.trim()))?.textContent.trim()`);
  await button(generator);
  await waitFor(`document.querySelector('.creation-step-stage')?.dataset.step==='1'&&document.querySelector('.article-paper')?.innerText.includes(${JSON.stringify(title)})`, "Actual article generation and local layout");
  assert.equal(fixture.requests.length - articleStart, 1, "Article generation should use only one text request");
  assert.notEqual(fixture.requests[articleStart].authorized, false);
  const generationRequests = JSON.stringify(fixture.requests.slice(articleStart));
  assert(generationRequests.includes("软件版本2.0.8") && generationRequests.includes("自然表达"));
  assert(!generationRequests.includes("ZXQ891") && !generationRequests.includes("METRIC771"), "Reference body and metrics must not become article facts");
  const initialHistory = await js(`JSON.parse(localStorage.getItem('wangaohui:articleHistory')||'[]').find(h=>h.title===${JSON.stringify(title)})`);
  assert(initialHistory && initialHistory.blocks.length > 2 && initialHistory.sourceText.includes("软件版本2.0.8"));
  check("创作工坊真实生成接口完成正文、本地排版和历史记录，自己的事实与自然表达规则进入请求，参考独特措辞和指标不混入", { transport: "loopback HTTP fixed article; model quality not evaluated", requests: 1 });

  await button("浏览排版模板");
  await waitFor(`!!document.querySelector('.article-paper .ae-p')`, "Fixed editable layout");
  await click(".article-paper .ae-p");
  await waitFor(`!!document.querySelector('.article-paper .ae-inline-edit[contenteditable]')`, "Inline editor");
  assert(await js(`document.activeElement===document.querySelector('.article-paper .ae-inline-edit[contenteditable]')`),'One click must focus the text block for direct typing');
  await js(`window.getSelection().selectAllChildren(document.querySelector('.article-paper .ae-inline-edit[contenteditable]'))`);
  await ctx.command('Input.insertText',{text:editedParagraph});
  await click('[aria-label="搜索排版模板"]');
  await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'{}').blocks?.some(b=>b.text===${JSON.stringify(editedParagraph)})`, "Edited working draft saved");
  await input("搜索排版模板", "资讯日刊"); await click('[aria-label="选择模板 资讯日刊"]');
  assert((await js(`document.querySelector('.article-paper').innerText`)).includes(editedParagraph));
  await button("手机预览");
  await waitFor(`!!document.querySelector('[role=dialog] .phone-frame')`, "Phone preview");
  assert((await js(`document.querySelector('[role=dialog] .phone-frame').innerText`)).includes(editedParagraph)); await escape();
  await button("复制"); await waitFor(`document.body.innerText.includes('已复制排版 HTML')`, "Native HTML clipboard action");
  check("正文逐块编辑保存、固定模板切换、手机HTML预览与真实剪贴板复制按钮可用且不重新生成正文", { systemClipboardWritten: true, modelRequestsAdded: fixture.requests.length - articleStart - 1 });

  await click('.editorial-document-status button');
  await waitFor(`document.body.innerText.includes('我已人工核对当前稿件')`, "Editorial review drawer");
  await button("我已人工核对当前稿件");
  await waitFor(`!document.querySelector('[role=dialog][data-state=open]')`, "Review completed");
  check("发布前本地审稿可打开、显示稿件检查并记录主动人工核对；未提交平台", { publishing: false });

  await js(`(()=>{const key='wangaohui:articleHistory',list=JSON.parse(localStorage.getItem(key)||'[]');localStorage.setItem(key,JSON.stringify([${JSON.stringify(historyContext)},...list.filter(h=>h.id!=='full-test-creation-context')]))})()`);
  await button("历史作品"); await input("搜索历史作品", historyContext.title); await click(`[aria-label="载入 ${historyContext.title}"]`);
  await waitFor(`document.querySelector('.article-paper')?.innerText.includes('独立上下文记录')`, "Different history restored");
  const persisted = await js(`JSON.parse(localStorage.getItem('wangaohui:articleHistory')||'[]').find(h=>h.id===${JSON.stringify(initialHistory.id)})`);
  assert(persisted.blocks.some(block => block.text === editedParagraph)); assert.equal(persisted.templateId, "t29");
  assert(persisted.sourceText.includes("软件版本2.0.8") && persisted.writingReference === initialHistory.writingReference && persisted.writingReference.includes(notes));
  await button("历史作品"); await input("搜索历史作品", title); await click(`[aria-label="载入 ${title}"]`);
  await waitFor(`document.querySelector('.article-paper')?.innerText.includes(${JSON.stringify(editedParagraph)})`, "Edited article restored from history");
  await screenshot("creation-edited-history");
  check("切换作品把编辑后的正文、模板、自己的素材与结构笔记写回对应历史，再载入不丢内容", { seeded: "One explicitly labeled local context-switch history record" });

  await button("返回素材"); fixture.mode = "unauthorized"; fixture.kind = "article"; const failedStart = fixture.requests.length;
  await button("重新生成"); await waitFor(`document.querySelector('[data-generation-state=error]')`, "HTTP rejection surfaced");
  const failedDraft = await js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'{}')`);
  assert(failedDraft.blocks.some(block => block.text === editedParagraph));
  assert((await js(`document.querySelector('#creation-topic').value`)).includes("软件版本2.0.8"));
  await pause(300); assert.equal(fixture.requests.length - failedStart, 1);
  check("真实HTTP鉴权失败显示可重试错误，保留已编辑正文与素材且不自动重试", { transport: "loopback HTTP 401" });

  fixture.mode = "slow"; const stopStart = fixture.requests.length;
  await button("重新尝试"); await waitFor(`document.querySelector('[data-generation-state=running]')`, "Generation running before stop");
  await waitFor(`document.body.innerText.includes('停止等待')`, "Stop control visible"); await button("停止等待");
  await waitFor(`document.querySelector('[data-generation-state=error]')`, "Generation cancellation feedback");
  fixture.releaseSlow?.(); await pause(150);
  assert((await js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'{}').blocks`)).some(block => block.text === editedParagraph));
  assert(fixture.requests.length - stopStart <= 1);
  fixture.mode = "ok"; fixture.kind = "chat";
  check("生成中停止等待经真实IPC取消请求，未采用迟到结果，旧正文保持完整", { transport: "delayed loopback response; explicit cancel" });

  await navigate("Skill 管理");
  const skills = await js(`window.wangaohui.skillsList()`); assert(skills.ok);
  const official = skills.skills.filter(skill => skill.scope === "official"); assert.equal(official.length, 8);
  const loaded = [];
  for (const skill of official) {
    const read = await js(`window.wangaohui.skillsRead({key:${JSON.stringify(skill.key)}})`);
    assert(read.ok && read.content.includes("---"));
    for (const reference of read.references || []) assert(reference.path.startsWith("references/") && reference.content.trim());
    loaded.push({ key: skill.key, references: read.references.length });
  }
  const writing = official.find(skill => skill.key === "official:wechat-article-workflow"); assert(writing);
  const builtinBefore = await js(`window.wangaohui.skillsRead({key:${JSON.stringify(writing.key)}})`);
  await markByText('.app-content article', writing.name, "skill-card");
  await js(`(()=>{const e=[...document.querySelector('[data-creation-target="skill-card"]').querySelectorAll('button')].find(e=>e.textContent.trim()==='查看 / 定制');e.dataset.creationTarget='skill-view'})()`);
  await click('[data-creation-target="skill-view"]');
  await waitFor(`!!document.querySelector('[aria-label="SKILL.md 内容"]')`, "Skill editor");
  await input("定制 Skill 名称", "全功能验收定制规则");
  await input("SKILL.md 内容", builtinBefore.content + "\n\n本机验收定制：保留自己的事实资料和明确的适用边界。\n");
  await button("保存为定制副本"); await waitFor(`document.body.innerText.includes('全功能验收定制规则')&&!document.querySelector('[aria-label="SKILL.md 内容"]')`, "Custom Skill persisted");
  const withCopy = await js(`window.wangaohui.skillsList()`); const custom = withCopy.skills.find(skill => skill.name === "全功能验收定制规则" && skill.scope === "custom"); assert(custom);
  const customRead = await js(`window.wangaohui.skillsRead({key:${JSON.stringify(custom.key)}})`); assert(customRead.ok && customRead.content.includes("本机验收定制"));
  assert.deepEqual(customRead.references,builtinBefore.references,'ASAR customization must preserve the actual referenced rule files');
  await markByText('.app-content article', writing.name, "skill-official");
  await js(`(()=>{const e=[...document.querySelector('[data-creation-target="skill-official"]').querySelectorAll('button')].find(e=>e.textContent.trim()==='恢复内置');e.dataset.creationTarget='skill-restore'})()`); await click('[data-creation-target="skill-restore"]');
  await waitFor(`document.body.innerText.includes('已恢复应用内置版本')`, "Official Skill restored");
  const builtinAfter = await js(`window.wangaohui.skillsRead({key:${JSON.stringify(writing.key)}})`); assert.equal(builtinAfter.content, builtinBefore.content);
  assert((await js(`window.wangaohui.skillsRead({key:${JSON.stringify(custom.key)}})`)).content.includes("本机验收定制"));
  await button("同步本地内置版本"); await waitFor(`document.body.innerText.includes('本地内置 Skill 已同步')`, "Local Skill synchronization");
  await screenshot("skills-custom-copy");
  check("8套内置Skill及全部直接引用实际可读，界面保存独立定制副本、恢复和本地同步均保留定制内容", { rules: loaded, customKey: custom.key, externalImport: false });
};
