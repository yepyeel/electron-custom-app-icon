'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { getNativeSigningPaths, patchOsxSignOptions } = require('electron-custom-app-icon/signing');

const plugin = 'Contents/PlugIns/ElectronCustomAppIcon.docktileplugin';
const helper = 'Contents/Helpers/electron-custom-app-icon';

test('signing paths match the native packaging layout', () => {
  assert.deepEqual(getNativeSigningPaths(), [plugin]);
  assert.deepEqual(getNativeSigningPaths({ finder: true }), [plugin, helper]);
});

test('patching adds unique absolute paths without modifying caller options', () => {
  const app = path.resolve('Icon Demo.app');
  const pluginPath = path.join(app, plugin);
  const binaries = Object.freeze(['custom-binary', pluginPath]);
  const original = Object.freeze({ app, binaries, identity: 'Developer ID Application' });
  const dockOnly = patchOsxSignOptions(original);
  assert.deepEqual(dockOnly.binaries, [...binaries]);
  assert.notEqual(dockOnly.binaries, binaries);
  assert.equal(dockOnly.identity, original.identity);
  assert.deepEqual(patchOsxSignOptions(original, { finder: true }).binaries,
    [...binaries, path.join(app, helper)]);
  assert.deepEqual(patchOsxSignOptions({ app }, { appPath: 'Other.app' }).binaries,
    [path.resolve('Other.app', plugin)]);
});

test('only the requested components bypass ignore, including the plug-in executable', () => {
  const app = 'Icon Demo.app';
  const ignored = patchOsxSignOptions({ app, ignore: () => true }).ignore;
  assert.equal(ignored(path.join(app, plugin, 'Contents/MacOS/IconTile')), false);
  assert.equal(ignored(path.resolve(app, plugin)), false);
  assert.equal(ignored(path.join('Other.app', plugin)), true);
  assert.equal(ignored(path.join(app, plugin + '.other')), true);
  assert.equal(ignored(path.join(app, helper)), true);
  assert.equal(patchOsxSignOptions({ app, ignore: () => true }, { finder: true })
    .ignore(path.join(app, helper)), false);
});

test('patching without an app path preserves binaries and signer ignore matching', () => {
  const binaries = ['custom-binary'];
  const { ignore, binaries: patchedBinaries } = patchOsxSignOptions({
    binaries, ignore: ['\\.kext$', /Contents\/PlugIns/g, file => file.includes('cache')]
  });
  assert.equal(patchedBinaries, binaries);
  assert.equal(patchOsxSignOptions().binaries, undefined);
  assert.equal(ignore(path.join('Icon Demo.app', plugin)), false);
  assert.equal(ignore(path.join('Icon Demo.app', plugin, 'Contents/MacOS/IconTile')), false);
  assert.equal(ignore('Contents/PlugIns/Other.docktileplugin'), true);
  assert.equal(ignore('Contents/PlugIns/Other.docktileplugin'), true);
  assert.equal(ignore('example.kext'), true);
  assert.equal(ignore('exampleXkext'), false);
  assert.equal(ignore('cache/file'), true);
  assert.equal(ignore('Contents/MacOS/Main'), false);
  assert.equal(patchOsxSignOptions({ ignore: /\.kext$/ }).ignore('example.kext'), true);
  assert.equal(patchOsxSignOptions({ ignore: '\\.kext$' }).ignore('example.kext'), true);
});

test('native per-file options explicitly override default entitlements and preserve other settings', () => {
  const context = { platform: 'darwin' };
  const base = Object.freeze({
    entitlements: 'host.plist', entitlementsInherit: 'inherited.plist',
    hardenedRuntime: true, timestamp: 'none'
  });
  const original = {
    entitlements: 'app.plist',
    optionsForFile(file, actualContext) {
      assert.equal(actualContext, context);
      return base;
    }
  };
  const patched = patchOsxSignOptions(original, { finder: true });
  const native = { entitlements: [], hardenedRuntime: true, timestamp: 'none' };
  for (const target of [plugin, path.join(plugin, 'Contents/MacOS/IconTile'), helper]) {
    assert.deepEqual(patched.optionsForFile(path.join('Icon Demo.app', target), context), native);
  }
  assert.equal(patched.optionsForFile('Icon Demo.app', context), base);
  assert.equal(patched.entitlements, 'app.plist');
  assert.deepEqual(patchOsxSignOptions().optionsForFile(plugin), { entitlements: [] });
  assert.equal(patchOsxSignOptions(original).optionsForFile(helper, context), base);
});

test('a standalone empty ignore pattern is a no-op, matching osx-sign', () => {
  const file = 'Contents/MacOS/Main';
  assert.equal(patchOsxSignOptions({ ignore: '' }).ignore(file), false);
  assert.equal(patchOsxSignOptions({ ignore: [''] }).ignore(file), true);
});
