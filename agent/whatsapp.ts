// The org agent can text its user on WhatsApp: through the bridge's POST /send (whatsapp/server.ts), which finds the
// org's linked phone. Registered only when WHATSAPP_URL is set.
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

export function whatsappTools(org: string, base = process.env.WHATSAPP_URL ?? "", key = process.env.INTERNAL_API_KEY ?? "") {
  return createSdkMcpServer({
    name: "whatsapp",
    version: "0.1.0",
    tools: [
      tool("send_whatsapp",
        "Text the company's user on WhatsApp, unprompted. Use it in background work (a search) for news worth their phone: a new tender with high fit, a deadline about to close. One short message: what, why it fits, deadline, and that details are on the platform. At most one per run. Never in a chat: your reply already goes to them.",
        { text: z.string().max(1500).describe("plain markdown, a few lines") },
        async ({ text }) => {
          try {
            const res = await fetch(`${base}/send`, {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
              body: JSON.stringify({ org, text }),
              signal: AbortSignal.timeout(30_000),
            });
            const { message } = await res.json().catch(() => ({ message: `bridge ${res.status}` }));
            return { content: [{ type: "text" as const, text: message }], isError: !res.ok };
          } catch (e) {
            return { content: [{ type: "text" as const, text: `WhatsApp unreachable: ${e}` }], isError: true };
          }
        }),
    ],
  });
}
