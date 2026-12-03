import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import { createCreemMiddleware } from "../server/creem.mts"

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(import.meta.dirname, ".."), "CREEM_")
  return {
    plugins: [react(), tailwindcss(), {
      name: "tendora-creem-billing",
      configureServer(server) {
        server.middlewares.use(createCreemMiddleware(env))
      },
      configurePreviewServer(server) {
        server.middlewares.use(createCreemMiddleware(env))
      },
    }],
    resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
    server: { fs: { allow: [import.meta.dirname] } },
  }
})
