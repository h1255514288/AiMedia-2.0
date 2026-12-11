"use strict";

const { build, Platform, Arch } = require("electron-builder");
const path = require("node:path");
const pkg = require("../package.json");
require("./fix-nsis-template.cjs").applyPatch();

// A separate installer identity and profile keep local acceptance testing isolated.
process.env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
process.env.ELECTRON_BUILDER_CACHE ||= path.resolve(__dirname, "../.tmp-builder-cache");
build({
  targets: Platform.WINDOWS.createTarget("nsis", Arch.x64),
  publish: "never",
  config: {
    ...pkg.build,
    electronDist: path.dirname(require("electron")),
    appId: "com.wangaohui.client.localtest",
    productName: "万稿汇测试版",
    directories: { ...pkg.build.directories, output: "release-test" },
    extraMetadata: {
      ...pkg.build.extraMetadata,
      name: "wangaohui-local-test",
      productName: "万稿汇测试版",
      buildFlavor: "local-test",
      autoUpdateEnabled: false,
    },
    publish: null,
    win: { ...pkg.build.win, executableName: "aimedia-test", forceCodeSigning: false },
    nsis: {
      ...pkg.build.nsis,
      shortcutName: "万稿汇测试版",
      artifactName: "AIMedia-${version}-win-${arch}-Test-Setup.${ext}",
    },
  },
}).catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
