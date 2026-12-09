"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { patchTemplate, applyPatch, unsafe, bounded } = require("./fix-nsis-template.cjs");
for (const eol of ["\n", "\r\n"]) {
  const source = ("before\n" + unsafe + "\nafter\n").replace(/\n/g, eol);
  const patched = patchTemplate(source);
  assert(patched.includes(bounded.replace(/\n/g, eol)));
  assert.equal(patchTemplate(patched), patched, "Repeated builds must not stack patches");
  assert(patched.startsWith("before" + eol) && patched.endsWith("after" + eol));
}
assert.throws(() => patchTemplate("unknown upstream template"), /template changed/);
assert.throws(() => patchTemplate(bounded.replace('Push $1','Push changed')), /template changed/);
assert.throws(() => patchTemplate(unsafe.replace("System::Store S", "System::Store changed")), /partial patch/);
const result = applyPatch();
assert(!result.skipped, "Release checks require the installed build dependency");
const installed = fs.readFileSync(result.file, "utf8");
assert(!installed.includes("System::Call '*$2(&w${NSIS_MAX_STRLEN} .s)'"));
assert(installed.includes("lstrcpynW(w .r0, p r2, i ${NSIS_MAX_STRLEN})"));
console.log("PASS: bounded NSIS UserProgramFiles copy installed; patch is idempotent, preserves line endings and rejects unknown upstream changes.");
