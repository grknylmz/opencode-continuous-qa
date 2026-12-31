import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import { floor } from "./floor"
export default plugin.defineWindow(ctx => {
  const sessions = ctx.GetService("Sessions"), server = ctx.GetService("Server"), layout = ctx.GetService("Layout")
  const composer = ctx.GetService("Composer"), images = ctx.GetService("Images"), tabs = ctx.GetService("Tabs")
  const system = ctx.GetService("System"), browser = ctx.GetService("Browser")
  const owner = system.RandomId(), changed = ctx.CreateSignal(), input = ctx.CreateEditor(""), reply = ctx.CreateEditor(""), search = ctx.CreateEditor("")
  const pictures: Record<string, ImageId | null> = {}
  const fresh = () => ({ page: "floor", tab: "backlog", drawer: null, view: null, spots: {}, grab: null, agent: null, seat: 1, item: null, picked: [], issue: "" })
  let state: any = fresh(), data: any = null, dir = "", skew = 0, busy = false, opened = 0
  let request = "", tab: BrowserTab | null = null
  async function send(directory: string, action: string, extra: any = {}) {
    const res = await server.RpcAsync("software-factory", "control", { data: JSON.stringify({ action, owner, ...extra }) }, { directory, server: "local", timeout: 10 })
    if (!res.ok) throw Error(res.text || "The factory server is unavailable")
    const out = JSON.parse((res.json?.output ?? res.json).data)
    if (out.error) throw Error(out.error.replace(/^Error: /, ""))
    return out
  }
  const where = () => { const s = sessions.Routed(); return s && s.serverId === "local" && s.directory ? { directory: s.directory, session: s.id } : null }
  const visible = () => { const s = where(); return !!s && layout.PanelState("floor", s.session) === "visible" }
  async function refresh() {
    const at = where()
    if (!at || busy) return
    busy = true
    try {
      if (dir !== at.directory) { dir = at.directory; data = null; state = fresh(); search.SetText("") }
      const next = await send(at.directory, "floor", { item: state.item || undefined, attempt: state.attempt, full: state.full, seat: state.seat })
      if (where()?.directory !== at.directory) return
      data = next; skew = Date.now() - next.now
      // The command asked for the floor in this chat.
      if (next.show && next.show.session === at.session && next.show.at !== opened) { opened = next.show.at; if (next.show.view) state = { ...state, page: next.show.view, item: null }; layout.OpenPanel("floor") }
      if (state.issue && !state.sticky) state.issue = ""
    } catch (e) { state.issue = String(e).replace(/^Error: /, "").slice(0, 240) }
    finally { busy = false; changed.Fire() }
  }
  async function act(name: string, x?: any) {
    const at = where()
    if (!at) return
    if (["tab", "agent", "seat", "item", "page", "result", "who", "attempt", "full", "picked", "drawer", "view", "spots", "grab"].includes(name)) {
      if (name === "item" && x !== state.item) reply.SetText("")
      state = { ...state, [name]: x ?? (name === "spots" ? {} : null), ...(name === "tab" ? { drawer: "work" } : name === "agent" && x ? { drawer: "agents" } : {}), ...(name === "page" ? { item: null } : name === "seat" ? { agent: null } : {}), ...(name === "item" || name === "page" ? { attempt: undefined, full: undefined, saved: "" } : name === "attempt" ? { full: undefined } : {}) }
      changed.Fire()
      if (name === "seat" || state.item && ["item", "attempt", "full"].includes(name)) void refresh()
      return
    }
    if (name === "session") { tabs.Open({ server: "local", sessionId: x }); return }
    try {
      if (name === "add") {
        const text = input.Text().trim()
        if (!text) { input.Focus(); return }
        await send(at.directory, "backlog", { op: "add", text }); input.SetText(""); state.tab = "backlog"
      } else if (name === "answer") {
        const text = reply.Text().trim()
        if (!text) { reply.Focus(); return }
        await send(at.directory, "backlog", { op: "answer", id: x, text }); reply.SetText("")
      } else if (name === "export") state.saved = (await send(at.directory, "export", { id: x })).file
      else await send(at.directory, name, x || {})
      if (x?.op === "parallel") state.picked = []
      state = { ...state, issue: "", sticky: false }
    } catch (e) { state = { ...state, issue: String(e).replace(/^Error: /, "").slice(0, 240), sticky: true } }
    void refresh()
  }
  input.Submitted.Connect(() => { void act("add") })
  search.Changed.Connect(() => { state = { ...state, query: search.Text() }; changed.Fire() })
  reply.Submitted.Connect(() => { if (state.item) void act("answer", state.item) })
  function picture(id: number, attempt: number, name: string, version: number) {
    const key = [dir, id, attempt, name, version].join("/")
    if (!(key in pictures)) {
      pictures[key] = null
      void send(dir, "shot", { id, attempt, name }).then(r => { pictures[key] = images.Load("data:image/png;base64," + r.png, { maxSize: 1100 }); changed.Fire() }).catch(() => {})
    }
    const image = pictures[key]
    return image ? ui.image({ key: name, image, w: "full", radius: 9, fit: "contain", preview: true, aspect: name.endsWith("phone") ? 390 / 844 : 1100 / 760 } as UiImageProps) : ui.box({ key: name, w: "full", h: 90, radius: 9, fill: "surface-3" })
  }
  // Tests can also run in a browser tab beside the chat, if the person asks for it.
  async function watchTests() {
    const at = where(), req = data?.request
    if (!at || !state.watch || !req || !/^http:\/\/127\.0\.0\.1:\d+\//.test(req.url)) return
    try {
      if (request !== req.id || !tab?.IsOpen()) {
        if (tab?.IsOpen() && tab.Url().startsWith("http://127.0.0.1:")) tab.Close()
        request = req.id
        tab = await browser.OpenAsync({ url: req.url, sessionId: at.session, pane: "bottom", background: true })
      }
    } catch (e) { console.error(String(e)) }
  }
  ctx.AddPanel({
    id: "floor", title: "Software Factory", icon: "sf-factory", wide: true, width: 980, description: "Every agent, the production line and the backlog",
    tabTitle: () => data?.running ? "Factory · " + data.counts.backlog + " left" : "Software Factory",
    onFocus: () => { void refresh() },
    render: (view, props) => {
      const local = sessions.Routed()?.serverId === "local"
      if (!local) return ui.col({ pad: 24 }, [ui.text("Open a local project session to use the Software Factory.", { size: 13, wrap: true })])
      if (!data || dir !== props.directory) return ui.col({ pad: 24, gap: 10, w: "full" }, [ui.text(state.issue || "Opening the factory floor", { size: 13, color: "text-weak", wrap: true })])
      const last = Object.keys(data.agents).filter(k => data.agents[k].log.length).sort((a, b) => data.agents[b].log.slice(-1)[0].at - data.agents[a].log.slice(-1)[0].at)[0]
      return view.Memo("floor", changed.Version() + ":" + Math.round(layout.SideWidth()) + ":" + view.dark, () => floor(ui, { ...data, now: Date.now() - skew }, {
        ...state, last, sessions: true, calm: view.reducedMotion, width: layout.Narrow() ? 420 : layout.SideWidth(), image: picture,
        field: () => ui.field({ editor: input, w: "full", size: "small", placeholder: "Describe a feature, a bug or something to check", label: "New backlog item" }),
        search: () => ui.field({ editor: search, w: "full", size: "small", placeholder: "Search what was done", label: "Search what was done" }),
        reply: () => ui.field({ editor: reply, w: "full", size: "small", placeholder: "Or write your own answer", label: "Your answer" }),
      }, (name, x) => { void act(name, x) }))
    },
  })
  ctx.AddTitlebarItem({
    id: "status",
    show: () => {
      if (!data?.running) return null
      const who = Object.keys(data.agents).find(k => data.agents[k].state === "working")
      return { icon: "sf-factory", busy: true, label: "Factory · " + (who ? who[0].toUpperCase() + who.slice(1) : "running") + " · " + data.counts.backlog + " left", title: data.item?.title || "Software Factory" }
    },
    run: () => layout.OpenPanel("floor"),
  })
  ctx.AddCommand({ id: "open", title: "Software Factory: Show the floor", slash: { name: "floor" }, run: () => layout.TogglePanel("floor") })
  ctx.AddCommand({ id: "watch", title: "Software Factory: Watch tests in the browser", run: () => { state = { ...state, watch: !state.watch } } })
  // The server learns a picked model only with the first normal prompt.
  async function reportModel() {
    try {
      const m = composer.Model(), at = sessions.Routed(), directory = at?.directory || composer.Directory()
      if (!m || !directory || at && at.serverId !== "local") return
      await send(directory, "pick", { session: at?.id, model: m.providerId + "/" + m.modelId + (m.variant ? "#" + m.variant : "") })
    } catch { /* The next report follows in two seconds. */ }
  }
  composer.Submitted.Connect(() => {
    void reportModel()
    // It may be /factory-status, which opens the panel. Look at once instead of at the next beat.
    for (const ms of [100, 300, 700, 1500]) setTimeout(() => { void refresh() }, ms)
  })
  sessions.RoutedChanged.Connect(() => { void reportModel(); void refresh() })
  let beat = 0
  setInterval(() => {
    beat++
    if (beat % 2 === 0) void reportModel()
    // Often while the floor is open, otherwise just enough for the title bar.
    if (visible() || beat % 4 === 0) { void refresh(); void watchTests() }
  }, 1000)
})
