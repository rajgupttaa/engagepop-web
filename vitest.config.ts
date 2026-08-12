import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    // The monorepo lives on an exFAT drive; macOS drops binary ._* AppleDouble
    // twins next to every file, which otherwise get collected as test files.
    exclude: ["**/._*", "**/node_modules/**"],
  },
});
