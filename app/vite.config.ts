import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import type { IncomingMessage } from "http"
import type { Duplex } from "stream"
import { defineConfig, loadEnv, type Connect, type Plugin } from "vite"

const ROOT = path.resolve(import.meta.dirname, "..")

type Upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean
/** The API (api/server.ts) on the app's own origin: /v1/*, /setup.md, the CREEM and Keenable webhooks and the live WebSocket (/v1/stream). Needs SUPABASE_URL and SUPABASE_SECRET_KEY in the root .env. */
async function apiMiddleware(env: Record<string, string>): Promise<{ middleware: Connect.NextHandleFunction; upgrade?: Upgrade }> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    console.warn("[crispy-tenders] SUPABASE_URL / SUPABASE_SECRET_KEY not set in .env: the API is off, the app can't log in")
    return { middleware: (_req, _res, next) => next() }
  }
  for (const [k, v] of Object.entries(env)) process.env[k] ??= v
  const { handler, upgrade } = await import(/* @vite-ignore */ path.join(ROOT, "api", "server.ts"))
  return { middleware: (req, res, next) => /^\/(v1\/|setup\.md|webhooks\/(creem|keenable)\/?)/.test(req.url ?? "") ? handler(req, res) : next(), upgrade }
}

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, ROOT, "")
  const api = await apiMiddleware(env)
  return {
    plugins: [react(), tailwindcss(), ({
      name: "crispy-tenders-api",
      configureServer(server) {
        server.middlewares.use(api.middleware)
        if (api.upgrade) server.httpServer?.on("upgrade", api.upgrade)
      },
      configurePreviewServer(server) {
        server.middlewares.use(api.middleware)
        if (api.upgrade) server.httpServer.on("upgrade", api.upgrade)
      },
    } satisfies Plugin)],
    resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
    server: { fs: { allow: [import.meta.dirname] } },
    // Deployed behind a tunnel (`vite preview`, docs: ~/tendora/DEPLOY.md on the VM): accept the public host from APP_URL.
    preview: { allowedHosts: env.APP_URL ? [new URL(env.APP_URL).hostname] : [] },
  }
})
