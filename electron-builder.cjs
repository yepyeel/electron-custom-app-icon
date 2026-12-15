'use strict';

const path = require('node:path');
const { PLUGIN, HELPER } = require('./lib/layout.cjs');

function electronBuilderMacOptions(buildDirectory) {
  const directory = path.resolve(buildDirectory);
  return {
    extendInfo: { NSDockTilePlugIn: PLUGIN },
    extraFiles: [
      { from: path.join(directory, PLUGIN), to: `PlugIns/${PLUGIN}` },
      { from: path.join(directory, HELPER), to: `Helpers/${HELPER}` }
    ]
  };
}

exports.electronBuilderMacOptions = electronBuilderMacOptions;
