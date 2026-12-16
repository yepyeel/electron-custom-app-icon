'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const { PLUGIN, HELPER } = require('../lib/layout.cjs');
const { createManager, createQueue } = require('../lib/manager.cjs');

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY1sAAAAASUVORK5CYII=',
  'base64'
);
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim();

test('invalid imports and failed publication leave no partial icons', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'imports-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'theme.png');
  const directory = path.join(root, 'Library', 'Application Support', 'ai.test.imports', 'AppIcon', 'Imports');
  const manager = createManager({
    app: { isPackaged: true, dock: {}, whenReady: async () => {} },
    resourcesPath: root, enqueue: createQueue(), home: root, readBundleId: async () => 'ai.test.imports',
    readCatalog: async file => file.endsWith('manifest.json')
      ? '{"version":2,"appId":"ai.test.imports","icons":["default"],"hasHelper":false}'
      : '["default"]',
    run: async () => assert.fail('Dock-only imports must not invoke the helper'),
    nativeImage: { createFromBuffer: bytes => ({ isEmpty: () => !bytes.equals(png) }) }
  });
  await assert.rejects(manager.set('import:../../file'), TypeError);
  await assert.rejects(manager.importIcon('relative.png'), TypeError);
  const corrupt = Buffer.from(png);
  corrupt[40] ^= 1;
  for (const bytes of [Buffer.alloc(64), png.subarray(0, 45), corrupt]) {
    fs.writeFileSync(source, bytes);
    await assert.rejects(manager.importIcon(source), /PNG/);
  }
  assert.equal(fs.existsSync(directory), false);
  fs.writeFileSync(source, png);
  const id = await manager.importIcon(source);
  const name = id.slice(7) + '.png';
  fs.unlinkSync(path.join(directory, name));
  fs.mkdirSync(path.join(directory, name));
  await assert.rejects(manager.importIcon(source), { code: 'EISDIR' });
  assert.deepEqual(fs.readdirSync(directory), [name]);
});

test('import cleanup validates IDs before deletion and ignores non-regular or unrelated entries', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'import-cleanup-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = path.join(root, 'Library', 'Application Support', 'ai.test.cleanup', 'AppIcon');
  const directory = path.join(store, 'Imports');
  const selection = path.join(store, 'selection.txt');
  const manager = createManager({
    app: { isPackaged: true, dock: {}, whenReady: async () => {} },
    resourcesPath: root, enqueue: createQueue(), home: root, readBundleId: async () => 'ai.test.cleanup',
    readCatalog: async file => file.endsWith('manifest.json')
      ? '{"version":2,"appId":"ai.test.cleanup","icons":["default","spring"],"hasHelper":false}'
      : '["default","spring"]',
    run: async () => assert.fail('Dock-only cleanup must not invoke the helper')
  });
  const name = digit => digit.repeat(64) + '.png';
  const id = digit => 'import:' + digit.repeat(64);
  const file = digit => path.join(directory, name(digit));
  assert.equal(await manager.removeImport(id('a')), false);
  assert.deepEqual(await manager.pruneImports(), { removed: [], kept: [] });
  for (const invalid of ['default', 'spring', 'import:../../file', id('A'), id('a') + '\n', 1]) {
    await assert.rejects(manager.removeImport(invalid), TypeError);
  }

  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, name('a')), png);
  fs.mkdirSync(store, { recursive: true });
  fs.symlinkSync(outside, directory, 'dir');
  await assert.rejects(manager.removeImport(id('a')), /Invalid icon import directory/);
  await assert.rejects(manager.pruneImports(), /Invalid icon import directory/);
  assert.deepEqual(fs.readdirSync(outside), [name('a')]);
  fs.unlinkSync(directory);

  fs.mkdirSync(directory);
  fs.writeFileSync(file('a'), 'modified selected copy');
  fs.writeFileSync(file('b'), png);
  fs.writeFileSync(file('c'), png);
  fs.writeFileSync(file('F'), png);
  fs.writeFileSync(file('e') + '\n', png);
  fs.writeFileSync(path.join(directory, 'notes.txt'), 'unrelated');
  fs.symlinkSync(path.join(outside, name('a')), file('d'));
  fs.mkdirSync(file('e'));
  fs.writeFileSync(selection, id('a'));
  const original = fs.readdirSync(directory);
  await assert.rejects(manager.pruneImports({ keep: [id('b'), 'spring'] }), TypeError);
  await assert.rejects(manager.removeImport(id('a')), { message: 'Cannot remove the currently selected icon.' });
  for (const digit of ['d', 'e', 'f']) assert.equal(await manager.removeImport(id(digit)), false);
  assert.deepEqual(fs.readdirSync(directory), original);

  const result = await manager.pruneImports({ keep: new Set([id('b'), id('0'), id('d')]) });
  assert.deepEqual(result.removed, [id('c')]);
  assert.deepEqual(result.kept.sort(), [id('a'), id('b')]);
  assert.deepEqual(fs.readdirSync(directory), original.filter(entry => entry !== name('c')));
  assert.equal(await manager.removeImport(id('b')), true);
  assert.equal(await manager.removeImport(id('b')), false);
  assert.equal(fs.readFileSync(selection, 'utf8'), id('a'));
});

test('macOS universal components load and share a validated, atomic preference', {
  skip: process.platform !== 'darwin',
}, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'app icon native '));
  const bundleId = `ai.test.icon-${randomUUID()}`;
  const support = path.join(os.homedir(), 'Library', 'Application Support', bundleId);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.after(() => fs.rmSync(support, { recursive: true, force: true }));
  const assets = path.join(root, 'images');
  fs.mkdirSync(assets);
  const longID = 'x'.repeat(128);
  const ids = ['spring', 'spring-macos', longID, ...Array.from({ length: 47 }, (_, i) => `theme-${i}`)];
  for (const id of [...ids, 'default']) fs.writeFileSync(path.join(assets, `${id}.png`), png);
  run('/usr/bin/sips', ['-z', '4', '4', path.join(assets, 'spring-macos.png')]);
  fs.writeFileSync(path.join(assets, 'notes.txt'), 'ignored');

  const output = path.join(root, 'output');
  const build = path.resolve(__dirname, '../bin/build.cjs');
  run(process.execPath, [build, '--app-id', bundleId, '--icons', assets, '--out', output, '--finder']);
  const dockOnly = path.join(root, 'dock-only');
  run(process.execPath, [build, '--app-id', bundleId, '--icons', assets, '--out', dockOnly,
    '--arch', process.arch === 'arm64' ? 'arm64' : 'x64']);
  assert.deepEqual(fs.readdirSync(dockOnly), [PLUGIN]);
  const manifestOf = dir => JSON.parse(fs.readFileSync(path.join(dir, PLUGIN, 'Contents', 'Resources', 'manifest.json')));
  const catalog = JSON.parse(fs.readFileSync(path.join(dockOnly, PLUGIN, 'Contents', 'Resources', 'icons.json')));
  assert.deepEqual(manifestOf(dockOnly), { version: 2, appId: bundleId, icons: catalog, hasHelper: false });
  assert.equal(manifestOf(output).hasHelper, true);
  const contents = path.join(root, 'Fixture.app', 'Contents');
  const plugin = path.join(contents, 'PlugIns', PLUGIN);
  const helper = path.join(contents, 'Helpers', HELPER);
  fs.mkdirSync(path.dirname(plugin), { recursive: true });
  fs.mkdirSync(path.dirname(helper), { recursive: true });
  fs.renameSync(path.join(output, PLUGIN), plugin);
  fs.renameSync(path.join(output, HELPER), helper);

  const pluginExecutable = path.join(plugin, 'Contents', 'MacOS', 'IconTile');
  for (const executable of [pluginExecutable, helper]) {
    assert.deepEqual(new Set(run('/usr/bin/lipo', ['-archs', executable]).split(/\s+/)),
      new Set(['arm64', 'x86_64']));
  }
  run('/usr/bin/codesign', ['--force', '--sign', '-', plugin]);
  run('/usr/bin/codesign', ['--verify', '--strict', plugin]);
  const plist = path.join(contents, 'Info.plist');
  function writePlist(appId = bundleId) {
    fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${appId}</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>NSDockTilePlugIn</key><string>${PLUGIN}</string>
</dict></plist>`);
    run('/usr/bin/plutil', ['-convert', 'binary1', plist]);
  }
  writePlist();
  assert.equal(run(helper, ['get']), '');
  assert.equal(fs.existsSync(support), false);
  assert.equal(spawnSync(helper, ['set', '../other.png', '--dock-only']).status, 64);
  assert.equal(fs.existsSync(support), false);
  assert.equal(spawnSync(helper, ['set', 'blue', '--dock-only']).status, 64);
  const dock = [];
  const notifications = [];
  const changed = `${bundleId}.electron-custom-app-icon.changed`;
  const icon = createManager({
    postNotification: (...args) => notifications.push(args),
    app: { isPackaged: true, whenReady: async () => {}, dock: { setIcon: image => dock.push(image.id) } },
    nativeImage: {
      createFromPath: file => ({ id: path.basename(file, '.png'), isEmpty: () => !fs.existsSync(file) }),
      createFromBuffer: bytes => ({ id: 'imported', isEmpty: () => !bytes.length }),
      createEmpty: () => ({ id: 'native', isEmpty: () => true })
    },
    resourcesPath: path.join(contents, 'Resources'),
    enqueue: createQueue(),
    run: async () => assert.fail('Dock-only mode must not invoke the helper')
  });
  assert.deepEqual((await icon.list()).sort(), [...ids].sort());
  for (const id of ids) {
    await icon.set(id);
    assert.equal(await icon.get(), id);
  }
  assert.deepEqual(dock, ids);
  assert.deepEqual(notifications, ids.map(() => [changed, {}, true]));
  assert.equal(run(helper, ['get']), ids.at(-1));
  const resources = path.join(plugin, 'Contents', 'Resources');
  assert.equal(fs.existsSync(path.join(resources, 'default.png')), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(resources, 'icons.json'), 'utf8')).includes('default'), false);
  await icon.reset();
  assert.equal(await icon.get(), 'default');
  assert.equal(dock.at(-1), 'native');
  await icon.set(longID);
  assert.equal((await icon.init()).id, longID);

  const spare = await icon.importIcon(path.join(assets, 'spring-macos.png'));
  const source = path.join(root, 'theme icon.png');
  run('/usr/bin/sips', ['-z', '7', '7', path.join(assets, 'spring.png'), '--out', source]);
  const imported = await icon.importIcon(source);
  assert.match(imported, /^import:[a-f0-9]{64}$/);
  assert.equal(await icon.importIcon(source), imported);
  assert.equal(await icon.get(), longID);
  assert.equal((await icon.list()).length, 50);
  fs.unlinkSync(source);
  const pendingImport = icon.importIcon(path.join(assets, 'spring.png'));
  const pendingSet = icon.set(imported);
  const pendingRemoval = assert.rejects(icon.removeImport(imported), /Cannot remove the currently selected icon/);
  const pendingPrune = icon.pruneImports();
  const extra = await pendingImport;
  await pendingSet;
  await pendingRemoval;
  const { kept, removed } = await pendingPrune;
  assert.deepEqual(kept, [imported]);
  assert.deepEqual(removed.sort(), [spare, extra].sort());
  const copies = path.join(support, 'AppIcon', 'Imports');
  assert.deepEqual(fs.readdirSync(copies), [imported.slice(7) + '.png']);
  assert.equal((await icon.init()).id, imported);
  assert.equal(dock.at(-1), 'imported');
  const selection = path.join(support, 'AppIcon', 'selection.txt');
  assert.equal(fs.readFileSync(selection, 'utf8'), imported);
  const host = path.join(__dirname, 'PluginHost.swift');
  const child = path.join(root, 'PluginHost');
  run('/usr/bin/xcrun', ['swiftc', '-swift-version', '5', host, '-o', child]);
  assert.equal(run(child, [plugin, helper, selection, changed]), 'plug-in rendered, observed changes, and reset');
  assert.equal(run(helper, ['get']), 'default');
  const copy = path.join(support, 'AppIcon', 'Imports', imported.slice(7) + '.png');
  await icon.set(imported);
  fs.writeFileSync(copy, png);
  assert.equal(await icon.get(), null);
  await assert.rejects(icon.set(imported), /contents changed/);
  fs.unlinkSync(copy);
  assert.equal(await icon.init(), null);
  assert.equal(spawnSync(helper, ['set', imported, '--dock-only']).status, 64);
  await icon.reset();
  for (const stale of ['purple', 'spring\n', longID + 'x']) {
    fs.writeFileSync(selection, stale);
    assert.equal(await icon.get(), null);
  }
  fs.chmodSync(selection, 0);
  assert.equal(spawnSync(helper, ['get']).status, 74);
  fs.chmodSync(selection, 0o600);
  writePlist('ai.test.wrong');
  assert.equal(spawnSync(helper, ['get']).status, 65);
});
