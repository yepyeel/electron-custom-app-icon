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
  if (!ids.includes('default')) throw new Error('A default.png reset icon is required.');
  return new Set(ids);
}

function checkAppId(appId) {
  if (typeof appId !== 'string' || appId.length > 200 ||
      !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?![\s\S])/.test(appId)) {
    throw new TypeError('Expected a reverse-DNS macOS application bundle identifier.');
  }
}

function readApplicationId(plist) {
  const match = /<key>ElectronCustomAppIconApplicationIdentifier<\/key>\s*<string>([^<]*)<\/string>/.exec(plist);
  if (!match) throw new Error('Rebuild the Dock plug-in: its Info.plist has no application identifier.');
  checkAppId(match[1]);
  return match[1];
}

module.exports = { PLUGIN, HELPER, validateCatalog, checkAppId, readApplicationId };
