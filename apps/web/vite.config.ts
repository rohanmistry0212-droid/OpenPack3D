import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = process.env.OPENPACK3D_API_URL ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: api, changeOrigin: true },
      "/files": { target: api, changeOrigin: true },
    },
  },
  build: { target: "es2022", chunkSizeWarningLimit: 4000, sourcemap: true },
  worker: { format: "es" },
});
