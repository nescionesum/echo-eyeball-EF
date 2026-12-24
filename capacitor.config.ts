import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Change appId before the first Play upload. It can never be changed afterwards.
  appId: 'com.eyeballef.lab',
  appName: 'Eyeball EF Lab',
  webDir: 'dist',
  backgroundColor: '#0a1017',
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
};
export default config;
