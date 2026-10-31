import { defineConfig } from '@playwright/test';
import base from './playwright.config';

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: ['specs/reading-local-guest.spec.ts', 'reader-client/*.spec.ts'],
  globalTeardown: undefined,
  use: { ...base.use, baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:7004' },
});
