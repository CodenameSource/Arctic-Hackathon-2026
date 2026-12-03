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
      void next.offsetWidth
      next.classList.add("on")
      if (next.classList.contains("s-nums")) count(next)
    }
    if (instant || !prev) { enter(); return }
    moving = true
    prev.classList.add("out")
    setTimeout(() => { prev.classList.remove("on", "out"); enter(); moving = false }, FADE * 0.6)
  }
  const go = (d) => show(cur + d)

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
      if (finished || !auto) { demo.classList.remove("is-running"); stateEl.textContent = finished ? "Done" : "Paused" }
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
    document.body.classList.add("pointer")
    clearTimeout(hide)
    hide = setTimeout(() => { if (slides[cur] !== demo) document.body.classList.remove("pointer") }, 1500)
  })

  const start = Number(location.hash.slice(1)) - 1
  show(Number.isInteger(start) && start >= 0 ? start : 0, true)
})()
