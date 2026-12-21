import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:4173";
export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        channel: process.env.LIFELOG_CHROME === "1" ? "chrome" : undefined,
      },
    },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --strictPort",
    url: baseURL,
  },
});
