import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv, type Connect, type Plugin } from "vite"
import { createCreemMiddleware } from "../server/creem.mts"

const ROOT = path.resolve(import.meta.dirname, "..")

/** The API (api/server.ts) on the app's own origin: /v1/* and /setup.md. Needs SUPABASE_URL and SUPABASE_SECRET_KEY in the root .env. */
async function apiMiddleware(env: Record<string, string>): Promise<Connect.NextHandleFunction> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    console.warn("[crispy-tenders] SUPABASE_URL / SUPABASE_SECRET_KEY not set in .env: the API is off, the app can't log in")
    return (_req, _res, next) => next()
  }
  for (const [k, v] of Object.entries(env)) process.env[k] ??= v
  const { handler } = await import(/* @vite-ignore */ path.join(ROOT, "api", "server.ts"))
  return (req, res, next) => /^\/(v1\/|setup\.md)/.test(req.url ?? "") ? handler(req, res) : next()
}

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, ROOT, "")
  const api = await apiMiddleware(env)
  return {
    plugins: [react(), tailwindcss(), ({
      name: "crispy-tenders-api-and-billing",
      configureServer(server) {
        server.middlewares.use(api)
        server.middlewares.use(createCreemMiddleware(env))
      },
      configurePreviewServer(server) {
        server.middlewares.use(api)
        server.middlewares.use(createCreemMiddleware(env))
      },
    } satisfies Plugin)],
    resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
    server: { fs: { allow: [import.meta.dirname] } },
  }
})
