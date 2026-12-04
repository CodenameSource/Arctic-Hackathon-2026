import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

type Tip = { id: string; anchor: HTMLElement; text: string; meaning?: string; source: "hover" | "focus" | "tap" }
type Controller = {
  current: Tip | null
  show: (tip: Tip) => void
  dismiss: (id?: string) => void
  deferDismiss: (id: string) => void
  keep: () => void
}
const Translation = createContext<Controller | null>(null)

export function FormTranslations({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Tip | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number }>()
  const popup = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keep = () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null }
  const dismiss = (id?: string) => {
    keep()
    setCurrent((tip) => !id || tip?.id === id ? null : tip)
  }
  const show = (tip: Tip) => {
    keep()
    setCurrent((old) => old?.id === tip.id && old.source === "tap" && tip.source !== "tap" ? old : tip)
  }
  const deferDismiss = (id: string) => {
    keep()
    timer.current = setTimeout(() => setCurrent((tip) => tip?.id === id && tip.source === "hover" ? null : tip), 160)
  }

  useLayoutEffect(() => {
    if (!current) return
    const place = () => {
      const holder = popup.current
      if (!holder) return
      const { width, height } = holder.getBoundingClientRect()
      const a = current.anchor.getBoundingClientRect()
      const x = window.innerWidth, y = window.innerHeight
      setPosition({
        left: Math.max(8, Math.min(a.left, x - width - 8)),
        top: Math.max(8, Math.min(a.bottom + 5 + height > y - 8 ? a.top - height - 5 : a.bottom + 5, y - height - 8)),
      })
    }
    place()
    window.addEventListener("scroll", place, true)
    window.addEventListener("resize", place)
    return () => {
      window.removeEventListener("scroll", place, true)
      window.removeEventListener("resize", place)
    }
  }, [current])

  useEffect(() => {
    if (!current) return
    function outside(e: PointerEvent) {
      if (!(e.target instanceof Node)) return
      if (!current?.anchor.contains(e.target) && !popup.current?.contains(e.target)) dismiss()
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault()
        dismiss()
      }
    }
    document.addEventListener("pointerdown", outside)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", outside)
      document.removeEventListener("keydown", escape)
    }
  }, [current])
  useEffect(() => keep, [])

  return <Translation.Provider value={{ current, show, dismiss, deferDismiss, keep }}>
    {children}
    {current && createPortal(
      <div className="cf-translation-tip" ref={popup} role="tooltip" lang="en" id={current.id}
        style={position ?? { top: -9999, left: 8 }} onPointerEnter={keep} onPointerLeave={() => deferDismiss(current.id)}>
        <span className="cf-translation-caption">Unofficial English translation</span>
        <span>{current.text}</span>
        {current.meaning && <span className="cf-translation-meaning">{current.meaning}</span>}
      </div>, document.body)}
  </Translation.Provider>
}

/** German stays in the sheet. The English overlay is UI-only and never part of a field value. */
export function German({ en, meaning, children }: { en: string; meaning?: string; children: ReactNode }) {
  const id = useId()
  const controller = useContext(Translation)
  if (!controller) return <>{children}</>
  const shown = controller.current?.id === id

  return <span className="cf-translation-wording" role="button" tabIndex={0} lang="de"
    aria-describedby={shown ? id : undefined}
    onPointerEnter={(event) => {
      if (event.pointerType === "mouse") controller.show({ id, anchor: event.currentTarget, text: en, meaning, source: "hover" })
    }}
    onPointerLeave={() => controller.deferDismiss(id)}
    onFocus={(event) => {
      if (event.currentTarget.matches(":focus-visible")) controller.show({ id, anchor: event.currentTarget, text: en, meaning, source: "focus" })
    }}
    onBlur={() => {
      if (shown && controller.current?.source === "focus") controller.dismiss(id)
    }}
    onClick={(event) => {
      // Text used as a checkbox/field label can be translated without changing the bidder's answer.
      event.preventDefault()
      const selection = event.currentTarget.ownerDocument.getSelection()
      if (selection?.rangeCount && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(event.currentTarget)) return
      if (shown && controller.current?.source === "tap") controller.dismiss(id)
      else controller.show({ id, anchor: event.currentTarget, text: en, meaning, source: "tap" })
    }}
    onKeyDown={(event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault()
        if (shown && controller.current?.source === "tap") controller.dismiss(id)
        else controller.show({ id, anchor: event.currentTarget, text: en, meaning, source: "tap" })
      }
    }}>
    {children}
  </span>
}
