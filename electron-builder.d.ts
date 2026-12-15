/** Merge these fields into electron-builder's mac configuration before signing. */
export function electronBuilderMacOptions(buildDirectory: string): {
  extendInfo: { NSDockTilePlugIn: string };
  extraFiles: Array<{ from: string; to: string }>;
};
