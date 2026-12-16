#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { PLUGIN, HELPER, validateCatalog, checkAppId } = require('../lib/layout.cjs');

const usage = `Usage: electron-custom-app-icon --app-id com.example.App --icons ./icons --out ./native-icon [--arch universal|arm64|x64] [--finder]

Each PNG filename without its extension is a custom icon ID. default.png is not needed and is skipped. Add --finder to also build the helper required by createAppIconManager({ finder: true }).
Run on macOS with Xcode or the Xcode Command Line Tools. The output directory must not exist.`;

function run(tool, args) {
  try {
    return execFileSync(tool, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    throw new Error(error.stderr?.trim() || error.message, { cause: error });
  }
}

function build({ 'app-id': appId, icons, out, arch, finder }) {
  checkAppId(appId);
  if (!icons || !out) throw new Error(usage);
  const slices = { universal: ['arm64', 'x86_64'], arm64: ['arm64'], x64: ['x86_64'] };
  if (!Object.hasOwn(slices, arch)) throw new Error('Expected --arch universal, arm64, or x64.');
  if (process.platform !== 'darwin') throw new Error('Building the icon components requires macOS.');

  const images = fs.readdirSync(icons, { withFileTypes: true })
    .filter(entry => /\.png$/i.test(entry.name))
    .map(entry => {
      if (!entry.isFile()) throw new Error(`Expected a regular PNG file: ${entry.name}`);
      return entry.name;
    }).filter(name => name.slice(0, -4) !== 'default').sort();
  const ids = images.map(name => name.slice(0, -4));
  validateCatalog(ids);

  const source = path.join(__dirname, '..', 'native');
  const shared = path.join(source, 'Shared.swift');
  const output = path.resolve(out);
  const digest = createHash('sha256').update(appId).digest('hex');
  const principalClass = `ElectronCustomAppIconTile_${digest}`;
  const pluginModule = `AppIconTile_${digest}`;
  const sdk = run('/usr/bin/xcrun', ['--sdk', 'macosx', '--show-sdk-path']).trim();

  if (fs.existsSync(output)) throw new Error('The output directory already exists.');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const work = fs.mkdtempSync(path.join(path.dirname(output), '.app-icon-'));
  try {
    const destination = path.join(work, 'result');
    const contents = path.join(destination, PLUGIN, 'Contents');
    const resources = path.join(contents, 'Resources');
    const binaryDir = path.join(contents, 'MacOS');
    fs.mkdirSync(resources, { recursive: true });
    fs.mkdirSync(binaryDir, { recursive: true });
    for (const [index, id] of ids.entries()) {
      const imagePath = path.resolve(icons, images[index]);
      const resourcePath = path.join(resources, `${id}.png`);
      fs.copyFileSync(imagePath, resourcePath);
      if (!/^\s*format:\s*png\s*$/m.test(run('/usr/bin/sips', ['-g', 'format', resourcePath]))) {
        throw new Error(`Expected a PNG file at ${imagePath}.`);
      }
    }

    fs.writeFileSync(path.join(resources, 'icons.json'), JSON.stringify(ids));
    fs.writeFileSync(path.join(resources, 'manifest.json'),
      JSON.stringify({ version: 2, appId, icons: ids, hasHelper: Boolean(finder) }));

    const plug = path.join(work, 'IconTilePlugin.swift');
    fs.writeFileSync(plug, fs.readFileSync(path.join(source, 'IconTilePlugin.swift'), 'utf8')
      .replace('@objc(ElectronCustomAppIconTile)', `@objc(${principalClass})`));
    const plist = {
      CFBundleIdentifier: `${appId}.ElectronCustomAppIcon`,
      CFBundleName: 'ElectronCustomAppIcon',
      CFBundleExecutable: 'IconTile',
      CFBundlePackageType: 'BNDL',
      CFBundleInfoDictionaryVersion: '6.0',
      CFBundleShortVersionString: '1.0',
      CFBundleVersion: '1',
      NSPrincipalClass: principalClass,
      ElectronCustomAppIconApplicationIdentifier: appId
    };
    fs.writeFileSync(path.join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${Object.entries(plist).map(([key, value]) => `  <key>${key}</key><string>${value}</string>`).join('\n')}
</dict>
</plist>
`);

    function compile(file, swift, extraFlags = []) {
      const pieces = slices[arch].map((slice) => {
        const piece = path.join(work, `${path.basename(file)}.${slice}`);
        run('/usr/bin/xcrun', ['swiftc', '-sdk', sdk, '-target', `${slice}-apple-macos12.0`,
          '-swift-version', '5', '-O', ...extraFlags, shared, swift, '-o', piece]);
        return piece;
      });
      if (pieces.length === 1) fs.renameSync(pieces[0], file);
      else run('/usr/bin/xcrun', ['lipo', '-create', ...pieces, '-output', file]);
      fs.chmodSync(file, 0o755);
    }

    compile(path.join(binaryDir, 'IconTile'), plug,
      ['-module-name', pluginModule, '-parse-as-library', '-Xlinker', '-bundle']);
    if (finder) compile(path.join(destination, HELPER), path.join(source, 'main.swift'));
    fs.renameSync(destination, output);
    console.log(`Built macOS app icon components in ${output}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

try {
  const { values } = parseArgs({
    options: {
      'app-id': { type: 'string' },
      icons: { type: 'string' },
      out: { type: 'string' },
      arch: { type: 'string', default: 'universal' },
      finder: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h' }
    }
  });
  if (values.help) console.log(usage);
  else build(values);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
