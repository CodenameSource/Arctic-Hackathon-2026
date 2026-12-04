/* One chat turn with the org agent from a button. It goes to the notification center (activity.ts), which shows what
   the agent does while it works; its answer shows where it was asked (`ref`), or as a toast elsewhere. */
import { api, ApiError } from "./api"
import { finish, upsert } from "./activity"
import { newTurn } from "./live"
import type { FormContext, FormChatAction } from "../../agent/form-chat-contract"

export type ChatPage = "tenders" | "tender" | "deals" | "profile" | "settings" | "application" | "buyer" | "document"
export type AgentChatContext = { page: ChatPage; tender?: string; section?: string; original?: string; draft?: FormContext }

/** `ref` ties the turn to what it is about (e.g. a requirement), so that page shows the answer in place. */
export function askAgent(text: string, label: string, ref?: string, context?: AgentChatContext, fillFromSources = false) {
  const turn = newTurn()
  upsert(turn, { kind: "turn", title: label.replace(/…$/, ""), href: window.location.hash || "#/", read: true, ...(ref ? { ref } : {}) })
  const reply = api<{ reply: string; action?: FormChatAction; autoApply?: boolean }>("/v1/agent/chat", { json: { text, turn, ...(context ? { context } : {}), ...(fillFromSources ? {fillFromSources:true} : {}) } })
  reply.then(
    (r) => finish(turn, "done", r.reply || "Done."),
    // Only an answer from the server ends the turn. A dropped request (the page reloads, the network blips) does not:
    // the agent goes on, and its answer comes through the live stream, or the turn times out (activity.ts).
    (e) => { if (e instanceof ApiError) finish(turn, "failed", e.code === "agent_offline" ? "The agent is not connected yet. Ask it on WhatsApp or in your own agent." : e.message) },
  )
  return reply
}
