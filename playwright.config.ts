import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:18743";

export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    reducedMotion: "reduce",
  },
  webServer: {
    command: "python3 -m http.server 18743 --bind 127.0.0.1 --directory out",
    url: baseURL,
    reuseExistingServer: false,
  },
});
