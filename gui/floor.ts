// The factory floor. A pure function of the factory's state, so the native
// panel and the browser page draw exactly the same thing.
type Any = any
export const crew: Any = {
  scout: { name: "Scout", job: "Finds work", color: "#F5A524" },
  planner: { name: "Planner", job: "Writes the criteria", color: "#7C83FF" },
  designer: { name: "Test Designer", job: "Writes the test first", color: "#F364A2" },
  builder: { name: "Builder", job: "Writes the code", color: "#FF7A3D" },
  tester: { name: "Tester", job: "Runs it in a browser", color: "#22C3E6" },
  inspector: { name: "Inspector", job: "Looks at the screens", color: "#A978FF" },
  verifier: { name: "Verifier", job: "Approves or sends back", color: "#2FCB8A" },
  shipper: { name: "Shipper", job: "Commits and merges", color: "#4B9CFF" },
  ux: { name: "UX", job: "Usability", color: "#E26BE8" },
  architect: { name: "Architect", job: "Code structure", color: "#1FC7B6" },
  performance: { name: "Performance", job: "Speed", color: "#E3C22B" },
  factory: { name: "Factory", job: "Runs the app and the sandbox", color: "#9AA5B8" },
}
const line = [["plan", "Plan", "planner", "Planning"], ["test", "Test", "designer", "Writing the test"], ["build", "Build", "builder", "Building"], ["inspect", "Check", "tester", "Checking"], ["approve", "Approve", "verifier", "Reviewing"], ["ship", "Ship", "shipper", "Shipping"]]
const kinds: Any = { feature: "Feature", bug: "Bug", improvement: "Improvement", check: "Check" }
const decisions: Any = { retry: "Try it differently", rewrite: "Rewritten", split: "Split into smaller items", aside: "Set aside", ask: "Asked you" }
const blue = "#315DF5", red = "#F0524F", amber = "#F5A524", green = "#2FCB8A"
const two = (n: number) => String(n).padStart(2, "0")
export const clock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 3600 ? two(Math.floor(s / 60)) + ":" + two(s % 60) : Math.floor(s / 3600) + "h " + two(Math.floor(s / 60) % 60) + "m" }
const time = (at: number) => { const d = new Date(at); return two(d.getHours()) + ":" + two(d.getMinutes()) }
const ago = (now: number, at: number) => { const m = Math.max(0, Math.round((now - at) / 60000)); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago" }
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const day = (now: number, at: number) => {
  const d = new Date(at), midnight = new Date(now).setHours(0, 0, 0, 0)
  return at >= midnight ? "Today" : at >= new Date(midnight - 43200000).setHours(0, 0, 0, 0) ? "Yesterday" : d.getDate() + " " + months[d.getMonth()] + (d.getFullYear() === new Date(now).getFullYear() ? "" : " " + d.getFullYear())
}
const when = (now: number, at: number) => (day(now, at) === "Today" ? "" : day(now, at) + ", ") + time(at)
// How an item ended, and how one attempt at it ended.
const results: Any = { shipped: ["Shipped", green], ready: ["Waits for you", "#7C83FF"], verified: ["Verified", green], passed: ["No change needed", "#8A94A6"], aside: ["Set aside", red], blocked: ["Planner decides", amber], queued: ["Trying again", amber], active: ["In production", "#FF7A3D"] }
const resultOf = (i: Any): Any[] => i.question ? ["Needs you", amber] : results[i.status] || [i.status, "#8A94A6"]
const outcomes: Any = { verified: ["Verified", green], built: ["Built, not tested", amber], passed: ["No change needed", "#8A94A6"], failed: ["Failed", red], rejected: ["Sent back", red], interrupted: ["Interrupted", "#8A94A6"] }
const measures: Any = { smallTargets: "Small touch targets", overflowPixels: "Overflow on a phone, pixels", unnamedControls: "Controls without a name", duplicateBodies: "Duplicate functions", complexityExcess: "Excess complexity", cyclicModules: "Import cycles", blockingScripts: "Blocking scripts", replacementWrites: "Repeated page updates", scriptBytes: "Script size, bytes" }
const many = (n: number, one: string, more = one + "s") => n + " " + (n === 1 ? one : more)
// The same message again, apart from its numbers, stays one line with a count.
const squash = (log: Any[]) => log.reduce((out: Any[], e) => {
  const last = out[out.length - 1], same = String(e.text).replace(/\d+/g, "#")
  if (last && last.same === same) out[out.length - 1] = { ...e, same, times: last.times + 1 }
  else out.push({ ...e, same, times: 1 })
  return out
}, [])

// A kit that draws everything k times as large. The numbers change, not the
// picture, so text stays sharp and presses land where they should.
const sized = ["w", "h", "minW", "minH", "maxW", "maxH", "pad", "px", "py", "pt", "pr", "pb", "pl", "mt", "mr", "mb", "ml", "gap", "radius", "clip", "size", "lineHeight", "tracking"]
const zoomed = (ui: Any, k: number): Any => {
  const by = (p: Any = {}) => {
    const out = { ...p }
    for (const x of sized) if (typeof out[x] === "number") out[x] *= k
    if (p.pin) out.pin = Object.fromEntries(Object.entries(p.pin).map(([x, v]) => [x, (v as number) * k]))
    return out
  }
  const box = (name: string) => (p: Any, kids?: Any) => ui[name](by(p), kids), named = (name: string) => (x: Any, p: Any = {}) => ui[name](x, by({ size: 13, ...p }))
  return { row: box("row"), col: box("col"), box: box("box"), spacer: box("spacer"), surface: box("surface"), text: named("text"), icon: named("icon") }
}
// The canvas has a dot every 24 points. Cards sit on it and snap to it.
const step = 24, cardW = 336, cardH = 344, above = 52, stackH = 468
const least = 0.4, largest = 1.6

export function floor(ui: Any, d: Any, s: Any, act: (name: string, x?: Any) => void): Any {
  const now = d.now || Date.now(), width = s.width || 900, narrow = width < 560, calm = s.calm === true, pad = narrow ? 18 : 36
  const move = (x: string) => calm ? undefined : x
  const cover = { left: 0, top: 0, right: 0, bottom: 0 }
  const kit = (ui: Any) => ({
    say: (t: string, x: Any = {}) => ui.text(t, { size: 14, lineHeight: 21, color: "text-base", wrap: true, ...x }),
    quiet: (t: string, x: Any = {}) => ui.text(t, { size: 13, color: "text-weak", ...x }),
    tile: (id: string, size: number, on: boolean, color = crew[id].color) => ui.box({ w: size, h: size, radius: size * 0.32, center: true, shrink: false, fill: on ? color : "surface-3" }, [ui.icon("sf-" + id, { size: Math.round(size * 0.54), color: on ? "#FFFFFF" : "icon-weak" })]),
  })
  const { say, quiet, tile } = kit(ui)
  const title = (t: string) => ui.text(t, { size: 15, weight: "semibold", color: "text-strong" })
  const press = (label: string, name: string, x: Any = {}) => ui.button({ text: label, size: "small", variant: x.variant || "neutral", disabled: x.disabled, key: "b-" + name + (x.id || ""), onPress: () => act(name, x.data) })
  const dot = (color: string, live = false) => ui.box({ w: 8, h: 8, radius: 4, fill: color, shrink: false, loop: live ? move("blink:1.8:0.3") : undefined })
  const notice = (key: string, color: string, children: Any[]) => ui.row({ key, gap: 12, align: "center", wrap: narrow, w: "full", radius: 14, clip: 14, px: 16, py: 13 }, [ui.box({ pin: cover, fill: color, opacity: 0.12 }), ...children])

  // What is going on, in one sentence -------------------------------------------
  const on = d.running, team = d.mode === "team", paused = d.mode === "paused", trouble = team && d.trouble
  const at = d.item ? line.findIndex((x) => x[0] === d.station) : -1, phase = line[at], next = d.nextRun ? new Date(d.nextRun).getTime() - now : 0
  const lead = s.agent || Object.keys(crew).find((id) => id !== "tester" && d.agents[id]?.state === "working") || (d.agents.tester?.state === "working" ? "tester" : null)
  const accent = trouble ? amber : !on ? "#8A94A6" : phase || lead ? blue : green
  const spent = d.since && on ? clock(now - d.since) : ""
  const [state, headline, below]: Any[] = trouble ? [next > 0 ? "On hold" : "Trying again", "Something is in the way", trouble.text]
    : !team && !paused ? ["Stopped", "Ready when you are", "Type /factory and what you want to achieve in the chat."]
    : paused ? ["Paused", d.item ? d.item.title : "Taking a break", ""]
    : !on ? ["Starting", d.seat > 1 ? "Session " + d.seat + " has not started yet" : "Getting ready", d.seat > 1 ? d.detail || "It starts once the session before it is up." : ""]
    : d.phase === "Waiting" ? ["Waiting", "Waiting for the other session", d.detail || ""]
    : d.item ? [phase ? phase[3] : "Preparing", d.item.title, ""]
    : d.phase === "Covered" ? ["Watching", "All done for now", "New work starts by itself when the project changes."]
    : d.agents.scout?.state === "working" ? ["Exploring", "Looking for the next task", ""]
    : ["Preparing", "Getting the project ready", d.detail || ""]
  const controls = [
    team && press("Pause", "pause", { variant: "ghost" }),
    paused && press("Resume", "resume", { variant: "primary" }),
    (team || paused) && press("Stop", "stop", { variant: "ghost" }),
  ]
  const top = ui.row({ key: "top", gap: 10, align: "center", w: "full" }, [
    ui.icon("sf-factory", { size: 20, color: "text-strong", shrink: false }),
    ui.text(d.project, { size: 14, weight: "semibold", color: "text-strong", truncate: true, help: d.directory }),
    !narrow && d.model && quiet(String(d.model).split("/").pop()!.split("#")[0], { truncate: true, help: many(d.calls || 0, "model call") + " today" }),
    ui.spacer({ grow: 1 }),
    ...controls,
  ])
  const chip = (key: string, label: string, chosen: boolean, press: () => void, count?: Any) => ui.row({ key, gap: 7, align: "center", px: 12, py: 7, radius: 10, fill: chosen ? "surface-3" : undefined, hover: "surface-hover", onPress: press }, [
    ui.text(label, { size: 14, weight: chosen ? "semibold" : "regular", color: chosen ? "text-strong" : "text-weak", noWrap: true }),
    count > 0 && quiet(String(count), { tabular: true }),
  ])
  const status = s.page === "status"
  const pages = ui.row({ key: "pages", gap: 4, shrink: false }, [chip("page-floor", "Floor", !status, () => act("page", "floor")), chip("page-status", "Status", status, () => act("page", "status"))])
  // The canvas. Every session is a pile of cards with the working agent on top, tied
  // to the step before and the one after. A free place shows where the next one goes.
  const seats: Any = d.seats || { count: 1, most: 1, open: [] }
  const busy = seats.open.filter((x: Any) => x.live && x.item && !x.trouble).length
  const summary = paused ? "Paused" : !team ? headline : busy ? many(busy, "item") + " in production" : trouble ? "On hold" : headline
  const held = trouble && notice("trouble", amber, [
    ui.col({ gap: 3, grow: 1, minW: 160 }, [title("Something is in the way"), say(trouble.text, { maxLines: 5, selectable: true }), quiet([many(trouble.tries, "attempt") + " since " + time(trouble.since), next > 0 ? "next in " + clock(next) : ""].filter(Boolean).join("  ·  "), { tabular: true, wrap: true })]),
    press(next > 0 ? "Try again now" : "Trying again", "retry", { variant: "primary", disabled: !on || next <= 0 }),
  ])
  const open: Any[] = seats.open.length ? seats.open : [{ n: 1, live: false, agents: [], lines: [] }]
  const more = (team || paused) && seats.count < seats.most && open.length < seats.most
  const places = open.length + (more ? 1 : 0), room = Math.max(200, width - pad * 2)
  const wideOf = (n: number) => n * (cardW + step) - step
  let across = places
  while (across > 1 && room / wideOf(across) < 0.75) across--
  const home = (i: number): number[] => [(i % across) * (cardW + step), Math.floor(i / across) * (stackH + step)]
  const spots: Any = s.spots || {}, spotOf = (i: number): number[] => (open[i] && spots[open[i].n]) || home(i)
  const all = Array.from({ length: places }, (_, i) => spotOf(i))
  const left = Math.min(...all.map((x) => x[0])), high = Math.min(...all.map((x) => x[1])), span = Math.max(...all.map((x) => x[0])) + cardW - left
  // Without a view of your own, everything is centered and as large as fits.
  const fitted = Math.max(least, Math.min(1, room / span))
  const view: Any = s.view || { k: fitted, x: (width - span * fitted) / 2 - left * fitted, y: step - high * fitted }
  const k: number = view.k
  const zoom = (to: number, x = width / 2, y = 200) => {
    const next = Math.max(least, Math.min(largest, to))
    act("view", { k: next, x: x - (x - view.x) * next / k, y: y - (y - view.y) * next / k })
  }
  const stack = (x: Any, spot: number[]) => {
    const big = zoomed(ui, k), { say, quiet, tile } = kit(big), ui1 = ui
    return ((ui: Any) => {
    const thread = (key: string) => ui.col({ key, gap: 3, h: 20, align: "center", justify: "center", w: "full" }, [0, 1, 2].map(() => ui.box({ w: 1.5, h: 4, fill: "icon-weak" })))
    const tag = (key: string, icon: string, label: string, color?: string) => ui.row({ key, w: "full", justify: "center" }, [ui.row({ gap: 7, align: "center", h: 32, px: 12, radius: 10, clip: 10, fill: "surface-1", border: "border-base" }, [color && ui.box({ pin: cover, fill: color, opacity: 0.12 }), ui.icon(icon, { size: 15, color: color || "icon-weak", shrink: false }), ui.text(label, { size: 13, weight: "medium", color: color ? "text-strong" : "text-weak", noWrap: true })])])
    const i = x.live && x.item ? line.findIndex((l) => l[0] === x.station) : -1, a = x.agent, who = a?.id || (i < 0 ? null : line[i][2]), item = x.item || x.held, chosen = x.n === d.seat
    const [name, about]: Any[] = !team && !paused ? ["Stopped", "Type /factory and what you want to achieve in the chat."]
      : !x.live ? [paused ? "Paused" : "Not started", x.refused || (paused ? "Resume to go on." : x.detail || "Starts soon.")]
      : x.trouble ? ["On hold", trouble && (x.problem || x.detail) === trouble.text ? "Waits for the problem above." : x.problem || x.detail || ""]
      : who ? [crew[who].name, a ? a.live || a.text || crew[who].job : line[i] ? line[i][3] : ""]
      : x.phase === "Covered" ? ["Watching", "New work starts by itself when the project changes."]
      : [x.phase === "Waiting" ? "Waiting" : "Preparing", x.detail || "Getting ready"]
    const said = (x.lines || []).filter((e: Any) => e.text !== about).slice(-2), live = x.live && !x.trouble && !!who, before = line[i - 1], after = line[i + 1]
    const card = ui.col({ key: "card", w: "full", h: cardH, gap: 13, pad: 18, radius: 16, fill: "surface-1", border: chosen && open.length > 1 ? blue : "border-base", clip: 16 }, [
      ui.row({ key: "work", gap: 10, align: "center", w: "full" }, [
        ui.box({ px: 7, py: 3, radius: 6, fill: "surface-3", shrink: false }, [ui.text(two(x.n), { size: 12, mono: true, weight: "semibold", color: "text-base" })]),
        item ? ui.box({ key: "open-" + item.id, grow: 1, minW: 0, radius: 6, hover: "surface-hover", help: item.title, onPress: () => act("item", item.id) }, [ui.text(item.title, { size: 14, weight: "semibold", color: "text-strong", truncate: true })]) : ui.box({ key: "none", grow: 1, minW: 0 }, [ui.text("Session " + x.n, { size: 14, weight: "semibold", color: "text-strong", truncate: true })]),
        // The grip moves with the pointer, so each step starts where the card was last drawn.
        ui.box({ key: "grip", w: 28, h: 26, shrink: false, center: true, radius: 6, hover: "surface-hover" }, [ui.icon("sf-grip", { size: 16, color: "icon-weak" }), ui.surface({ key: "hold", pin: cover, w: 28, h: 26, cursor: "grab", label: "Move session " + x.n,
          onPointerDown: (e: Any) => { if (e.button === "left") act("grab", { n: x.n, x: e.x, y: e.y }) },
          onPointerMove: (e: Any) => { if (s.grab?.n === x.n) e.buttons & 1 ? act("spots", { ...spots, [x.n]: [spot[0] + (e.x - s.grab.x) / k, spot[1] + (e.y - s.grab.y) / k] }) : act("grab", null) },
          onPointerUp: () => { if (s.grab?.n === x.n) { act("grab", null); act("spots", { ...spots, [x.n]: spot.map((v) => Math.round(v / step) * step) }) } } })]),
      ]),
      ui.row({ key: "who", gap: 12, align: "center", w: "full" }, [
        tile(who || "factory", 40, live || !!x.trouble, x.trouble ? amber : blue),
        ui.text(name, { size: 20, lineHeight: 26, weight: "bold", tracking: -0.4, color: "text-strong", truncate: true, grow: 1, minW: 0 }),
        ...(x.agents || []).filter((id: string) => crew[id] && id !== who).slice(0, 2).map((id: string) => ui.box({ key: "p-" + id, help: crew[id].name, shrink: false }, [tile(id, 24, true, blue)])),
        live && (a?.since || x.since) && quiet(clock(now - (a?.since || x.since)), { tabular: true, noWrap: true, shrink: false }),
      ]),
      say(about, { lineHeight: 20, maxLines: 2, h: 40 }),
      ui.col({ key: "said", gap: 6, w: "full", h: 94, pad: 11, radius: 10, clip: 10, fill: "surface-2" }, said.length ? said.map((e: Any, n: number) => ui.text(e.text, { key: "e" + e.at + n, size: 12, lineHeight: 17, mono: true, color: n === said.length - 1 ? "text-base" : "text-weak", wrap: true, maxLines: 2 })) : [ui.text(live ? "Its steps appear here" : "Nothing in production", { size: 12, lineHeight: 17, mono: true, color: "text-weak" })]),
      ui.spacer({ grow: 1 }),
      ui.row({ key: "bars", gap: 4, w: "full" }, line.map(([id], n) => ui.box({ key: id, grow: 1, h: 4, radius: 2, clip: 2, fill: n < i ? green : n === i ? (x.trouble ? amber : blue) : "surface-3" }, [n === i && live && ui.box({ pin: { left: -40, top: 0, bottom: 0 }, w: 40, h: 4, fill: "#FFFFFF", opacity: 0.6, loop: move("slide:1.8:160:0") })]))),
      ui.row({ key: "foot", gap: 8, w: "full" }, [quiet(i < 0 ? "No item yet" : a?.steps ? "Browser step " + (a.step || 0) + " of " + a.steps : [line[i][1], x.attempt > 1 ? "attempt " + x.attempt : "", x.ending ? "ends after this item" : ""].filter(Boolean).join("  ·  "), { tabular: true, truncate: true, grow: 1, minW: 0 }), i >= 0 && quiet("Stage " + (i + 1) + " of " + line.length, { tabular: true, noWrap: true, shrink: false })]),
    ])
    const pile = ui.box({ key: "pile", w: "full", pb: 14 }, [
      ui.box({ pin: { left: 18, right: 18, top: 40, bottom: 0 }, radius: 16, fill: "surface-1", border: "border-weak" }),
      ui.box({ pin: { left: 9, right: 9, top: 20, bottom: 7 }, radius: 16, fill: "surface-1", border: "border-base" }),
      card,
    ])
    // Checks only reach the Builder if they find something.
    const follows = i < 0 ? "Next: Planner" : !after ? "Then shipped" : after[0] === "build" && x.kind === "check" ? "Builder, if needed" : "Next: " + crew[after[2]].name
    return ui1.col({ key: "seat-" + x.n, gap: 0, pin: { left: view.x + spot[0] * k, top: view.y + spot[1] * k }, w: cardW * k, enter: move("fade scale"), onPress: () => act("seat", x.n) }, [
      x.rework > 0 && i >= 0 && i < 4 ? tag("above", "sf-retry", "Sent back " + (x.rework === 1 ? "once" : x.rework + " times"), amber) : before ? tag("above", "sf-check", before[1] + " done", green) : tag("above", "sf-factory", i < 0 && d.counts.backlog ? d.counts.backlog + " in the backlog" : "From the backlog"),
      thread("t1"), pile, thread("t2"), tag("below", i < 0 ? "sf-planner" : after ? "sf-" + after[2] : "sf-check", follows),
    ])
    })(big)
  }
  const free = (spot: number[]) => ui.box({ key: "add-session", pin: { left: view.x + spot[0] * k, top: view.y + (spot[1] + above) * k }, w: cardW * k, h: cardH * k, radius: 16 * k, center: true, hover: "surface-hover", role: "button", label: "Add session", onPress: () => act("sessions", { count: seats.count + 1 }) }, [
    ui.canvas({ pin: { left: 0, top: 0 }, w: cardW * k, h: cardH * k, shapes: [{ kind: "rect", rect: [1, 1, cardW * k - 2, cardH * k - 2], radius: 16 * k, stroke: "border-strong", strokeWidth: 1.4, dash: [6, 6] }] }),
    ui.row({ gap: 9, align: "center" }, [ui.icon("sf-plus", { size: 18, color: "text-base" }), ui.text("Add session", { size: 14, weight: "semibold", color: "text-base", noWrap: true })]),
  ])
  // Far out, every other dot is enough.
  const every = step * k * (k < 0.7 ? 2 : 1), wrap = (v: number) => ((v % every) + every) % every
  const dots = ui.canvas({ key: "grid", pin: { left: 0, top: 0 }, w: width, h: 2000, shapes: Array.from({ length: Math.ceil(2000 / every) }, (_, i) => ({ kind: "line", from: [wrap(view.x), wrap(view.y) + i * every], to: [width, wrap(view.y) + i * every], color: "border-strong", width: 1.8, cap: "round", dash: [0.1, every - 0.1] })) })
  const bar = (key: string, pin: Any, children: Any[]) => ui.row({ key, pin, gap: 4, align: "center", h: 44, px: 6, radius: 14, fill: "surface-1", border: "border-base" }, children)
  const small = (key: string, icon: string, label: string, onPress: () => void) => ui.iconButton({ key, icon, size: "small", label, help: label, onPress })
  const moved = Object.keys(spots).length > 0
  const board = ui.box({ key: "board", w: "full", grow: 1, minH: 0, clip: true }, [
    dots,
    ui.surface({ key: "pan", pin: cover, w: "full", h: "full", cursor: s.grab && !s.grab.n ? "grabbing" : "grab", label: "Canvas. Drag to move, scroll to look around, hold Command and scroll to zoom.",
      onPointerDown: (e: Any) => { if (e.button === "left" || e.button === "middle") act("grab", { x: e.x, y: e.y, view }) },
      onPointerMove: (e: Any) => { if (s.grab?.view) e.buttons & 5 ? act("view", { ...s.grab.view, x: s.grab.view.x + e.x - s.grab.x, y: s.grab.view.y + e.y - s.grab.y }) : act("grab", null) },
      onPointerUp: () => { if (s.grab) act("grab", null) },
      onScroll: (e: Any) => e.mod || e.ctrl ? zoom(k * Math.exp(-e.dy / 300), e.x, e.y) : act("view", { ...view, x: view.x - e.dx, y: view.y - e.dy }) }),
    ...open.map((x: Any, i: number) => stack(x, spotOf(i))),
    more && free(spotOf(open.length)),
    bar("zoom", { left: narrow ? 10 : 20, bottom: 16 }, [small("fit", "sf-fit", "Fit everything", () => act("view", null)), small("out", "sf-minus", "Zoom out", () => zoom(k / 1.2)), ui.text(Math.round(k * 100) + "%", { size: 13, mono: true, color: "text-base", noWrap: true, w: 42 }), small("in", "sf-plus", "Zoom in", () => zoom(k * 1.2)), moved && !narrow && press("Tidy up", "spots", { variant: "ghost" })]),
    seats.most > 1 && (team || paused) && bar("sessions", narrow ? { right: 10, bottom: 16 } : { left: Math.round(width / 2 - 88), bottom: 16 }, [
      seats.count > 1 && small("fewer", "sf-minus", "Fewer sessions", () => act("sessions", { count: seats.count - 1 })),
      ui.box({ px: 8, help: "Each session builds an item of its own. More sessions use more memory and more model calls." }, [ui.text(many(seats.count, "session"), { size: 13, weight: "semibold", color: "text-strong", noWrap: true })]),
      seats.count < seats.most && small("further", "sf-plus", "More sessions", () => act("sessions", { count: seats.count + 1 })),
    ]),
    width >= 860 && ui.row({ key: "legend", pin: { right: 20, bottom: 29 }, gap: 14, align: "center" }, [["Done", green], ["Working", blue], ["On hold", amber]].map(([label, color]) => ui.row({ key: label, gap: 6, align: "center" }, [dot(color), quiet(label, { noWrap: true })]))),
  ])

  // Agents ----------------------------------------------------------------------
  const spoken = (e: Any, i: number, last: boolean) => ui.row({ key: e.at + "-" + i, gap: 12, align: "start", w: "full" }, [
    quiet(time(e.at), { tabular: true, lineHeight: 21, shrink: false, noWrap: true }),
    say(e.text + (e.times > 1 ? "  (" + e.times + " times)" : ""), { color: last ? "text-strong" : e.kind === "thought" ? "text-weak" : "text-base", maxLines: s.agent ? 6 : 3, grow: 1 }),
  ])
  const stage = (id: string) => {
    const a = d.agents[id] || {}, c = crew[id], working = a.state === "working", log = squash(a.log || []).slice(s.agent ? -40 : -4)
    return ui.col({ key: "stage", gap: 14, w: "full", radius: 18, fill: "surface-1", border: "border-weak", pad: narrow ? 16 : 20, layout: true }, [
      ui.row({ gap: 13, align: "center", w: "full" }, [
        tile(id, 40, working || !!s.agent, blue),
        ui.col({ gap: 1, grow: 1, minW: 0 }, [ui.text(c.name, { size: 16, weight: "semibold", color: "text-strong" }), quiet(working && a.text || c.job, { truncate: true })]),
        working ? ui.text(clock(now - (a.since || now)), { size: 16, weight: "medium", tabular: true, color: "text-strong", shrink: false }) : a.calls ? quiet(many(a.calls, "call"), { shrink: false }) : null,
        s.agent && a.session && press("Open session", "session", { data: a.session, variant: "outline" }),
        s.agent && ui.iconButton({ key: "close", icon: "sf-x", size: "small", label: "Close", onPress: () => act("agent", null) }),
      ]),
      a.steps && working ? ui.row({ gap: 8, align: "center", w: "full" }, [ui.box({ grow: 1, h: 4, radius: 2, clip: 2, fill: "surface-3" }, [ui.box({ w: Math.round(100 * Math.min(1, (a.step || 0) / a.steps)) + "%", h: 4, radius: 2, fill: blue })]), quiet("Step " + (a.step || 0) + " of " + a.steps, { tabular: true, shrink: false })]) : null,
      (log.length > 0 || working && a.live || s.agent) && ui.col({ gap: 7, w: "full", maxH: s.agent ? 460 : 260, scrollY: true, stickBottom: true }, [
        ...(log.length ? log.map((e: Any, i: number) => spoken(e, i, i === log.length - 1 && !(working && a.live))) : s.agent && !a.live ? [quiet("Nothing to show yet.")] : []),
        working && a.live && ui.row({ key: "live", gap: 12, align: "start", w: "full" }, [quiet(time(now), { tabular: true, lineHeight: 21, shrink: false, noWrap: true }), say(a.live, { color: "text-strong", maxLines: 5, grow: 1 })]),
      ]),
    ])
  }
  // Everyone else waits as an icon and opens up while working.
  const member = (id: string) => {
    const a = d.agents[id] || {}, c = crew[id], working = a.state === "working"
    return ui.row({ key: "a-" + id, gap: 9, align: "center", radius: 14, py: 5, pl: working ? 5 : 0, pr: working ? 13 : 0, fill: working || s.agent === id ? "surface-2" : undefined, hover: "surface-hover", layout: true, help: c.name + ". " + c.job, onPress: () => act("agent", s.agent === id ? null : id) }, [
      tile(id, 32, working, blue),
      working && ui.text(c.name, { size: 13, weight: "medium", color: "text-strong", noWrap: true }),
      working && quiet(clock(now - (a.since || now)), { tabular: true, noWrap: true }),
    ])
  }
  const people = ui.row({ key: "team", gap: 10, align: "center", wrap: true, w: "full" }, Object.keys(crew).map(member))

  // Work --------------------------------------------------------------------------
  const ship = (n: number) => press(d.finishing ? "Shipping" : n > 1 ? "Ship all " + n : "Ship", "finish", { variant: "primary", disabled: !on || d.finishing })
  const waiting = d.ready.filter((i: Any) => i.status === "ready"), blind = waiting.filter((i: Any) => i.untested).length
  const approve = waiting.length > 0 && notice("approve", "#7C83FF", [
    ui.col({ gap: 2, grow: 1, minW: 160 }, [title(many(waiting.length, "change") + (waiting.length === 1 ? " waits" : " wait") + " for your approval"), blind > 0 && quiet(blind === waiting.length ? "Not tested, because this project cannot run here." : many(blind, "change") + " could not be tested.", { wrap: true })]),
    press("Review", waiting.length === 1 ? "item" : "tab", { data: waiting.length === 1 ? waiting[0].id : "ready", variant: "ghost" }), ship(waiting.length),
  ])
  const asks: Any[] = d.needs
  const ask = asks.length > 0 && notice("ask", amber, [
    ui.col({ gap: 2, grow: 1, minW: 160 }, [title(asks.length === 1 ? "One question for you" : asks.length + " questions for you"), quiet(asks[0].question.text, { wrap: true, maxLines: 3, lineHeight: 20 })]),
    press("Answer", asks.length === 1 ? "item" : "tab", { id: "ask", data: asks.length === 1 ? asks[0].id : "needs", variant: "primary" }),
  ])
  const tabs: Any[] = [["backlog", "Next up", [...(d.deciding || []), ...d.backlog]], ["ready", "To approve", d.ready], ["needs", "Needs you", asks], ["shipped", "Shipped", d.shipped], ["passed", "No change needed", d.passed], ["aside", "Set aside", d.aside || []]].filter((x: Any) => x[0] === "backlog" || x[2].length)
  const tab = tabs.find((x) => x[0] === s.tab) || tabs[0], list: Any[] = tab[2]
  const total: Any = { shipped: d.counts.shipped, passed: d.counts.passed, needs: d.counts.needs, aside: d.counts.aside }
  // Items to build at the same time. One that has just started stays chosen.
  const choose = (team || paused) && seats.most > 1 && d.backlog.length > 1, begun = seats.open.filter((x: Any) => x.item).map((x: Any) => x.item.id)
  const picked: number[] = choose ? (s.picked || []).filter((id: number) => begun.includes(id) || d.backlog.some((i: Any) => i.id === id)) : []
  const rise = Math.min(seats.most, picked.length)
  const selection = tab[0] === "backlog" && picked.length > 0 && ui.row({ key: "selection", gap: 10, align: "center", wrap: true, w: "full", radius: 12, fill: "surface-2", px: 12, py: 9 }, [
    ui.col({ gap: 2, grow: 1, minW: 160 }, [ui.text(picked.length + " selected", { size: 14, weight: "semibold", color: "text-strong" }), quiet(picked.length < 2 ? "Select another item to build them at the same time." : [rise > seats.count ? "Raises parallel sessions to " + rise + "." : "", picked.length > seats.most ? seats.most + " at a time, the others follow." : "", "They start as soon as sessions are free."].filter(Boolean).join(" "), { wrap: true, lineHeight: 19 })]),
    press("Clear", "picked", { data: [], variant: "ghost" }),
    press("Build " + (picked.length > 1 ? picked.length + " " : "") + "in parallel", "backlog", { id: "parallel", data: { op: "parallel", ids: picked }, variant: "primary", disabled: picked.length < 2 }),
  ])
  const entry = (i: Any, n: number) => {
    const about = [i.waits, kinds[i.kind] || i.kind, i.untested ? "not tested" : "", i.source === "you" ? "added by you" : "", tab[0] === "shipped" ? ago(now, i.shipped || i.finished) : ""].filter(Boolean).join("  ·  ")
    return ui.row({ key: "i-" + i.id, gap: 12, align: "center", w: "full", px: 12, py: 11, radius: 12, hover: "surface-hover", hoverGroup: true, onPress: () => act("item", i.id) }, [
      choose && i.status === "queued" && ui.checkbox({ key: "c" + i.id, text: "", label: "Select " + i.title, help: "Select to build in parallel", surface: "layer-1", shrink: false, checked: picked.includes(i.id), onChange: () => act("picked", picked.includes(i.id) ? picked.filter((id) => id !== i.id) : [...picked, i.id]) }),
      ui.col({ gap: 3, grow: 1, minW: 0 }, [
        ui.text(i.title, { size: 14, weight: "medium", color: "text-strong", ...(narrow ? { wrap: true, maxLines: 2 } : { truncate: true }) }),
        quiet(i.question ? i.question.text : i.status === "blocked" ? "The Planner decides how to go on" : i.status === "aside" && i.reason ? i.reason : about, { truncate: true, help: i.waits }),
      ]),
      i.status === "queued" && n > 0 && ui.iconButton({ key: "u" + i.id, icon: "sf-up", size: "small", label: "Do next", help: "Do next", onPress: () => act("backlog", { op: "move", id: i.id, to: 0 }) }),
      i.status === "queued" && ui.iconButton({ key: "x" + i.id, icon: "sf-x", size: "small", label: "Remove", help: "Remove", onPress: () => act("backlog", { op: "remove", id: i.id }) }),
      i.question && press("Answer", "item", { id: "q" + i.id, data: i.id, variant: "outline" }),
      i.status === "aside" && press("Retry", "backlog", { id: "r" + i.id, data: { op: "retry", id: i.id }, variant: "ghost" }),
    ])
  }
  const work = ui.col({ key: "work", gap: 10, w: "full", radius: 18, fill: "surface-1", border: "border-weak", pad: narrow ? 6 : 10 }, [
    ui.row({ gap: narrow ? 2 : 4, wrap: true, w: "full", align: "center" }, tabs.map(([id, label, items]) => chip("tab-" + id, label, tab[0] === id, () => act("tab", id), total[id] ?? items.length))),
    tab[0] === "backlog" && s.field ? ui.row({ gap: 8, align: "center", w: "full", px: narrow ? 6 : 12 }, [ui.box({ grow: 1, minW: 0 }, [s.field()]), press("Add", "add")]) : null,
    selection,
    list.length ? ui.col({ gap: 0, w: "full", maxH: 460, scrollY: true }, list.map(entry)) : ui.box({ px: 12, py: 8 }, [quiet("Nothing planned." + (on ? " The Scout looks for work that fits the goal." : ""), { wrap: true })]),
  ])

  // What was done, by whom, for review later --------------------------------------
  const history: Any[] = d.history?.items || []
  const groups: Any[] = [["all", "All", () => true], ["shipped", "Shipped", (i: Any) => i.status === "shipped"], ["open", "Open", (i: Any) => !["shipped", "passed", "aside"].includes(i.status)], ["failed", "Had problems", (i: Any) => i.status === "aside" || i.failed], ["passed", "No change needed", (i: Any) => i.status === "passed"]]
  const review = () => {
    const group = groups.find((g) => g[0] === s.result) || groups[0], words = String(s.query || "").toLowerCase().split(/\s+/).filter(Boolean)
    const roles = Object.keys(crew).filter((id) => history.some((i) => i.agents.includes(id)))
    const who = roles.includes(s.who) ? s.who : null
    const shown = history.filter((i) => group[2](i) && (!who || i.agents.includes(who)) && words.every((w) => ["#" + i.id, i.title, i.summary, i.reason, i.commit].join(" ").toLowerCase().includes(w)))
    const card = (i: Any) => {
      const [label, color] = resultOf(i), told = i.question || (i.status === "aside" || i.status === "blocked" || i.status === "queued" ? i.reason : i.summary)
      const facts = [kinds[i.kind] || i.kind, i.source === "you" ? "added by you" : "", i.attempts > 1 ? i.attempts + " attempts" : "", i.ms ? clock(i.ms) : "", i.untested ? "not tested" : "", i.commit || ""].filter(Boolean).join("  ·  ")
      return ui.row({ key: "r-" + i.id, gap: 14, align: "start", w: "full", px: narrow ? 8 : 12, py: 12, radius: 12, hover: "surface-hover", onPress: () => act("item", i.id) }, [
        ui.col({ gap: 5, grow: 1, minW: 0 }, [
          ui.row({ gap: 8, align: "center", w: "full" }, [dot(color), ui.text(label, { size: 13, weight: "medium", color: "text-strong", noWrap: true }), quiet(time(i.at), { tabular: true, noWrap: true })]),
          ui.text(i.title, { size: 15, lineHeight: 21, weight: "semibold", color: "text-strong", wrap: true, maxLines: 2 }),
          told && say(told, { maxLines: 2 }),
          quiet(facts, { wrap: true, tabular: true }),
          i.agents.length > 0 && ui.row({ gap: 5, wrap: true, pt: 3 }, i.agents.filter((id: string) => crew[id]).map((id: string) => ui.box({ key: "w-" + id, help: crew[id].name }, [tile(id, 22, true)]))),
        ]),
        i.shot && ui.box({ key: "shot", w: narrow ? 84 : 148, shrink: false }, [s.image(i.id, i.shot.n, i.shot.name, i.at)]),
      ])
    }
    const days: Any[] = []
    for (const i of shown) { const name = day(now, i.at); if (days[days.length - 1]?.[0] !== name) days.push([name, []]); days[days.length - 1][1].push(i) }
    return ui.col({ key: "review", gap: 18, w: "full", pt: 6 }, [
      ui.row({ key: "now", gap: 12, align: "center", w: "full", radius: 14, fill: "surface-1", border: "border-weak", px: 16, py: 13, hover: "surface-hover", onPress: () => act("page", "floor") }, [
        dot(accent, on && !trouble), ui.col({ gap: 2, grow: 1, minW: 0 }, [ui.text(headline, { size: 14, weight: "semibold", color: "text-strong", truncate: true }), quiet([state, lead && crew[lead].name, spent && d.item ? spent : "", many(d.counts.backlog, "item") + " planned"].filter(Boolean).join("  ·  "), { tabular: true, wrap: true })]),
      ]),
      ui.col({ key: "filters", gap: 10, w: "full" }, [
        s.search && s.search(),
        ui.row({ gap: narrow ? 2 : 4, wrap: true, w: "full" }, groups.filter((g) => g[0] === "all" || g[0] === group[0] || history.some(g[2])).map((g) => chip("g-" + g[0], g[1], g === group, () => act("result", g[0]), history.filter(g[2]).length))),
        roles.length > 1 && ui.row({ gap: 6, wrap: true, w: "full", align: "center" }, [quiet("Work by", { noWrap: true }), ...roles.map((id) => ui.row({ key: "by-" + id, gap: 7, align: "center", pad: 3, pr: who === id ? 10 : 3, radius: 11, fill: who === id ? "surface-3" : undefined, hover: "surface-hover", help: crew[id].name, onPress: () => act("who", who === id ? null : id) }, [tile(id, 26, !who || who === id), who === id && ui.text(crew[id].name, { size: 13, weight: "medium", color: "text-strong", noWrap: true })]))]),
      ]),
      ...days.map(([name, items]) => ui.col({ key: "day-" + name, gap: 6, w: "full" }, [title(name), ui.col({ gap: 0, w: "full", radius: 18, fill: "surface-1", border: "border-weak", pad: narrow ? 6 : 8 }, items.map(card))])),
      !shown.length && ui.box({ key: "none", py: 12 }, [say(history.length ? "Nothing matches these filters." : "Nothing has been done yet. Every item the factory works on appears here with its agents, checks and screenshots.")]),
      history.length > 0 && quiet("The last " + (d.history.limit || 20) + " finished items are kept. Older ones are removed with their screenshots. Commits stay in Git.", { wrap: true, lineHeight: 20 }),
    ])
  }

  // One item --------------------------------------------------------------------
  const passed = (i: Any) => !i.untested && ["shipped", "ready", "verified", "passed"].includes(i.status)
  const part = (name: string, children: Any[]) => ui.col({ key: "part-" + name, gap: 10, w: "full" }, [title(name), ...children])
  // Answers to choose from, the recommended one first, and room for another.
  const questionOf = (i: Any) => {
    const q = i.question, options = [q.recommended, ...q.options.filter((o: string) => o !== q.recommended)]
    return ui.col({ key: "question", gap: 14, w: "full", radius: 18, fill: "surface-1", border: "border-weak", pad: narrow ? 16 : 20 }, [
      ui.text(q.text, { size: 17, lineHeight: 24, weight: "semibold", color: "text-strong", wrap: true, selectable: true }),
      q.why && say(q.why, { selectable: true }),
      ui.col({ gap: 8, w: "full" }, options.map((o: string, n: number) => ui.row({ key: "o" + n, gap: 12, align: "center", w: "full", px: 14, py: 12, radius: 12, fill: "surface-2", border: n ? "border-weak" : "border-strong", hover: "surface-hover", onPress: () => act("backlog", { op: "answer", id: i.id, text: o }) }, [say(o, { color: "text-strong", grow: 1 }), !n && quiet("Recommended", { shrink: false, noWrap: true })]))),
      s.reply && ui.row({ gap: 8, align: "center", w: "full" }, [ui.box({ grow: 1, minW: 0 }, [s.reply()]), press("Send", "answer", { data: i.id })]),
      quiet(i.suite ? "Nothing else can be verified until your tests pass." : "The factory works on other items until you answer.", { wrap: true }),
    ])
  }
  // One attempt, with everything each agent did in it.
  const attempt = (i: Any, a: Any): Any[] => {
    const [label, color] = outcomes[a.outcome] || (on ? ["In production", "#FF7A3D"] : outcomes.interrupted), b = a.metrics?.before || {}, c = a.metrics?.after || {}
    const mark = (ok: Any) => ui.icon(ok === false ? "sf-x" : ok ? "sf-check" : "sf-clock", { size: 17, mt: 2, color: ok === false ? red : ok ? green : "icon-weak" })
    const row = (key: string, ok: Any, text: string) => ui.row({ key, gap: 10, align: "start", w: "full" }, [mark(ok), say(text, { grow: 1 })])
    const checks = [...(a.checks || []).map((x: Any, n: number) => row("c" + n, x.ok, x.label)), a.suite && ["passed", "failed"].includes(a.suite.status) && row("suite", a.suite.status === "passed", "Project tests " + a.suite.status)].filter(Boolean)
    const measured = Object.keys(measures).filter((k) => typeof b[k] === "number" && typeof c[k] === "number" && b[k] !== c[k])
    const agent = (x: Any, n: number) => {
      const c = crew[x.role] || crew.factory, facts = [x.model && String(x.model).split("/").pop(), x.at && when(now, x.at), x.ms !== undefined && clock(x.ms)].filter(Boolean).join("  ·  ")
      return ui.row({ key: "g" + n, gap: 12, align: "start", w: "full" }, [
        tile(crew[x.role] ? x.role : "factory", 30, true),
        ui.col({ gap: 4, grow: 1, minW: 0 }, [
          ui.row({ gap: 8, align: "center", wrap: true, w: "full" }, [ui.text(c.name, { size: 14, weight: "semibold", color: "text-strong", noWrap: true }), quiet(facts, { tabular: true, wrap: true })]),
          x.text ? say(x.text, { selectable: true, ...(x.ok === false ? { color: red } : {}) }) : quiet("Details not recorded"),
          x.reason && say(x.reason, { selectable: true, color: "text-weak" }),
          x.rejected && say("Not accepted. " + x.rejected, { selectable: true, color: red }),
          ...(x.missing || []).map((m: string, k: number) => say("Missing: " + m, { key: "m" + k, selectable: true })),
        ]),
        s.sessions && x.session && press("Open session", "session", { id: n, data: x.session, variant: "ghost" }),
      ])
    }
    return [
      ui.col({ key: "attempts", gap: 10, w: "full" }, [
        i.attempts.length > 1 && ui.row({ gap: 4, wrap: true, w: "full" }, i.attempts.map((x: Any) => chip("n" + x.n, "Attempt " + x.n, x.n === a.n, () => act("attempt", x.n)))),
        ui.row({ gap: 9, align: "center", wrap: true, w: "full" }, [dot(color), ui.text(label, { size: 14, weight: "semibold", color: "text-strong", noWrap: true }), quiet([a.started && when(now, a.started) + (a.finished ? " to " + time(a.finished) : ""), a.started && a.finished ? clock(a.finished - a.started) : "", a.restarts ? "restarted " + (a.restarts === 1 ? "once" : a.restarts + " times") : "", a.commit ? "commit " + a.commit.slice(0, 8) : "", a.branch].filter(Boolean).join("  ·  "), { tabular: true, wrap: true })]),
        a.reason && a.reason !== i.reason && say(a.reason, { selectable: true }),
      ]),
      a.shots?.length ? part("Screenshots", [ui.row({ gap: 14, wrap: true, w: "full", align: "start" }, a.shots.map((n: string) => ui.col({ key: n, gap: 7, w: n.endsWith("phone") ? (narrow ? "46%" : 150) : narrow ? "full" : "48%" }, [s.image(i.id, a.n, n, a.finished), quiet({ before: "Before", after: "After", "before-phone": "Phone, before", "after-phone": "Phone, after" }[n] as string)])))]) : null,
      a.summary || a.cause ? part("What changed", [a.summary && say(a.summary, { color: "text-strong", weight: "medium", selectable: true }), a.cause && say(a.cause, { selectable: true }), ...(a.files || []).map((f: string) => ui.text(f, { key: "f-" + f, size: 12, mono: true, color: "text-weak", wrap: true, selectable: true }))]) : null,
      part("Who did what", a.agents?.length ? [ui.col({ gap: 16, w: "full" }, a.agents.map(agent))] : [quiet(a.partial ? "Agent history not recorded" : "No agent has answered yet")]),
      checks.length || a.tests?.length ? part("Checks", [...checks, a.tests?.length > 0 && quiet("Browser tests: " + a.tests.map((t: Any) => t.title).join(", "), { wrap: true, lineHeight: 20 })]) : null,
      a.review ? part("Why the Verifier accepted it", [say(a.review, { selectable: true })]) : null,
      measured.length ? part("Measurements", measured.map((k) => ui.row({ key: "z-" + k, gap: 12, w: "full" }, [say(measures[k], { grow: 1 }), say(b[k] + " → " + c[k], { tabular: true, noWrap: true, wrap: false, shrink: false, color: c[k] < b[k] ? green : "text-base" })]))) : null,
      i.patch ? part("Changed code", [
        ui.col({ key: "code", w: "full", radius: 14, fill: "surface-1", border: "border-weak", pad: 14, maxH: 460, scrollY: true, scrollX: true }, i.patch.split("\n").map((l: string, n: number) => ui.text(l || " ", { key: "p" + n, size: 12, mono: true, lineHeight: 18, noWrap: true, color: l.startsWith("+") && !l.startsWith("+++") ? green : l.startsWith("-") && !l.startsWith("---") ? red : "text-weak" }))),
        i.more > 0 && (i.full ? quiet(many(i.more, "more line") + ". The saved report has all of them.", { wrap: true }) : ui.row({ gap: 0 }, [press("Show " + many(i.more, "more line"), "full", { data: true, variant: "outline" })])),
      ]) : null,
      a.log?.length ? part("Activity", squash(a.log).map((e: Any, n: number) => ui.row({ key: "h" + n, gap: 12, align: "start", w: "full" }, [quiet(time(e.at), { tabular: true, shrink: false, noWrap: true, lineHeight: 21 }), !narrow && ui.text(crew[e.who.toLowerCase()]?.name || e.who, { size: 13, weight: "medium", color: "text-strong", w: 100, shrink: false, lineHeight: 21 }), say(e.text + (e.times > 1 ? "  (" + e.times + " times)" : ""), { grow: 1 })]))) : null,
    ]
  }
  const detail = (i: Any) => ui.col({ key: "detail", gap: 24, w: "full", pt: 10 }, [
    ui.row({ gap: 8, align: "center", w: "full" }, [ui.iconButton({ key: "back", icon: "sf-back", size: "small", label: "Back", onPress: () => act("item", null) }), quiet([kinds[i.kind] || i.kind, "#" + i.id].join("  ·  ")), ui.spacer({ grow: 1 }), !!i.attempts?.length && press("Save report", "export", { data: i.id, variant: "ghost" }), i.status === "aside" && press("Retry", "backlog", { data: { op: "retry", id: i.id }, variant: "outline" }), i.status === "ready" && ship(waiting.length)]),
    ui.text(i.title, { size: narrow ? 22 : 28, lineHeight: narrow ? 28 : 35, weight: "bold", tracking: -0.4, color: "text-strong", wrap: true }),
    ui.row({ key: "facts", gap: 9, align: "center", wrap: true, w: "full" }, [dot(resultOf(i)[1]), ui.text(i.status === "queued" && !i.attempts?.length ? "Planned" : resultOf(i)[0], { size: 14, weight: "semibold", color: "text-strong", noWrap: true }), quiet([i.source === "you" ? "requested by you" : "found by the Scout", i.approved && "approved by you " + when(now, i.approved), i.shipped ? "shipped" + (i.target ? " to " + i.target : "") + " " + when(now, i.shipped) : i.finished && when(now, i.finished)].filter(Boolean).join("  ·  "), { wrap: true, tabular: true })]),
    i.question && questionOf(i),
    i.reason && !i.question && notice("reason", i.status === "aside" ? "#8A94A6" : amber, [ui.col({ gap: 2, grow: 1, minW: 0 }, [i.status === "aside" && title("Set aside, not done"), i.status === "blocked" && title("The Planner decides how to go on"), say(i.reason, { selectable: true })])]),
    i.untested && notice("untested", amber, [ui.col({ gap: 2, grow: 1, minW: 0 }, [title("Not tested"), say(i.untested + (/[.!?]$/.test(i.untested) ? "" : ".") + (i.status === "ready" ? " Please read the change before you ship it." : ""), { selectable: true })])]),
    i.criteria?.length ? part("What it must do", i.criteria.map((c: string, n: number) => ui.row({ key: "k" + n, gap: 10, align: "start", w: "full" }, [ui.icon(passed(i) ? "sf-check" : "sf-clock", { size: 17, mt: 2, color: passed(i) ? green : "icon-weak" }), say(c, { grow: 1 })]))) : i.detail && say(i.detail),
    i.unseen ? part("Not covered by a test", [say(i.unseen, { selectable: true })]) : null,
    i.answers?.length ? part("Your answers", i.answers.map((a: Any, n: number) => ui.col({ key: "w" + n, gap: 2, w: "full" }, [quiet(a.question, { wrap: true, lineHeight: 20 }), say(a.answer, { selectable: true })]))) : null,
    i.notes?.length ? part("Decisions", i.notes.map((x: Any, n: number) => ui.row({ key: "d" + n, gap: 12, align: "start", w: "full" }, [quiet(time(x.at), { tabular: true, shrink: false, noWrap: true, lineHeight: 21 }), say((decisions[x.decision] || x.decision) + (x.reason ? ". " + x.reason : ""), { grow: 1 })]))) : null,
    ...(i.attempts?.length ? attempt(i, i.attempts.find((a: Any) => a.n === i.attempt) || i.attempts[i.attempts.length - 1]) : [i.finished && quiet(i.dropped ? "Only the last " + (d.history?.limit || 20) + " finished items keep their agents, checks and screenshots." : "Agent history not recorded", { wrap: true, lineHeight: 20 })]),
  ])

  const cannot = team && !trouble && !waiting.length && d.setup?.untested
  const told = [
    s.issue && notice("issue", red, [say(s.issue, { grow: 1 })]),
    s.saved && notice("saved", green, [say("Saved to " + s.saved, { grow: 1, selectable: true })]),
  ]
  if (!status && !(s.item && d.selected)) {
    const news = [...told, held, d.delivery?.waiting && notice("waiting", amber, [say(d.delivery.waiting, { grow: 1 })]), ask, approve, cannot && quiet("This project cannot run here, so changes are reviewed but not tested. " + d.setup.untested, { wrap: true, lineHeight: 20 })].filter(Boolean)
    const drawer = (id: string, label: string, count?: Any) => chip("drawer-" + id, label, s.drawer === id, () => act("drawer", s.drawer === id ? null : id), count)
    // The canvas takes all the room that the bars above and below leave.
    return ui.col({ w: "full", h: "full", fill: "bg-base", clip: true }, [
      ui.col({ key: "bar", gap: 10, w: "full", px: narrow ? 14 : 20, py: 11, fill: "surface-1", border: "border-weak", shrink: false }, [
        top,
        ui.row({ key: "place", gap: 10, align: "center", w: "full" }, [pages, dot(accent, on && !trouble), ui.text(summary, { size: 14, weight: "semibold", color: "text-strong", noWrap: true, shrink: false }), !narrow && d.goal ? quiet(d.goal, { truncate: true, grow: 1, minW: 0, help: d.goal }) : null]),
      ]),
      // Always there, so that news never rebuilds the canvas below it.
      ui.col({ key: "news", gap: 8, w: "full", px: narrow ? 10 : 20, pt: news.length ? 12 : 0, shrink: false }, news),
      board,
      ui.col({ key: "drawer", w: "full", fill: "surface-1", border: "border-weak", shrink: false }, [
        ui.row({ key: "handles", gap: 4, align: "center", w: "full", px: narrow ? 8 : 16, py: 7 }, [drawer("work", "Work", d.counts.backlog), drawer("agents", "Agents")]),
        s.drawer === "work" && ui.col({ key: "open-work", w: "full", h: 330, scrollY: true, px: narrow ? 6 : 16, pb: 14 }, [work]),
        s.drawer === "agents" && ui.col({ key: "open-agents", gap: 14, w: "full", h: 330, scrollY: true, px: narrow ? 10 : 20, pb: 14 }, [people, lead ? stage(lead) : quiet("Nobody is working right now.")]),
      ]),
    ])
  }
  return ui.col({ w: "full", h: "full", fill: "bg-base", scrollY: true, align: "center" }, [
    ui.box({ pin: { left: 0, top: 0, right: 0 }, h: 260, gradient: [accent, "bg-base"], angle: 180, opacity: 0.13 }),
    ui.col({ gap: narrow ? 20 : 26, w: "full", maxW: 920, px: pad, pt: narrow ? 14 : 20, pb: 40, shrink: false }, [
      top,
      pages,
      ...told,
      ...(s.item && d.selected ? [detail(d.selected)] : [ask, approve, review()]),
    ]),
  ])
}
