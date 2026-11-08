import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Same build output feeds web/PWA, Capacitor (iOS/Android) and Tauri (desktop).
export default defineConfig({
  plugins: [react()],
  base: "./", // relative asset paths so the bundle works from file:// / app schemes
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: { outDir: "dist", target: "es2020" },
});
