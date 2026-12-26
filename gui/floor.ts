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
const line = [["plan", "PLAN", "planner"], ["test", "TEST FIRST", "designer"], ["build", "BUILD", "builder"], ["inspect", "INSPECT", "tester"], ["approve", "APPROVE", "verifier"], ["ship", "SHIP", "shipper"]]
const kinds: Any = { feature: ["Feature", "#7C83FF"], bug: ["Bug", "#FF5D5D"], improvement: ["Improvement", "#1FC7B6"], check: ["Check", "#8A94A6"] }
const two = (n: number) => String(n).padStart(2, "0")
export const clock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 3600 ? two(Math.floor(s / 60)) + ":" + two(s % 60) : Math.floor(s / 3600) + "h " + two(Math.floor(s / 60) % 60) + "m" }
const time = (at: number) => { const d = new Date(at); return two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) }
const ago = (now: number, at: number) => { const m = Math.max(0, Math.round((now - at) / 60000)); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago" }

export function floor(ui: Any, d: Any, s: Any, act: (name: string, x?: Any) => void): Any {
  const now = d.now || Date.now(), width = s.width || 900, wide = width >= 860, narrow = width < 560, calm = s.calm === true
  const move = (x: string) => calm ? undefined : x
  const cover = { left: 0, top: 0, right: 0, bottom: 0 }
  const tint = (color: string, opacity: number, radius = 0) => ui.box({ pin: cover, fill: color, opacity, radius })
  const small = (t: string, x: Any = {}) => ui.text(t, { size: 11, color: "text-weaker", ...x })
  const caps = (t: string, x: Any = {}) => ui.text(t, { size: 10, weight: "semibold", tracking: 1.2, color: "text-weaker", noWrap: true, ...x })
  const press = (label: string, name: string, x: Any = {}) => ui.button({ text: label, size: "small", variant: x.variant || "neutral", disabled: x.disabled, key: "b-" + name + (x.id || ""), onPress: () => act(name, x.data) })
  const tile = (id: string, size: number, on = true) => ui.box({ w: size, h: size, radius: size * 0.3, clip: size * 0.3, center: true, shrink: false }, [
    ui.box({ pin: cover, gradient: [crew[id].color, crew[id].color], opacity: on ? 1 : 0.16 }),
    ui.icon("sf-" + id, { size: Math.round(size * 0.58), color: on ? "#FFFFFF" : crew[id].color }),
  ])
  const chip = (kind: string) => ui.box({ radius: 5, clip: 5, px: 6, py: 2, shrink: false }, [tint(kinds[kind]?.[1] || "#8A94A6", 0.16), ui.text(kinds[kind]?.[0] || kind, { size: 10, weight: "semibold", color: kinds[kind]?.[1] || "text-weak", noWrap: true })])

  // Header ------------------------------------------------------------------
  const on = d.running, paused = d.mode === "paused"
  const stuck = on && d.phase === "Blocked" && d.nextRun && new Date(d.nextRun).getTime() > now
  const status = stuck ? ["WAITING", "#F5A524"] : on ? ["RUNNING", "#2FCB8A"] : d.mode === "team" ? ["STARTING", "#F5A524"] : paused ? ["PAUSED", "#F5A524"] : ["STOPPED", "#8A94A6"]
  const figure = (n: number, label: string, color: string, tab: string) => ui.col({ key: "f-" + tab, gap: 1, px: narrow ? 8 : 14, py: 6, radius: 10, hover: "surface-hover", minW: narrow ? 58 : 74, onPress: () => act("tab", tab) }, [
    ui.text(String(n), { size: narrow ? 20 : 26, weight: "bold", tabular: true, color: n ? color : "text-weaker", lineHeight: narrow ? 24 : 30 }),
    caps(label, { size: 9 }),
  ])
  const header = ui.row({ gap: 14, align: "center", wrap: true, w: "full" }, [
    ui.box({ w: 46, h: 46, radius: 14, clip: 14, center: true, shrink: false }, [
      ui.box({ pin: cover, gradient: ["#FF7A3D", "#F364A2", "#7C83FF"], angle: 135 }),
      ui.icon("sf-factory", { size: 27, color: "#FFFFFF" }),
    ]),
    ui.col({ gap: 3, grow: 1, minW: 210 }, [
      ui.row({ gap: 10, align: "center" }, [
        ui.text("SOFTWARE FACTORY", { size: 16, weight: "bold", tracking: 1.6, color: "text-strong", noWrap: true }),
        ui.row({ gap: 6, align: "center", radius: 20, clip: 20, px: 9, py: 3, shrink: false }, [
          tint(status[1], 0.16, 20),
          ui.box({ w: 7, h: 7, radius: 4, fill: status[1], loop: on ? move("blink:1.4:0.25") : undefined }),
          ui.text(status[0], { size: 10, weight: "bold", tracking: 0.8, color: status[1] }),
        ]),
      ]),
      ui.text(d.project + (d.model ? "  ·  " + String(d.model).split("/").pop() : "") + "  ·  " + (d.calls || 0) + " model calls today", { size: 12, color: "text-weak", truncate: true }),
    ]),
    ui.row({ gap: 2, align: "center", shrink: false }, [
      figure(d.counts.shipped, "SHIPPED", "#4B9CFF", "shipped"),
      figure(d.counts.backlog, "BACKLOG", "text-strong", "backlog"),
      figure(d.counts.ready, "TO APPROVE", "#7C83FF", "ready"),
      figure(d.counts.needs, "NEEDS YOU", "#FF5D5D", "needs"),
    ]),
  ])
  const controls = ui.row({ gap: 6, align: "center", wrap: true, w: "full" }, [
    d.goal && ui.row({ gap: 7, grow: 1, minW: 180, align: "center" }, [ui.icon("sf-spark", { size: 14, color: "#F5A524" }), ui.text(d.goal, { size: 12, color: "text-base", truncate: true, help: d.goal })]),
    d.counts.ready > 0 && press("Ship " + d.counts.ready + (d.counts.ready === 1 ? " feature" : " features"), "finish", { variant: "primary", disabled: !on || d.finishing }),
    d.mode === "team" && press("Pause", "pause"),
    paused && press("Resume", "resume", { variant: "primary" }),
    (d.mode === "team" || paused) && press("Stop", "stop", { variant: "ghost" }),
    !["team", "paused"].includes(d.mode) && small("Start with /factory and a goal", { size: 12 }),
  ])

  // Production line -----------------------------------------------------------
  const at = d.item ? line.findIndex((x) => x[0] === d.station) : -1
  const node = ([id, label, who]: string[], i: number) => {
    const st = d.stations[id] || {}, active = i === at && on, done = d.item && (st.state === "done" || i < at), color = crew[who].color, again = st.state === "again" && i > at
    const ms = (st.ms || 0) + (active && d.since ? now - d.since : 0)
    return ui.col({ key: "s-" + id, align: "center", gap: 7, w: narrow ? 48 : 78, shrink: false }, [
      ui.box({ w: 52, h: 52, center: true }, [
        active && ui.box({ pin: cover, radius: 26, border: color, borderWidth: 2, loop: move("blink:1.3:0.15"), scale: 1.12 }),
        ui.box({ w: 42, h: 42, radius: 21, clip: 21, center: true, border: active || done ? color : again ? "#FF5D5D" : "border-base", borderWidth: active ? 2 : 1.5 }, [
          active ? tint(color, 1) : done ? tint(color, 0.18) : null,
          ui.icon(done && !active ? "sf-check" : "sf-" + who, { size: 20, color: active ? "#FFFFFF" : done ? color : "icon-weaker" }),
        ]),
      ]),
      ui.col({ align: "center", gap: 1 }, [
        caps(narrow ? label.split(" ")[0] : label, { size: narrow ? 8 : 10, color: active ? color : done ? "text-base" : "text-weaker" }),
        ui.text(ms ? clock(ms) : again ? "again" : " ", { size: 10, tabular: true, color: active ? "text-base" : "text-weaker" }),
      ]),
    ])
  }
  const belt = (i: number) => {
    const passed = d.item && i < at, feeding = d.item && i === at - 1 && on, color = crew[line[i][2]].color, next = crew[line[i + 1][2]].color
    return ui.box({ key: "l-" + i, grow: 1, h: 4, mt: 24, radius: 2, clip: 2, fill: "surface-3", minW: 6 }, [
      passed && ui.box({ pin: cover, gradient: [color, next], angle: 90, radius: 2 }),
      feeding && ui.box({ pin: { left: -40, top: 0, bottom: 0 }, w: 40, h: 4, radius: 2, fill: "#FFFFFF", opacity: 0.75, loop: move("slide:1.6:240:0") }),
    ])
  }
  const track = ui.row({ align: "start", w: "full" }, line.flatMap((x, i) => i < line.length - 1 ? [node(x, i), belt(i)] : [node(x, i)]))
  const current = d.item ? ui.row({ key: "item", gap: 12, align: "center", w: "full", radius: 12, clip: 12, border: "border-base", px: 14, py: 11, layout: true, hover: "surface-hover", onPress: () => act("item", d.item.id) }, [
    at >= 0 && tint(crew[line[at][2]].color, 0.07),
    ui.text("#" + d.item.id, { size: 20, weight: "bold", tabular: true, color: at >= 0 ? crew[line[at][2]].color : "text-strong" }),
    ui.col({ gap: 3, grow: 1, minW: 0 }, [
      ui.text(d.item.title, { size: 15, weight: "semibold", color: "text-strong", maxLines: 2, wrap: true }),
      ui.row({ gap: 8, align: "center" }, [chip(d.item.kind), small([d.item.criteria?.length ? d.item.criteria.length + (d.item.criteria.length === 1 ? " criterion" : " criteria") : "", d.item.attempt > 1 ? "second attempt" : ""].filter(Boolean).join("  ·  ")), d.rework > 0 && ui.text("Sent back " + d.rework + "×", { size: 11, weight: "medium", color: "#FF5D5D" })]),
    ]),
    d.since && on && ui.col({ align: "end", gap: 1, shrink: false }, [ui.text(clock(now - d.since), { size: 18, weight: "semibold", tabular: true, color: "text-strong" }), caps("AT STATION", { size: 8 })]),
  ]) : ui.row({ key: "item", gap: 10, align: "center", w: "full", radius: 12, border: "border-weak", px: 14, py: 14 }, [
    ui.icon(stuck ? "sf-alert" : "sf-clock", { size: 18, color: stuck ? "#F5A524" : "icon-weak" }),
    ui.text(stuck ? d.detail : on ? "Preparing the next item" : d.mode === "team" ? "Starting" : "Nothing in production", { size: 13, color: "text-base", wrap: true, grow: 1, maxLines: 3 }),
    stuck && small("next try " + time(new Date(d.nextRun).getTime())),
  ])
  const production = ui.col({ gap: 14, w: "full", radius: 16, fill: "surface-1", border: "border-weak", pad: narrow ? 12 : 18 }, [track, current])

  // Agents ----------------------------------------------------------------------
  const row = (e: Any, big: boolean, i: number) => ui.row({ key: e.at + "-" + i, gap: 8, align: "start", w: "full" }, [
    big && ui.text(time(e.at), { size: 11, mono: true, tabular: true, color: "text-weaker", noWrap: true, lineHeight: 17, shrink: false }),
    e.kind === "thought" && ui.icon("sf-spark", { size: 12, mt: 2, color: "icon-weaker", shrink: false }),
    ui.text(e.text, { size: big ? 12 : 11, mono: true, lineHeight: big ? 17 : 15, color: e.kind === "thought" ? "text-weaker" : big ? "text-base" : "text-weak", wrap: true, maxLines: big ? 3 : 2, grow: 1 }),
  ])
  const badge = (a: Any, color: string) => a.state === "working" ? ui.row({ gap: 5, align: "center", shrink: false }, [ui.box({ w: 6, h: 6, radius: 3, fill: color, loop: move("blink:1:0.2") }), ui.text(clock(now - (a.since || now)), { size: 11, weight: "semibold", tabular: true, color })])
    : a.state === "done" ? ui.row({ gap: 4, align: "center", shrink: false }, [ui.icon("sf-check", { size: 13, color: "#2FCB8A" }), small(a.ms ? clock(a.ms) : "done", { tabular: true })])
    : a.state === "failed" ? ui.text("failed", { size: 11, weight: "medium", color: "#FF5D5D" }) : small("idle")
  const steps = (a: Any, color: string) => a.steps ? ui.row({ gap: 3, w: "full", align: "center" }, Array.from({ length: Math.min(24, a.steps) }, (_x, i) => ui.box({ key: "t" + i, grow: 1, h: 5, radius: 2, fill: i < (a.step || 0) ? color : "surface-3" }))) : null
  const lead = s.agent || Object.keys(crew).find((id) => id !== "tester" && d.agents[id]?.state === "working") || (d.agents.tester?.state === "working" ? "tester" : s.last)
  const stage = (id: string) => {
    const a = d.agents[id] || {}, c = crew[id], working = a.state === "working", log = (a.log || []).slice(s.agent ? -40 : -8)
    return ui.col({ key: "stage", w: "full", radius: 16, clip: 16, border: c.color, borderWidth: 1.5, layout: true }, [
      tint(c.color, 0.06),
      ui.box({ w: "full", h: 3, gradient: [c.color, "#FFFFFF", c.color], angle: 90, loop: working ? move("blink:2.2:0.45") : undefined }),
      ui.row({ gap: 14, align: "center", px: 18, pt: 14, pb: 10, w: "full" }, [
        ui.box({ w: 48, h: 48, center: true }, [working && ui.box({ pin: cover, radius: 15, border: c.color, borderWidth: 2, scale: 1.13, loop: move("blink:1.3:0.15") }), tile(id, 48)]),
        ui.col({ gap: 2, grow: 1, minW: 0 }, [
          ui.text(c.name, { size: 18, weight: "bold", color: "text-strong" }),
          ui.text(working ? a.text || c.job : c.job, { size: 12, color: "text-weak", truncate: true }),
        ]),
        ui.col({ align: "end", gap: 3, shrink: false }, [
          working ? ui.text(clock(now - (a.since || now)), { size: 22, weight: "bold", tabular: true, color: c.color }) : badge(a, c.color),
          caps(working ? "WORKING" : (a.calls || 0) + " CALLS", { size: 9 }),
        ]),
        s.agent && ui.row({ gap: 6, shrink: false }, [a.session && press("Open session", "session", { data: a.session, variant: "outline" }), press("Close", "agent", { data: null, variant: "ghost" })]),
      ]),
      a.steps && working ? ui.box({ px: 18, pb: 10, w: "full" }, [steps(a, c.color)]) : null,
      ui.col({ gap: 5, px: 18, pb: 16, pt: 2, w: "full", minH: 96, maxH: s.agent ? 460 : 260, scrollY: true, stickBottom: true }, [
        ...(log.length ? log.map((e: Any, i: number) => row(e, true, i)) : [small("No activity yet")]),
        working && a.live && ui.row({ key: "live", gap: 8, align: "start", w: "full" }, [
          ui.text(time(now), { size: 11, mono: true, tabular: true, color: c.color, lineHeight: 17, shrink: false }),
          ui.text(a.live, { size: 12, mono: true, lineHeight: 17, color: "text-strong", wrap: true, maxLines: 5, grow: 1 }),
          ui.box({ w: 7, h: 14, mt: 2, fill: c.color, loop: move("blink:0.9:0"), shrink: false }),
        ]),
      ]),
    ])
  }
  const card = (id: string) => {
    const a = d.agents[id] || {}, c = crew[id], working = a.state === "working", used = working || a.state === "done" || a.state === "failed", log = (a.log || []).filter((e: Any) => e.kind !== "thought").slice(-3)
    return ui.col({ key: "a-" + id, gap: 9, w: "full", grow: 1, radius: 13, clip: 13, fill: "surface-1", border: working ? c.color : s.agent === id ? "border-strong" : "border-weak", borderWidth: working ? 1.5 : 1, pad: 12, minH: 138, opacity: used || log.length ? 1 : 0.62, hover: "surface-hover", layout: true, onPress: () => act("agent", s.agent === id ? null : id) }, [
      working && tint(c.color, 0.08),
      ui.row({ gap: 9, align: "center", w: "full" }, [
        tile(id, 28, used),
        ui.col({ gap: 0, grow: 1, minW: 0 }, [ui.text(c.name, { size: 13, weight: "semibold", color: "text-strong", truncate: true }), small(c.job, { size: 10, truncate: true })]),
        badge(a, c.color),
      ]),
      a.steps && working ? steps(a, c.color) : null,
      ui.col({ gap: 4, w: "full", grow: 1 }, log.length ? log.map((e: Any, i: number) => row(e, false, i)) : [small("Waiting for work", { mono: true })]),
    ])
  }
  const cols = width >= 1080 ? 4 : wide ? 3 : narrow ? 1 : 2, team = Object.keys(crew), rows: Any[] = []
  for (let i = 0; i < team.length; i += cols) rows.push(ui.row({ key: "r" + i, gap: 10, w: "full", align: "stretch" }, Array.from({ length: cols }, (_x, j) => ui.box({ key: "c" + j, w: (100 / cols).toFixed(2) + "%", shrink: true, minW: 0 }, [team[i + j] ? card(team[i + j]) : null]))))
  const heading = (t: string, extra?: Any) => ui.row({ gap: 10, align: "center", w: "full" }, [caps(t, { size: 11, color: "text-weak" }), ui.box({ grow: 1, h: 1, fill: "border-weak" }), extra])

  // Backlog ---------------------------------------------------------------------
  const tabs = [["backlog", "Backlog", d.backlog], ["ready", "To approve", d.ready], ["needs", "Needs you", d.needs], ["shipped", "Shipped", d.shipped], ["passed", "Checked, no change", d.passed]]
  const tab = tabs.find((x) => x[0] === s.tab) || tabs[0], list: Any[] = tab[2] as Any[]
  const entry = (i: Any, n: number) => ui.row({ key: "i-" + i.id, gap: 11, align: "center", w: "full", px: 12, py: 9, radius: 10, hover: "surface-hover", hoverGroup: true, onPress: () => act("item", i.id) }, [
    tab[0] === "backlog" ? ui.text(String(n + 1), { size: 12, weight: "semibold", tabular: true, color: n ? "text-weaker" : "#FF7A3D", w: 18, shrink: false }) : ui.icon(tab[0] === "needs" ? "sf-alert" : tab[0] === "ready" ? "sf-verifier" : "sf-check", { size: 16, color: tab[0] === "needs" ? "#FF5D5D" : tab[0] === "ready" ? "#7C83FF" : tab[0] === "shipped" ? "#4B9CFF" : "icon-weak" }),
    ui.col({ gap: 2, grow: 1, minW: 0 }, [
      ui.text(i.title, { size: 13, weight: "medium", color: "text-strong", truncate: true }),
      tab[0] === "needs" && i.reason ? ui.text(i.reason, { size: 11, color: "text-weak", truncate: true }) : tab[0] === "shipped" ? small("into " + i.target + " · " + ago(now, i.shipped || i.finished) + (i.commit ? " · " + i.commit : "")) : null,
    ]),
    i.source === "you" && small("added by you"),
    chip(i.kind),
    tab[0] === "backlog" && ui.row({ gap: 2, shrink: false }, [
      n > 0 && ui.iconButton({ key: "u" + i.id, icon: "sf-up", size: "small", label: "Do next", help: "Do next", onPress: () => act("backlog", { op: "move", id: i.id, to: 0 }) }),
      ui.iconButton({ key: "x" + i.id, icon: "sf-x", size: "small", label: "Remove", help: "Remove", onPress: () => act("backlog", { op: "remove", id: i.id }) }),
    ]),
    tab[0] === "needs" && press("Retry", "backlog", { id: "r" + i.id, data: { op: "retry", id: i.id }, variant: "outline" }),
  ])
  const empty: Any = { backlog: on ? "The backlog is empty. The Scout looks for work within the goal." : "The backlog is empty.", ready: "Nothing waits for your approval.", needs: "Nothing needs you.", shipped: "Nothing shipped yet.", passed: "No checks finished yet." }
  const backlog = ui.col({ gap: 10, w: "full", radius: 16, fill: "surface-1", border: "border-weak", pad: 12 }, [
    ui.row({ gap: 4, wrap: true, w: "full", align: "center" }, tabs.map(([id, label, items]) => ui.row({ key: "tab-" + id, gap: 6, align: "center", px: 11, py: 6, radius: 8, fill: tab[0] === id ? "surface-3" : undefined, hover: "surface-hover", onPress: () => act("tab", id) }, [
      ui.text(label as string, { size: 12, weight: tab[0] === id ? "semibold" : "regular", color: tab[0] === id ? "text-strong" : "text-weak", noWrap: true }),
      ui.text(String((items as Any[]).length), { size: 11, tabular: true, color: "text-weaker" }),
    ]))),
    tab[0] === "backlog" && s.field ? ui.row({ gap: 8, align: "center", w: "full", px: 4 }, [ui.box({ grow: 1, minW: 0 }, [s.field()]), press("Add item", "add", { variant: "contrast" })]) : null,
    ui.col({ gap: 0, w: "full", maxH: 420, scrollY: true }, list.length ? list.map(entry) : [ui.box({ px: 12, py: 18 }, [ui.text(empty[tab[0] as string], { size: 12, color: "text-weak" })])]),
  ])

  // One item --------------------------------------------------------------------
  const detail = (i: Any) => ui.col({ key: "detail", gap: 16, w: "full", radius: 16, fill: "surface-1", border: "border-weak", pad: narrow ? 14 : 20 }, [
    ui.row({ gap: 10, align: "center", w: "full" }, [ui.iconButton({ key: "back", icon: "sf-back", size: "small", label: "Back", onPress: () => act("item", null) }), ui.text("#" + i.id, { size: 16, weight: "bold", color: "text-weak" }), chip(i.kind), ui.spacer({ grow: 1 }), i.status === "blocked" && press("Retry", "backlog", { data: { op: "retry", id: i.id }, variant: "primary" }), i.status === "ready" && press("Ship", "finish", { variant: "primary", disabled: !on || d.finishing })]),
    ui.text(i.title, { size: 20, weight: "bold", color: "text-strong", wrap: true }),
    i.reason && ui.row({ gap: 10, align: "start", w: "full", radius: 10, clip: 10, pad: 12 }, [tint("#FF5D5D", 0.1), ui.icon("sf-alert", { size: 16, color: "#FF5D5D" }), ui.text(i.reason, { size: 12, color: "text-base", wrap: true, grow: 1, selectable: true })]),
    i.criteria?.length ? ui.col({ gap: 7, w: "full" }, [caps("ACCEPTANCE CRITERIA"), ...i.criteria.map((c: string, n: number) => ui.row({ key: "k" + n, gap: 9, align: "start", w: "full" }, [ui.icon(["shipped", "ready", "verified", "passed"].includes(i.status) ? "sf-check" : "sf-clock", { size: 15, mt: 1, color: ["shipped", "ready", "verified", "passed"].includes(i.status) ? "#2FCB8A" : "icon-weaker" }), ui.text(c, { size: 13, color: "text-base", wrap: true, grow: 1, lineHeight: 19 })]))]) : i.detail && ui.text(i.detail, { size: 13, color: "text-base", wrap: true, lineHeight: 19 }),
    i.shots?.length ? ui.col({ gap: 8, w: "full" }, [caps("SCREENSHOTS"), ui.row({ gap: 10, wrap: true, w: "full", align: "start" }, i.shots.map((n: string) => ui.col({ key: n, gap: 5, w: n.endsWith("phone") ? (narrow ? "48%" : 150) : narrow ? "full" : "48%" }, [s.image(i.id, n), small({ before: "Before", after: "After", "before-phone": "Phone before", "after-phone": "Phone after" }[n] as string)])))]) : null,
    i.patch ? ui.col({ gap: 8, w: "full" }, [caps("CHANGED CODE"), ui.col({ w: "full", radius: 10, fill: "bg-base", pad: 12, maxH: 360, scrollY: true, scrollX: true }, i.patch.split("\n").slice(0, 260).map((l: string, n: number) => ui.text(l || " ", { key: "p" + n, size: 11, mono: true, lineHeight: 16, noWrap: true, color: l.startsWith("+") && !l.startsWith("+++") ? "#2FCB8A" : l.startsWith("-") && !l.startsWith("---") ? "#FF5D5D" : l.startsWith("@@") ? "#7C83FF" : "text-weak" })))]) : null,
    i.log?.length ? ui.col({ gap: 6, w: "full" }, [caps("HISTORY"), ...i.log.map((e: Any, n: number) => ui.row({ key: "h" + n, gap: 9, align: "start", w: "full" }, [ui.text(time(e.at), { size: 11, mono: true, color: "text-weaker", shrink: false, lineHeight: 17 }), ui.text(crew[e.who.toLowerCase()]?.name || e.who, { size: 11, weight: "semibold", color: crew[e.who.toLowerCase()]?.color || "text-weak", w: 96, shrink: false, lineHeight: 17 }), ui.text(e.text, { size: 12, color: "text-base", wrap: true, grow: 1, lineHeight: 17 })]))]) : null,
  ])

  return ui.col({ w: "full", h: "full", fill: "bg-base", scrollY: true }, [
    ui.col({ gap: narrow ? 14 : 18, w: "full", pad: narrow ? 14 : 22 }, [
      header, controls,
      s.issue && ui.row({ gap: 8, align: "center", w: "full", radius: 10, clip: 10, px: 12, py: 9 }, [tint("#FF5D5D", 0.12), ui.text(s.issue, { size: 12, color: "text-base", wrap: true, grow: 1 })]),
      d.delivery?.waiting && ui.row({ gap: 8, align: "center", w: "full", radius: 10, clip: 10, px: 12, py: 9 }, [tint("#F5A524", 0.14), ui.text(d.delivery.waiting, { size: 12, color: "text-base", wrap: true, grow: 1 })]),
      s.item && d.selected ? detail(d.selected) : production,
      !s.item && lead && stage(lead),
      heading("THE TEAM", small(team.filter((id) => d.agents[id]?.state === "working").length + " working")),
      ui.col({ gap: 10, w: "full" }, rows),
      heading("WORK"),
      backlog,
    ]),
  ])
}
