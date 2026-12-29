import { defineConfig, devices } from "@playwright/test";

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://outlier:outlier_dev@127.0.0.1:5432/outlier";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  projects: [
    {
      name: "Desktop Chrome",
      use: { ...devices["Desktop Chrome"] }
    }
  ],
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry"
  },
  webServer: [
    {
      command: "pnpm --filter @outlier/api start",
      url: "http://127.0.0.1:3001/health",
      reuseExistingServer: !process.env.CI,
      env: {
        PORT: "3001",
        HOST: "127.0.0.1",
        DATABASE_URL: databaseUrl,
        REDIS_URL: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
        SESSION_SECRET: "e2e-test-session-secret",
        WEB_ORIGIN: "http://localhost:3000,http://127.0.0.1:3000",
        GROQ_API_KEY: "",
        GEMINI_API_KEY: ""
      }
    },
    {
      command: "pnpm --filter web start",
      url: "http://localhost:3000",
      reuseExistingServer: !process.env.CI,
      env: {
        NEXT_PUBLIC_API_URL: "http://localhost:3001",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000"
      }
    }
  ]
});
