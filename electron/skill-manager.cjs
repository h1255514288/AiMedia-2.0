"use strict";

const { app, dialog, ipcMain, shell } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const fsp = fs.promises;
const os = require("os");
const path = require("path");
const extractZip = require("extract-zip");

const BUNDLE_DIR = path.join(__dirname, "..", "skills");
const OFFICIAL_SKILLS = JSON.parse(fs.readFileSync(path.join(BUNDLE_DIR, "manifest.json"), "utf8"));
const THEME_IDS = ["auto", "moyu-green", "red-white", "graphite-minimal", "zen-whitespace", "moyu-ticket", "olive-journal"];
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_INSTALL_BYTES = 60 * 1024 * 1024;

function rootDir() {
  return path.join(app.getPath("userData"), "skills");
}
function registryPath() {
  return path.join(rootDir(), "registry.json");
}
function safeId(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
function readRegistry() {
  try {
    const value = JSON.parse(fs.readFileSync(registryPath(), "utf8"));
    return {
      version: 1,
      lastCheckedAt: value.lastCheckedAt || 0,
      skills: value.skills && typeof value.skills === "object" && !Array.isArray(value.skills) ? value.skills : {},
    };
  } catch {
    return { version: 1, lastCheckedAt: 0, skills: {} };
  }
}
async function writeRegistry(value) {
  await fsp.mkdir(rootDir(), { recursive: true });
  const temp = `${registryPath()}.${process.pid}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(value, null, 2), "utf8");
  await fsp.rename(temp, registryPath());
}
function parseSkillInfo(dir, fallback = {}) {
  const skillPath = path.join(dir, "SKILL.md");
  const metaPath = path.join(dir, "_skillhub_meta.json");
  let content = "";
  try {
    content = fs.readFileSync(skillPath, "utf8");
  } catch {
    /* ignore */
  }
  const frontmatter = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
  const field = (key) => {
    const lines = frontmatter.split(/\r?\n/);
    const index = lines.findIndex((line) =>
      new RegExp(`^(?:  )?${key}\\s*:`, "i").test(line),
    );
    if (index < 0) return "";
    const inline = lines[index]
      .replace(new RegExp(`^(?:  )?${key}\\s*:\\s*`, "i"), "")
      .trim();
    if (!["|", "|-", ">", ">-"].includes(inline)) {
      return inline.replace(/^["']|["']$/g, "").trim();
    }
    const block = [];
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const line = lines[cursor];
      if (line && !/^\s/.test(line)) break;
      block.push(line.replace(/^\s{0,4}/, ""));
    }
    const text = block.join(inline.startsWith(">") ? " " : "\n").trim();
    return text;
  };
  let meta = {};
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  } catch {
    /* ignore */
  }
  const description = field("description_zh") || field("description") || "";
  const hint = `${fallback.name || field("display_name_zh") || field("name")} ${description}`;
  const type =
    fallback.type ||
    (["writing", "layout"].includes(field("type")) ? field("type") : "") ||
    (/排版|主题|组件库|微信 html/i.test(hint) ? "layout" : "writing");
  return {
    ...fallback,
    id: safeId(fallback.id || meta.id || field("slug") || field("name")),
    name: fallback.name || field("display_name_zh") || field("display_name") || field("name") || "未命名 Skill",
    type,
    version: field("version") || "1.0.0",
    description,
    stage: field("stage") || fallback.stage || (type === "layout" ? "layout" : "writing"),
    themeId: field("theme_id") || fallback.themeId || "auto",
    path: dir,
    skillPath,
  };
}
async function pathStats(source) {
  let files = 0;
  let bytes = 0;
  async function walk(current) {
    const entries = await fsp.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const next = path.join(current, entry.name);
      const stat = await fsp.lstat(next);
      if (stat.isSymbolicLink()) throw Error("Skill 不允许包含符号链接");
      if (stat.isDirectory()) await walk(next);
      else if (stat.isFile()) {
        files += 1;
        bytes += stat.size;
        if (files > 2000 || bytes > MAX_INSTALL_BYTES) {
          throw Error("Skill 文件数量或体积超过限制");
        }
      }
    }
  }
  await walk(source);
  return { files, bytes };
}
function findSkillRoot(directory) {
  if (fs.existsSync(path.join(directory, "SKILL.md"))) return directory;
  const children = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory());
  for (const child of children) {
    const candidate = path.join(directory, child.name);
    if (fs.existsSync(path.join(candidate, "SKILL.md"))) return candidate;
  }
  throw Error("Skill 包中未找到 SKILL.md");
}
async function copySkill(source, scope, fallback = {}) {
  await pathStats(source);
  const info = parseSkillInfo(source, fallback);
  if (!info.id) throw Error("无法识别 Skill ID");
  const destination = path.join(rootDir(), scope, info.id);
  const temp = `${destination}.${process.pid}.new`;
  await fsp.rm(temp, { recursive: true, force: true });
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  // fs.cp uses Node's internal opendir, which cannot traverse app.asar.
  // These public fs operations are patched by Electron for both ASAR and disk.
  const copyDirectory = async (directory, target) => {
    await fsp.mkdir(target, { recursive: true });
    for (const name of await fsp.readdir(directory)) {
      const file = path.join(directory, name);
      const relative = path.relative(source, file);
      const first = relative.split(path.sep)[0];
      if ([".git", "node_modules", "scripts", "__pycache__"].includes(first) ||
        /\.(?:exe|dll|bat|cmd|ps1|py|pyc|sh)$/i.test(relative)) continue;
      const stat = await fsp.lstat(file);
      if (stat.isSymbolicLink()) throw Error("Skill 不允许包含符号链接");
      const output = path.join(target, name);
      if (stat.isDirectory()) await copyDirectory(file, output);
      else if (stat.isFile()) await fsp.writeFile(output, await fsp.readFile(file));
    }
  };
  await copyDirectory(source, temp);
  await fsp.rm(destination, { recursive: true, force: true });
  await fsp.rename(temp, destination);
  const installed = parseSkillInfo(destination, { ...fallback, id: info.id });
  const registry = readRegistry();
  registry.skills[`${scope}:${installed.id}`] = {
    ...installed,
    path: undefined,
    scope,
    installedAt: new Date().toISOString(),
  };
  await writeRegistry(registry);
  return { ...installed, scope };
}
async function extractArchive(zipPath) {
  const stat = await fsp.stat(zipPath);
  if (stat.size > MAX_ARCHIVE_BYTES) throw Error("Skill 压缩包超过 20MB");
  const temp = await fsp.mkdtemp(path.join(os.tmpdir(), "wangaohui-skill-"));
  const output = path.join(temp, "extracted");
  await fsp.mkdir(output, { recursive: true });
  await extractZip(zipPath, { dir: output });
  return { temp, root: findSkillRoot(output) };
}
async function installZip(zipPath, scope, fallback = {}) {
  const extracted = await extractArchive(zipPath);
  try {
    return await copySkill(extracted.root, scope, fallback);
  } finally {
    await fsp.rm(extracted.temp, { recursive: true, force: true });
  }
}
function builtinInfo(skill) {
  const info = parseSkillInfo(path.join(BUNDLE_DIR, skill.id), skill);
  return { ...info, key: `official:${skill.id}`, scope: "official", bundled: true, path: undefined };
}
let syncing;
function checkOfficialSkills() {
  if (syncing) return syncing;
  syncing = syncBundledSkills().finally(() => { syncing = undefined; });
  return syncing;
}
async function syncBundledSkills() {
  // Preserve old downloaded rules before moving saved official keys to the bundle.
  for (const skill of OFFICIAL_SKILLS) {
    const key = `official:${skill.id}`;
    const previous = readRegistry().skills[key];
    if (previous && !previous.bundled) {
      const legacyPath = previous.skillPath || path.join(rootDir(), "official", skill.id, "SKILL.md");
      const legacyDir = path.dirname(legacyPath);
      if (isWithin(rootDir(), legacyDir) && fs.existsSync(legacyPath)) {
        const preservedId = `legacy-${skill.id}`;
        if (!readRegistry().skills[`custom:${preservedId}`]) {
          await copySkill(legacyDir, "custom", { ...previous, id: preservedId,
            name: `${previous.name || skill.name}（旧版保留）`, bundled: false });
        }
      }
    }
    const registry = readRegistry();
    registry.skills[key] = { ...builtinInfo(skill), installedAt: previous?.installedAt || new Date().toISOString() };
    await writeRegistry(registry);
  }
  const registry = readRegistry();
  registry.lastCheckedAt = Date.now();
  await writeRegistry(registry);
  return { ...listSkills(), results: OFFICIAL_SKILLS.map((skill) => ({ ok: true, id: skill.id })) };
}
function listSkills() {
  const registry = readRegistry();
  const custom = Object.entries(registry.skills).filter(([key]) => key.startsWith("custom:"));
  return {
    ok: true,
    skills: [...OFFICIAL_SKILLS.map(builtinInfo), ...custom.map(([key, value]) => {
      const directory = path.join(rootDir(), "custom", safeId(value.id));
      const parsed = parseSkillInfo(directory, value);
      return { ...value, ...parsed, key, scope: "custom", bundled: false, path: undefined };
    })].sort((a, b) => `${a.type}-${a.name}`.localeCompare(`${b.type}-${b.name}`)),
    lastCheckedAt: registry.lastCheckedAt,
  };
}
function isWithin(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}
function readSkill(key) {
  const skill = listSkills().skills.find((item) => item.key === key);
  if (!skill) throw Error("Skill 不存在，请重新选择");
  const directory = skill.scope === "official"
    ? path.join(BUNDLE_DIR, skill.id) : path.join(rootDir(), "custom", safeId(skill.id));
  const content = fs.readFileSync(path.join(directory, "SKILL.md"), "utf8");
  if (Buffer.byteLength(content) > 65536) throw Error("SKILL.md 超过 64KB");
  const references = [];
  const seen = new Set();
  for (const match of content.matchAll(/\]\((references\/[^)\r\n]+\.md)\)/g)) {
    const relative = match[1];
    if (seen.has(relative) || references.length >= 8) continue;
    seen.add(relative);
    const file = path.resolve(directory, relative);
    if (!isWithin(path.join(directory, "references"), file)) continue;
    if (!fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink()) continue;
    if (fs.statSync(file).size > 32768) continue;
    references.push({ path: relative, content: fs.readFileSync(file, "utf8") });
  }
  return { ok: true, skill, content, references };
}
function writingSkillRules(key = "") {
  try {
    const result = readSkill(key || "official:wechat-article-workflow");
    if (result.skill.type !== "writing") return "";
    const body = result.content.replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*/, "");
    return [body, ...result.references.map((item) => `\n【本地参考：${item.path}】\n${item.content}`)]
      .join("\n").slice(0, 24000).trim();
  } catch {
    return "";
  }
}
async function saveSkillCopy(payload) {
  const original = readSkill(String(payload.key || ""));
  const content = typeof payload.content === "string" ? payload.content : "";
  if (!content.trim() || Buffer.byteLength(content) > 65536) throw Error("Skill 内容不能为空或超过 64KB");
  if (!/^---\s*\r?\n[\s\S]*?\bname\s*:[\s\S]*?\bdescription\s*:[\s\S]*?\r?\n---/.test(content)) {
    throw Error("请保留含 name 和 description 的 YAML frontmatter");
  }
  const custom = original.skill.scope === "custom";
  const id = custom ? original.skill.id : safeId(`${original.skill.id}-${crypto.randomUUID().slice(0, 8)}`);
  const source = path.dirname(original.skill.skillPath);
  const name = String(payload.name || `${original.skill.name}${custom ? "" : "（定制）"}`).trim().slice(0, 100);
  const themeId = payload.themeId || original.skill.themeId || "auto";
  if (!THEME_IDS.includes(themeId)) throw Error("请选择受支持的本地排版主题");
  if (!custom) await copySkill(source, "custom", { ...original.skill, id, name, bundled: false });
  const destination = path.join(rootDir(), "custom", safeId(id));
  const withTheme = content.replace(/^((?:  )?theme_id\s*:).*$/m, `$1 ${themeId}`);
  const updated = /^(?:  )?theme_id\s*:/m.test(withTheme) ? withTheme
    : /^metadata\s*:\s*$/m.test(withTheme)
      ? withTheme.replace(/^metadata\s*:\s*$/m, `metadata:\n  theme_id: ${themeId}`)
      : withTheme.replace(/^(---\s*\r?\n)/, `$1metadata:\n  theme_id: ${themeId}\n`);
  await fsp.writeFile(path.join(destination, "SKILL.md"), updated, "utf8");
  const registry = readRegistry();
  registry.skills[`custom:${id}`] = { ...registry.skills[`custom:${id}`],
    name, themeId, bundled: false, scope: "custom", sourceKey: original.skill.sourceKey || original.skill.key };
  await writeRegistry(registry);
  return { ok: true, skill: listSkills().skills.find((item) => item.key === `custom:${id}`) };
}
async function restoreSkill(key) {
  const builtin = OFFICIAL_SKILLS.find((item) => key === `official:${item.id}`);
  if (!builtin) throw Error("只能恢复本地内置 Skill，定制副本保持不变");
  const registry = readRegistry();
  registry.skills[key] = { ...builtinInfo(builtin), installedAt: new Date().toISOString() };
  await writeRegistry(registry);
  return { ok: true, skill: builtinInfo(builtin) };
}
async function chooseZip() {
  const result = await dialog.showOpenDialog({
    title: "导入 Skill ZIP",
    properties: ["openFile"],
    filters: [{ name: "Skill ZIP 压缩包", extensions: ["zip"] }],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
  const zipPath = result.filePaths[0];
  if (path.extname(zipPath).toLowerCase() !== ".zip") {
    return { ok: false, error: "仅支持导入 ZIP 压缩包" };
  }
  const installed = await installZip(zipPath, "custom");
  return { ok: true, skill: installed };
}
function registerSkillIpc() {
  ipcMain.handle("skills-list", () => listSkills());
  ipcMain.handle("skills-read-rules", (_event, payload = {}) => ({
    ok: true,
    rules: writingSkillRules(String(payload.key || "")),
  }));
  ipcMain.handle("skills-check", async () => checkOfficialSkills(true));
  const action = (callback) => async (_event, payload = {}) => {
    try { return await callback(payload); }
    catch (error) { return { ok: false, error: error.message || String(error) }; }
  };
  ipcMain.handle("skills-read", action((payload) => readSkill(String(payload.key || ""))));
  ipcMain.handle("skills-save-copy", action(saveSkillCopy));
  ipcMain.handle("skills-restore", action((payload) => restoreSkill(String(payload.key || ""))));
  ipcMain.handle("skills-import-zip", async () => {
    try {
      return await chooseZip();
    } catch (error) {
      return { ok: false, error: error.message || String(error) };
    }
  });
  ipcMain.handle("skills-open-dir", async () => {
    await fsp.mkdir(rootDir(), { recursive: true });
    const error = await shell.openPath(rootDir());
    return { ok: !error, error: error || "" };
  });
  ipcMain.handle("skills-remove", async (_event, payload = {}) => {
    const key = String(payload.key || "");
    if (!key.startsWith("custom:")) return { ok: false, error: "只能删除自定义 Skill" };
    const registry = readRegistry();
    if (!registry.skills[key]) return { ok: false, error: "Skill 不存在" };
    const id = registry.skills[key].id;
    const target = path.join(rootDir(), "custom", safeId(id));
    await fsp.rm(target, { recursive: true, force: true });
    delete registry.skills[key];
    await writeRegistry(registry);
    return { ok: true };
  });
}
function startSkillUpdater() {
  // One local migration on startup; no polling or network downloads.
  void checkOfficialSkills().catch((error) => console.warn(`[skills] local sync failed: ${error.message || error}`));
}

module.exports = {
  OFFICIAL_SKILLS,
  registerSkillIpc,
  startSkillUpdater,
  checkOfficialSkills,
  listSkills,
  writingSkillRules,
  readSkill,
  saveSkillCopy,
  restoreSkill,
};
