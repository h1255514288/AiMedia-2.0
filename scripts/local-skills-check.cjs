"use strict";
const assert = require("assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const ts = require("typescript");
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aimedia-local-skills-"));
const skillsRoot = path.join(directory, "skills");
const handlers = new Map();
let chosenZip = "";
let networkCalls = 0;
let timerCalls = 0;
const realLoad = Module._load;
const originalFetch = global.fetch;
const originalInterval = global.setInterval;
const originalTimeout = global.setTimeout;
const registryFile = path.join(skillsRoot, "registry.json");
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value);
}
// Minimal stored ZIP fixture; exercise the existing real ZIP importer.
function archive(files) {
  const chunks = [], entries = [];
  let offset = 0;
  const crc = (buffer) => {
    let value = 0xffffffff;
    for (const byte of buffer) {
      value ^= byte;
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    return (value ^ 0xffffffff) >>> 0;
  };
  for (const [name, text] of Object.entries(files)) {
    const filename = Buffer.from(name), data = Buffer.from(text), checksum = crc(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(filename.length, 26);
    chunks.push(local, filename, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(checksum, 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(filename.length, 28); entry.writeUInt32LE(offset, 42);
    entries.push(entry, filename); offset += local.length + filename.length + data.length;
  }
  const central = Buffer.concat(entries), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, central, end]);
}

(async () => {
  try {
    global.fetch = async () => { networkCalls++; throw Error("No network allowed"); };
    global.setInterval = () => { timerCalls++; throw Error("No interval allowed"); };
    global.setTimeout = () => { timerCalls++; throw Error("No delayed download allowed"); };
    Module._load = function (name, parent, main) {
      if (name === "electron") return {
        app: { getPath: () => directory },
        dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [chosenZip] }) },
        ipcMain: { handle: (key, callback) => handlers.set(key, callback) },
        shell: { openPath: async () => "" },
      };
      return realLoad.call(this, name, parent, main);
    };
    const manager = require("../electron/skill-manager.cjs");
    manager.registerSkillIpc();
    assert.equal(manager.listSkills().skills.filter((skill) => skill.bundled).length, 8,
      "A first offline launch must list bundled skills before any synchronization");
    assert(manager.writingSkillRules().includes("【本地参考：references/writing-check.md】"),
      "Linked reference content must actually reach writing rules");
    assert(manager.writingSkillRules("official:news-analysis").includes("证据差异"),
      "Selecting another writing skill must change the active rules");
    assert(!manager.writingSkillRules("official:gzh-paiban-skill"), "Layout text must not enter the writing prompt");

    const oldPath = path.join(skillsRoot, "official", "wechat-article-workflow", "SKILL.md");
    write(oldPath, "---\nname: old-workflow\ndescription: old download\n---\n旧版编辑保留标记");
    write(registryFile, JSON.stringify({ skills: {
      "official:wechat-article-workflow": { id: "wechat-article-workflow", name: "旧写作", type: "writing", scope: "official", skillPath: oldPath },
    } }));
    manager.startSkillUpdater();
    await manager.checkOfficialSkills();
    assert(manager.writingSkillRules("custom:legacy-wechat-article-workflow").includes("旧版编辑保留标记"),
      "Migrating must preserve the old downloaded rules as a custom copy");
    assert(manager.listSkills().skills.find((skill) => skill.key === "official:wechat-article-workflow").bundled);
    assert.equal(networkCalls, 0);
    assert.equal(timerCalls, 0);

    const builtin = manager.readSkill("official:wechat-article-workflow");
    const saved = await handlers.get("skills-save-copy")({}, {
      key: builtin.skill.key, name: "离线定制", content: builtin.content + "\n独立定制标记\n",
    });
    assert(saved.ok && saved.skill.key.startsWith("custom:"));
    assert(fs.existsSync(path.join(path.dirname(saved.skill.skillPath), "LICENSE.upstream.txt")),
      "A copied adaptation must retain its upstream license");
    await manager.checkOfficialSkills();
    await manager.restoreSkill(builtin.skill.key);
    assert(manager.writingSkillRules(saved.skill.key).includes("独立定制标记"),
      "Synchronizing/restoring built-ins must not overwrite a customized copy");
    assert(!manager.writingSkillRules(builtin.skill.key).includes("独立定制标记"));
    const edited = await manager.saveSkillCopy({ key: saved.skill.key, content: manager.readSkill(saved.skill.key).content + "\n再次编辑标记\n" });
    assert.equal(edited.skill.key, saved.skill.key, "Saving an existing custom skill must edit the same copy");
    assert(manager.writingSkillRules(saved.skill.key).includes("再次编辑标记"));
    await assert.rejects(manager.restoreSkill(saved.skill.key), /只能恢复/);
    assert.equal((await handlers.get("skills-read")({}, { key: "custom:missing" })).ok, false);

    // Timer guards have proven startup is synchronous/local. Restore for ZIP IO libraries.
    global.setTimeout = originalTimeout;
    global.setInterval = originalInterval;
    chosenZip = path.join(directory, "import.zip");
    fs.writeFileSync(chosenZip, archive({
      "imported/SKILL.md": "---\nname: offline-import\ndescription: user imported writing\n---\n导入规则标记\n[参考](references/check.md)",
      "imported/references/check.md": "用户参考实际加载标记",
      "imported/scripts/untrusted.sh": "never execute",
    }));
    const imported = await handlers.get("skills-import-zip")({});
    assert(imported.ok, imported.error);
    assert(manager.writingSkillRules("custom:offline-import").includes("用户参考实际加载标记"));
    assert(!fs.existsSync(path.join(path.dirname(imported.skill.skillPath), "scripts", "untrusted.sh")));
    const expectedAppRoot = path.resolve(__dirname, "..");
    const requireTs = (file) => {
      const compiled = ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      }).outputText;
      const m = { exports: {} };
      new Function("require", "module", "exports", compiled)(
        (name) => requireTs(path.resolve(path.dirname(file), `${name}.ts`)), m, m.exports,
      );
      return m.exports;
    };
    const layout = requireTs(path.join(expectedAppRoot, "src/utils/skillArticleHtml.ts"));
    const blocks = [{ type: "title", text: "正文标题" }, { type: "p", text: "正文保留标记" },
      { type: "image", src: "data:image/png;base64,iVBORw0KGgo=", text: "正文配图图注" }];
    for (const skill of manager.listSkills().skills.filter((item) => item.type === "layout" && item.bundled)) {
      const result = layout.buildSkillInlineHtml(blocks, { themeId: skill.themeId });
      if (skill.themeId !== "auto") assert.equal(result.themeId, skill.themeId, "Selected layout skill must drive the real local theme");
      assert(result.html.includes("正文保留标记"));
      assert(result.html.includes('src="data:image/png;base64,iVBORw0KGgo="') && result.html.includes("正文配图图注"),
        "Automatic layout must retain explicitly selected body images and captions");
      assert(!/\b(?:NaN|undefined)\b|\bvar\s*\(/.test(result.html));
    }
    assert.equal(networkCalls, 0);
    console.log("PASS: 8 bundled skills on first offline launch, no network/timers, preserved legacy/custom rules, linked references in selected writing, copy/edit/restore isolation, real ZIP import without scripts, selected local layout themes. No paid calls.");
  } finally {
    Module._load = realLoad;
    global.fetch = originalFetch;
    global.setInterval = originalInterval;
    global.setTimeout = originalTimeout;
    assert(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(directory, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
