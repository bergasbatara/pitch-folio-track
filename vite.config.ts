import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { brand } from "./src/lib/brand";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const { VITE_PUBLIC_APP_URL } = loadEnv(mode, process.cwd());
  const publicUrl = (VITE_PUBLIC_APP_URL || brand.publicUrl).replace(/\/+$/, "");
  const previewUrl = new URL(brand.previewPath, `${publicUrl}/`).href;

  return {
    server: {
      host: "::",
      port: 8080,
      hmr: {
        overlay: false,
      },
    },
    plugins: [
      react(),
      mode === "development" && componentTagger(),
      {
        name: "product-brand-metadata",
        transformIndexHtml: {
          order: "pre",
          handler: (html) => html
            .replaceAll("{{BRAND_NAME}}", brand.name)
            .replaceAll("{{BRAND_DESCRIPTION}}", brand.description)
            .replaceAll("{{BRAND_PREVIEW_URL}}", previewUrl),
        },
      } satisfies Plugin,
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
