'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const testMetadata = { buildFlavor: 'local-test', autoUpdateEnabled: false };
const mainSource = fs.readFileSync(path.join(__dirname, '../electron/main.cjs'), 'utf8');
const updaterSource = fs.readFileSync(path.join(__dirname, '../electron/autoUpdater.cjs'), 'utf8');

function mainFixture(metadata, argv = [], paths = path.win32) {
  const events = [];
  const state = {};
  const windows = [];
  class MockBrowserWindow {
    constructor(options) {
      state.windowOptions = options; windows.push(this);
      this.webContents = { setWindowOpenHandler() {} };
    }
    static getAllWindows() { return windows; }
    on() {}
    maximize() { state.maximized = true; }
    loadFile() {}
    loadURL() {}
  }
  class MockTray { setToolTip() {} setContextMenu() {} on() {} }
  const app = {
    getPath(name) { assert.equal(name, 'appData'); return paths === path.win32 ? 'C:\\Users\\Fixture\\AppData\\Roaming' : '/fixture/app-data'; },
    setPath(name, value) { events.push('set:' + name); state[name] = value; },
    whenReady() { return { then(callback) { state.readyCallback = callback; } }; },
    on() {},
  };
  const context = {
    process: { argv: ['whg.exe', ...argv], platform: 'win32', env: { AIMEDIA_DISABLE_UPDATES: 'true', WGH_USER_DATA_DIR: 'ignored' } },
    console, __dirname: 'C:\\fixture\\electron',
    require(name) {
      if (name === 'electron') return {
        app, BrowserWindow: MockBrowserWindow, Tray: MockTray,
        screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1280, height: 800 } }) },
        nativeImage: { createFromPath: () => ({ resize() { return this; } }) },
        Menu: { buildFromTemplate: value => value }, shell: {},
      };
      if (name === 'path') return paths;
      if (name === 'fs') return { mkdirSync(directory, options) { assert.equal(options.recursive, true); events.push('mkdir'); state.mkdir = directory; } };
      if (name === '../package.json') { events.push('metadata'); return metadata; }
      if (name === './ipc.cjs') {
        events.push('require:ipc');
        return { registerIpc() { events.push('register:ipc'); state.ipcUserData = state.userData; state.ipcSessionData = state.sessionData; } };
      }
      if (name === './autoUpdater.cjs') return { initAutoUpdater() {} };
      if (name === './skill-manager.cjs') return { startSkillUpdater() {} };
      if (name === './images.cjs') return { init() {} };
      throw Error('Unexpected main dependency: ' + name);
    },
  };
  return { events, state, run: () => vm.runInNewContext(mainSource, context, { filename: 'main.cjs' }) };
}

function updaterFixture(metadata, { packaged = true, platform = 'win32' } = {}) {
  const handlers = new Map();
  const listeners = new Map();
  const timers = [];
  const calls = [];
  const app = { isPackaged: packaged, getVersion: () => '2.0.8' };
  const updater = {
    autoDownload: true, autoInstallOnAppQuit: true,
    on(name, callback) { listeners.set(name, callback); },
    setFeedURL(value) { calls.push({ type: 'feed', value }); },
    async checkForUpdates() { calls.push({ type: 'check' }); return { updateInfo: { version: '2.0.8' } }; },
    quitAndInstall() { calls.push({ type: 'install' }); },
  };
  const module = { exports: {} };
  const context = {
    module, exports: module.exports, URL, console,
    process: { platform, env: { AIMEDIA_DISABLE_UPDATES: 'true', WGH_DISABLE_UPDATES: 'true' } },
    setTimeout(callback, delay) { const timer = { callback, delay }; timers.push(timer); return timer; },
    clearTimeout() {},
    require(name) {
      if (name === 'electron') return { app, ipcMain: { handle(name, callback) { assert(!handlers.has(name)); handlers.set(name, callback); } } };
      if (name === 'electron-updater') return { autoUpdater: updater };
      if (name === '../package.json') return metadata;
      throw Error('No real network or unmocked dependencies allowed: ' + name);
    },
  };
  vm.runInNewContext(updaterSource, context, { filename: 'autoUpdater.cjs' });
  const win = { isDestroyed: () => false, webContents: { send() {} }, on() {} };
  module.exports.initAutoUpdater(win, { logger: { info() {} } });
  return { handlers, listeners, timers, calls, updater };
}

async function run() {
  for (const paths of [path.win32, path.posix]) {
    const fixture = mainFixture(testMetadata, [], paths); fixture.run();
    const expected = paths.join(paths === path.win32 ? 'C:\\Users\\Fixture\\AppData\\Roaming' : '/fixture/app-data', 'AIMedia-Local-Test');
    assert.equal(fixture.state.mkdir, expected);
    assert.equal(fixture.state.ipcUserData, expected); assert.equal(fixture.state.ipcSessionData, expected);
    for (const event of ['mkdir', 'set:userData', 'set:sessionData']) assert(fixture.events.indexOf(event) < fixture.events.indexOf('require:ipc'));
  }
  const custom = mainFixture(testMetadata, ['--wgh-user-data-dir=E:\\fixture\\isolated-profile']); custom.run();
  assert.equal(custom.state.ipcUserData, 'E:\\fixture\\isolated-profile');
  assert.equal(custom.state.ipcSessionData, custom.state.ipcUserData);
  const hidden = mainFixture(testMetadata, ['--wgh-hidden-test']); hidden.run(); hidden.state.readyCallback();
  assert.equal(hidden.state.windowOptions.show, false); assert.equal(hidden.state.maximized, undefined);
  assert.equal(hidden.state.windowOptions.webPreferences.backgroundThrottling, false);
  assert.equal(hidden.state.windowOptions.webPreferences.offscreen, true);
  const visible = mainFixture(testMetadata); visible.run(); visible.state.readyCallback();
  assert.equal(visible.state.windowOptions.show, undefined); assert.equal(visible.state.maximized, true);
  assert.equal(visible.state.windowOptions.webPreferences.backgroundThrottling, undefined);
  assert.equal(visible.state.windowOptions.webPreferences.offscreen, undefined);
  const ordinaryVisible = mainFixture({}, ['--wgh-hidden-test']); ordinaryVisible.run(); ordinaryVisible.state.readyCallback();
  assert.equal(ordinaryVisible.state.windowOptions.show, undefined); assert.equal(ordinaryVisible.state.maximized, true);
  assert.equal(ordinaryVisible.state.windowOptions.webPreferences.backgroundThrottling, undefined);
  assert.equal(ordinaryVisible.state.windowOptions.webPreferences.offscreen, undefined);
  for (const supplied of ['relative-profile', '']) {
    const invalid = mainFixture(testMetadata, ['--wgh-user-data-dir=' + supplied]);
    assert.throws(invalid.run, /绝对路径/); assert(!invalid.events.includes('require:ipc'));
  }
  for (const metadata of [{}, { buildFlavor: 'local-test' }, { autoUpdateEnabled: false }, { buildFlavor: 'release', autoUpdateEnabled: false }]) {
    const ordinary = mainFixture(metadata, ['--wgh-user-data-dir=E:\\fixture\\must-be-ignored']); ordinary.run();
    assert.equal(ordinary.state.mkdir, undefined); assert.equal(ordinary.state.ipcUserData, undefined);
  }

  for (const platform of ['win32', 'darwin']) {
    const local = updaterFixture(testMetadata, { platform });
    const result = await local.handlers.get('update-check')();
    assert.equal(result.ok, true); assert.equal(result.disabled, true); assert.equal(result.hasUpdate, false);
    assert.equal(result.currentVersion, '2.0.8'); assert.equal(result.message, '本地测试版已关闭自动更新');
    assert.equal(local.handlers.get('app-version')(), '2.0.8');
    const install = await local.handlers.get('update-install')();
    assert.equal(install.ok, false); assert.equal(install.disabled, true); assert(install.error.includes('已关闭自动更新'));
    assert.equal(local.updater.autoDownload, false); assert.equal(local.updater.autoInstallOnAppQuit, false);
    assert.equal(local.timers.length, 0); assert.equal(local.listeners.size, 0); assert.equal(local.calls.length, 0);
  }

  const ordinary = updaterFixture({});
  assert.equal(ordinary.updater.autoDownload, true); assert.equal(ordinary.updater.autoInstallOnAppQuit, true);
  assert.equal(ordinary.timers[0].delay, 30000);
  assert(ordinary.listeners.has('update-downloaded'));
  const check = await ordinary.handlers.get('update-check')();
  assert.equal(check.ok, true); assert.equal(check.hasUpdate, false); assert.equal(check.disabled, undefined);
  assert.equal(ordinary.calls.filter(call => call.type === 'check').length, 1);
  const absentDownload = await ordinary.handlers.get('update-install')(); assert.equal(absentDownload.ok, false);
  ordinary.timers[0].callback(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(ordinary.calls.filter(call => call.type === 'check').length, 2);
  assert(ordinary.timers.some(timer => timer.delay >= 15 * 60 * 1000 && timer.delay <= 30 * 60 * 1000));
  ordinary.listeners.get('update-downloaded')({ version: '2.0.9' });
  const installationTimer = ordinary.timers.find(timer => timer.delay === 5000); assert(installationTimer);
  installationTimer.callback(); assert.equal(ordinary.calls.filter(call => call.type === 'install').length, 1);

  const development = updaterFixture({}, { packaged: false });
  const skipped = await development.handlers.get('update-check')();
  assert.equal(skipped.ok, true); assert(skipped.message.includes('开发环境')); assert.equal(development.calls.length, 0);
  console.log('PASS: local-test package metadata isolates user/session paths before IPC, supports hidden testing without maximize, and disables update requests, timers and installation; ordinary release/development behavior remains covered. All VM mocks, no external requests.');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
