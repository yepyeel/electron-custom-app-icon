# electron-custom-app-icon

Let users choose a Dock icon for your Electron app on macOS and keep their choice across launches.

The Electron main process changes the icon while the app runs. After the app quits, a native Swift plug-in can show the saved icon in the pinned Dock tile when macOS loads the plug-in. You can also sync the icon to Finder, but that option is off by default.

## Installation

From your Electron project root, install [electron-custom-app-icon from npm](https://www.npmjs.com/package/electron-custom-app-icon) as a **production dependency**:

```sh
npm install electron-custom-app-icon
```

- **Build:** macOS, Node.js 22.12 or later, and Xcode or the Xcode Command Line Tools.
- **Runtime:** macOS 12 or later, subject to your Electron version's minimum.
- **Distribution:** Direct distribution only. App Sandbox and Mac App Store builds are not supported.

## Upgrading from 0.2.0 to 0.3.0

- **Dock-only (default):** The existing `init()`, `list()`, `get()`, `set()`, `reset()`, and `importIcon()` signatures are unchanged. The only new manager methods are `removeImport()` and `pruneImports()`. You can leave an existing `icons/default.png` in place; the build skips it, and new projects do not need one. Run `npx electron-custom-app-icon ...` again with a fresh output directory to rebuild the Dock plug-in without the unused Finder helper.
- **Finder sync (`{ finder: true }`):** Rebuild with `--finder` and package the generated helper. If the helper is missing, `init()` and `set()` reject with an error telling you to build with `--finder` and package it.

## Usage

### 1. Prepare the icons

Supply your own images in `icons/`. The build registers each PNG directly in this directory by filename, without the extension. For example, `spring.png` becomes `spring`. With 50 custom PNGs, the picker can offer 50 choices. `default` is reserved for the app's original icon, so `default.png` is not needed; an existing one is skipped by the build.

IDs are case-sensitive and must contain 1–128 ASCII letters, digits, underscores or hyphens. Names that differ only by case, including variants of `default` like `Default.png`, are rejected. Use regular files, not symlinks. Transparent 1024 × 1024 PNGs are recommended.

| File | Purpose |
| --- | --- |
| `icons/spring.png` | Custom icon for `spring` |
| `icons/winter-2026.png` | Custom icon for `winter-2026` |

### 2. Build the native components

Replace `com.example.IconDemo` in both examples below with your packaged app's `CFBundleIdentifier` (electron-builder's `appId`).

```sh
npx electron-custom-app-icon --app-id com.example.IconDemo --icons ./icons --out ./native-icon
```

Rebuild the native components whenever icons change or when upgrading from 0.1.0. The existing `blue.png` and `purple.png` names still work. The output directory must not already exist. The default build includes Apple Silicon and Intel. For a single architecture, add `--arch arm64` or `--arch x64`. Add `--finder` only if you use `createAppIconManager({ finder: true })`; it also builds the Swift helper that Finder sync needs. Dock-only builds contain just the plug-in, so there is no extra executable to sign or notarize.

### 3. Configure electron-builder

Keep your original `.icns` file and include the native components **before signing**:

```js
// electron-builder.config.cjs — pass with --config electron-builder.config.cjs
const { electronBuilderMacOptions } = require('electron-custom-app-icon/electron-builder');

module.exports = {
  appId: 'com.example.IconDemo',
  files: ['!native-icon{,/**}', '!icons{,/**}'],
  mac: {
    icon: './assets/app.icns',
    ...electronBuilderMacOptions('./native-icon')
  }
};
```

If you already set `mac.extraFiles` or `mac.extendInfo`, merge their entries rather than replacing either setting. The output places the plug-in and its PNGs and generated `icons.json` catalog in `Contents/PlugIns/ElectronCustomAppIcon.docktileplugin`. When built with `--finder`, it also places the helper in `Contents/Helpers/electron-custom-app-icon`. Do not put them in `app.asar`.

### 4. Restore the icon at startup

Use the manager in the **main process of a packaged macOS app**. The methods wait for Electron readiness. Finish initialization before enabling your icon picker.

```js
import { createAppIconManager } from 'electron-custom-app-icon';

const appIcon = createAppIconManager();
await appIcon.init();
const choices = await appIcon.list(); // e.g. ['spring', 'winter-2026']
const selection = await appIcon.get(); // null if no valid choice is saved
```

For CommonJS, use `const { createAppIconManager } = require('electron-custom-app-icon')` and run the asynchronous calls inside an async function.

### 5. Change or reset the icon

Call one of these methods in response to a user action, not on every launch:

```js
// When the user chooses spring:
const result = await appIcon.set('spring'); // { id: 'spring', finderUpdated: null }
```

```js
// When the user chooses the original icon:
await appIcon.reset();
```

### Import a theme icon at runtime

For themes installed after packaging, resolve the file in the main process:

```js
import { app } from 'electron';
import path from 'node:path';

const file = path.join(app.getPath('userData'), 'themes', 'ocean', 'icon.png');
const id = await appIcon.importIcon(file);
await appIcon.set(id);
```

Use an absolute path to a regular PNG (no symlink, up to 8 MiB and 4096 pixels per side). The main process checks the format and decodes the image before atomically copying it to `~/Library/Application Support/<app-id>/AppIcon/Imports/`. Only the ID is saved as the selection. The Dock plug-in reads the copy, so deleting or editing the original won't change the icon.

Identical bytes reuse the same ID. Import and select again to apply edits. Keep the returned ID in your theme settings for reuse: `list()` only lists packaged icons. Resetting does not delete copies; each distinct import uses additional disk space. Rebuild the native components when upgrading the library.

### Clean up imported copies

Use `removeImport(id)` to delete a single imported copy, or `pruneImports()` to delete all unused copies. To keep inactive imports referenced by your settings, pass their IDs in `keep`:

```js
const { removed, kept } = await appIcon.pruneImports({ keep: savedThemeIconIds });
```

Pruning always preserves the persisted selection. To remove the selected import, switch icons or call `reset()` first. Both methods require imported IDs (`import:<64 lowercase hex digits>`) and ignore symlinks and unrelated files in the imports directory. They do not change the selection or delete the original PNG.

## API

| Method | Behavior |
| --- | --- |
| `list()` | Returns the packaged custom IDs, excluding `default`, for your picker. |
| `init()` | Restores a saved custom choice and returns its result. Otherwise returns `null` without writing a preference or changing Finder. |
| `importIcon(absolutePath)` | Copies a PNG and returns an opaque ID without changing the selection. |
| `removeImport(id)` | Returns `true` if an imported copy was deleted or `false` if no matching regular file exists. Rejects for a non-imported ID or the persisted selection. |
| `pruneImports({ keep } = {})` | Returns `{ removed, kept }` arrays of imported IDs. Preserves the persisted selection and any IDs in the optional `keep` iterable; rejects invalid entries before deleting anything. |
| `get()` | Returns the saved ID (including `default`), or `null` for an absent or invalid selection, including a missing or modified copy. |
| `set(id)` | Saves a packaged or imported ID, updates the running Dock tile, and returns `{ id, finderUpdated }`. |
| `reset()` | Equivalent to `set('default')`: saves `default` and restores the app's original Dock icon with `app.dock.setIcon(nativeImage.createEmpty())`. Call again to retry a failed Finder reset. |

To also update Finder, use `createAppIconManager({ finder: true })` with the user's consent. **This can affect signature verification and remove a user-set icon on reset.** See [Persistence and release checks](#persistence-and-release-checks).

`finderUpdated` is `true` if macOS accepted the change, `false` if Finder failed but the selection and running Dock update succeeded, or `null` if Finder was not attempted.

With `{ finder: true }`, a timed-out `set()` rejects even if the helper saved the selection. Check `error.savedSelection` if present, or call `get()`, before retrying.

The queue serializes operations within the main process; use Electron's single-instance lock if your app can otherwise run multiple main processes at once. If using a renderer settings screen, allow only packaged IDs through a narrow preload API, verify the IPC sender in the main process, and keep the Finder opt-in and all paths under main-process control. Never accept renderer-supplied paths.

## Signing recipes

Sign the Dock tile plug-in as a bundle, and sign the Finder helper if you ship it, before sealing the outer app. These components should not carry Electron's entitlements. Keep hardened runtime enabled for notarization.

`electron-custom-app-icon/signing` has no runtime dependencies. `getNativeSigningPaths({ finder: true })` returns paths relative to the `.app` root. `patchOsxSignOptions(opts, { finder: true })` wraps your existing `@electron/osx-sign` options: it bypasses ignore rules and overrides entitlements only for the native components, preserving the host's `optionsForFile`. With `opts.app` (or an explicit `appPath` in the second argument), it adds the plug-in bundle and optional helper to `binaries`. Set `finder: true` **only if the helper is in the packaged app**; the default is to target only the plug-in.

For the JavaScript recipes, install the public signer in your app project with `npm install --save-dev @electron/osx-sign@^2`.

### Electron Forge

Electron Packager strips `binaries` from `packagerConfig.osxSign`, so wrapping that option alone won't explicitly sign the plug-in bundle. Sign in Forge's `postPackage` hook instead, before making or notarizing the distribution. Leave `packagerConfig.osxSign` and `packagerConfig.osxNotarize` unset and pass your usual signing options to the hook. This example stages the native build from step 2 into each packaged macOS app:

```js
// forge.config.cjs
const { existsSync } = require('node:fs');
const { cp, mkdir } = require('node:fs/promises');
const path = require('node:path');
const { patchOsxSignOptions } = require('electron-custom-app-icon/signing');

const nativeDir = path.join(__dirname, 'native-icon');
const plugin = 'ElectronCustomAppIcon.docktileplugin';
const helper = 'electron-custom-app-icon';

module.exports = {
  packagerConfig: {
    name: 'IconDemo',
    appBundleId: 'com.example.IconDemo',
    extendInfo: { NSDockTilePlugIn: plugin },
    ignore: /^\/native-icon(?:\/|$)/
  },
  hooks: {
    async postPackage(_config, { outputPaths, platform }) {
      if (platform !== 'darwin') return;
      const { sign } = await import('@electron/osx-sign');
      const finder = existsSync(path.join(nativeDir, helper));
      const files = [[plugin, 'PlugIns']];
      if (finder) files.push([helper, 'Helpers']);
      for (const output of outputPaths) {
        const app = path.join(output, 'IconDemo.app');
        for (const [name, subdirectory] of files) {
          const directory = path.join(app, 'Contents', subdirectory);
          await mkdir(directory, { recursive: true });
          await cp(path.join(nativeDir, name), path.join(directory, name), { recursive: true });
        }
        await sign(patchOsxSignOptions({ app, platform: 'darwin' }, { finder }));
      }
    }
  }
};
```

The hook copies and signs the helper whenever the native build produced it, regardless of whether Finder sync is enabled at runtime. Keep any existing Packager ignore rules when adding the rule for `native-icon`. If you use custom host entitlements, pass your existing `optionsForFile` in the object alongside `app`.

### electron-builder

Add a function-valued `mac.sign` hook to your JavaScript builder config (keep the native `extraFiles` and `extendInfo` from step 3). electron-builder supplies the app path, signing identity, and per-file options for host and inherited entitlements:

```js
// Inside mac: { ... } in electron-builder.config.cjs
async sign(options) {
  const { sign } = await import('@electron/osx-sign');
  const { patchOsxSignOptions } = require('electron-custom-app-icon/signing');
  await sign(patchOsxSignOptions(options, { finder: true }));
}
```

### Manual codesign

After staging the components, sign them before the outer app. In this Bash example, `APP` is the packaged app path, `IDENTITY` is your Developer ID Application identity, and `HOST_ENTITLEMENTS` is your app's entitlements plist. Use your usual signing workflow for the other nested Electron code before sealing the app; do not use `--deep` when signing.

```bash
set -e
# Omit finder: true if there is no Finder helper in this app.
components=$(node -p "require('electron-custom-app-icon/signing').getNativeSigningPaths({ finder: true }).join('\n')")
while IFS= read -r relative; do
  codesign --force --options runtime --timestamp --sign "$IDENTITY" "$APP/$relative"
done <<< "$components"

codesign --force --options runtime --timestamp --sign "$IDENTITY" \
  --entitlements "$HOST_ENTITLEMENTS" "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
```

## Persistence and release checks

- The main process and plug-in share `~/Library/Application Support/<app-id>/AppIcon/selection.txt`. In Dock-only mode, the main process writes one ID atomically and posts a distributed notification with `systemPreferences.postNotification`, without starting a child process. With `{ finder: true }`, the helper does the same before changing Finder. The notification tells the plug-in to reread the file; the plug-in also reads it when it is loaded and falls back to the system tile for a missing, unknown, or default selection.
- With `{ finder: true }` (build with `--finder`), the helper uses `NSWorkspace.setIcon` on the app bundle. It reapplies saved **custom** choices on startup after a bundle replacement or version change, and retries failed custom changes. The Finder change requires a writable app; a reset clears **any** custom icon on the bundle, including one previously set by the user. Dock-only mode never makes Finder changes.
- Reset clears the running app's custom Dock image, so macOS shows the app's original icon with its system appearance effects (such as an `Assets.car` icon). The plug-in also shows the system tile for a `default` selection. macOS may cache the Dock or Finder image; the package does not restart the Dock, clear caches, or use private APIs.
- **Finder opt-in can break strict signature verification.** On macOS 26.6.2 (arm64), setting a Finder icon added `com.apple.FinderInfo` to an ad hoc-signed app bundle, causing `codesign --verify --deep --strict` to fail until reset. `finderUpdated: true` means macOS accepted the icon change, not that the app still passes signature verification. Keep Finder sync off if the installed app must remain verifiable; Developer ID and Gatekeeper behavior were not verified.
- Follow the [signing recipes](#signing-recipes) before your usual Developer ID notarization and stapling workflow. Verify the nested and app signatures before **and after** Finder changes. A successful signature check does not prove the OS loaded the plug-in. App Sandbox and Mac App Store builds are not supported by this package.

Verify against an installed, signed build on each supported macOS version and architecture. Start with the pinned Dock icon: select a custom icon, quit completely (not just close the window), then log out and back in without starting the app. Unpin and re-pin the quit app as a separate check. Verify first launch leaves Finder alone, rapid switching keeps the last choice, resetting clears the opted-in Finder override, and a read-only app reports Finder failure while keeping the Dock choice. Test app upgrades and check both Dock and Finder after a reset. A running app's tile, Finder, and a pinned tile for a quit app are separate checks.

## Development

Run `npm test` and `npm pack --dry-run`. On macOS, the tests build both slices and load the plug-in in a test AppKit host; this is not a substitute for verifying the pinned tile in the actual Dock.

## License

[MIT](LICENSE)
