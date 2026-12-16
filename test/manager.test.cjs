'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createManager, createQueue } = require('../lib/manager.cjs');
const { validateCatalog } = require('../lib/layout.cjs');
const { electronBuilderMacOptions } = require('../electron-builder.cjs');

function setup({ finder = false, enqueue = createQueue() } = {}) {
  const log = [];
  let saved = null;
  const dependencies = {
    readCatalog: async () => JSON.stringify(['blue', 'purple']),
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
    run: async (helper, args) => {
      assert.equal(helper, '/Applications/Test.app/Contents/Helpers/electron-custom-app-icon');
      log.push(args);
      if (args[0] === 'get') return { stdout: saved === null ? '' : `${saved}\n` };
      if (args[0] === 'set') saved = args[1];
    }
  };
  return { log, dependencies, icon: createManager(dependencies), save: (id) => { saved = id; } };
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
  const { icon, save, log } = setup();
  const choices = await icon.list();
  choices.push('unknown');
  for (const id of ['unknown', 'Blue', 'constructor', {}, null]) {
    await assert.rejects(icon.set(id), TypeError);
  }
  assert.deepEqual(log, []);
  save('../file');
  await assert.rejects(icon.init(), /Unexpected response/);
});

test('first launch and a persisted default do not write or update the running Dock', async () => {
  const { icon, log, save } = setup({ finder: true });
  assert.equal(await icon.get(), null);
  assert.equal(await icon.init(), null);
  save('default');
  assert.equal(await icon.get(), 'default');
  assert.equal(await icon.init(), null);
  assert.deepEqual(log, Array(4).fill(['get']));
});

test('calls across managers preserve order and a rejected call does not poison the queue', async () => {
  const { icon, log, dependencies } = setup();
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
  assert.deepEqual(await purple, { id: 'purple', finderUpdated: null });
  assert.deepEqual(await reset, { id: 'default', finderUpdated: null });
  assert.equal(await icon.get(), 'default');
  assert.deepEqual(log, [
    ['set', 'purple', '--dock-only'], ['Dock', 'purple.png'],
    ['set', 'default', '--dock-only'], ['Dock', 'native'], ['get']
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
    ['set', 'default', '--finder'], ['Dock', 'native'], ['get']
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
    assert.deepEqual(log, [['get'], ['Dock', 'purple.png'], ['sync', 'purple']]);
  }
});

test('invalid IDs, missing PNGs and unpackaged apps never invoke the helper', async () => {
  const { icon, dependencies, log } = setup();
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
    const { dependencies, log } = setup();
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
      ? [['set', 'blue', '--dock-only'], ['get'], ['Dock', 'blue.png']]
      : [['get']]);
  }
});

test('npm entry works through ESM and packaging leaves executable components outside ASAR', async () => {
  assert.equal(typeof (await import('electron-custom-app-icon')).createAppIconManager, 'function');
  assert.equal(typeof (await import('electron-custom-app-icon/electron-builder')).electronBuilderMacOptions, 'function');
  assert.throws(() => require('electron-custom-app-icon').createAppIconManager(), /main process/);
  const config = electronBuilderMacOptions('/tmp/icon build');
  assert.deepEqual(config, {
    extendInfo: { NSDockTilePlugIn: 'ElectronCustomAppIcon.docktileplugin' },
    extraFiles: [
      { from: '/tmp/icon build/ElectronCustomAppIcon.docktileplugin', to: 'PlugIns/ElectronCustomAppIcon.docktileplugin' },
      { from: '/tmp/icon build/electron-custom-app-icon', to: 'Helpers/electron-custom-app-icon' }
    ]
  });
});
