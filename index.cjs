'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createManager, createQueue } = require('./lib/manager.cjs');

const exec = promisify(execFile);
const enqueue = createQueue();

function createAppIconManager({ finder = false } = {}) {
  if (typeof finder !== 'boolean') throw new TypeError('finder must be a boolean.');
  if (process.platform !== 'darwin' || process.type !== 'browser') {
    throw new Error('App icons are only available in the macOS Electron main process.');
  }
  const { app, nativeImage, systemPreferences } = require('electron');
  return createManager({
    app, nativeImage, resourcesPath: process.resourcesPath, enqueue, finder,
    postNotification: (name, info, immediate) => systemPreferences.postNotification(name, info, immediate),
    run: (file, args) => exec(file, args, { timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 16384 })
  });
}

exports.createAppIconManager = createAppIconManager;
