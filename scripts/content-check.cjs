"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { articleMessages, articleBlocks } = require("../electron/article-text.cjs");

const file = path.join(__dirname, "../src/data/writingProfiles.ts");
const compiled = ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const dataModule = new Module(file, module);
dataModule.filename = file;
dataModule._compile(compiled, file);
const profiles = dataModule.exports;
const values = new Map();
const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };

assert.equal(profiles.WRITING_PRESETS.length, 8);
assert.equal(new Set(profiles.WRITING_PRESETS.map((item) => item.presetId)).size, 8);
for (const preset of profiles.WRITING_PRESETS) {
  const profile = profiles.writingPreset(preset.presetId);
  assert(profile.domain && profile.audience && profile.tone && profile.purpose);
  for (const [field, max] of Object.entries(profiles.WRITING_FIELD_LIMITS)) {
    assert(profile[field].length <= max);
  }
  profile.audience = "修改副本";
  assert.notEqual(profiles.writingPreset(preset.presetId).audience, "修改副本");
}
for (const [input, expected] of [[199, 200], [200, 200], [5000, 5000], [5001, 5000], [0, 200], ["1200 字", 1200], ["invalid", 800], [Infinity, 800]]) {
  assert.equal(profiles.normalizeWordCount(input), expected);
  assert(articleMessages({ words: input }, "测试素材")[1].content.includes(`约 ${expected} 字`));
}
const custom = profiles.normalizeWritingProfile({
  presetId: "product", domain: "工业机器人", audience: "工厂采购负责人", tone: "专业克制",
  purpose: "帮助判断应用场景", requirements: "保留 XYZ-42 型号，不编造性能",
});
profiles.saveWritingPreferences(custom, 3500, storage);
assert.deepEqual(profiles.loadWritingPreferences(storage), { profile: custom, words: 3500 });
const corrupt = { getItem: () => "{broken", setItem: () => {} };
assert.equal(profiles.loadWritingPreferences(corrupt).words, 800);
assert.equal(profiles.loadWritingPreferences().words, 800, "unavailable browser storage falls back safely");
const bounded = profiles.normalizeWritingProfile({ audience: "a".repeat(500), requirements: "b".repeat(3000) });
assert.equal(bounded.audience.length, 200);
assert.equal(bounded.requirements.length, 2000);
assert(!profiles.normalizeWritingProfile({ tone: "中\0文" }).tone.includes("\0"));

// Load the real bundled rules with an isolated Electron path. This must not
// accidentally exercise only articleMessages' fallback text when Node has no app.
const originalLoad = Module._load;
let localWritingRules;
try {
  Module._load = function (name, parent, main) {
    if (name === "electron") return { app: { getPath: () => path.join(__dirname, ".offline-no-user-data") } };
    return originalLoad.call(this, name, parent, main);
  };
  localWritingRules = require("../electron/skill-manager.cjs").writingSkillRules("official:wechat-article-workflow");
} finally {
  Module._load = originalLoad;
}
assert(localWritingRules.includes("【本地参考：references/writing-check.md】"), "Bundled writing references must be loaded");

const [system, user] = articleMessages({
  words: 3500, writingBrief: custom, audience: "旧受众", category: "旧风格",
  writingReference: "保留原套件风格参考", useWritingSkill: true,
}, "产品素材：XYZ-42，目前仅有原型。");
for (const value of [custom.domain, custom.audience, custom.tone, custom.purpose, custom.requirements, "保留原套件风格参考", "XYZ-42，目前仅有原型"]) {
  assert(user.content.includes(value), `prompt must contain ${value}`);
}
assert(!user.content.includes("旧受众") && !user.content.includes("旧风格"));
assert(system.content.includes("不编造经历") && system.content.includes("档案只指导表达，不作为事实来源"));
assert(system.content.includes(localWritingRules), "The selected real local skill and its references must reach the model prompt");
assert(system.content.includes("无采访记录") && system.content.includes("不虚构受访者") && system.content.includes("姓名、数字、日期"),
  "Actual writing rules must retain factuality constraints, not merely a skill label");
const legacy = articleMessages({ audience: "兼容旧受众", category: "兼容旧风格" }, "原文")[1].content;
assert(legacy.includes("兼容旧受众") && legacy.includes("兼容旧风格"));
const boundedPrompt = articleMessages({ writingBrief: { domain: "x".repeat(200), requirements: "y".repeat(3000) } }, "原文")[1].content;
assert(boundedPrompt.includes("x".repeat(100)) && !boundedPrompt.includes("x".repeat(101)));
assert(boundedPrompt.includes("y".repeat(2000)) && !boundedPrompt.includes("y".repeat(2001)));
assert.deepEqual(articleBlocks("# 标题\n\n1、无需空格\n2. 常规编号\n\n> 引用第一行\n> 引用第二行\n\n1.5 不是编号清单"), [
  { type: "title", text: "标题" },
  { type: "list", items: ["无需空格", "常规编号"] },
  { type: "quote", text: "引用第一行\n引用第二行" },
  { type: "p", text: "1.5 不是编号清单" },
]);
console.log("PASS: 8 writing presets, bounded persistent profiles/word counts, profile/Skill/legacy prompt contracts and local list/quote parsing. Offline only.");
