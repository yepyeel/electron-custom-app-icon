'use strict';

const path = require('node:path');
const { PLUGIN, HELPER } = require('./lib/layout.cjs');

function getNativeSigningPaths({ finder = false } = {}) {
  const paths = [`Contents/PlugIns/${PLUGIN}`];
  if (finder) paths.push(`Contents/Helpers/${HELPER}`);
  return paths;
}

function patchOsxSignOptions(osxSignOptions = {}, { finder, appPath } = {}) {
  const relativePaths = getNativeSigningPaths({ finder });
  const app = appPath || osxSignOptions.app;
  const absolutePaths = app ? relativePaths.map(relative => path.resolve(app, relative)) : [];
  const nativePaths = app ? absolutePaths : relativePaths.map(relative => path.sep + path.normalize(relative));
  const { binaries = [], ignore, optionsForFile } = osxSignOptions;
  const ignoreRules = ignore == null ? [] : Array.isArray(ignore) ? ignore : [ignore];

  function isTarget(file) {
    const candidate = path.resolve(file);
    return nativePaths.some(native => app
      ? candidate === native || candidate.startsWith(native + path.sep)
      : candidate.endsWith(native) || candidate.includes(native + path.sep));
  }

  return {
    ...osxSignOptions,
    ...(app ? { binaries: [...new Set([...binaries, ...absolutePaths])] } : {}),
    ignore(file) {
      return !isTarget(file) && ignoreRules.some(rule =>
        typeof rule === 'function' ? rule(file) : file.match(rule));
    },
    optionsForFile(file, ...context) {
      const base = optionsForFile ? optionsForFile(file, ...context) : {};
      if (!isTarget(file)) return base;
      const options = { ...base, entitlements: [] };
      delete options.entitlementsInherit;
      return options;
    }
  };
}

exports.getNativeSigningPaths = getNativeSigningPaths;
exports.patchOsxSignOptions = patchOsxSignOptions;
