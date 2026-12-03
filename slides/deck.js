/* Crispy Tenders deck: a 1920×1080 stage scaled to the window, soft crossfades, keyboard control,
   and a live demo that plays scripted steps in the real app through postMessage. */
(() => {
  const W = 1920, H = 1080
  const stage = document.getElementById("stage")
  const slides = [...document.querySelectorAll(".slide")]
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
  const pad = (n) => String(n).padStart(2, "0")

  /* ---------- fit ---------- */
  const fit = () => {
    const s = Math.min(innerWidth / W, innerHeight / H)
    stage.style.transform = `translate(-50%, -50%) scale(${s})`
  }
  addEventListener("resize", fit)
  fit()

  /* ---------- tenders in the empty space of each slide, per theme ---------- */
  // [x, y (centre), sprite, width, rotation, flip, delay]
  const SPOTS = {
    classic: {
      claim: [[1600, 470, "glazed", 300, -6, 0, 0.5], [1740, 225, "plain", 160, 10, 1, 0.65]],
      numbers: [[1715, 250, "grilled", 160, 8, 0, 0.5], [1060, 790, "crumbly", 220, -4, 1, 0.7], [1670, 790, "cross", 210, 0, 0, 0.85]],
      demo: [[260, 790, "glazed", 250, -6, 0, 0.5]],
    },
    soft: {
      numbers: [[1715, 250, "crumbly", 160, 6, 1, 0.5]],
      demo: [[260, 790, "classic", 240, -6, 1, 0.5]],
    },
  }
  for (const [theme, perSlide] of Object.entries(SPOTS)) {
    for (const [name, list] of Object.entries(perSlide)) {
      const slide = document.querySelector(`.slide[data-name="${name}"]`)
      list.forEach(([x, y, sprite, w, rot, flip, delay], i) => {
        const img = new Image()
        img.src = `tenders/${sprite}.png`; img.alt = ""; img.className = `tender t-${theme}`; img.decoding = "async"
        img.style.cssText = `left:${x}px;top:${y}px;width:${w}px;--r:${rot}deg;--f:${flip ? -1 : 1};--d:${delay}s;--b:${(i % 3) * -0.7}s`
        slide.append(img)
      })
    }
  }

  /* ---------- counting numbers, eased ---------- */
  const easeOut = (t) => 1 - Math.pow(1 - t, 4)
  function count(slide) {
    slide.querySelectorAll("[data-count]").forEach((el, n) => {
      const end = Number(el.dataset.count), pre = el.dataset.pre || "", post = el.dataset.post || ""
      if (reduced) { el.textContent = pre + end + post; return }
      const start = performance.now() + 450 + n * 120, dur = 1400
      el.textContent = pre + 0 + post
      const tick = (now) => {
        const t = Math.min(1, Math.max(0, (now - start) / dur))
        el.textContent = pre + Math.round(end * easeOut(t)) + post
        if (t < 1) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }

  /* ---------- cover transitions: shapes close over the stage, the slide swaps underneath, they open again ---------- */
  const COVER_PALETTES = {
    pastel: { accent: "#b9a6f7", deep: "#927dd0", mid: "#d1c3fe", ice: "#ffffff", tones: ["#d1c3fe", "#d1c3fe", "#b9a6f7", "#fad779", "#a1e0a9", "#a2cfff", "#ffc19b"] },
    classic: { accent: "#2f0ac2", deep: "#000114", mid: "#6244f2", ice: "#c0baff", tones: ["#2f0ac2", "#2f0ac2", "#2f0ac2", "#6244f2", "#000114", "#c0baff"] },
    yangnyeom: { accent: "#e3261b", deep: "#2a1406", mid: "#ffb703", ice: "#fff4dc", tones: ["#e3261b", "#e3261b", "#e3261b", "#ffb703", "#ffb703", "#2a1406"] },
    seoul: { accent: "#ff4f12", deep: "#111111", mid: "#111111", ice: "#f3f0e8", tones: ["#ff4f12", "#ff4f12", "#ff4f12", "#111111", "#111111", "#2343ff"] },
    soft: { accent: "#ffb000", deep: "#191f28", mid: "#ff6a00", ice: "#fff4dc", tones: ["#ffb000", "#ffb000", "#ff6a00", "#ffd36b", "#ffe7a8", "#191f28"] },
  }
  const NS = "http://www.w3.org/2000/svg"
  const coverEl = document.createElementNS(NS, "svg")
  coverEl.id = "cover"; coverEl.setAttribute("viewBox", `0 0 ${W} ${H}`); coverEl.setAttribute("preserveAspectRatio", "none")
  stage.append(coverEl)
  const shape = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); coverEl.append(el); return el }
  const clamp01 = (v) => Math.max(0, Math.min(1, v))
  const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  const outCubic = (t) => 1 - Math.pow(1 - t, 3), inCubic = (t) => t * t * t
  const KINDS = {
    // two panels meet in the middle with a light seam, then part
    curtain(P) {
      const D = 0.62, CLOSE = D * 0.44, HOLD = D * 0.08
      const l = shape("rect", { y: -2, height: H + 4, width: W / 2 + 1, fill: P.accent }), r = shape("rect", { y: -2, height: H + 4, width: W / 2 + 1, fill: P.accent })
      const el = shape("rect", { y: -2, height: H + 4, width: 6, fill: P.ice }), er = shape("rect", { y: -2, height: H + 4, width: 6, fill: P.ice })
      return { D, swap: CLOSE + HOLD / 2, draw(t) {
        const c = t < CLOSE ? inOut(t / CLOSE) : t < CLOSE + HOLD ? 1 : 1 - inOut((t - CLOSE - HOLD) / (D - CLOSE - HOLD))
        const xl = -W / 2 - 1 + c * (W / 2 + 1), xr = W - c * W / 2
        l.setAttribute("x", xl); r.setAttribute("x", xr - 1); el.setAttribute("x", xl + W / 2 - 4); er.setAttribute("x", xr - 2)
        el.setAttribute("opacity", c >= 1 ? 0 : 1); er.setAttribute("opacity", c >= 1 ? 0 : 1)
      } }
    },
    // a 16 by 9 grid of pastel tiles grows in along the diagonal, then shrinks away
    mosaic(P) {
      const D = 0.8, HALF = D / 2, COLS = 16, ROWS = 9, LAG = 0.55, tw = W / COLS, th = H / ROWS
      let seed = 11; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280
      const tiles = []
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++)
        tiles.push({ el: shape("rect", { fill: P.tones[Math.floor(rnd() * P.tones.length)], rx: 10 }), cx: (i + 0.5) * tw, cy: (j + 0.5) * th, lag: ((i + j) / (COLS + ROWS - 2)) * LAG })
      return { D, swap: HALF, draw(t) {
        const u = t < HALF ? t / HALF : (t - HALF) / HALF
        for (const k of tiles) {
          const q = clamp01((u - k.lag) / (1 - LAG)), p = t < HALF ? outCubic(q) : 1 - inCubic(q)
          const w = (tw + 2) * p, h = (th + 2) * p
          k.el.setAttribute("x", k.cx - w / 2); k.el.setAttribute("y", k.cy - h / 2); k.el.setAttribute("width", Math.max(0, w)); k.el.setAttribute("height", Math.max(0, h))
          k.el.setAttribute("rx", 18 * (1 - p) + 2)
        }
      } }
    },
    // a leaning band crosses the stage behind a light edge
    wipe(P) {
      const D = 0.7, HALF = D / 2, s = H * 0.36
      const main = shape("path", { fill: P.accent }), mid = shape("path", { fill: P.mid }), edge = shape("path", { fill: P.ice })
      const band = (a, b) => `M${a + s} -2H${b + s}L${b} ${H + 2}H${a}Z`
      const lerp = (a, b, t) => a + (b - a) * t
      return { D, swap: HALF, draw(t) {
        const lead = lerp(-s - 150, W + 4, inOut(clamp01(t / HALF))), tail = lerp(-s - 4, W + 150, inOut(clamp01((t - HALF) / HALF)))
        main.setAttribute("d", band(tail - 2, lead)); mid.setAttribute("d", band(lead - 1, lead + 46)); edge.setAttribute("d", band(lead + 45, lead + 140))
      } }
    },
  }
  function cover(kind, P, swapFn) {
    coverEl.replaceChildren(); coverEl.style.display = "block"
    const k = (KINDS[kind] || KINDS.curtain)(P)
    return new Promise((done) => {
      let t = 0, last = performance.now(), swapped = false
      const tick = (now) => {
        t += Math.min(now - last, 34) / 1000; last = now
        k.draw(Math.min(t, k.D))
        if (!swapped && t >= k.swap) { swapped = true; swapFn() }
        if (t < k.D) requestAnimationFrame(tick)
        else { coverEl.replaceChildren(); coverEl.style.display = "none"; done() }
      }
      requestAnimationFrame(tick)
    })
  }

  /* ---------- cards are dealt from one pile in the middle of their row ---------- */
  const TILT = [-7, 5, -3]
  function deal(slide) {
    const row = slide.querySelector(".cards"); if (!row) return
    const mid = row.offsetWidth / 2
    row.querySelectorAll(".card").forEach((c, n) => {
      c.style.setProperty("--dx", `${mid - (c.offsetLeft + c.offsetWidth / 2)}px`)
      c.style.setProperty("--dy", "120px")
      c.style.setProperty("--r", `${TILT[n % TILT.length]}deg`)
    })
  }

  /* ---------- navigation: the old slide fades out, the new one fades in and plays its reveals ---------- */
  const countEl = document.getElementById("count")
  let cur = -1, moving = false
  const FADE = reduced ? 0 : 520
  function show(i, instant) {
    i = Math.max(0, Math.min(slides.length - 1, i))
    if (i === cur || moving) return
    const prev = slides[cur], next = slides[i]
    cur = i
    countEl.textContent = `${pad(i + 1)} / ${pad(slides.length)}`
    document.body.classList.toggle("pointer", next.classList.contains("s-demo"))
    history.replaceState(null, "", `#${i + 1}`)
    const enter = () => {
      next.classList.remove("out")
      deal(next)
      void next.offsetWidth
      next.classList.add("on")
      if (next.classList.contains("s-nums")) count(next)
    }
    if (instant || !prev) { enter(); return }
    moving = true
    const palette = COVER_PALETTES[document.documentElement.dataset.theme]
    if (palette && !reduced) {
      cover(next.dataset.tr || "curtain", palette, () => { prev.classList.remove("on", "out"); enter() }).then(() => { moving = false })
      return
    }
    prev.classList.add("out")
    setTimeout(() => { prev.classList.remove("on", "out"); enter(); moving = false }, FADE * 0.6)
  }
  const go = (d) => show(cur + d)

  /* ---------- design explorations: D cycles, ?theme= picks one, the last choice is kept ---------- */
  const THEMES = [["classic", "Classic"], ["yangnyeom", "Yangnyeom"], ["seoul", "Seoul poster"], ["pastel", "Pastel (Creem style)"], ["soft", "Soft"]]
  const tag = document.getElementById("theme-tag")
  let themeAt = Math.max(0, THEMES.findIndex(([id]) => id === (new URLSearchParams(location.search).get("theme") || localStorage.getItem("deck.theme"))))
  let tagT
  function applyTheme(announce) {
    const [id, name] = THEMES[themeAt]
    document.documentElement.dataset.theme = id
    localStorage.setItem("deck.theme", id)
    if (typeof markPicker === "function") markPicker()
    if (!announce) return
    tag.textContent = name; tag.classList.add("is-on")
    clearTimeout(tagT); tagT = setTimeout(() => tag.classList.remove("is-on"), 1400)
    // replay the current slide's reveals in the new look
    const s = slides[cur]; if (s) { s.classList.remove("on"); deal(s); void s.offsetWidth; s.classList.add("on"); if (s.classList.contains("s-nums")) count(s) }
  }
  const picker = document.getElementById("picker")
  const markPicker = () => picker.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeId === THEMES[themeAt][0])))
  picker.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return
    themeAt = THEMES.findIndex(([id]) => id === b.dataset.themeId); applyTheme(true); b.blur()
  })
  applyTheme(false)

  /* ---------- the chomper crosses its row, eats each tender it reaches, then the row grows back ---------- */
  const pac = document.querySelector(".pac")
  if (pac && !reduced) {
    const chomper = pac.querySelector(".chomper")
    const SPRITES = ["plain", "glazed", "crumbly", "cut", "grilled", "peppered", "classic", "cross"]
    const bites = SPRITES.map((name, n) => {
      const img = new Image()
      img.src = `tenders/${name}.png`; img.alt = ""; img.className = "bite"; img.decoding = "async"
      img.style.setProperty("--r", `${[-8, 6, -4, 10, -10, 4, -6, 8][n]}deg`)
      img.style.width = "132px"
      pac.append(img)
      return img
    })
    const CROSS = 7200, REST = 1400
    let from = 0, span = 0
    const place = () => {
      span = pac.offsetWidth
      bites.forEach((b, n) => { b.dataset.x = (span * (n + 1)) / (bites.length + 1); b.style.left = `${b.dataset.x}px` })
    }
    const tick = (now) => {
      requestAnimationFrame(tick)
      const live = document.documentElement.dataset.theme === "soft" && pac.closest(".slide").classList.contains("on")
      if (!live) { from = 0; return }
      if (!span) place()
      if (!from) { from = now; bites.forEach((b) => b.classList.remove("is-eaten")) }
      const t = now - from
      if (t > CROSS + REST) {
        from = now
        bites.forEach((b, n) => { b.style.transitionDelay = `${n * 60}ms`; b.classList.remove("is-eaten") })
        return
      }
      const x = -140 + (span + 280) * Math.min(1, t / CROSS)
      chomper.style.transform = `translateX(${x}px)`
      for (const b of bites) if (!b.classList.contains("is-eaten") && x + 70 >= Number(b.dataset.x)) { b.style.transitionDelay = "0ms"; b.classList.add("is-eaten") }
    }
    requestAnimationFrame(tick)
    addEventListener("resize", () => { span = 0 })
  }

  /* ---------- timer: T starts and hides, R resets ---------- */
  const timerEl = document.getElementById("timer")
  let left = 180, timer = null
  const paint = () => { timerEl.textContent = `${Math.floor(Math.max(left, 0) / 60)}:${pad(Math.max(left, 0) % 60)}`; timerEl.classList.toggle("is-low", left <= 30) }
  function toggleTimer() {
    if (timer) { clearInterval(timer); timer = null; timerEl.hidden = true; return }
    timerEl.hidden = false; paint()
    timer = setInterval(() => { left--; paint() }, 1000)
  }

  /* ---------- live demo ---------- */
  const demo = document.querySelector(".s-demo")
  const frame = document.getElementById("app")
  const offline = document.getElementById("offline")
  const stateEl = document.getElementById("demo-state")
  const runBtn = document.getElementById("run")
  const items = [...demo.querySelectorAll(".steps li")]
  const APP = new URLSearchParams(location.search).get("app") || "http://localhost:5173/"
  const appUrl = new URL(APP, location.href)
  let load = 0, ready = false, next = 0, running = false, auto = false

  function reset() {
    load++; ready = false; next = 0; running = false; auto = false
    items.forEach((li) => li.className = "")
    demo.classList.remove("is-running")
    runBtn.textContent = "Run the demo"
    stateEl.textContent = "Connecting"
    const u = new URL(appUrl); u.searchParams.set("demo", String(load)); u.hash = "/start"
    frame.src = u.href
  }
  function step() {
    if (!ready || running || next >= items.length) return false
    running = true
    frame.contentWindow.postMessage({ tendoraDemo: "step", n: next }, appUrl.origin)
    next++
    return true
  }
  function run() {
    if (next >= items.length) { reset(); auto = true; return }
    auto = true
    step()
  }
  addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow) return
    const d = e.data || {}
    if (d.tendoraDemo === "ready") {
      if (d.loggedIn === false) {
        offline.classList.remove("is-gone"); offline.classList.add("is-login"); stateEl.textContent = "Log in first"
        return
      }
      ready = true; offline.classList.add("is-gone"); stateEl.textContent = "Ready"
      if (auto) setTimeout(step, 600)
    } else if (d.tendoraDemo === "running") {
      items.forEach((li, i) => li.classList.toggle("is-now", i === d.n))
      demo.classList.add("is-running"); stateEl.textContent = "Agent working"
    } else if (d.tendoraDemo === "done" || d.tendoraDemo === "failed") {
      running = false
      items[d.n].classList.remove("is-now")
      items[d.n].classList.add(d.tendoraDemo === "done" ? "is-done" : "is-failed")
      const finished = d.n >= items.length - 1
      if (finished || !auto) { demo.classList.remove("is-running"); stateEl.textContent = finished ? "Another one bites the dust" : "Paused" }
      if (finished) { auto = false; runBtn.textContent = "Run it again" }
      else if (auto) setTimeout(step, 900)
    } else if (d.tendoraDemo === "key") {
      key(d.key)
    }
  })
  runBtn.addEventListener("click", () => { run(); runBtn.blur() })
  reset()

  /* ---------- live session: show a shared window or tab (a call with a friend's screen) in the app window ---------- */
  const video = document.getElementById("live")
  const liveBtn = document.getElementById("live-btn")
  const titleEl = demo.querySelector(".win-title"), appTitle = titleEl.textContent
  let stream = null, cue = -1
  async function goLive() {
    if (stream) { stopLive(); return }
    try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false }) } catch { return }
    video.srcObject = stream
    stream.getVideoTracks()[0].addEventListener("ended", stopLive)
    demo.classList.add("is-live"); demo.classList.remove("is-running")
    titleEl.textContent = "Live session"; stateEl.textContent = "Live"; liveBtn.textContent = "Stop live session"; runBtn.disabled = true
    cue = -1; items.forEach((li) => li.className = "")
  }
  function stopLive() {
    stream?.getTracks().forEach((t) => t.stop())
    stream = null; video.srcObject = null
    demo.classList.remove("is-live")
    titleEl.textContent = appTitle; stateEl.textContent = ready ? "Ready" : "Connecting"; liveBtn.textContent = "Show a live session"; runBtn.disabled = false
    items.forEach((li) => li.className = "")
  }
  // while live, the steps are cues the speaker moves by hand
  function nextCue() {
    if (cue >= items.length - 1) return false
    if (cue >= 0) { items[cue].classList.remove("is-now"); items[cue].classList.add("is-done") }
    items[++cue].classList.add("is-now")
    return true
  }
  liveBtn.addEventListener("click", () => { goLive(); liveBtn.blur() })

  /* ---------- keys ---------- */
  function key(k) {
    const onDemo = slides[cur] === demo
    if (k === "ArrowRight" || k === " " || k === "Spacebar") {
      if (onDemo && stream) { if (!nextCue()) go(1) }
      else if (onDemo && running) return true
      else if (!(onDemo && step())) go(1)
    }
    else if (k === "PageDown" || k === "ArrowDown") go(1)
    else if (k === "ArrowLeft" || k === "PageUp" || k === "ArrowUp") go(-1)
    else if (k === "Enter" && onDemo && !stream) run()
    else if ((k === "l" || k === "L") && onDemo) goLive()
    else if (k === "0" && onDemo) reset()
    else if (k === "Home") show(0)
    else if (k === "End") show(slides.length - 1)
    else if (k === "f" || k === "F") document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    else if (k === "d" || k === "D") { themeAt = (themeAt + 1) % THEMES.length; applyTheme(true) }
    else if (k === "t" || k === "T") toggleTimer()
    else if (k === "r" || k === "R") { left = 180; paint() }
    else if (/^[1-9]$/.test(k)) show(Number(k) - 1)
    else return false
    return true
  }
  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.target.closest && e.target.closest("button") && (e.key === "Enter" || e.key === " ")) return
    if (key(e.key)) e.preventDefault()
  })

  /* show the pointer while the mouse moves */
  let hide
  addEventListener("mousemove", () => {
    document.body.classList.add("pointer", "moving")
    clearTimeout(hide)
    hide = setTimeout(() => {
      document.body.classList.remove("moving")
      if (slides[cur] !== demo) document.body.classList.remove("pointer")
    }, 2200)
  })

  const start = Number(location.hash.slice(1)) - 1
  show(Number.isInteger(start) && start >= 0 ? start : 0, true)
})()
