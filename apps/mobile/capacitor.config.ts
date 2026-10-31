import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.readingassistant.app',
  appName: 'Reading Assistant',
  webDir: '../reader-client/dist',
  server: {
    iosScheme: 'https',
  },
  plugins: {
    Browser: { presentationStyle: 'popover' },
  },
};

export default config;
