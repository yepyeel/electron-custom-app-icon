'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PLUGIN, HELPER } = require('./lib/layout.cjs');

function electronBuilderMacOptions(buildDirectory) {
  const directory = path.resolve(buildDirectory);
  const extraFiles = [{ from: path.join(directory, PLUGIN), to: `PlugIns/${PLUGIN}` }];
  if (fs.existsSync(path.join(directory, HELPER))) {
    extraFiles.push({ from: path.join(directory, HELPER), to: `Helpers/${HELPER}` });
  }
  return { extendInfo: { NSDockTilePlugIn: PLUGIN }, extraFiles };
}

exports.electronBuilderMacOptions = electronBuilderMacOptions;
