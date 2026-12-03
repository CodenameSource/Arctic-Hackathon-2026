import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import App from "./App"
import { takeCheckoutReturn, takeLoginFromUrl } from "./api"

takeLoginFromUrl()
takeCheckoutReturn()

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>)

if (new URLSearchParams(window.location.search).has("demo")) import("./demo")
