import appConfig from '../../../app.json';

/**
 * Single source for the app version: app.json, the same file app.config.js
 * reads for the Android versionCode and the release tag. Never hardcode a
 * version fallback at a call site.
 */
export const APP_VERSION: string = appConfig.expo.version;
