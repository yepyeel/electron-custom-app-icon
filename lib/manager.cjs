'use strict';

const path = require('node:path');
const { readFile } = require('node:fs/promises');
const { PLUGIN, HELPER, validateCatalog } = require('./layout.cjs');
const { isImported, importPNG, loadImport, readImportSelection, removeImportFile, pruneImportFiles } = require('./imports.cjs');

function createQueue() {
  let tail = Promise.resolve();
  return (operation) => {
    const result = tail.then(operation);
    tail = result.catch(() => {});
    return result;
  };
}

function createManager({ app, nativeImage, resourcesPath, run, enqueue, finder, readCatalog = readFile }) {
  const contents = path.dirname(resourcesPath);
  const helper = path.join(contents, 'Helpers', HELPER);
  const icons = path.join(contents, 'PlugIns', PLUGIN, 'Contents', 'Resources');
  const execute = (args) => run(helper, args);
  let ids;
  let imports;

  async function importDirectory() {
    if (!imports) {
      const { stdout } = await execute(['imports']);
      const directory = stdout.replace(/\n$/, '');
      if (!path.isAbsolute(directory)) throw new Error('Invalid import directory from the icon helper.');
      imports = directory;
    }
    return imports;
  }

  function importIcon(file) {
    return ready(async () => importPNG(file, await importDirectory(), nativeImage));
  }

  function removeImport(id) {
    return ready(async () => {
      if (!isImported(id)) throw new TypeError('Expected an imported icon ID.');
      const directory = await importDirectory();
      if (await readImportSelection(directory) === id) {
        throw new Error('Cannot remove the currently selected icon.');
      }
      return removeImportFile(id, directory);
    });
  }

  function pruneImports(options = {}) {
    return ready(async () => {
      const directory = await importDirectory();
      const selection = await readImportSelection(directory);
      const protectedIds = new Set();
      if (selection !== null) protectedIds.add(selection);
      const { keep = [] } = options;
      for (const id of keep) {
        if (!isImported(id)) throw new TypeError('Expected an imported icon ID in keep.');
        protectedIds.add(id);
      }
      return pruneImportFiles(directory, protectedIds);
    });
  }

  async function ready(operation) {
    return enqueue(async () => {
      await app.whenReady();
      if (!app.isPackaged || !app.dock) {
        throw new Error('App icons require a packaged macOS Electron app with a Dock tile.');
      }
      ids ??= validateCatalog(JSON.parse(await readCatalog(path.join(icons, 'icons.json'), 'utf8')));
      return operation();
    });
  }

  async function read() {
    const { stdout } = await execute(['get']);
    const id = stdout.replace(/\n$/, '');
    if (id === '') return null;
    if (!ids.has(id) && !isImported(id)) throw new Error('Unexpected response from the icon helper.');
    return id;
  }

  async function load(id) {
    if (id === 'default') return nativeImage.createEmpty();
    if (isImported(id)) return loadImport(id, await importDirectory(), nativeImage);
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
      let finderUpdated = finder ? true : null;
      try {
        await execute(['set', id, finder ? '--finder' : '--dock-only']);
      } catch (error) {
        if (error.code === 2 && finder) finderUpdated = false;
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
  return Object.freeze({ list, importIcon, removeImport, pruneImports, get: () => ready(read), init, set, reset: () => set('default') });
}

module.exports = { createManager, createQueue };
