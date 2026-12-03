/* What the org agent is doing, from GET /v1/onboarding `search`: the sidebar, the agent log and the empty tender list say the same. */
import type { Onboarding } from "./store"

export type AgentState = {
  /** Short line: sidebar and agent.log. */
  line: string
  color: string
  /** Blink and show work in progress. */
  working: boolean
  /** The search is done: the tender count can stand in for the line. */
  ok: boolean
  /** The empty tender list, when there are no tenders yet. */
  empty: { title: string; text: string }
}

/** The app palette (#80): orange for what needs you or is under way, ink for done. */
const ORANGE = "#f25410", INK = "#000114"

export function agentState(me: Onboarding, tenders: number): AgentState {
  const s = me.search
  if (!me.complete) return {
    line: "Waiting for your profile", color: ORANGE, working: false, ok: false,
    empty: { title: "Your agent is still filling your profile", text: `${me.progress.done} of ${me.progress.required} sections done. The search starts when the profile is complete.` },
  }
  if (s?.state === "offline") return {
    line: "Agent not connected", color: ORANGE, working: false, ok: false,
    empty: { title: "Your search hasn't started", text: "Your profile is complete. The search starts as soon as the agent is connected." },
  }
  if (s?.state === "unreachable") return {
    line: "Agent not answering", color: ORANGE, working: false, ok: false,
    empty: { title: "Your agent isn't answering", text: "A search started, but the agent can't be reached right now. We check again in a moment." },
  }
  if (s?.state === "failed") return {
    line: "Search failed", color: ORANGE, working: false, ok: false,
    empty: { title: "The search failed", text: s.error ? `The agent stopped: ${s.error}` : "The agent stopped before it found anything." },
  }
  if (!s || s.state === "starting") return {
    line: "Starting the search", color: ORANGE, working: true, ok: false,
    empty: { title: "Starting your first search", text: "Handing it to your agent. Matches show up here in a few minutes." },
  }
  if (s.state === "running") return {
    line: "Searching for tenders", color: ORANGE, working: true, ok: false,
    empty: { title: "Searching for tenders", text: "The first search takes a few minutes. Matches show up here." },
  }
  return {
    line: tenders ? "Up to date" : "No matches yet", color: INK, working: false, ok: true,
    empty: { title: "No matching tenders yet", text: "The last search found nothing that fits your profile. Paid plans search again every day." },
  }
}
