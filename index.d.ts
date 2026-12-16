/** A packaged PNG stem, an opaque imported ID, or 'default' for the app's original icon. */
export type IconID = string;

export interface IconResult {
  id: IconID;
  /** true: Finder accepted the change; false: Finder rejected it; null: not attempted. */
  finderUpdated: boolean | null;
}

export interface AppIconManager {
  /** Custom icon IDs in the packaged catalog, excluding the reserved 'default'. */
  list(): Promise<IconID[]>;
  /** Copy a trusted main-process PNG into app storage. Does not select it. */
  importIcon(absolutePath: string): Promise<IconID>;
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
