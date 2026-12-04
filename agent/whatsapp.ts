// The org agent can text its user on WhatsApp, or send them a visual: through the bridge's POST /send and /send-image
// (whatsapp/server.ts), which find the org's linked phone. Registered only when WHATSAPP_URL is set.
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { render, visualSchema } from "./visual.ts";

async function post(url: string, key: string, body: object) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    const { message } = await res.json().catch(() => ({ message: `bridge ${res.status}` }));
    return { content: [{ type: "text" as const, text: message }], isError: !res.ok };
  } catch (e) {
    return { content: [{ type: "text" as const, text: `WhatsApp unreachable: ${e}` }], isError: true };
  }
}

/** A text from the platform itself (a run finished, a run waits for the user), not the model. Best effort: no phone linked,
 *  no message from the user in 24 h or over the bridge's hourly limit, and it is not sent. Needs WHATSAPP_URL. */
export async function textUser(org: string, text: string, base = process.env.WHATSAPP_URL ?? "", key = process.env.INTERNAL_API_KEY ?? ""): Promise<boolean> {
  if (!base) return false;
  return !(await post(`${base}/send`, key, { org, text })).isError;
}

export function whatsappTools(org: string, base = process.env.WHATSAPP_URL ?? "", key = process.env.INTERNAL_API_KEY ?? "") {
  return createSdkMcpServer({
    name: "whatsapp",
    version: "0.1.0",
    tools: [
      tool("send_whatsapp",
        "Text the company's user on WhatsApp, unprompted. Use it in background work (a search) for news worth their phone: a new tender with high fit, a deadline about to close. One short message: what, why it fits, deadline, and that details are on the platform. At most one per run. Never in a chat: your reply already goes to them.",
        { text: z.string().max(1500).describe("plain markdown, a few lines") },
        async ({ text }) => post(`${base}/send`, key, { org, text })),
      tool("send_whatsapp_visual",
        "Send the user a picture in the Crispy Tenders design: a headline, up to 4 big numbers, and up to 8 rows. Use it when a picture says it faster than text: the pipeline (rows = tenders with country, deadline, fit, reqs), or one tender's requirements (rows = requirements, each with state). Only on WhatsApp: in a chat turn marked WhatsApp, or for news in background work. Fill it from the files; never invent numbers. Then keep your text reply to two or three lines.",
        { ...visualSchema, caption: z.string().max(900).optional().describe("a line under the picture") },
        async ({ caption, ...visual }) => {
          let png: Buffer;
          try { png = await render(visual); } catch (e) {
            return { content: [{ type: "text" as const, text: `could not draw it: ${e}` }], isError: true };
          }
          return post(`${base}/send-image`, key, { org, caption: caption ?? "", png: png.toString("base64") });
        }),
    ],
  });
}
