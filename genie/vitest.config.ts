import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // This package only stops a browser bundle from importing server code.
      "server-only": path.resolve(import.meta.dirname, "node_modules/server-only/empty.js"),
    },
  },
  test: { include: ["test/**/*.test.ts"], globalSetup: "test/global-setup.ts", testTimeout: 30_000, hookTimeout: 90_000 },
});
