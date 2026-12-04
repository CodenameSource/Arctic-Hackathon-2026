import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { loggedIn, logout } from "./api"
import { Px, Sq, Starburst, TextLink, WhatsAppLogo, waLink } from "./ds"
import { isClosed } from "./tenders"
import { agentState } from "./search"
import { StoreProvider, useRoute, useStore } from "./store"
import { OrgMark } from "./components/OrgMark"
import ApplicationPage from "./pages/Application"
import { Paywall } from "./pages/Billing"
import Deals from "./pages/Deals"
import Profile from "./pages/Profile"
import Settings from "./pages/Settings"
import Setup from "./pages/Setup"
import Start from "./pages/Start"
import TenderPage from "./pages/Tender"
import Tenders from "./pages/Tenders"
import "./crispy-tenders.css"
import "./app.css"

const NAV = [["/", "Tenders", "globe"], ["/deals", "Deals", "stack"], ["/profile", "Profile", "doc"], ["/settings", "Settings", "gear"]] as const

function Shell({ path, children }: { path: string; children: React.ReactNode }) {
  const { deals, tenders, me, ready, error, errorCode } = useStore()
  const agent = me && agentState(me, tenders.length)
  const open = tenders.filter((t) => !isClosed(t))
  const markets = new Set(open.map((t) => t.market)).size
  const site = me?.org.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")
  const current = path.endsWith("/application") ? "/deals" : path.startsWith("/tenders") ? "/" : path
  const live = deals.filter((d) => d.stage === "preparing" || d.stage === "submitted").length
  const setup = ready && !me && errorCode === "no_account"
  return (
    <div className="td ap-shell">
      <aside className="ap-side">
        <a href="#/" className="td-logo ap-side-logo"><Px icon="mark" size={22} /><span>Crispy Tenders</span></a>
        {!setup && (
          <nav className="ap-side-nav" aria-label="Main">
            {NAV.map(([to, name, icon]) => (
              <a key={to} href={`#${to}`} aria-current={current === to ? "page" : undefined}>
                <Px icon={icon} size={16} /><span>{name}</span>
                {to === "/deals" && live > 0 && <span className="ap-count">{live}</span>}
              </a>
            ))}
          </nav>
        )}
        <div className="ap-side-foot">
          {me && (
            <div className={agent?.working ? "ap-side-agent is-working" : "ap-side-agent"}>
              <span className="td-label">Agent</span>
              <span className="inline-flex items-center gap-2">
                <Sq color={agent!.color} blink={agent!.working} />
                {agent!.ok && tenders.length ? `${open.length} open in ${markets} market${markets === 1 ? "" : "s"}` : agent!.line}
              </span>
            </div>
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
          ) : <>{children}<Paywall /></>}
      </main>
    </div>
  )
}

function Routes() {
  const path = useRoute()
  if (path === "/start" || !loggedIn()) return <Start />
  const [route, query] = path.split("?")
  const tender = route.match(/^\/tenders\/([\w-]+)(?:\/(application|partners|people\/[\w-]+))?$/)
  const page = tender?.[2] === "application" ? <ApplicationPage key={tender[1]} id={tender[1]} />
    : tender ? <TenderPage key={tender[1]} id={tender[1]} view={tender[2]} showPeople={query === "view=people"} />
    : path === "/deals" ? <Deals />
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
