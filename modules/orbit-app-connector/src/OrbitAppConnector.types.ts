/** One launchable app as reported by Android's PackageManager. */
export type InstalledAppRecord = {
  packageName: string;
  appName: string;
  category: string;
  actions: string[];
  iconUri: string | null;
  systemApp: boolean;
};

export type IntentResolutionRecord = {
  packageName: string;
  activityName: string;
  label: string;
  opened?: boolean;
};

export type AppConnectorError = {
  code: string;
  message: string;
};

export type AppConnectorEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: AppConnectorError };

export type InstalledAppsPayload = {
  apps: InstalledAppRecord[];
};

export type AccessibilityPayload = {
  available: boolean;
};

export type OpenSettingsPayload = {
  opened: boolean;
};
