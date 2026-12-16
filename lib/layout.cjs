'use strict';

const PLUGIN = 'ElectronCustomAppIcon.docktileplugin';
const HELPER = 'electron-custom-app-icon';

function validateCatalog(ids) {
  const seen = new Set();
  if (!Array.isArray(ids)) throw new TypeError('Expected an array of icon IDs.');
  for (const id of ids) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
      throw new TypeError('Icon IDs must contain 1–128 ASCII letters, digits, underscores or hyphens.');
    }
    const key = id.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate icon ID: ${id}`);
    seen.add(key);
  }
  if (ids.some(id => id !== 'default' && id.toLowerCase() === 'default')) {
    throw new Error('The default icon ID is reserved and must be lowercase.');
  }
  return new Set([...ids, 'default']);
}

function checkAppId(appId) {
  if (typeof appId !== 'string' || appId.length > 200 ||
      !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?![\s\S])/.test(appId)) {
    throw new TypeError('Expected a reverse-DNS macOS application bundle identifier.');
  }
}

module.exports = { PLUGIN, HELPER, validateCatalog, checkAppId };
