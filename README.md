# electron-custom-app-icon

Persist a choice of `blue`, `purple`, or `default` in a directly distributed macOS Electron app. The main process updates the running Dock tile; a native Dock tile plug-in supplies the pinned tile when the app is closed, if macOS loads it. Finder synchronization is optional and off by default.

## Setup

Build on macOS with Node.js ≥22.12 and Xcode or the Xcode Command Line Tools. The native binaries target macOS 12 or newer; the consuming app must also meet its Electron version's minimum. The build defaults to universal arm64/x86_64 (`--arch arm64` and `--arch x64` are available). The package has no runtime dependencies apart from the host app's Electron.

Until a registry release, run `npm pack` in the checkout and install the resulting tarball as a **production** dependency of your Electron app. Supply three PNGs in an `icons/` directory: `blue.png` and `purple.png` for the custom choices and `default.png` for the running app's reset. A transparent 1024 × 1024 PNG per option is recommended. Keep the original application icon in the usual electron-builder `mac.icon` configuration.

From the consuming app, build the native components into a new directory. Use exactly the same `--app-id` as the packaged app's `CFBundleIdentifier` (normally electron-builder's `appId`).

```sh
npx electron-custom-app-icon --app-id com.example.IconDemo --icons ./icons --out ./native-icon
```

Merge the build output into your electron-builder configuration **before signing**:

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

If you already set `mac.extraFiles` or `mac.extendInfo`, merge their entries rather than replacing either setting. The output places the plug-in and its three PNGs in `Contents/PlugIns/ElectronCustomAppIcon.docktileplugin` and the helper in `Contents/Helpers/electron-custom-app-icon`. Do not put them in `app.asar`.

## Electron main process

```js
import { createAppIconManager } from 'electron-custom-app-icon';

const appIcon = createAppIconManager(); // or { finder: true } with the user's consent

// Wait for this before enabling the icon picker.
await appIcon.init();
const selection = await appIcon.get();
const result = await appIcon.set('purple');
await appIcon.reset();
```

CommonJS consumers can use `require('electron-custom-app-icon')` and call the methods inside an async function. All methods wait for Electron readiness and only work in a packaged macOS app's main process. Call `init()` on startup: without a saved custom choice it does nothing. It never writes a preference or clears Finder on first launch. Use `get()` to populate the picker (`null` means there is no valid selection; read errors reject the promise).

`set()` and `reset()` return `{ id, finderUpdated }`. For Finder, `true` means macOS accepted the request, `false` means Finder failed but the selection and running Dock update succeeded, and `null` means Finder was not attempted. `init()` returns the same shape when it restores a custom choice, otherwise `null`. Calling `reset()` again retries a failed Finder reset. A timed-out `set()` rejects even if the helper had time to persist the selection: inspect `error.savedSelection` if present, or call `get()`, before deciding whether to retry.

The queue serializes operations within the main process; use Electron's single-instance lock if your app can otherwise run multiple main processes at once. If using a renderer settings screen, allow only the three IDs through a narrow preload API, verify the IPC sender in the main process, and keep the Finder opt-in and all paths under main-process control. Never accept renderer-supplied paths.

## Persistence and release checks

- The helper and plug-in share `~/Library/Application Support/<app-id>/AppIcon/selection.txt`. The helper writes one ID atomically. A distributed notification tells the plug-in to reread it; the plug-in also reads it when it is loaded and falls back to the system tile for a missing, unknown, or default selection.
- With `{ finder: true }`, the helper uses `NSWorkspace.setIcon` on the app bundle. It reapplies saved **custom** choices on startup after a bundle replacement or version change, and retries failed custom changes. The Finder change requires a writable app; a reset clears **any** custom icon on the bundle, including one previously set by the user. Dock-only mode never makes Finder changes.
- Reset uses `default.png` until the running app exits. It does not replace the shipped `.icns` or reproduce the system's dynamic appearance effects. macOS may cache the Dock or Finder image; the package does not restart the Dock, clear caches, or use private APIs.
- **Finder opt-in can break strict signature verification.** On macOS 26.6.2 (arm64), setting a Finder icon added `com.apple.FinderInfo` to an ad hoc-signed app bundle, causing `codesign --verify --deep --strict` to fail until reset. `finderUpdated: true` means macOS accepted the icon change, not that the app still passes signature verification. Keep Finder sync off if the installed app must remain verifiable; Developer ID and Gatekeeper behavior were not verified.
- Sign the helper and plug-in before signing the outer app. For direct distribution, use the host app's usual Developer ID signing, notarization, and stapling workflow. Verify the nested and app signatures before **and after** Finder changes. A successful signature check does not prove the OS loaded the plug-in. App Sandbox and Mac App Store builds are not supported by this package.

Verify against an installed, signed build on each supported macOS version and architecture. Start with the pinned Dock icon: select a custom icon, quit completely (not just close the window), then log out and back in without starting the app. Unpin and re-pin the quit app as a separate check. Verify first launch leaves Finder alone, rapid switching keeps the last choice, resetting clears the opted-in Finder override, and a read-only app reports Finder failure while keeping the Dock choice. Test app upgrades and check both Dock and Finder after a reset. A running app's tile, Finder, and a pinned tile for a quit app are separate checks.

## Development

Run `npm test` and `npm pack --dry-run`. On macOS, the tests build both slices and load the plug-in in a test AppKit host; this is not a substitute for verifying the pinned tile in the actual Dock. The package is marked private until an open-source license and release are selected.
