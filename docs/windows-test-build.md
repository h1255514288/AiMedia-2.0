# Windows 本地测试包

在 Windows x64 上编译当前源码：

```powershell
npm ci
npm run dist:win:test
```

输出：

- `release-test/AIMedia-2.0.8-win-x64-Test-Setup.exe`：可选择安装目录的 NSIS 安装包。
- `release-test/win-unpacked/aimedia-test.exe`：直接运行的测试程序，需保留同目录全部文件。

实际版本号取自 `package.json`。此命令只构建本机文件，不上传发行版；不需要代码签名凭据。测试包使用独立应用标识、程序名及「万稿汇测试版」快捷方式，不覆盖普通版安装记录。

## 数据与更新

测试包默认把数据保存到 `%APPDATA%/AIMedia-Local-Test`，并关闭自动下载、更新检查及更新安装。程序里的版本信息仍正常显示，手动检查更新会明确返回本地测试版已关闭更新。现有普通构建的行为保持不变。

图库服务器仍是独立服务，不会随着桌面程序自动部署；连接自己的服务见 [图库服务器说明](gallery-server.md)。模型与账号配置在测试目录中重新设置，不从普通版复制密钥或登录信息。

## 打包工具下载

构建复用当前安装的 Electron，并默认使用项目 `.tmp-builder-cache` 缓存，避免系统缓存的跨磁盘重命名问题。若已经设置 `ELECTRON_BUILDER_CACHE`，则使用指定位置。

本机若连接 GitHub 下载打包工具超时，可显式选择镜像后重试；构建工具仍执行自己的校验：

```powershell
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run dist:win:test
```

## 验收

```powershell
npm run check:local-test-policy
node scripts/verify-package.cjs release-test/win-unpacked/resources/app.asar
npm run check:packaged
npm run check:packaged-all
```

`check:packaged` 启动实际 EXE，读取打包后的 `file://` 页面与真实 preload/IPC，不依赖 Vite 或模拟桥接。它检查版本、禁用更新、8 套 Skills 及参考、主要页面、36 套模板预览、任务与草稿恢复、图片落盘，以及通过本机 HTTP 图库服务完成鉴权、采集、导入和图文处理入口。

脚本仅接受带 `buildFlavor: local-test`、`autoUpdateEnabled: false` 的包。它使用独立临时用户目录，阻断渲染器外部网络请求，不调用模型或发布文章；测试图片来自脚本启动的本机清单。截图、日志及结果写入 `.tmp-package-smoke/<时间>/`，测试结束关闭自己的程序和服务。

也可对安装后的同一测试程序运行：

```powershell
node scripts/packaged-smoke-check.cjs E:\test-install\aimedia-test.exe
```

`--wgh-hidden-test` 仅对本地测试包启用离屏渲染，不改变日常打开测试版或普通版的显示方式。测试产物及私有目录不提交到仓库。

更完整的检查覆盖 37 组实际程序流程，范围与外部依赖见[完整功能验收](full-function-testing.md)。

## 首次安装路径修复

本轮真实首装复测遇到 `System.dll + 0x1581 / 0xc0000005` 崩溃，匹配上游 [issue #10296](https://github.com/electron-userland/electron-builder/issues/10296)。原模板以固定宽度读取 `SHGetKnownFolderPath` 返回的短字符串，可能越界访问。

`scripts/fix-nsis-template.cjs` 采用上游 [PR #9769](https://github.com/electron-userland/electron-builder/pull/9769) 的 `lstrcpynW` 有界复制及寄存器/内存释放处理，仅更新已核对的构建依赖模板。`postinstall`、普通 Windows 构建和测试包构建都会应用补丁；重复执行不会叠加，未知模板变更会停止构建。MIT 许可保存在 `docs/licenses/electron-builder-MIT.txt`，也进入安装包的许可目录。

```powershell
npm run check:nsis-template
```
