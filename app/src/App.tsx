import { useEffect, useRef, useState } from "react"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { loggedIn, logout } from "./api"
import { Px, Sq, Starburst, TextLink, WhatsAppLogo, waLink } from "./ds"
import { agentState } from "./search"
import { AgentCenter } from "./components/AgentCenter"
import { rememberFormSelection, useFormContext } from "./form-agent-bridge"
import { AgentDock, chatContext } from "./components/AgentDock"
import { StoreProvider, useRoute, useStore } from "./store"
import { OrgMark } from "./components/OrgMark"
import ApplicationPage from "./pages/Application"
import { Paywall } from "./pages/Billing"
import Deals from "./pages/Deals"
import Documents from "./pages/Documents"
import Profile from "./pages/Profile"
import Settings from "./pages/Settings"
import Setup from "./pages/Setup"
import Start from "./pages/Start"
import TenderPage from "./pages/Tender"
import Tenders from "./pages/Tenders"
import "./crispy-tenders.css"
import "./app.css"

const NAV = [["/", "Tenders", "globe"], ["/deals", "Deals", "stack"], ["/documents", "Documents", "folder"], ["/profile", "Profile", "doc"], ["/settings", "Settings", "gear"]] as const

function Shell({ path, children }: { path: string; children: React.ReactNode }) {
  const { deals, tenders, me, ready, error, errorCode, gate } = useStore()
  const [chatOpen, setChatOpen] = useState(false)
  const context = chatContext(path, tenders)
  const mounted = useFormContext(context.page === "document" ? context.tender : undefined)
  const pilot = me?.formChatPilot === true
  const chatEnabled = context.page === "document"
    ? (!!mounted || !!context.original) && (pilot || me?.supportedFormChat === true)
    : pilot || me?.chatDockRollout === true
  useEffect(() => { if (!chatEnabled) setChatOpen(false) }, [chatEnabled])
  const opener = useRef<HTMLButtonElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  useEffect(() => {
    const measure = () => {
      const element = sidebar.current
      if (!element || element.offsetHeight >= 120) return
      shell.current?.style.setProperty("--ct-nav-bottom", Math.max(0, element.getBoundingClientRect().bottom) + "px")
    }
    const observe = new ResizeObserver(measure)
    if (sidebar.current) observe.observe(sidebar.current)
    window.addEventListener("scroll", measure, { passive: true })
    return () => { observe.disconnect(); window.removeEventListener("scroll", measure) }
  }, [])
  const closeChat = () => { setChatOpen(false); requestAnimationFrame(() => opener.current?.focus({ preventScroll: true })) }

  const agent = me && agentState(me, tenders.length)
  const site = me?.org.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")
  const documentPage = /\/official-form(?:[?]|$)/.test(path)
  const current = path.endsWith("/application") ? "/deals" : path.startsWith("/tenders") ? "/" : path
  const live = deals.filter((d) => d.stage === "preparing" || d.stage === "submitted").length
  const setup = ready && !me && errorCode === "no_account"
  return (
    <div className={"td ap-shell" + (chatEnabled ? " ct-form-chat-pilot" : "") + (chatOpen && chatEnabled ? " ct-chat-open" : "") + (documentPage ? " ct-document-page" : "")} ref={shell}>
      <aside className="ap-side" ref={sidebar}>
        <a href="#/" className="td-logo ap-side-logo"><Px icon="mark" size={22} /><span>Crispy Tenders</span></a>
        {!setup && (
          <nav className="ap-side-nav" aria-label="Main">
            {NAV.map(([to, name, icon]) => (
              <a key={to} href={`#${to}`} aria-current={current === to ? "page" : undefined}>
                <Px icon={icon} size={16} accent={current === to} /><span>{name}</span>
                {to === "/deals" && live > 0 && <span className="ap-count">{live}</span>}
              </a>
            ))}
          </nav>
        )}
        <div className="ap-side-foot">
          {me && (
            <AgentCenter idle={
              <span className="inline-flex items-center gap-2">
                <Sq color={agent!.color} blink={agent!.working} />
                {agent!.line}
              </span>
            } />
          )}
          {me?.whatsapp && <a href={waLink("Hi Crispy Tenders, what's new?")} target="_blank" rel="noreferrer" className="ap-side-wa"><WhatsAppLogo size={18} />Chat on WhatsApp</a>}
          {me && (
            <a href="#/profile" className="ap-side-org">
              <OrgMark name={me.org.name} picture={me.org.picture} />
              <span><b>{me.org.name}</b><small>{site || me.org.email}</small></span>
            </a>
          )}
          <button type="button" className="ap-side-out" onClick={logout}>Log out</button>
        </div>
      </aside>
      <main className="td-frame ap-main">
        {!ready ? <div className="td-empty ap-loading"><Starburst /><b>Loading your workspace</b></div>
          : setup ? <Setup />
          : !me ? (
            <div className="td-empty ap-loading">
              <Px icon="key" size={36} /><b>Can't open your workspace</b>
              <p className="td-muted -mt-2 !text-[14px]">{error}</p>
              <TextLink onClick={logout}>Log in again</TextLink>
            </div>
          ) : <>
            {documentPage ? <div className="ct-form-shell">{children}</div> : children}<Paywall />
          </>}
      </main>
      {chatEnabled && <button type="button" ref={opener} className="ct-dock-open" hidden={chatOpen} aria-controls="agent-dock" aria-expanded={chatOpen}
        onPointerDownCapture={rememberFormSelection} onClick={() => setChatOpen(true)}><Px icon="chat" size={15} />Ask agent</button>}
      {me && chatEnabled && <AgentDock key={me.org.id} open={chatOpen} onClose={closeChat} context={context} gate={gate} attachmentsEnabled={me.tenderChatAttachments === true} />}
    </div>
  )
}

function Routes() {
  const path = useRoute()
  if (path === "/start" || !loggedIn()) return <Start />
  const official = path.match(/^\/tenders\/([\w-]+)\/official-form(?:\?(.*))?$/)
  if (official) return <Shell path={path}>
    <TenderPage key={official[1]} id={official[1]} view="official-form" formSection={new URLSearchParams(official[2]).get("section") ?? undefined} buyerOriginal={new URLSearchParams(official[2]).get("original") ?? undefined} />
  </Shell>
  const [route, query] = path.split("?")
  const tender = route.match(/^\/tenders\/([\w-]+)(?:\/(application|partners|people\/[\w-]+))?$/)
  const page = tender?.[2] === "application" ? <ApplicationPage key={tender[1]} id={tender[1]} />
    : tender ? <TenderPage key={tender[1]} id={tender[1]} view={tender[2]} showPeople={query === "view=people"} />
    : path === "/deals" ? <Deals />
    : path === "/documents" ? <Documents />
    : path === "/profile" ? <Profile />
    : path === "/settings" ? <Settings />
    : <Tenders />
  return <Shell path={path}>{page}</Shell>
}

export default function App() {
  return (
    <TooltipProvider delay={200}>
      <StoreProvider>
        <Toaster position="bottom-right" />
        <Routes />
      </StoreProvider>
    </TooltipProvider>
  )
}
