import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.henryma26.hatactic',
  appName: '星嵐浮嶼',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#091124',
    allowMixedContent: false,
  },
};

export default config;
