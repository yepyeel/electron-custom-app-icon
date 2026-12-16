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
  run(process.execPath, [path.resolve(__dirname, '../bin/build.cjs'), '--app-id', bundleId,
    '--icons', assets, '--out', output]);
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
  const icon = createManager({
    app: { isPackaged: true, whenReady: async () => {}, dock: { setIcon: image => dock.push(image.id) } },
    nativeImage: { createFromPath: file => ({ id: path.basename(file, '.png'), isEmpty: () => !fs.existsSync(file) }) },
    resourcesPath: path.join(contents, 'Resources'),
    enqueue: createQueue(),
    run: async (file, args) => ({ stdout: run(file, args) })
  });
  assert.deepEqual((await icon.list()).sort(), [...ids].sort());
  for (const id of ids) {
    await icon.set(id);
    assert.equal(await icon.get(), id);
  }
  assert.deepEqual(dock, ids);
  await icon.reset();
  assert.equal(await icon.get(), 'default');
  await icon.set(longID);
  assert.equal((await icon.init()).id, longID);

  const selection = path.join(support, 'AppIcon', 'selection.txt');
  const host = path.join(__dirname, 'PluginHost.swift');
  const child = path.join(root, 'PluginHost');
  run('/usr/bin/xcrun', ['swiftc', '-swift-version', '5', host, '-o', child]);
  assert.equal(run(child, [plugin, helper]), 'plug-in rendered, observed changes, and reset');
  assert.equal(run(helper, ['get']), 'default');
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
