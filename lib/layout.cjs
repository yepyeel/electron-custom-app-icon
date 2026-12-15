'use strict';

const PLUGIN = 'ElectronCustomAppIcon.docktileplugin';
const HELPER = 'electron-custom-app-icon';
const ICON_IDS = ['blue', 'purple', 'default'];

function checkAppId(appId) {
  if (typeof appId !== 'string' || appId.length > 200 ||
      !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?![\s\S])/.test(appId)) {
    throw new TypeError('Expected a reverse-DNS macOS application bundle identifier.');
  }
}

module.exports = { PLUGIN, HELPER, ICON_IDS, checkAppId };
