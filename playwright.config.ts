import { defineConfig, devices } from "@playwright/test";

const PORT = 3211;
/** Set it to run the same tests against a deployed version, such as https://replayline.vercel.app. */
const DEPLOYED = process.env.BASE_URL;
const desktop = { viewport: { width: 1440, height: 900 } };

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: DEPLOYED ?? `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    // Local runs use the installed Chrome. The pipeline installs the builds that match this version of Playwright.
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...desktop, channel: process.env.CI ? undefined : "chrome" }, testIgnore: /phone\.spec\.ts/ },
    { name: "phone", use: { ...devices["Pixel 7"], channel: process.env.CI ? undefined : "chrome" }, testMatch: /phone\.spec\.ts/ },
    ...(process.env.CI || process.env.ALL_BROWSERS
      ? [
          { name: "firefox", use: { ...devices["Desktop Firefox"], ...desktop }, testIgnore: /phone\.spec\.ts/ },
          { name: "webkit", use: { ...devices["Desktop Safari"], ...desktop }, testIgnore: /phone\.spec\.ts/ },
        ]
      : []),
  ],
  webServer: DEPLOYED ? undefined : { command: `pnpm build && pnpm start --port ${PORT}`, port: PORT, reuseExistingServer: !process.env.CI, timeout: 180_000 },
});
