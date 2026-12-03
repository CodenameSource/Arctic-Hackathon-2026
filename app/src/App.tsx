import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { COMPANY } from "./data"
import { Px, Sq } from "./ds"
import { StoreProvider, useRoute, useStore } from "./store"
import Deals from "./pages/Deals"
import Profile from "./pages/Profile"
import Settings from "./pages/Settings"
import Start from "./pages/Start"
import TenderPage from "./pages/Tender"
import Tenders from "./pages/Tenders"
import "./tendora.css"
import "./app.css"

const NAV = [["/", "Tenders"], ["/deals", "Deals"], ["/profile", "Profile"], ["/settings", "Settings"]] as const

function Shell({ path, children }: { path: string; children: React.ReactNode }) {
  const { deals } = useStore()
  const working = deals.some((d) => d.stage === "preparing" && !d.ready)
  const current = path.startsWith("/tenders") ? "/" : path
  return (
    <div className="td">
      <header className="td-nav">
        <div className="td-container td-nav-inner">
          <a href="#/" className="td-logo"><Px icon="mark" size={22} /><span>Tendora</span></a>
          <nav className="td-nav-links ap-nav" aria-label="Main">
            {NAV.map(([to, name]) => <a key={to} href={`#${to}`} aria-current={current === to ? "page" : undefined}>{name}</a>)}
          </nav>
          <div className="td-nav-right">
            <span className="ap-agent" title="Your agent runs in the cloud and watches 7 markets">
              <Sq color={working ? "#2f0ac2" : "#34c759"} blink={working} />{working ? "Agent preparing" : "Agent watching 7 markets"}
            </span>
            <a href="#/profile" className="ap-org" aria-label={`Company: ${COMPANY.name}`}>{COMPANY.name[0]}</a>
          </div>
        </div>
      </header>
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
