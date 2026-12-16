'use strict';

const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { access, constants, mkdir, open, readFile, rename, rm, unlink, writeFile } = require('node:fs/promises');
const { PLUGIN, HELPER, validateCatalog, readApplicationId } = require('./layout.cjs');
const { isImported, importPNG, loadImport } = require('./imports.cjs');

function createQueue() {
  let tail = Promise.resolve();
  return (operation) => {
    const result = tail.then(operation);
    tail = result.catch(() => {});
    return result;
  };
}

function createManager({
  app, nativeImage, resourcesPath, run, enqueue, finder, postNotification,
  home = os.homedir(), readCatalog = readFile, checkHelper = file => access(file, constants.X_OK)
}) {
  const contents = path.dirname(resourcesPath);
  const helper = path.join(contents, 'Helpers', HELPER);
  const plugin = path.join(contents, 'PlugIns', PLUGIN, 'Contents');
  const icons = path.join(plugin, 'Resources');
  const execute = (args) => run(helper, args);
  let ids;
  let store;
  let changed;

  const importDirectory = () => path.join(store, 'Imports');
  const selection = () => path.join(store, 'selection.txt');

  function importIcon(file) {
    return ready(() => importPNG(file, importDirectory(), nativeImage));
  }

  async function ready(operation) {
    return enqueue(async () => {
      await app.whenReady();
      if (!app.isPackaged || !app.dock) {
        throw new Error('App icons require a packaged macOS Electron app with a Dock tile.');
      }
      if (!ids) {
        const catalog = validateCatalog(JSON.parse(await readCatalog(path.join(icons, 'icons.json'), 'utf8')));
        const appId = readApplicationId(await readCatalog(path.join(plugin, 'Info.plist'), 'utf8'));
        if (finder) {
          await checkHelper(helper).catch((error) => {
            throw new Error('Finder sync requires the helper; build with --finder and package it.', { cause: error });
          });
        }
        store = path.join(home, 'Library', 'Application Support', appId, 'AppIcon');
        changed = `${appId}.electron-custom-app-icon.changed`;
        ids = catalog;
      }
      return operation();
    });
  }

  async function read() {
    let file;
    try {
      file = await open(selection(), 'r');
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    }
    let id;
    try {
      const buffer = Buffer.alloc(129);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      id = buffer.toString('latin1', 0, bytesRead);
    } finally {
      await file.close();
    }
    if (ids.has(id)) return id;
    if (!isImported(id)) return null;
    try {
      await loadImport(id, importDirectory(), nativeImage);
      return id;
    } catch {
      return null;
    }
  }

  async function save(id) {
    await mkdir(store, { recursive: true, mode: 0o700 });
    const temp = path.join(store, `.selection-${randomUUID()}`);
    try {
      await writeFile(temp, id, { flag: 'wx', mode: 0o644 });
      await rename(temp, selection());
    } catch (error) {
      await unlink(temp).catch(() => {});
      throw error;
    }
    postNotification(changed, {}, true);
    await rm(path.join(store, 'finder-sync.txt'), { force: true });
  }

  async function load(id) {
    if (isImported(id)) return loadImport(id, importDirectory(), nativeImage);
    if (!ids.has(id)) throw new TypeError('Expected a packaged or imported icon ID.');
    const image = nativeImage.createFromPath(path.join(icons, `${id}.png`));
    if (image.isEmpty()) throw new Error(`Could not load the packaged ${id} icon.`);
    return image;
  }

  async function init() {
    return ready(async () => {
      const id = await read();
      if (id === null || id === 'default') return null;
      app.dock.setIcon(await load(id));
      let finderUpdated = null;
      if (finder) {
        try {
          await execute(['sync', id]);
          finderUpdated = true;
        } catch (error) {
          if (error.code === 2) finderUpdated = false;
          else if (error.code !== 3) throw error;
        }
      }
      return { id, finderUpdated };
    });
  }

  async function set(id) {
    return ready(async () => {
      const image = await load(id);
      if (!finder) {
        await save(id);
        app.dock.setIcon(image);
        return { id, finderUpdated: null };
      }
      let finderUpdated = true;
      try {
        await execute(['set', id, '--finder']);
      } catch (error) {
        if (error.code === 2) finderUpdated = false;
        else {
          if (error.killed && error.signal === 'SIGKILL' && error.code === null) {
            try {
              error.savedSelection = await read();
              if (error.savedSelection === id) app.dock.setIcon(image);
            } catch {
              // Preserve the original timeout if reconciliation fails.
            }
          }
          throw error;
        }
      }
      app.dock.setIcon(image);
      return { id, finderUpdated };
    });
  }

  const list = () => ready(() => [...ids].filter(id => id !== 'default'));
  return Object.freeze({ list, importIcon, get: () => ready(read), init, set, reset: () => set('default') });
}

module.exports = { createManager, createQueue };
