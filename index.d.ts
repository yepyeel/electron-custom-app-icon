/** A packaged PNG stem, an opaque imported ID (`import:<64-hex>`), or 'default' for the app's original icon. */
export type IconID = string;

export interface IconResult {
  id: IconID;
  /** true: Finder accepted the change; false: Finder rejected it; null: not attempted. */
  finderUpdated: boolean | null;
}

export interface PruneImportsOptions {
  /** Additional imported IDs to keep besides the currently persisted selection. */
  keep?: Iterable<IconID>;
}

export interface PruneImportsResult {
  removed: IconID[];
  kept: IconID[];
}

export interface AppIconManager {
  /** Custom icon IDs in the packaged catalog, excluding the reserved 'default'. */
  list(): Promise<IconID[]>;
  /** Copy a trusted main-process PNG into app storage. Does not select it. */
  importIcon(absolutePath: string): Promise<IconID>;
  /**
   * Remove a single imported copy. Rejects for a non-imported ID or the current selection.
   * Returns true if a regular file was deleted, false otherwise.
   */
  removeImport(id: IconID): Promise<boolean>;
  /**
   * Delete unused imported copies, preserving the persisted selection and IDs in keep.
   * Rejects if keep contains an invalid imported ID.
   */
  pruneImports(options?: PruneImportsOptions): Promise<PruneImportsResult>;
  /** The persisted selection, or null when no valid selection exists. */
  get(): Promise<IconID | null>;
  /** Restore a custom icon without creating a preference on first launch. */
  init(): Promise<IconResult | null>;
  set(id: IconID): Promise<IconResult>;
  reset(): Promise<IconResult>;
}

export function createAppIconManager(options?: {
  /** Allow setting and removing the Finder custom icon on the app bundle. Default: false. */
  finder?: boolean;
}): AppIconManager;
