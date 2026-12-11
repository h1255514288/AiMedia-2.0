'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const values = new Map();
let writeCount = 0, quotaFailure = false;
const storage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => { writeCount++; if (quotaFailure) throw Error('storage quota'); values.set(key, value); },
};
const cache = new Map();
function load(file) {
  const resolved = path.resolve(file);
  if (cache.has(resolved)) return cache.get(resolved).exports;
  const module = { exports: {} }; cache.set(resolved, module);
  const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('require', 'module', 'exports', 'localStorage', code)(
    name => { throw Error('Unexpected runtime dependency: ' + name); }, module, module.exports, storage,
  );
  return module.exports;
}
const { editorialFingerprint, mergeEditorialRewrite } = load('src/features/article-studio/editorial-rewrite-model.ts');
const { saveArticleHistoryRevision, loadArticleHistory } = load('src/data/localStore.ts');
let groups = 0;
const check = (name, fn) => { fn(); groups++; console.log('PASS:', name); };
const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const original = freeze([
  { id: 't', type: 'title', text: '真实稿件标题' },
  { id: 'h', type: 'h2', text: '不能改变的章节' },
  { id: 'p', type: 'p', text: '这段文字需要删除重复解释，保留操作条件。' },
  { id: 'image-one', type: 'image', src: 'wgh-image://library/one.jpg', text: '原图注', cover: true, card: true },
  { id: 'divider', type: 'divider' },
  { id: 'card', type: 'card', text: '卡片中的原始说明', card: true },
  { id: 'list', type: 'list', items: ['原始项目一', '原始项目二'] },
  { id: 'grid', type: 'infoGrid', items: ['版本', '1.0', '来源', '原始文档'] },
  { id: 'badges', type: 'badges', items: ['术语', '资料'] },
  { id: 'quote', type: 'quote', text: '原有引语' },
  { id: 'tip', type: 'tip', text: '提示说明' },
  { id: 'follow', type: 'follow', text: '欢迎继续阅读' },
  { id: 'image-two', type: 'image', src: 'wgh-image://library/two.jpg', text: '' },
]);
const textBlocks = original.filter(block => !['image', 'divider'].includes(block.type));
const candidate = () => textBlocks.map(({ id, type, text, items }) => items ? { id, type, items: [...items] } : { id, type, text });
const clone = value => JSON.parse(JSON.stringify(value));

check('Fingerprint includes the document session, complete content, IDs and attachment order', () => {
  const a = editorialFingerprint('article-A:1', original);
  assert.equal(a, editorialFingerprint('article-A:1', clone(original)));
  assert.notEqual(a, editorialFingerprint('article-B:1', original));
  assert.notEqual(a, editorialFingerprint('article-A:2', original), 'A to B to A must invalidate old work');
  const caption = clone(original); caption[3].text = '更新的图注';
  assert.notEqual(a, editorialFingerprint('article-A:1', caption));
  const moved = clone(original); [moved[3], moved[4]] = [moved[4], moved[3]];
  assert.notEqual(a, editorialFingerprint('article-A:1', moved));
  const flags = clone(original); flags[3].cover = false;
  assert.notEqual(a, editorialFingerprint('article-A:1', flags));
  assert.throws(() => editorialFingerprint('', original), /版本信息/);
});

check('Wording merge matches IDs, preserves the article order and retains attachment references', () => {
  const next = candidate(); next.find(block => block.id === 'p').text = '删去重复解释，保留操作条件。';
  next.reverse();
  const merged = mergeEditorialRewrite(original, freeze(next));
  assert.deepEqual(merged.map(block => block.id), original.map(block => block.id));
  assert.equal(merged[2].text, '删去重复解释，保留操作条件。');
  for (let index = 0; index < original.length; index++) if (index !== 2) assert.equal(merged[index], original[index]);
  assert.equal(merged[3].cover, true); assert.equal(merged[3].card, true);
  assert.equal(original[2].text, '这段文字需要删除重复解释，保留操作条件。');
});

check('List, card, grid and badge wording changes retain types, custom fields and item counts', () => {
  const next = candidate();
  next.find(block => block.id === 'card').text = '精简后的卡片说明';
  next.find(block => block.id === 'list').items[0] = '精简后的项目一';
  next.find(block => block.id === 'grid').items[2] = '出处';
  next.find(block => block.id === 'badges').items[1] = '来源资料';
  const merged = mergeEditorialRewrite(original, next);
  for (const id of ['list', 'grid', 'badges']) {
    const before = original.find(block => block.id === id), after = merged.find(block => block.id === id);
    assert.equal(after.type, before.type); assert.equal(after.items.length, before.items.length);
  }
  assert.equal(merged.find(block => block.id === 'card').card, true);
  assert.equal(merged.find(block => block.id === 'image-one'), original[3]);
});

check('An unchanged candidate returns the original array without losing any image or divider', () => {
  assert.equal(mergeEditorialRewrite(original, candidate()), original);
  assert.equal(original.filter(block => block.type === 'image').length, 2);
});

check('Existing empty paragraphs, cards and list items remain unchanged beside meaningful prose', () => {
  const empty = freeze([
    ...original,
    { id: 'empty-p', type: 'p' },
    { id: 'empty-card', type: 'card', text: '  ', card: true },
    { id: 'empty-list', type: 'list', items: [] },
    { id: 'empty-item', type: 'infoGrid', items: ['非空资料', ''] },
  ]);
  const next = [...candidate(),
    { id: 'empty-p', type: 'p', text: '' },
    { id: 'empty-card', type: 'card', text: '  ' },
    { id: 'empty-list', type: 'list', items: [] },
    { id: 'empty-item', type: 'infoGrid', items: ['非空资料', ''] },
  ];
  assert.equal(mergeEditorialRewrite(empty, next), empty);
  const changed = clone(next); changed.find(block => block.id === 'p').text = '把重复解释删去，保留操作条件。';
  const merged = mergeEditorialRewrite(empty, changed);
  for (const block of empty.slice(original.length)) assert.equal(merged.find(item => item.id === block.id), block);
  const shorten = clone(next); shorten.find(block => block.id === 'empty-item').items.pop();
  assert.throws(() => mergeEditorialRewrite(empty, shorten), /项目数量/);
  const blankChange = clone(next); blankChange.find(block => block.id === 'empty-card').text = '';
  assert.throws(() => mergeEditorialRewrite(empty, blankChange), /有效文字/);
});

check('Missing, extra, duplicate or foreign block IDs and changed types are rejected atomically', () => {
  const snapshot = JSON.stringify(original);
  assert.throws(() => mergeEditorialRewrite(original, []), /没有可用/);
  const missing = candidate(); missing.pop(); assert.throws(() => mergeEditorialRewrite(original, missing), /数量/);
  const extra = candidate(); extra.push({ id: 'extra', type: 'p', text: '额外段落' }); assert.throws(() => mergeEditorialRewrite(original, extra), /数量/);
  const duplicate = candidate(); duplicate[2].id = duplicate[1].id; assert.throws(() => mergeEditorialRewrite(original, duplicate), /标识/);
  const foreign = candidate(); foreign[2].id = 'image-one'; assert.throws(() => mergeEditorialRewrite(original, foreign), /缺少/);
  const type = candidate(); type[2].type = 'quote'; assert.throws(() => mergeEditorialRewrite(original, type), /类型/);
  const corrupt = clone(original); corrupt[3].id = 'p'; assert.throws(() => mergeEditorialRewrite(corrupt, candidate()), /原稿/);
  assert.equal(JSON.stringify(original), snapshot);
});

check('Empty wording, changed titles, list shape changes and metadata injection never alter the article', () => {
  for (const id of ['t', 'h', 'quote']) { const next = candidate(); next.find(block => block.id === id).text += '变更'; assert.throws(() => mergeEditorialRewrite(original, next), /标题|引用/); }
  const blank = candidate(); blank[2].text = '  '; assert.throws(() => mergeEditorialRewrite(original, blank), /有效文字/);
  const absent = candidate(); delete absent[2].text; assert.throws(() => mergeEditorialRewrite(original, absent), /有效文字/);
  const count = candidate(); count.find(block => block.id === 'list').items.pop(); assert.throws(() => mergeEditorialRewrite(original, count), /项目数量/);
  const emptyItem = candidate(); emptyItem.find(block => block.id === 'list').items[0] = ''; assert.throws(() => mergeEditorialRewrite(original, emptyItem), /有效文字/);
  const listToText = candidate(); delete listToText.find(block => block.id === 'list').items; assert.throws(() => mergeEditorialRewrite(original, listToText), /项目数量/);
  const textToList = candidate(); textToList[2].items = ['替换结构']; assert.throws(() => mergeEditorialRewrite(original, textToList), /普通段落/);
  const imageInjection = candidate(); imageInjection[2].src = 'https://example.invalid/injected.png'; assert.throws(() => mergeEditorialRewrite(original, imageInjection), /正文以外/);
});

const key = 'wangaohui:articleHistory';
const history = (id, title, blocks = original) => ({ id, title, blocks, time: '2026-12-11T00:00:00Z', tag: '真实结构夹具', templateId: 't33', coverImageUrl: 'wgh-image://library/cover.jpg', writingReference: '对应来源笔记', sourceText: '对应事实资料', status: '待发布' });
check('One history write saves both versions and preserves unrelated records and document metadata', () => {
  const old = history('article', '原稿'), unrelated = history('unrelated', '另一篇文章');
  values.set(key, JSON.stringify([old, unrelated])); writeCount = 0;
  const next = candidate(); next[2].text = '保留操作条件，删去重复解释。';
  const item = history('article', '修订稿', mergeEditorialRewrite(original, next));
  const backup = history('backup', '修订前备份');
  const saved = saveArticleHistoryRevision(item, backup);
  assert.equal(writeCount, 1); assert.equal(saved[0], item); assert.equal(saved[1], backup);
  assert.deepEqual(saved.map(record => record.id), ['article', 'backup', 'unrelated']);
  assert.deepEqual(saved[2], unrelated); assert.equal(saved[0].coverImageUrl, old.coverImageUrl);
  assert.equal(saved[0].templateId, old.templateId); assert.equal(saved[0].writingReference, old.writingReference);
  assert.deepEqual(loadArticleHistory(), saved);
});

check('History quota failure leaves the complete prior value unchanged and does not adopt half a revision', () => {
  const before = values.get(key); writeCount = 0; quotaFailure = true;
  assert.throws(() => saveArticleHistoryRevision(history('article', '尚未保存的新修订'), history('backup-new', '新备份')), /quota/);
  quotaFailure = false;
  assert.equal(writeCount, 1); assert.equal(values.get(key), before);
  assert.equal(loadArticleHistory().length, 3); assert.equal(loadArticleHistory()[0].title, '修订稿');
});

check('Duplicate backup IDs, invalid IDs and unreadable history are refused without a write', () => {
  const before = values.get(key); writeCount = 0;
  assert.throws(() => saveArticleHistoryRevision(history('article', '新稿'), history('backup', '不能覆盖旧备份')), /已经存在/);
  assert.throws(() => saveArticleHistoryRevision(history('article', '新稿'), history('article', '同ID')), /标识无效/);
  assert.throws(() => saveArticleHistoryRevision(history('', '无ID'), history('new', '备份')), /标识无效/);
  assert.equal(writeCount, 0); assert.equal(values.get(key), before);
  for (const raw of ['{broken', '{"not":"an array"}']) {
    values.set(key, raw); assert.throws(() => saveArticleHistoryRevision(history('article', '新稿'), history('another', '备份')), /无法读取/); assert.equal(values.get(key), raw);
  }
  assert.equal(writeCount, 0); values.set(key, before);
});

console.log(`PASS: ${groups} rewrite-state groups; stable block merge, document-session invalidation and single-write history revisions. Offline only.`);
