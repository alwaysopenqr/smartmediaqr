import { defineConfig } from "vitest/config";

// Unit tests run in plain Node, without the app Worker's Vite plugins.
export default defineConfig({ test: { include: ["src/**/*.test.ts"], environment: "node" } });
