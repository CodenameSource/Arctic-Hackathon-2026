import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import Tendora from "./Tendora"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Tendora />
  </StrictMode>,
)
