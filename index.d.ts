export type IconID = 'blue' | 'purple' | 'default';

export interface IconResult {
  id: IconID;
  /** true: Finder accepted the change; false: Finder rejected it; null: not attempted. */
  finderUpdated: boolean | null;
}

export interface AppIconManager {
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
