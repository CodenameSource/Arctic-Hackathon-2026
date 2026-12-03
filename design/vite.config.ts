import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import { creemBilling } from "./server/creem.ts"

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), creemBilling(loadEnv(mode, process.cwd(), "CREEM_"))],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
}))
