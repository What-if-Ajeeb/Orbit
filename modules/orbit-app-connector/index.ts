// Re-export the native module. On web it resolves to
// OrbitAppConnectorModule.web.ts, on native platforms to the Expo module.
export { default } from './src/OrbitAppConnectorModule';
export * from './src/OrbitAppConnector.types';
