import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwind(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        name: "LifeLog",
        short_name: "LifeLog",
        lang: "zh-CN",
        start_url: "./",
        scope: "./",
        display: "standalone",
        theme_color: "#24634e",
        background_color: "#fbfaf6",
        icons: [192, 512].map((n) => ({
          src: "icon-" + n + ".png",
          sizes: n + "x" + n,
          type: "image/png",
          purpose: "any maskable",
        })),
      },
      workbox: {
        navigateFallback: null,
        globPatterns: [
          "index.html",
          "assets/*.{js,css}",
          "icon-192.png",
          "icon-512.png",
        ],
        ignoreURLParametersMatching: [],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
