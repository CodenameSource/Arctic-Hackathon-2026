import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import CrispyTenders from "./CrispyTenders"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CrispyTenders />
  </StrictMode>,
)
