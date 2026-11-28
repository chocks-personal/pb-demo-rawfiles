// @ts-check
const { defineConfig, devices } = require('@playwright/test');

// Set QA_BASE_URL to test a deployed site; otherwise dist/ is served locally.
const liveUrl = process.env.QA_BASE_URL;
const reportDir = process.env.QA_REPORT_DIR ?? 'reports/qa';
const port = 4173;

module.exports = defineConfig({
  testDir: 'qa',
  // Raw outputs stay out of the report folder; the HTML report copies the screenshots and traces it needs.
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ...(process.env.CI ? [['github']] : []),
    ['html', { outputFolder: `${reportDir}/html`, open: 'never' }],
    ['json', { outputFile: `${reportDir}/results.json` }],
    ['junit', { outputFile: `${reportDir}/junit.xml` }],
  ],
  use: {
    baseURL: liveUrl ?? `http://127.0.0.1:${port}`,
    screenshot: 'on',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: liveUrl
    ? undefined
    : {
        command: `node scripts/serve.js dist ${port}`,
        url: `http://127.0.0.1:${port}/index.html`,
        reuseExistingServer: !process.env.CI,
      },
});
