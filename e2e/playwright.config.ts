import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  // Serves the production build, the same thing users get. Run `npm run build` first.
  webServer: { command: `npm run start -w @dhagabook/web -- -p ${PORT}`, url: `http://localhost:${PORT}`, reuseExistingServer: !process.env.CI, timeout: 60_000, cwd: ".." },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // Slow phone: small screen, 4x CPU slowdown is applied in the perf spec (S8). Here: layout at 360px.
    { name: "phone", use: { ...devices["Pixel 5"] } },
  ],
});
