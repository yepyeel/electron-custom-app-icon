'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createManager, createQueue } = require('../lib/manager.cjs');
const { validateCatalog } = require('../lib/layout.cjs');
const { electronBuilderMacOptions } = require('../electron-builder.cjs');

const appId = 'com.example.Test';
const manifest = (hasHelper = true) => JSON.stringify({ version: 2, appId, icons: ['blue', 'purple'], hasHelper });
const homes = [];
test.after(() => { for (const home of homes) fs.rmSync(home, { recursive: true, force: true }); });

function setup({ finder = false, enqueue = createQueue() } = {}) {
  const log = [];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'app-icon-home-'));
  homes.push(home);
  const store = path.join(home, 'Library', 'Application Support', appId, 'AppIcon');
  const selection = path.join(store, 'selection.txt');
  const save = (id) => {
    fs.mkdirSync(store, { recursive: true });
    fs.writeFileSync(selection, id);
  };
  const saved = () => (fs.existsSync(selection) ? fs.readFileSync(selection, 'utf8') : null);
  const dependencies = {
    readCatalog: async (file) => (file.endsWith('/ElectronCustomAppIcon.docktileplugin/Contents/Resources/manifest.json')
      ? manifest() : JSON.stringify(['blue', 'purple'])),
    app: {
      isPackaged: true,
      dock: { setIcon: (image) => log.push(['Dock', image.path.split('/').at(-1)]) },
      whenReady: async () => {}
    },
    nativeImage: {
      createFromPath: (path) => ({ path, isEmpty: () => false }),
      createEmpty: () => ({ path: 'native', isEmpty: () => true })
    },
    resourcesPath: '/Applications/Test.app/Contents/Resources',
    enqueue,
    finder,
    home,
    checkHelper: async () => {},
    readBundleId: async (file) => {
      assert.equal(file, '/Applications/Test.app/Contents/Info.plist');
      return appId;
    },
    postNotification: (name, info, immediate) => {
      assert.deepEqual([name, info, immediate], [`${appId}.electron-custom-app-icon.changed`, {}, true]);
      log.push(['notify', saved()]);
    },
    run: async (helper, args) => {
      assert.equal(helper, '/Applications/Test.app/Contents/Helpers/electron-custom-app-icon');
      log.push(args);
      if (args[0] === 'set') save(args[1]);
      return { stdout: '' };
    }
  };
  return { log, dependencies, icon: createManager(dependencies), save, saved, store };
}

test('catalog reserves default and rejects ambiguous or path-like entries', () => {
  assert.deepEqual([...validateCatalog(['spring'])], ['spring', 'default']);
  assert.deepEqual([...validateCatalog(['default', 'spring'])], ['default', 'spring']);
  assert.throws(() => validateCatalog(['Default']), /reserved/);
  assert.throws(() => validateCatalog(['default', 'Spring', 'spring']), /Duplicate/);
  for (const id of ['../file', 'bad\n', '', 'x'.repeat(129), null]) {
    assert.throws(() => validateCatalog(['default', id]), TypeError);
  }
});

test('only registered IDs can reach the helper or be restored', async () => {
  const { icon, save, log, store } = setup();
  const choices = await icon.list();
  choices.push('unknown');
  for (const id of ['unknown', 'Blue', 'constructor', {}, null]) {
    await assert.rejects(icon.set(id), TypeError);
  }
  assert.deepEqual(log, []);
  assert.equal(fs.existsSync(store), false);
  for (const stale of ['../file', 'unknown', 'blue\n', 'import:' + 'a'.repeat(64)]) {
    save(stale);
    assert.equal(await icon.get(), null);
    assert.equal(await icon.init(), null);
  }
  assert.deepEqual(log, []);
});

test('first launch and a persisted default do not write or update the running Dock', async () => {
  const { icon, log, save } = setup({ finder: true });
  assert.equal(await icon.get(), null);
  assert.equal(await icon.init(), null);
  save('default');
  assert.equal(await icon.get(), 'default');
  assert.equal(await icon.init(), null);
  assert.deepEqual(log, []);
});

test('calls across managers preserve order and a rejected call does not poison the queue', async () => {
  const { icon, log, dependencies } = setup({ finder: true });
  const second = createManager(dependencies);
  const run = dependencies.run;
  let release;
  let entered;
  const started = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const gated = createManager({
    ...dependencies,
    run: async (helper, args) => {
      if (args[1] === 'blue') {
        entered();
        await gate;
        throw new Error('helper failed');
      }
      return run(helper, args);
    }
  });
  const rejected = assert.rejects(gated.set('blue'), /helper failed/);
  const purple = icon.set('purple');
  const reset = second.reset();
  await started;
  assert.deepEqual(log, []);
  release();
  await rejected;
  assert.deepEqual(await purple, { id: 'purple', finderUpdated: true });
  assert.deepEqual(await reset, { id: 'default', finderUpdated: true });
  assert.equal(await icon.get(), 'default');
  assert.deepEqual(log, [
    ['set', 'purple', '--finder'], ['Dock', 'purple.png'],
    ['set', 'default', '--finder'], ['Dock', 'native']
  ]);
});

test('Finder failure still updates the running Dock, including on reset', async () => {
  const { dependencies, log } = setup({ finder: true });
  const icon = createManager({
    ...dependencies,
    run: async (helper, args) => {
      const result = await dependencies.run(helper, args);
      if (args[0] === 'set') throw Object.assign(new Error('Finder rejected update'), { code: 2 });
      return result;
    }
  });
  assert.deepEqual(await icon.set('blue'), { id: 'blue', finderUpdated: false });
  assert.deepEqual(await icon.reset(), { id: 'default', finderUpdated: false });
  assert.equal(await icon.get(), 'default');
  assert.deepEqual(log, [
    ['set', 'blue', '--finder'], ['Dock', 'blue.png'],
    ['set', 'default', '--finder'], ['Dock', 'native']
  ]);
});

test('initialization restores custom icon and reports whether Finder sync was attempted', async () => {
  for (const [code, finderUpdated] of [[undefined, true], [2, false], [3, null]]) {
    const { dependencies, log, save } = setup({ finder: true });
    save('purple');
    const icon = createManager({
      ...dependencies,
      run: async (helper, args) => {
        const reply = await dependencies.run(helper, args);
        if (args[0] === 'sync' && code) throw Object.assign(new Error('sync result'), { code });
        return reply;
      }
    });
    assert.deepEqual(await icon.init(), { id: 'purple', finderUpdated });
    assert.deepEqual(log, [['Dock', 'purple.png'], ['sync', 'purple']]);
  }
});

test('invalid IDs, missing PNGs and unpackaged apps never invoke the helper', async () => {
  const { icon, dependencies, log } = setup({ finder: true });
  await assert.rejects(icon.set('../not-an-icon.png'), TypeError);
  await assert.rejects(createManager({
    ...dependencies,
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) }
  }).set('blue'), /Could not load/);
  dependencies.app.isPackaged = false;
  await assert.rejects(icon.set('blue'), /packaged macOS/);
  assert.deepEqual(log, []);
});

test('a timed-out write re-reads the preference before the next call', async () => {
  for (const persisted of [true, false]) {
    const { dependencies, log } = setup({ finder: true });
    const timeout = Object.assign(new Error('timeout'), { killed: true, signal: 'SIGKILL', code: null });
    const icon = createManager({
      ...dependencies,
      run: async (helper, args) => {
        if (args[0] === 'set') {
          if (persisted) await dependencies.run(helper, args);
          throw timeout;
        }
        return dependencies.run(helper, args);
      }
    });
    await assert.rejects(icon.set('blue'), (error) => {
      assert.equal(error, timeout);
      assert.equal(error.savedSelection, persisted ? 'blue' : null);
      return true;
    });
    assert.deepEqual(log, persisted
      ? [['set', 'blue', '--finder'], ['Dock', 'blue.png']]
      : []);
  }
});

test('Dock-only mode writes atomically and notifies the plug-in without the helper', async () => {
  const { icon, log, saved, store, dependencies } = setup();
  const missing = Object.assign(new Error('missing'), { code: 'ENOENT' });
  const dockOnly = createManager({ ...dependencies, checkHelper: async () => { throw missing; } });
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(path.join(store, 'finder-sync.txt'), 'stale');
  assert.deepEqual(await dockOnly.set('blue'), { id: 'blue', finderUpdated: null });
  assert.deepEqual(fs.readdirSync(store), ['selection.txt']);
  assert.equal(fs.statSync(path.join(store, 'selection.txt')).mode & 0o777, 0o600);
  assert.deepEqual(await icon.reset(), { id: 'default', finderUpdated: null });
  assert.equal(await icon.get(), 'default');
  assert.deepEqual(log, [['notify', 'blue'], ['Dock', 'blue.png'], ['notify', 'default'], ['Dock', 'native']]);

  fs.chmodSync(store, 0o500);
  try {
    await assert.rejects(icon.set('purple'), { code: 'EACCES' });
  } finally {
    fs.chmodSync(store, 0o700);
  }
  assert.equal(saved(), 'default');
  assert.deepEqual(fs.readdirSync(store), ['selection.txt']);
  assert.equal(log.length, 4);
});

test('Finder mode requires a packaged helper before making changes', async () => {
  const { dependencies, log, saved } = setup({ finder: true });
  const icon = createManager({
    ...dependencies,
    checkHelper: async () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); }
  });
  await assert.rejects(icon.set('blue'), /build with --finder/);
  await assert.rejects(icon.init(), /build with --finder/);
  assert.equal(saved(), null);
  assert.deepEqual(log, []);
});

test('a missing or outdated manifest asks for a rebuild', async () => {
  const { dependencies } = setup();
  for (const text of ['not json', '{"version":1}', JSON.stringify({ version: 2, appId: '../x', hasHelper: false })]) {
    const icon = createManager({ ...dependencies, readCatalog: async (file) =>
      file.endsWith('manifest.json') ? text : '["default"]' });
    await assert.rejects(icon.get(), /Rebuild the native components|bundle identifier/);
  }
});

test('Finder mode rejects a build made without --finder', async () => {
  const { dependencies, log } = setup({ finder: true });
  const icon = createManager({ ...dependencies, readCatalog: async (file) =>
    file.endsWith('manifest.json') ? manifest(false) : '["blue","default"]' });
  await assert.rejects(icon.set('blue'), /build with --finder/);
  assert.deepEqual(log, []);
});

test('a plug-in copied from another app never touches that app\'s selection', async () => {
  const { dependencies, store } = setup();
  const icon = createManager({ ...dependencies, readBundleId: async () => 'com.example.Test.beta' });
  await assert.rejects(icon.set('blue'), /different app ID/);
  assert.equal(fs.existsSync(store), false);
});

test('npm entry works through ESM and packaging leaves executable components outside ASAR', async () => {
  assert.equal(typeof (await import('electron-custom-app-icon')).createAppIconManager, 'function');
  assert.equal(typeof (await import('electron-custom-app-icon/electron-builder')).electronBuilderMacOptions, 'function');
  assert.throws(() => require('electron-custom-app-icon').createAppIconManager(), /main process/);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'icon build '));
  homes.push(directory);
  const plugin = { from: path.join(directory, 'ElectronCustomAppIcon.docktileplugin'), to: 'PlugIns/ElectronCustomAppIcon.docktileplugin' };
  const extendInfo = { NSDockTilePlugIn: 'ElectronCustomAppIcon.docktileplugin' };
  assert.deepEqual(electronBuilderMacOptions(directory), { extendInfo, extraFiles: [plugin] });
  fs.writeFileSync(path.join(directory, 'electron-custom-app-icon'), '');
  assert.deepEqual(electronBuilderMacOptions(directory), { extendInfo, extraFiles: [
    plugin, { from: path.join(directory, 'electron-custom-app-icon'), to: 'Helpers/electron-custom-app-icon' }
  ] });
});

test('the app ID comes from the top-level plist dictionary', { skip: process.platform !== 'darwin' }, async () => {
  const { dependencies, saved } = setup();
  const contents = fs.mkdtempSync(path.join(os.tmpdir(), 'app-icon-plist-'));
  homes.push(contents);
  fs.writeFileSync(path.join(contents, 'Info.plist'), `<?xml version="1.0"?>
<plist version="1.0"><dict>
  <key>CFBundleDocumentTypes</key><array><dict><key>CFBundleIdentifier</key><string>com.other</string></dict></array>
  <key>Notes</key><string><![CDATA[<dict>]]></string>
  <key>CFBundleIdentifier</key><!-- main app --><string>${appId}</string>
  <key>Empty</key><dict/>
</dict></plist>`);
  const { readBundleId, ...rest } = dependencies;
  const icon = createManager({ ...rest, resourcesPath: path.join(contents, 'Resources') });
  await icon.set('blue');
  assert.equal(saved(), 'blue');
});
