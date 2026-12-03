/* Crispy Tenders deck: a 1920×1080 stage scaled to the window, cover transitions, keyboard control,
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

  /* ---------- classic and its orange twin: tenders redrawn as coarse blocks on one grid, baked into each slide's background ---------- */
  // [x, y (centre), sprite, width, rotation]
  const PIXELS = {
    claim: [[1640, 400, "glazed", 520, -14], [1810, 250, "plain", 210, 18], [1180, 1000, "crumbly", 380, 8]],
    numbers: [[1700, 230, "grilled", 360, 12]],
    demo: [[250, 770, "glazed", 300, -10]],
  }
  // block tones from dark to light
  const PIXEL_PALETTES = {
    classic: ["#c0baff", "#d6d1ff", "#e6e3ff", "#f1efff"],
    orange: ["#ffc2a3", "#ffd5c0", "#ffe4d6", "#fff1ea"],
  }
  const BLOCK = 20
  const sprites = {}
  const sprite = async (name) => { if (!sprites[name]) { const img = new Image(); img.src = `tenders/${name}.png`; await img.decode(); sprites[name] = img } return sprites[name] }
  async function pixelate() {
    for (const [theme, TONES] of Object.entries(PIXEL_PALETTES)) for (const [name, list] of Object.entries(PIXELS)) {
      const slide = document.querySelector(`.slide[data-name="${name}"]`)
      const out = document.createElement("canvas"); out.width = W; out.height = H
      const o = out.getContext("2d")
      for (const [x, y, spriteName, w, rot] of list) {
        const img = await sprite(spriteName)
        const n = Math.ceil((w * 1.25) / BLOCK), s = n / 1.25 / img.naturalWidth
        const c = document.createElement("canvas"); c.width = c.height = n
        const g = c.getContext("2d", { willReadFrequently: true })
        g.translate(n / 2, n / 2); g.rotate((rot * Math.PI) / 180)
        g.drawImage(img, (-img.naturalWidth * s) / 2, (-img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s)
        const d = g.getImageData(0, 0, n, n).data
        const gx = Math.round((x - (n * BLOCK) / 2) / BLOCK) * BLOCK, gy = Math.round((y - (n * BLOCK) / 2) / BLOCK) * BLOCK
        let seed = (x * 7 + y * 13) % 233280
        const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const k = (j * n + i) * 4
          // a few blocks drop out and a few stray ones scatter, so the shape reads as texture rather than an object
          if (d[k + 3] < 120) { if (d[k + 3] > 10 && rnd() < 0.25) { o.fillStyle = TONES[3]; o.fillRect(gx + i * BLOCK + 2, gy + j * BLOCK + 2, BLOCK - 4, BLOCK - 4) } continue }
          if (rnd() < 0.1) continue
          const lum = (0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]) / 255
          o.fillStyle = TONES[Math.min(TONES.length - 1, Math.floor(lum * 1.6 * TONES.length))]
          o.fillRect(gx + i * BLOCK + 1, gy + j * BLOCK + 1, BLOCK - 2, BLOCK - 2)
        }
      }
      slide.style.setProperty(`--pixels-${theme}`, `url(${out.toDataURL()})`)
    }
  }
  pixelate().catch((e) => console.warn("pixel tenders", e))

  /* ---------- counting numbers, eased ---------- */
  const easeOut = (t) => 1 - Math.pow(1 - t, 4)
  // a value like "60,70" counts both ends of a range; decimals follow the value as written
  function count(slide) {
    slide.querySelectorAll("[data-count]").forEach((el) => {
      const ends = el.dataset.count.split(","), pre = el.dataset.pre || "", post = el.dataset.post || ""
      const shown = (t) => pre + ends.map((v) => (Number(v) * t).toFixed((v.split(".")[1] || "").length)).join("–") + post
      if (reduced) { el.textContent = shown(1); return }
      const at = parseFloat(getComputedStyle(el.closest(".stat") || el).getPropertyValue("--d")) || 0
      const start = performance.now() + at * 1000 + 150, dur = 1300
      el.textContent = shown(0)
      const tick = (now) => {
        const t = Math.min(1, Math.max(0, (now - start) / dur))
        el.textContent = shown(easeOut(t))
        if (t < 1) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }

  /* ---------- architecture: a scripted org-agent run, looping while the slide is shown ---------- */
  let stackGen = 0
  function playStack(slide) {
    const gen = ++stackGen
    const alive = () => gen === stackGen && slide.classList.contains("on")
    const $ = (s) => slide.querySelector(s)
    const log = $("#log"), op = $("#op"), q = $("#q"), whatsapp = $('[data-node="whatsapp"]')
    const files = Object.fromEntries([...slide.querySelectorAll("#tree li")].map((li) => [li.dataset.f, li]))
    const stage = $("[data-stage]")
    const srvs = [...slide.querySelectorAll(".srv")]
    // the whole run plays faster than the timings written below, typing and packets included
    const SPEED = 1.5
    const wait = (ms) => new Promise((r) => setTimeout(r, ms / SPEED))
    // every await checks the slide is still on; leaving it or replaying it ends this loop
    const live = async (ms) => { await wait(ms); if (!alive()) throw "stop" }
    const active = (name) => srvs.forEach((s) => s.classList.toggle("is-on", s.dataset.srv === name))
    const land = (f, note) => { const li = files[f]; li.hidden = false; li.classList.remove("is-new"); void li.offsetWidth; li.classList.add("is-new"); if (note) stage.textContent = note }
    const line = (html) => { const li = document.createElement("li"); li.innerHTML = html; log.append(li); while (log.children.length > 8) log.firstChild.remove() }
    const setOp = (html) => { op.innerHTML = html }
    async function type(el, text, cps = 38) {
      el.classList.add("caret")
      for (let n = 1; n <= text.length; n++) { el.textContent = text.slice(0, n); await live(1000 / cps) }
      el.classList.remove("caret")
    }
    async function query(call, arg, result) {
      q.classList.add("is-on"); q.textContent = ""
      await type(q, `${call}("${arg}")`)
      await live(350)
      q.innerHTML = `<i>→</i>&nbsp;${result}`
      await live(900)
      q.classList.remove("is-on")
    }
    function packet(d, ms = 700) {
      const p = document.createElement("i"); p.className = "pk"; p.style.offsetPath = `path("${d}")`
      slide.append(p)
      return p.animate([{ offsetDistance: "0%" }, { offsetDistance: "100%" }], { duration: ms / SPEED, easing: "cubic-bezier(.65,0,.35,1)" }).finished.then(() => p.remove(), () => p.remove())
    }
    const WIRE = {
      web: "M454 403 H507 V430 H560", toWhatsapp: "M560 430 H507 V523 H454",
      run: "M960 430 H1060", files: "M1060 470 H960", store: "M760 560 V610",
    }
    const toStore = async () => { await packet(WIRE.files, 500); await packet(WIRE.store, 380) }

    function reset(first) {
      log.replaceChildren(); active(null); q.classList.remove("is-on"); setOp("&nbsp;")
      for (const [f, li] of Object.entries(files)) { li.classList.remove("is-new"); li.hidden = first || !["bucket", "org", "profile"].includes(f) }
      stage.textContent = "preparing"
    }
    function still() {
      reset(false)
      Object.values(files).forEach((li) => { li.hidden = false })
      stage.textContent = "submitted"
      ;["<b>search_web_pages</b> \"pilvipalvelut DPS 2026\"", "<b>fetch_page_content</b> ted.europa.eu/notice/633561-2026", "<b>create_tender</b> fit <i>4</i>/5 · deadline 2031-10-31",
        "<b>send_whatsapp</b> \"2 tenders worth a look\"", "<b>write_file</b> tenders/633561/drafts/application.md", "<b>type_secret</b> ref=e42 <i>secret:1</i> → ●●●●●●",
        "<b>click</b> \"Submit tender\" final=true"].forEach(line)
      setOp("PUT org-files/3f2a…/tenders/633561/deal.json <b>200</b>")
    }
    if (reduced) { still(); return }

    ;(async () => {
      reset(true)
      await live(1500)
      setOp("storage.createBucket(<b>'org-files'</b>, { public: false })"); land("bucket"); await live(1100)
      setOp("PUT org-files/3f2a…/profile.md <b>201</b>"); land("org"); await live(250); land("profile"); await live(1000)
      for (;;) {
        await packet(WIRE.run, 600)
        line("<b>job</b> search · effort=high · org=3f2a…e81d"); await live(500)
        active("tendora"); line("<b>read_file</b> profile.md"); await live(900)
        active("keenable")
        await query("search_web_pages", "pilvipalvelut DPS 2026", "12 results · TED, Hilma")
        line("<b>search_web_pages</b> \"pilvipalvelut DPS 2026\"")
        await query("fetch_page_content", "ted.europa.eu/notice/633561-2026", "notice, lots, deadline 2031-10-31")
        line("<b>fetch_page_content</b> ted.europa.eu/notice/633561-2026")
        active("tendora"); line("<b>create_tender</b> fit <i>4</i>/5 · deadline 2031-10-31")
        await toStore()
        setOp("INSERT tenders · PUT …/tenders/633561/tender.md <b>201</b>"); land("tender"); await live(900)
        active(null); line("<b>send_whatsapp</b> \"2 tenders worth a look\"")
        await packet(WIRE.files, 500); await packet(WIRE.toWhatsapp, 600)
        whatsapp.classList.add("is-hit"); await live(900); whatsapp.classList.remove("is-hit")
        // the user applies from the app: the API opens the deal, the agent drafts
        await packet(WIRE.web, 600); await packet(WIRE.store, 380)
        setOp("PUT …/tenders/633561/deal.json <b>201</b>"); land("deal", "preparing"); await live(700)
        await packet(WIRE.run, 500)
        active("tendora"); line("<b>write_file</b> tenders/633561/drafts/application.md")
        await toStore()
        setOp("PUT …/tenders/633561/drafts/application.md <b>201</b>"); land("draft"); await live(1000)
        // submit: secrets reach the browser as handles, never the model
        active("portal"); line("<b>navigate</b> buyer portal · <b>snapshot</b>"); await live(800)
        line("<b>ask_user</b> kind=code secret=true → <i>secret:1</i>"); await live(1000)
        line("<b>type_secret</b> ref=e42 <i>secret:1</i> → ●●●●●●"); await live(1000)
        line("<b>ask_user</b> kind=confirm → <i>yes</i>"); await live(800)
        line("<b>click</b> \"Submit tender\" final=true"); await live(500)
        await toStore()
        setOp("PUT …/tenders/633561/deal.json <b>200</b>"); land("deal", "submitted"); active(null)
        await live(3200)
        reset(false); await live(600)
      }
    })().catch(() => {})
  }

  const play = (s) => { if (s.classList.contains("s-nums")) count(s); if (s.classList.contains("s-stack")) playStack(s) }

  /* ---------- cover transitions: shapes close over the stage, the slide swaps underneath, they open again ---------- */
  const COVER_PALETTES = {
    classic: { accent: "#2f0ac2", deep: "#000114", mid: "#6244f2", ice: "#c0baff", tones: ["#2f0ac2", "#2f0ac2", "#2f0ac2", "#6244f2", "#000114", "#c0baff"] },
    orange: { accent: "#f25410", deep: "#000114", mid: "#ff7a3d", ice: "#ffd0b8", tones: ["#f25410", "#f25410", "#f25410", "#ff7a3d", "#000114", "#ffd0b8"] },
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
    // a 16 by 9 grid of tiles grows in along the diagonal, then shrinks away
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
      play(next)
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
  const THEMES = [["classic", "Classic"], ["orange", "Classic orange"]]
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
    const s = slides[cur]; if (s) { s.classList.remove("on"); deal(s); void s.offsetWidth; s.classList.add("on"); play(s) }
  }
  const picker = document.getElementById("picker")
  const markPicker = () => picker.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeId === THEMES[themeAt][0])))
  picker.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return
    themeAt = THEMES.findIndex(([id]) => id === b.dataset.themeId); applyTheme(true); b.blur()
  })
  applyTheme(false)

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
