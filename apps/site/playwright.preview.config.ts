import { defineConfig, devices } from '@playwright/test';

// The preview tests run against the static export (`pnpm run build:preview`),
// served as plain files under the same path prefix it was built for. See
// "Preview on a static host" in README.md.
const port = Number(process.env.SITE_PREVIEW_PORT ?? 3103);

/** The path prefix the export was built for. Must match `build:preview`. */
export const basePath = process.env.SITE_BASE_PATH ?? '/preview';

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

export default defineConfig({
  testDir: './tests-preview',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
    launchOptions: { executablePath },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `node scripts/serve-export.ts ${port} ${basePath}`,
    url: `http://localhost:${port}${basePath}/`,
    reuseExistingServer: false,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
