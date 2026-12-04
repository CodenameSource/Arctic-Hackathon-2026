import { useState } from "react"

/** The company's picture, or the first letter of its name when it has none or the picture doesn't load. */
export function OrgMark({ name, picture, className = "" }: { name: string; picture: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const show = !!picture && picture !== failed
  return (
    <span className={`ap-org${show ? " has-picture" : ""} ${className}`.trim()} aria-hidden>
      {show ? <img src={picture} alt="" decoding="async" onError={() => setFailed(picture)} /> : name[0]?.toUpperCase()}
    </span>
  )
}
