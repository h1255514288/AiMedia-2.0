'use strict';

// Exercise actual composition, persistence, parser IDs and both HTML exporters.
// No Electron, UI, remote services or additional test dependencies are used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const values = new Map();
const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
function newLoader(random = crypto.randomUUID) {
  const cache = new Map();
  const load = file => {
    const filename = path.resolve(root, file);
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename,
      reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
    assert.equal((compiled.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error).length, 0);
    const module = { exports: {} }; cache.set(filename, module);
    const localRequire = name => {
      if (name === 'react/jsx-runtime') return require(name);
      if (name.endsWith('/icons')) return new Proxy({}, { get: () => () => null });
      assert(name.startsWith('.') || name.startsWith('@/'), 'Unexpected runtime dependency: ' + name);
      const base = name.startsWith('@/') ? path.join(root, 'src', name.slice(2)) : path.resolve(path.dirname(filename), name);
      const resolved = [base, base + '.ts', base + '.tsx', path.join(base, 'index.ts')].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
      assert(resolved, `Cannot resolve ${name} from ${filename}`);
      return load(resolved);
    };
    new Function('require', 'module', 'exports', 'localStorage', 'crypto', compiled.outputText)(localRequire, module, module.exports, storage, { randomUUID: random });
    return module.exports;
  };
  return load;
}
const load = newLoader();
const { normalizeBlockIds, buildArticleOutline, getImageTargets, insertArticleImage, moveArticleImage } = load('src/data/articleComposition.ts');
let groups = 0;
function check(label, work) { work(); groups++; console.log('PASS:', label); }
const body = Object.freeze([
  { id: 'b100', type: 'title', text: '图文编排验收' },
  { id: 'intro', type: 'p', text: '开篇 两字' },
  { id: 'h-one', type: 'h2', text: '操作步骤' },
  { id: 'p-one', type: 'p', text: '第一步内容。' },
  { id: 'i-one', type: 'image', src: 'wgh-image://fixture/one.png', text: '第一张图注', extra: { source: 'local' } },
  { id: 'd-one', type: 'divider' },
  { id: 'h-two', type: 'h2', text: '比较结果' },
  { id: 'p-two', type: 'list', items: ['甲结果', '乙结果'] },
  { id: 'i-two', type: 'image', src: 'wgh-image://fixture/two.png', text: '' },
].map(Object.freeze));

check('Outline groups real headings, counts body characters and keeps original objects', () => {
  const sections = buildArticleOutline(body);
  assert.deepEqual(sections.map(s => s.title), ['开篇', '操作步骤', '比较结果']);
  assert.deepEqual(sections.map(s => s.characters), [4, 6, 6]);
  assert.deepEqual(sections.map(s => s.imageCount), [0, 1, 1]);
  assert.deepEqual(sections.map(s => s.anchorId), ['intro', 'p-one', 'p-two']);
  assert.equal(sections[1].blocks[1], body[3]);
  assert.deepEqual(sections.flatMap(s => s.blocks), body);
  assert.deepEqual(buildArticleOutline([]), []);
  const conflict = buildArticleOutline([{ id: 't', type: 'title' }, { id: '__intro__', type: 'h2' }]);
  assert.notEqual(conflict[0].id, conflict[1].id);
  assert.equal(buildArticleOutline([{ id: 'h', type: 'h2', text: '' }])[0].title, '未命名章节');
});

check('Image targets use stable IDs and include title-only and empty chapters', () => {
  const targets = getImageTargets(body);
  assert.deepEqual(targets.map(t => t.id), ['b100', 'intro', 'h-one', 'p-one', 'h-two', 'p-two']);
  assert(targets.find(t => t.id === 'p-one').label.includes('操作步骤'));
  assert.equal(targets.find(t => t.id === 'p-one').sectionId, 'h-one');
  assert.equal(getImageTargets([{ id: 't', type: 'title', text: '仅标题' }])[0].id, 't');
  assert.equal(getImageTargets([{ id: 'h', type: 'h2', text: '空章' }])[0].id, 'h');
});

check('Insertion retains all existing blocks and explicit empty captions at a real paragraph', () => {
  const next = insertArticleImage(body, { url: 'wgh-image://fixture/three.png', caption: '' }, 'p-one');
  assert.equal(next.length, body.length + 1);
  assert.equal(next[4].src, 'wgh-image://fixture/three.png'); assert.equal(next[4].text, '');
  assert.equal(next[4].type, 'image'); assert(next[4].id);
  assert.deepEqual(next.filter(b => b.id !== next[4].id), body);
  assert.equal(next[5], body[4]); assert.equal(body.length, 9);
  const beginning = insertArticleImage(body, { url: 'wgh-image://fixture/front.png' }, null);
  assert.equal(beginning[0].text, ''); assert.equal(beginning[1], body[0]);
  assert.equal(new Set(next.map(b => b.id)).size, next.length);
});

check('Stale/duplicate anchors and unavailable files are rejected without changing the article', () => {
  assert.throws(() => insertArticleImage(body, { url: 'x' }, 'deleted'), /插入位置已不存在/);
  assert.throws(() => insertArticleImage([...body, { id: 'p-one', type: 'p' }], { url: 'x' }, 'p-one'), /标识重复/);
  assert.throws(() => insertArticleImage(body, { url: '   ' }, 'p-one'), /图片文件不可用/);
  assert.equal(body[4].text, '第一张图注');
});

let moved;
check('Moving an image between chapters preserves its ID, caption, source and all other blocks', () => {
  moved = moveArticleImage(body, 'i-one', 'p-two');
  assert.equal(moved.findIndex(b => b.id === 'i-one'), moved.findIndex(b => b.id === 'p-two') + 1);
  assert.equal(moved.find(b => b.id === 'i-one'), body[4]);
  assert.deepEqual(moved.filter(b => b.id !== 'i-one'), body.filter(b => b.id !== 'i-one'));
  assert.deepEqual(buildArticleOutline(moved).map(s => s.imageCount), [0, 0, 2]);
  const front = moveArticleImage(body, 'i-two', null); assert.equal(front[0], body[8]);
  assert.deepEqual(moveArticleImage(body, 'i-one', 'p-one'), body);
  assert.throws(() => moveArticleImage(body, 'p-one', 'intro'), /图片已不存在/);
  assert.throws(() => moveArticleImage(body, 'i-one', 'i-one'), /自己之后/);
  assert.throws(() => moveArticleImage(body, 'i-one', 'deleted'), /插入位置已不存在/);
  assert.throws(() => moveArticleImage([...body, body[4]], 'i-one', null), /标识重复/);
});

check('ID repair keeps unique objects, recovers missing/duplicate IDs and reserves later IDs', () => {
  const legacy = [body[0], { id: 'b100', type: 'image', src: 'kept', text: '' }, { type: 'p', text: '不丢内容' }, { id: '', type: 'p', text: '仍保留' }];
  const normalized = normalizeBlockIds(legacy);
  assert.equal(normalized.length, legacy.length); assert.equal(normalized[0], body[0]);
  assert.equal(new Set(normalized.map(b => b.id)).size, legacy.length);
  assert.equal(normalized[1].src, 'kept'); assert.equal(normalized[1].text, '');
  assert.equal(normalized[2].text, '不丢内容'); assert.equal(legacy[1].id, 'b100');
  assert(normalizeBlockIds(normalized).every((block, index) => block === normalized[index]));
  const ids = ['fixed', 'repair', 'missing'];
  const collision = newLoader(() => ids.shift()).call(null, 'src/data/articleComposition.ts').normalizeBlockIds([{ id: '' }, { id: 'b-fixed' }]);
  assert.equal(collision[0].id, 'b-repair'); assert.equal(collision[1].id, 'b-fixed');
});

check('Parser and manual block IDs stay distinct across simulated application restarts', () => {
  const firstSession = newLoader()('src/features/article-studio/model.tsx');
  const secondSession = newLoader()('src/features/article-studio/model.tsx');
  const generated = [];
  for (const session of [firstSession, secondSession]) {
    for (let i = 0; i < 40; i++) {
      generated.push(`b${session.nextBlockUid()}`, `b${session.nextParseUid()}`);
      generated.push(...session.parseArticle('# 重启验收\n\n## 章节\n\n正文内容。\n\n- 甲\n- 乙\n\n![说明](wgh-image://fixture/p.png)').map(b => b.id));
    }
  }
  assert.equal(new Set(['b100', 'b500', ...generated]).size, generated.length + 2);
});

check('Working draft recovery repairs IDs without losing images and preserves repairs after saving', () => {
  const draft = load('src/data/studioDraft.ts');
  values.set(draft.STUDIO_DRAFT_KEY, JSON.stringify({ source: '原始资料', contentType: 'article', blocks: [
    { id: 'legacy', type: 'p', text: '原始正文' },
    { id: 'legacy', type: 'image', text: '', src: 'wgh-image://fixture/preserved.png' },
    { type: 'h2', text: '旧记录缺失标识也要保留' },
  ] }));
  const restored = draft.loadStudioDraft();
  assert.equal(restored.blocks.length, 3); assert.equal(restored.blocks[0].id, 'legacy');
  assert.equal(restored.blocks[1].src, 'wgh-image://fixture/preserved.png'); assert.equal(restored.blocks[1].text, '');
  assert.equal(new Set(restored.blocks.map(b => b.id)).size, 3);
  draft.saveStudioDraft(restored);
  assert.deepEqual(draft.loadStudioDraft().blocks, restored.blocks);
});

check('Reordered image and caption content survive all 36 fixed templates and automatic HTML export', () => {
  const { ARTICLE_TEMPLATES } = load('src/data/articleTemplates.ts');
  const { buildInlineHtml } = load('src/utils/articleHtml.ts');
  const { buildSkillInlineHtml } = load('src/utils/skillArticleHtml.ts');
  assert.equal(ARTICLE_TEMPLATES.length, 36);
  for (const template of ARTICLE_TEMPLATES) {
    const html = buildInlineHtml(moved, template, template.accent);
    assert(html.includes('操作步骤') && html.includes('比较结果'));
    assert.equal((html.match(/fixture\/one.png/g) || []).length, 1);
    assert.equal((html.match(/fixture\/two.png/g) || []).length, 1);
    assert(html.indexOf('比较结果') < html.indexOf('fixture/one.png'));
    assert(html.indexOf('fixture/one.png') < html.indexOf('fixture/two.png'));
    assert(html.includes('第一张图注'));
  }
  const html = buildSkillInlineHtml(moved).html;
  assert(!html.includes('data-article-block-id'), 'Platform exports must not include editor-only navigation attributes');
  const preview = buildSkillInlineHtml(moved, { blockAnchors: true }).html;
  for (const block of moved.filter(block => block.type !== 'quote')) {
    assert(preview.includes(`data-article-block-id="${block.id}"`), 'Preview must navigate to stable content IDs');
  }
  assert(html.indexOf('比较结果') < html.indexOf('fixture/one.png'));
  assert(html.indexOf('fixture/one.png') < html.indexOf('fixture/two.png'));
  assert(html.includes('第一张图注'));
  assert(html.includes('alt=""'));
});
console.log(`PASS: ${groups} composition groups; 36 fixed exports and automatic export; no remote calls.`);
