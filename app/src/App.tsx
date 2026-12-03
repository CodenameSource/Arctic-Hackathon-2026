import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { COMPANY } from "./data"
import { Px, Sq, WhatsAppLogo, waLink } from "./ds"
import { StoreProvider, useRoute, useStore } from "./store"
import Deals from "./pages/Deals"
import Profile from "./pages/Profile"
import Settings from "./pages/Settings"
import Start from "./pages/Start"
import TenderPage from "./pages/Tender"
import Tenders from "./pages/Tenders"
import "./tendora.css"
import "./app.css"

const NAV = [["/", "Tenders", "globe"], ["/deals", "Deals", "stack"], ["/profile", "Profile", "doc"], ["/settings", "Settings", "gear"]] as const

function Shell({ path, children }: { path: string; children: React.ReactNode }) {
  const { deals } = useStore()
  const working = deals.some((d) => d.stage === "preparing" && !d.ready)
  const current = path.startsWith("/tenders") ? "/" : path
  const open = deals.filter((d) => d.stage === "preparing" || d.stage === "submitted").length
  return (
    <div className="td ap-shell">
      <aside className="ap-side">
        <a href="#/" className="td-logo ap-side-logo"><Px icon="mark" size={22} /><span>Tendora</span></a>
        <nav className="ap-side-nav" aria-label="Main">
          {NAV.map(([to, name, icon]) => (
            <a key={to} href={`#${to}`} aria-current={current === to ? "page" : undefined}>
              <Px icon={icon} size={16} /><span>{name}</span>
              {to === "/deals" && open > 0 && <span className="ap-count">{open}</span>}
            </a>
          ))}
        </nav>
        <div className="ap-side-foot">
          <div className={working ? "ap-side-agent is-working" : "ap-side-agent"}>
            <span className="td-label">Agent</span>
            <span className="inline-flex items-center gap-2"><Sq color={working ? "#2f0ac2" : "#34c759"} blink={working} />{working ? "Preparing an application" : "Watching 7 markets"}</span>
          </div>
          <a href={waLink("Hi Tendora, what's new?")} target="_blank" rel="noreferrer" className="ap-side-wa"><WhatsAppLogo size={18} />Chat on WhatsApp</a>
          <a href="#/profile" className="ap-side-org">
            <span className="ap-org" aria-hidden>{COMPANY.name[0]}</span>
            <span><b>{COMPANY.name}</b><small>{COMPANY.site}</small></span>
          </a>
        </div>
      </aside>
      <main className="td-frame ap-main">{children}</main>
    </div>
  )
}

function Routes() {
  const path = useRoute()
  if (path === "/start") return <Start />
  const tender = path.match(/^\/tenders\/([\w-]+)/)
  const page = tender ? <TenderPage id={tender[1]} />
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
