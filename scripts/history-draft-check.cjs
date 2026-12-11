'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const values = new Map();
let failDraftWrite = false;
const storage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => {
    if (failDraftWrite && key === 'wangaohui:drafts') throw Error('测试：草稿存储空间不足');
    values.set(key, value);
  },
};
let slots = [], cursor = 0;
const react = {
  useState: initial => {
    const index = cursor++;
    if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
    return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
  },
  useMemo: factory => factory(),
  useEffect: () => {},
};
const notices = [];
const message = Object.fromEntries(['success', 'error', 'warning'].map(kind => [kind, text => notices.push({ kind, text })]));
const requests = [];
const fakeWindow = { wangaohui: { platformPublish: async payload => { requests.push(payload); return { ok: true }; } } };
const cache = new Map();
function load(file) {
  let resolved = path.resolve(file);
  if (!fs.existsSync(resolved)) resolved += fs.existsSync(resolved + '.ts') ? '.ts' : '.tsx';
  if (cache.has(resolved)) return cache.get(resolved).exports;
  const module = { exports: {} }; cache.set(resolved, module);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const requireSource = name => {
    if (name === 'react') return react;
    if (name === '@/components/shared/controls') return { Modal: { confirm: () => {} }, message };
    if (name.startsWith('@/')) return load(path.join('src', name.slice(2)));
    if (name.startsWith('.')) return load(path.resolve(path.dirname(resolved), name));
    throw Error('Unexpected dependency: ' + name);
  };
  new Function('require', 'module', 'exports', 'localStorage', 'window', code)(requireSource, module, module.exports, storage, fakeWindow);
  return module.exports;
}
const { draftFromHistory, resolvePublicationDraft } = load('src/features/publish-center/history-draft.ts');
const { usePublishCenter } = load('src/features/publish-center/usePublishCenter.tsx');
const store = load('src/data/localStore.ts');
const { ARTICLE_TEMPLATES } = load('src/data/articleTemplates.ts');
const { buildInlineHtml } = load('src/utils/articleHtml.ts');
const { buildSkillInlineHtml } = load('src/utils/skillArticleHtml.ts');
const clone = value => JSON.parse(JSON.stringify(value));
const deepFreeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); }
  return value;
};
const history = (id, text, extra = {}) => ({
  id, title: '相同标题', time: '2026-12-11T10:00:00Z', tag: '教程', templateId: ARTICLE_TEMPLATES[0].id,
  layoutMode: 'fixed', blocks: [
    { id: 'title', type: 'title', text: '相同标题' },
    { id: 'body', type: 'p', text },
    { id: 'image', type: 'image', src: `wgh-image://library/${id}.png`, text: `${id}图片说明` },
  ], status: '待发布', ...extra,
});
const item = (id, extra = {}) => ({ id, title: '相同标题', platform: '公众号', account: '', status: '待发布', createdAt: '2026-12-11T10:00:00Z', ...extra });
const standalone = (extra = {}) => ({ id: 'legacy-draft', title: '相同标题', platform: '公众号', content: '旧缓存内容', html: '<p>旧缓存内容</p>', status: '待发布', createdAt: '2026-12-10T10:00:00Z', ...extra });
const options = { newDraftId: 'fresh-draft' };
let groups = 0;
const check = async (name, fn) => { await fn(); groups++; console.log('PASS:', name); };
const render = () => { cursor = 0; return usePublishCenter({ active: false }); };
const reset = () => { values.clear(); slots = []; notices.length = 0; requests.length = 0; failDraftWrite = false; };
const selectAccount = state => {
  state.setPubPlatform('头条号'); state.setPubAccountId('account');
  return render();
};
const prepare = histories => {
  reset(); histories.forEach(store.saveArticleHistoryItem);
  store.saveAccount({ id: 'account', name: '测试账号', platform: '头条号', authed: true, createdAt: '2026-12-11' });
};

(async () => {
  await check('Same titles remain separate works and never adopt an unlinked old cache', () => {
    const a = deepFreeze(history('A', '作品A正文')), b = deepFreeze(history('B', '作品B正文'));
    const old = deepFreeze([standalone()]);
    const da = draftFromHistory(a, old, options);
    const db = draftFromHistory(b, [...old, da], { newDraftId: 'draft-B' });
    assert.equal(da.historyId, 'A'); assert.equal(db.historyId, 'B'); assert.notEqual(da.id, db.id);
    assert.match(da.html, /作品A正文/); assert.doesNotMatch(da.html, /旧缓存内容|作品B正文/);
    assert.match(db.html, /作品B正文/); assert.doesNotMatch(db.html, /作品A正文/);
    assert.equal(old[0].html, '<p>旧缓存内容</p>');
  });
  await check('A revision replaces stale words, captions and image sources using the same cache identity', () => {
    const old = draftFromHistory(history('A', '修订前文字'), [], options);
    const current = history('A', '修订后的明确操作'); current.blocks[2].src = 'wgh-image://library/new.png'; current.blocks[2].text = '新图片说明';
    const next = draftFromHistory(deepFreeze(current), deepFreeze([old]), { newDraftId: 'unused' });
    assert.equal(next.id, old.id); assert.notEqual(next.historyFingerprint, old.historyFingerprint);
    assert.match(next.html, /修订后的明确操作/); assert.match(next.html, /new\.png/); assert.match(next.html, /新图片说明/);
    assert.doesNotMatch(next.html, /修订前文字|A\.png|A图片说明/);
    assert.doesNotMatch(next.html, /<h1/); assert.doesNotMatch(next.content, /相同标题/);
  });
  await check('Saved automatic HTML and custom formatting are retained without a publication override', () => {
    const source = history('A', '最新正文', { layoutMode: 'auto', html: '<section style="padding:23px">当前自动排版</section>' });
    assert.equal(draftFromHistory(source, [standalone()], options).html, source.html);
    const automatic = history('B', '自动排版正文', { layoutMode: 'auto' });
    assert.equal(draftFromHistory(automatic, [], options).html, buildSkillInlineHtml(automatic.blocks).html);
  });
  await check('An explicit publishing template survives revisions while layout is built from current blocks', () => {
    const chosen = ARTICLE_TEMPLATES.find(template => template.id !== ARTICLE_TEMPLATES[0].id);
    const old = draftFromHistory(history('A', '旧模板正文'), [], { ...options, publishTemplateId: chosen.id });
    const source = history('A', '选定模板中的最新正文', { layoutMode: 'auto', html: '<p>不应使用的源HTML</p>' });
    const next = draftFromHistory(source, [old], options);
    assert.equal(next.id, old.id); assert.equal(next.publishTemplateId, chosen.id); assert.equal(next.templateId, chosen.id);
    assert.equal(next.html, buildInlineHtml(source.blocks.filter(block => block.type !== 'title'), chosen, chosen.accent, {}));
    assert.doesNotMatch(next.html, /旧模板正文|不应使用的源HTML|<h1/);
    assert.throws(() => draftFromHistory(source, [old], { ...options, templates: [] }), /模板已不存在/);
  });
  await check('Custom publishing templates apply current typography overrides to the revised body', () => {
    const custom = { ...ARTICLE_TEMPLATES[0], id: 'custom', overrides: { fontSize: 18 } };
    const source = history('A', '自定义模板正文');
    const draft = draftFromHistory(source, [], { ...options, templates: [custom], publishTemplateId: 'custom', overrides: { custom: { lineHeight: 2.1 } } });
    assert.match(draft.html, /font-size:18px/); assert.match(draft.html, /line-height:2\.1/); assert.match(draft.html, /自定义模板正文/);
  });
  await check('Legacy queues use unlinked legacy drafts without borrowing another work with the same title', () => {
    const linked = draftFromHistory(history('A', '他人的绑定稿'), [], options);
    const source = resolvePublicationDraft(item('legacy-queue'), [history('A', '他人的绑定稿')], [linked, standalone()], options);
    assert.equal(source.historyId, undefined); assert.equal(source.html, '<p>旧缓存内容</p>');
    const missing = resolvePublicationDraft(item('legacy-queue'), [], [linked], options);
    assert.equal(missing.draft, undefined); assert.equal(missing.html, '相同标题');
  });
  await check('Confirmation resolves renamed works, latest covers and latest HTML by their selected identity', () => {
    const source = history('A', '最新', { title: '修订后的标题', coverImageUrl: 'wgh-image://library/current-cover.png', html: '<p>当前HTML</p>' });
    const resolved = resolvePublicationDraft(item('A', { coverImageUrl: 'old-cover' }), [history('B', '同名其他作品'), source], [standalone()], { ...options, requiredHistoryId: 'A' });
    assert.equal(resolved.historyId, 'A'); assert.equal(resolved.title, '修订后的标题'); assert.equal(resolved.html, source.html); assert.equal(resolved.coverImageUrl, source.coverImageUrl);
    assert.throws(() => resolvePublicationDraft(item('A'), [history('B', '同名其他作品')], [standalone()], { ...options, requiredHistoryId: 'A' }), /已被删除/);
  });
  await check('Hook publishes the latest selected revision and changes only that history status', async () => {
    const a = history('A', '打开时正文'), b = history('B', '另一个同名作品'); prepare([a, b]); store.saveDraft(standalone());
    let state = render(); state.publishFromHistory(a); state = selectAccount(render());
    const revised = history('A', '确认时最新正文', { title: '确认时新标题', coverImageUrl: 'wgh-image://library/last-cover.png' });
    store.saveArticleHistoryItem(revised);
    await state.confirmPlatformPublish();
    assert.equal(requests.length, 1); assert.equal(requests[0].title, revised.title); assert.match(requests[0].content, /确认时最新正文/); assert.doesNotMatch(requests[0].content, /打开时正文|旧缓存内容|另一个同名作品/);
    assert.equal(requests[0].coverImageUrl, revised.coverImageUrl);
    const histories = store.loadArticleHistory(); assert.equal(histories.find(work => work.id === 'A').status, '已发布'); assert.equal(histories.find(work => work.id === 'B').status, '待发布');
    assert.equal(store.listDrafts().find(draft => draft.id === 'legacy-draft').html, '<p>旧缓存内容</p>');
    assert.equal(store.listQueue().find(queue => queue.id === 'A').title, revised.title);
  });
  await check('Deleting the selected source while the dialog is open prevents publication', async () => {
    const a = history('A', '作品A'), b = history('B', '同名作品B'); prepare([a, b]); store.saveDraft(standalone());
    let state = render(); state.publishFromHistory(a); state = selectAccount(render()); store.removeArticleHistory('A');
    await state.confirmPlatformPublish();
    assert.equal(requests.length, 0); assert.equal(store.listQueue().length, 0); assert.equal(store.loadArticleHistory()[0].status, '待发布');
    assert.ok(notices.some(notice => notice.kind === 'error' && /已被删除/.test(notice.text)));
  });
  await check('An in-flight result never marks a newer same-ID revision as already published', async () => {
    const a = history('A', '提交给平台的旧正文'); prepare([a]);
    let state = render(); state.publishFromHistory(a); state = selectAccount(render());
    const originalPublish = fakeWindow.wangaohui.platformPublish;
    let finish;
    fakeWindow.wangaohui.platformPublish = payload => {
      requests.push(payload);
      return new Promise(resolve => { finish = resolve; });
    };
    try {
      const pending = state.confirmPlatformPublish();
      assert.equal(requests.length, 1);
      const revised = history('A', '等待平台响应期间保存的新修订');
      store.saveArticleHistoryItem(revised);
      finish({ ok: true }); await pending;
      const latest = store.loadArticleHistory().find(work => work.id === 'A');
      assert.equal(latest.status, '待发布'); assert.equal(latest.blocks[1].text, revised.blocks[1].text);
      assert.equal(store.listQueue().find(queue => queue.id === 'A').status, '已发布');
      assert.match(requests[0].content, /提交给平台的旧正文/); assert.doesNotMatch(requests[0].content, /等待平台响应期间保存的新修订/);
      assert.ok(notices.some(notice => notice.kind === 'warning' && /发布期间作品已修改/.test(notice.text)));
    } finally { fakeWindow.wangaohui.platformPublish = originalPublish; }
  });
  await check('A cache write failure is shown before any publish request or history status change', async () => {
    const a = history('A', '原稿'); prepare([a]);
    let state = render(); state.publishFromHistory(a); state = selectAccount(render());
    store.saveArticleHistoryItem(history('A', '已修订稿')); failDraftWrite = true;
    await state.confirmPlatformPublish();
    assert.equal(requests.length, 0); assert.equal(store.listQueue().length, 0); assert.equal(store.loadArticleHistory()[0].status, '待发布');
    assert.ok(notices.some(notice => notice.kind === 'error' && /存储空间不足/.test(notice.text)));
    failDraftWrite = false;
  });
  await check('Publishing legacy queues does not change unrelated same-title history records', async () => {
    const a = history('A', '同名作品A'), b = history('B', '同名作品B'); prepare([a, b]); store.saveDraft(standalone());
    let state = render(); state.retry(item('legacy-queue', { status: '失败' })); state = selectAccount(render());
    await state.confirmPlatformPublish();
    assert.equal(requests.length, 1); assert.equal(requests[0].content, '<p>旧缓存内容</p>');
    assert.ok(store.loadArticleHistory().every(work => work.status === '待发布'));
  });
  console.log(`\n${groups} history draft groups passed. No UI, network or platform publishing was used.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
