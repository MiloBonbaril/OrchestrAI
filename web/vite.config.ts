import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true,
    // shared/types.ts lives one level above web/
    fs: { allow: [".."] },
    proxy: {
      "/api": { target: "http://localhost:4317", changeOrigin: true },
    },
  },
  preview: {
    port: 4173,
    proxy: { "/api": { target: "http://localhost:4317", changeOrigin: true } },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
