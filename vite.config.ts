import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build, defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

const recoveryAsset = "recovery.js";

async function bundleRecovery() {
  const result = await build({
    configFile: false,
    logLevel: "error",
    publicDir: false,
    build: {
      write: false,
      reportCompressedSize: false,
      lib: {
        entry: fileURLToPath(
          new URL("./src/recovery/main.ts", import.meta.url),
        ),
        name: "LifeLogRecovery",
        formats: ["iife"],
        fileName: () => recoveryAsset,
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!output || !("output" in output))
    throw Error("Could not build the recovery script");
  const entry = output.output.find(
    (chunk) => chunk.type === "chunk" && chunk.isEntry,
  );
  if (!entry || entry.type !== "chunk" || output.output.length !== 1)
    throw Error("Recovery must be a standalone script");
  return entry.code;
}

function recovery(): Plugin {
  return {
    name: "lifelog-recovery",
    transformIndexHtml() {
      return [
        {
          tag: "style",
          children: readFileSync(
            new URL("./src/app/recover.css", import.meta.url),
            "utf8",
          ),
          injectTo: "head",
        },
      ];
    },
    async generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: recoveryAsset,
        source: await bundleRecovery(),
      });
    },
    configureServer(server) {
      server.middlewares.use(
        "/" + recoveryAsset,
        (_request, response, next) => {
          void bundleRecovery().then((code) => {
            response.setHeader(
              "Content-Type",
              "text/javascript; charset=utf-8",
            );
            response.end(code);
          }, next);
        },
      );
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwind(),
    recovery(),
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
        theme_color: "#F5F6FA",
        background_color: "#F5F6FA",
        icons: [
          {
            src: "icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        navigateFallback: null,
        globPatterns: [
          "index.html",
          "recovery.{html,js}",
          "assets/*.{js,css}",
          "icon-192.png",
          "icon-512.png",
          "icon-maskable-512.png",
          "apple-touch-icon.png",
        ],
        ignoreURLParametersMatching: [],
        cleanupOutdatedCaches: true,
        // 新版本立刻接管并刷新，手机不会卡在已经跑不起来的旧版本上。
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
});
