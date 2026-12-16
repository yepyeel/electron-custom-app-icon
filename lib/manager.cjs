'use strict';

const path = require('node:path');
const { readFile } = require('node:fs/promises');
const { PLUGIN, HELPER, validateCatalog } = require('./layout.cjs');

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
    if (!ids.has(id)) throw new Error('Unexpected response from the icon helper.');
    return id;
  }

  function load(id) {
    const image = nativeImage.createFromPath(path.join(icons, `${id}.png`));
    if (image.isEmpty()) throw new Error(`Could not load the packaged ${id} icon.`);
    return image;
  }

  async function init() {
    return ready(async () => {
      const id = await read();
      if (id === null || id === 'default') return null;
      app.dock.setIcon(load(id));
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
      if (!ids.has(id)) throw new TypeError('Expected a packaged icon ID.');
      const image = load(id);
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
  return Object.freeze({ list, get: () => ready(read), init, set, reset: () => set('default') });
}

module.exports = { createManager, createQueue };
