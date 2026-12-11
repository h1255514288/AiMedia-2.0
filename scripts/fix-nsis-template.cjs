"use strict";

// Adapted from electron-builder (MIT); see docs/licenses/electron-builder-MIT.txt.
// https://github.com/electron-userland/electron-builder/pull/9769
// https://github.com/electron-userland/electron-builder/issues/10296
const fs = require("node:fs");
const path = require("node:path");

const unsafe = [
  "      System::Store S",
  "      # Win7 has a per-user programfiles known folder and this can be a non-default location",
  "      System::Call 'SHELL32::SHGetKnownFolderPath(g \"${FOLDERID_UserProgramFiles}\", i ${KF_FLAG_CREATE}, p 0, *p .r2)i.r1'",
  "      ${If} $1 == 0",
  "        System::Call '*$2(&w${NSIS_MAX_STRLEN} .s)'",
  "        StrCpy $0 $1",
  "        System::Call 'OLE32::CoTaskMemFree(p r2)'",
  "      ${endif}",
  "      System::Store L",
].join("\n");
const bounded = [
  "      # AIMedia: bounded UserProgramFiles copy; upstream electron-builder PR #9769.",
  "      Push $1",
  "      Push $2",
  "      StrCpy $2 0",
  "      System::Call 'SHELL32::SHGetKnownFolderPath(g \"${FOLDERID_UserProgramFiles}\", i ${KF_FLAG_CREATE}, p 0, *p .r2)i.r1'",
  "      ${If} $1 == 0",
  "        System::Call 'KERNEL32::lstrcpynW(w .r0, p r2, i ${NSIS_MAX_STRLEN})p'",
  "      ${endif}",
  "      ${If} $2 != 0",
  "        System::Call 'OLE32::CoTaskMemFree(p r2)'",
  "      ${endif}",
  "      Pop $2",
  "      Pop $1",
].join("\n");

function patchTemplate(source) {
  const normalized = source.replace(/\r\n/g, "\n");
  if (!normalized.includes("System::Call '*$2(&w${NSIS_MAX_STRLEN} .s)'")) {
    if (normalized.split(bounded).length === 2) return source;
    throw Error("NSIS template changed: review the UserProgramFiles copy before building an installer");
  }
  if (normalized.split(unsafe).length !== 2) throw Error("Unexpected NSIS template; refusing an unreviewed partial patch");
  const patched = normalized.replace(unsafe, bounded);
  return source.includes("\r\n") ? patched.replace(/\n/g, "\r\n") : patched;
}

function applyPatch() {
  let dependency;
  try { dependency = require.resolve("app-builder-lib/package.json"); }
  catch (error) { if (error.code === "MODULE_NOT_FOUND") return { skipped: true, reason: "Build dependency is not installed" }; throw error; }
  const file = path.join(path.dirname(dependency), "templates/nsis/multiUser.nsh");
  const before = fs.readFileSync(file, "utf8");
  const after = patchTemplate(before);
  if (after !== before) fs.writeFileSync(file, after, "utf8");
  return { patched: after !== before, file };
}
if (require.main === module) {
  const result = applyPatch();
  console.log(result.skipped ? result.reason : "NSIS per-user path copy is bounded" + (result.patched ? " (patch applied)" : " (already safe)"));
}
module.exports = { patchTemplate, applyPatch, unsafe, bounded };
