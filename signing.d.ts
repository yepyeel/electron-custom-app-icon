export interface SigningComponentOptions {
  /** Include the optional Finder helper binary path. Default: false. */
  finder?: boolean;
}

/** Paths inside the app bundle whose signatures must not carry the host app's entitlements. */
export function getNativeSigningPaths(options?: SigningComponentOptions): string[];

type IgnoreRule = string | RegExp | ((file: string) => boolean);

interface PerFileSigningOptions {
  entitlements?: string | string[];
  entitlementsInherit?: string;
  hardenedRuntime?: boolean;
  requirements?: string;
  signatureFlags?: string | string[];
  timestamp?: string;
  additionalArguments?: string[];
}

interface SigningContext {
  platform: 'darwin' | 'mas';
}

interface PatchableOsxSignOptions {
  app?: string;
  binaries?: readonly string[];
  ignore?: IgnoreRule | readonly IgnoreRule[];
  optionsForFile?: (file: string, context: SigningContext) => PerFileSigningOptions;
}

/**
 * Returns a copy with the native components un-ignored and signed without host entitlements.
 * When appPath (or osxSignOptions.app) is known, adds absolute component paths to binaries.
 */
export function patchOsxSignOptions<T extends object>(
  osxSignOptions?: T & PatchableOsxSignOptions,
  options?: SigningComponentOptions & { appPath?: string }
): Omit<T, 'binaries' | 'ignore' | 'optionsForFile'> & {
  binaries?: string[];
  ignore: (file: string) => boolean;
  optionsForFile: (file: string, context: SigningContext) => PerFileSigningOptions;
};
