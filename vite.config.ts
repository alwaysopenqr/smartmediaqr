import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The app Worker: dashboard, editor, API. The scan Worker builds separately (wrangler.scan.jsonc).
export default defineConfig({
  plugins: [
    cloudflare({ configPath: "./wrangler.app.jsonc", viteEnvironment: { name: "ssr" } }),
    tailwindcss(),
    tanstackStart({ srcDirectory: "src/app" }),
    react(),
  ],
});
