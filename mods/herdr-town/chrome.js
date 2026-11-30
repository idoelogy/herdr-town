// Herdr Town's chrome: the title strip on top, the toolbar at the bottom and
// the strip over the call panel. The small UI pieces here (pill buttons,
// chips, popup placement) are shared by the people panel, the popups and the
// wardrobe so every control looks like it belongs to the same town.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  agents,
  terminals,
  panes,
  spaces,
  theme,
  run,
  openOverlay,
  shared,
  setShared,
  checking,
  setWindowTitle,
  setBadge,
  window as appWindow,
} from "herdr";
import { ICONS, STATUS, face, agentLooks, myLooks, myName, myPresence, own, shown, talkTo, townCmd, appZoom } from "./kit.js";
import { withHelpers } from "./npcs.js";

// ---- shared helpers ------------------------------------------------------

/** An icon from icons/, tinted by the text color. */
export function icon(name, size = 16) {
  return svg(`${ICONS}/${name}.svg`).size(size).flex_none();
}

/** `hex` (#rrggbb) at opacity `a` (0..1). */
export function alpha(hex, a) {
  const m = /^#([0-9a-f]{6})/i.exec(hex ?? "");
  if (!m) return hex;
  return `#${m[1]}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0")}`;
}

/** Where a press landed: the pressed element's window rect. */
function pressRect(e) {
  const pos = e?.position;
  if (!pos) return null;
  const lp = e.local_position;
  const b = e.bounds;
  const x = lp ? pos.x - lp.x : b ? b.x : pos.x;
  const y = lp ? pos.y - lp.y : b ? b.y : pos.y;
  return { x, y, w: b?.width ?? 0, h: b?.height ?? 0 };
}

/** A popup's top-left so it opens just above the pressed control, centered on it. */
export function above(rect, w, h, align = "center") {
  if (!rect) return undefined;
  const x = align === "start" ? rect.x : rect.x + rect.w / 2 - w / 2;
  return { x: Math.max(8, Math.round(x)), y: Math.max(8, Math.round(rect.y - h - 10)) };
}

/**
 * The town's 36 px pill button: an icon, an optional label, a tooltip.
 * o.on      a toggle that is on (accent tint)
 * o.primary the solid primary button
 * o.ghost   no background until hovered
 * o.h       height (default 36)
 * o.press   an object owned by the view; the press rect is kept there so
 *           onClick(cx, rect) can open a popup right above the button.
 */
export function pill(t, id, iconName, label, onClick, o = {}) {
  const h = o.h ?? 36;
  const on = Boolean(o.on);
  let bg = t.raised;
  let fg = t.foreground;
  let hover = t.hover;
  let border = null;
  if (o.primary) {
    bg = t.solid;
    fg = t.solid_foreground;
    hover = null;
  } else if (on) {
    bg = alpha(t.accent, 0.2);
    fg = t.accent;
    hover = alpha(t.accent, 0.3);
    border = alpha(t.accent, 0.45);
  } else if (o.ghost) {
    bg = "#00000000";
    fg = t.muted;
  }
  if (o.fg) fg = o.fg;
  return h_flex()
    .id(id)
    .flex_none()
    .h(h)
    .when(Boolean(label), (el) => el.pl(o.icon === false ? 14 : 12).pr(14))
    .when(!label, (el) => el.w(h).justify_center())
    .gap(7)
    .items_center()
    .rounded(h / 2)
    .cursor_pointer()
    .bg(bg)
    .text_color(fg)
    .when(Boolean(border), (el) => el.border(1).border_color(border))
    .when(Boolean(o.primary), (el) => el.shadow_sm().hover((s) => s.opacity(0.88)))
    .when(Boolean(hover), (el) => el.hover((s) => s.bg(hover).text_color(o.ghost ? t.foreground : fg)))
    .when(Boolean(o.tip), (el) => el.tooltip(o.tip))
    .on_mouse_down("left", (e, cx) => {
      if (o.press) o.press[id] = pressRect(e);
      cx.stop_propagation();
    })
    .on_click((_e, cx) => {
      onClick(cx, o.press?.[id] ?? null);
      cx.notify();
    })
    .when(o.icon !== false, (el) => el.child(icon(iconName, o.iconSize ?? (h >= 36 ? 17 : 15))))
    .when(Boolean(label), (el) => el.child(div().text_size(12.5).font_weight(600).whitespace_nowrap().child(label)));
}

/** A rounded count chip in a status color; clickable when o.onClick, pulsing when o.pulse. */
export function chip(t, id, color, text, o = {}) {
  const strong = Boolean(o.strong);
  return own(
    h_flex()
      .id(id)
      .relative()
      .flex_none()
      .h(32)
      .px(12)
      .gap(7)
      .items_center()
      .rounded(16)
      .bg(alpha(color, strong ? 0.16 : 0.1))
      .border(1)
      .border_color(alpha(color, strong ? 0.6 : 0.26))
      .text_size(12.5)
      .font_weight(600)
      .text_color(strong ? color : t.foreground)
      .when(Boolean(o.tip), (el) => el.tooltip(o.tip))
      .when(Boolean(o.onClick), (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(alpha(color, 0.26)))
          .on_click((_e, cx) => {
            o.onClick();
            cx.notify();
          }),
      )
      .when(Boolean(o.pulse), (el) =>
        el.child(div().absolute().top(0).left(0).size_full().rounded(16).bg(alpha(color, 0.24)).loop("opacity", { from: 0, to: 1, period: 1400 })),
      )
      .when(!o.iconName, (el) =>
        el.child(
          div()
            .size(8)
            .rounded(4)
            .flex_none()
            .bg(color)
            .when(Boolean(o.pulse), (el) => el.loop("opacity", { from: 0.35, to: 1, period: 700 })),
        ),
      )
      .when(Boolean(o.iconName), (el) =>
        el.child(icon(o.iconName, 14).text_color(color).when(Boolean(o.pulse), (el) => el.loop("opacity", { from: 0.45, to: 1, period: 700 }))),
      )
      .child(div().whitespace_nowrap().child(text)),
  );
}

/** A thin vertical rule between groups. */
export function rule(t, h = 22) {
  return div().flex_none().w(1).h(h).mx(2).bg(t.border);
}

/** Opens the wardrobe (your look and name). */
export function openWardrobe() {
  openOverlay({ mod: "herdr-town", props: { role: "wardrobe" }, kind: "dialog", width: 460, height: 440 });
}

/** Opens the presence popup (Available / Focusing / Away) above `rect`. */
export function openPresence(rect) {
  const w = 252;
  const h = 240;
  openOverlay({ mod: "herdr-town", props: { role: "presence" }, kind: "popup", width: w, height: h, at: above(rect, w, h, "start") });
}

/** Opens the reactions popup above `rect`. */
export function openEmotes(rect) {
  const w = 304;
  const h = 108;
  openOverlay({ mod: "herdr-town", props: { role: "emotes" }, kind: "popup", width: w, height: h, at: above(rect, w, h) });
}

/**
 * Opens Herdr's New agent menu just above `rect`. The menu sizes itself from the
 * agents it last found (shared "new-menu.agents"), so place it by the same rule.
 */
export function openNewAgent(rect) {
  const machine = spaces().find((s) => s.active)?.machine ?? "";
  const known = shared("new-menu.agents")?.[machine];
  const list = Array.isArray(known) ? known : [];
  const installed = list.filter((a) => a?.installed).length;
  const rows = installed + Math.min(2, list.length - installed);
  const h = Math.min(491, 167 + Math.max(1, rows) * 31) + 2;
  openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512, at: above(rect, 250, h) });
}

/** Asks the town for the keyboard (arrow keys / WASD walk). */
export function focusTown() {
  setShared("herdr-town.focus", Date.now());
}

/** Walk to an agent and talk: the town walks you there, the call panel shows it. */
export function talkToAgent(a) {
  if (!shown("call")) run("layout.show", { id: "call" });
  run("agent.focus", { terminal: a.address });
}

/** Walk up to an agent (the town copy reads "herdr-town.goto"). */
export function locate(a) {
  setShared("herdr-town.goto", { address: a.address, at: Date.now() });
}

const RANK = { blocked: 0, done: 1, working: 2, idle: 3 };
/** Agents, most urgent first. */
export function byUrgency(list) {
  return [...list].sort((a, b) => (RANK[a.status] ?? 4) - (RANK[b.status] ?? 4) || b.seq - a.seq);
}

/** Helpers (sub-agents) that are stuck: they need you as much as a stuck agent does. */
function stuckHelpers(list) {
  return withHelpers(list, terminals()).filter((a) => a.helper && a.status === "blocked").length;
}

function counts() {
  const list = agents();
  const n = (s) => list.filter((a) => a.status === s).length;
  return { all: list.length, working: n("working"), blocked: n("blocked") + stuckHelpers(list), done: n("done"), idle: n("idle") };
}

/** "dawn" | "day" | "dusk" | "night": the local hour, unless herdr-town.daylight pins it. */
export function timeOfDay() {
  const mode = shared("herdr-town.daylight");
  if (mode === "day") return "day";
  if (mode === "night") return "night";
  const h = new Date().getHours();
  return h >= 6 && h < 8 ? "dawn" : h >= 8 && h < 17 ? "day" : h >= 17 && h < 19 ? "dusk" : "night";
}

const SKY = {
  dawn: { icon: "sunrise", color: "#ffb36b", word: "Dawn" },
  day: { icon: "sun", color: "#ffd76a", word: "Day" },
  dusk: { icon: "sunrise", color: "#ff9a8b", word: "Dusk" },
  night: { icon: "moon", color: "#c9cdfc", word: "Night" },
};

const DAYLIGHT = {
  auto: { next: "day", tip: "Daylight follows your clock · click for always day" },
  day: { next: "night", tip: "Always day · click for always night" },
  night: { next: "auto", tip: "Always night · click to follow your clock" },
};

function daylightMode() {
  const m = shared("herdr-town.daylight");
  return DAYLIGHT[m] ? m : "auto";
}

function clockText() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// ---- top strip -------------------------------------------------------------

export class Top {
  init(_p, cx) {
    this.badge = undefined;
    this.clock = clockText();
    if (checking()) return;
    setWindowTitle("Herdr Town");
    // The clock and the sun/moon: data, refreshed only when the minute turns.
    cx.timer.every(30000, (cx) => {
      if (appWindow()?.visible === false) return;
      const c = clockText();
      if (c !== this.clock) {
        this.clock = c;
        cx.notify();
      }
    });
  }

  close() {
    if (checking()) return;
    setBadge(null);
    setWindowTitle(null);
  }

  render(_cx) {
    const t = theme();
    const w = appWindow();
    const list = agents();
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs.find((x) => x.active);
    const mac = w?.platform === "macos";
    const blocked = list.filter((a) => a.status === "blocked").length + stuckHelpers(list);
    const badge = blocked ? String(blocked) : null;
    if (badge !== this.badge && !checking()) {
      this.badge = badge;
      setBadge(badge);
    }

    const people = [{ key: "me", look: myLooks(), ring: null }, ...byUrgency(list).map((a) => ({ key: a.address, look: agentLooks(a), st: a.status }))];
    const showN = Math.min(people.length, 5);
    const more = people.length - showN;
    const sky = SKY[timeOfDay()];
    const mode = daylightMode();
    const winBtn = (id, name, cmd) =>
      own(
        div()
          .id(id)
          .size(28)
          .flex()
          .items_center()
          .justify_center()
          .rounded(6)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click(() => run(cmd))
          .child(icon(name, 14)),
      );

    return h_flex()
      .id("top")
      .size_full()
      .pl(mac ? 84 : 14)
      .pr(12)
      .gap(10)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .text_color(t.muted)
      .text_size(12.5)
      // brand
      .child(
        h_flex()
          .flex_none()
          .gap(8)
          .items_center()
          .child(div().size(22).rounded(7).bg(t.accent).text_color(t.accent_foreground).flex().items_center().justify_center().child(icon("home", 13)))
          .child(div().text_color(t.foreground).font_weight(800).text_size(13.5).whitespace_nowrap().child("Herdr Town")),
      )
      // where you are: room › desk
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(7)
          .items_center()
          .when(Boolean(space), (el) =>
            el
              .child(div().flex_none().text_color(t.dim).child("/"))
              .child(icon("room", 13).text_color(t.accent))
              .child(div().flex_shrink(1).min_w(0).max_w(240).truncate().text_color(t.foreground).font_weight(600).child(space.name))
              .when(Boolean(space.branch), (el) => el.child(div().flex_none().max_w(140).truncate().text_color(t.dim).child(`· ${space.branch}`)))
              .when(Boolean(tab), (el) =>
                el
                  .child(div().flex_none().text_color(t.dim).child("›"))
                  .child(div().flex_shrink(1).min_w(0).max_w(200).truncate().child(tab.name))
                  .when(Boolean(tab.status), (el) =>
                    el.child(
                      div()
                        .flex_none()
                        .size(7)
                        .rounded(4)
                        .bg(STATUS[tab.status] ?? t.dim)
                        .when(tab.status === "blocked", (el) => el.loop("opacity", { from: 0.3, to: 1, period: 900 })),
                    ),
                  ),
              ),
          )
          .when(!space, (el) => el.child(div().text_color(t.dim).child("/  Town square"))),
      )
      // who's in town
      .child(
        own(
          h_flex()
            .id("top-people")
            .flex_none()
            .gap(8)
            .pl(4)
            .pr(10)
            .h(28)
            .items_center()
            .rounded(14)
            .cursor_pointer()
            .hover((s) => s.bg(t.raised))
            .tooltip(shown("people") ? `${people.length} in town` : `${people.length} in town · show people`)
            .on_click(() => run("layout.show", { id: "people" }))
            .child(
              h_flex()
                .items_center()
                .children(people.slice(0, showN).map((p, i) => div().when(i > 0, (el) => el.ml(-7)).child(face(`top-f-${p.key}`, p.look, 24, t.chrome))))
                .when(more > 0, (el) =>
                  el.child(
                    div()
                      .ml(-7)
                      .size(24)
                      .rounded(12)
                      .border(2)
                      .border_color(t.chrome)
                      .bg(t.raised)
                      .flex()
                      .items_center()
                      .justify_center()
                      .text_size(10)
                      .font_weight(700)
                      .text_color(t.muted)
                      .child(`+${more}`),
                  ),
                ),
            )
            .child(div().size(7).rounded(4).bg(t.done))
            .child(div().whitespace_nowrap().child(`${people.length} online`)),
        ),
      )
      .child(rule(t, 18))
      // local time, with the town's sky
      .child(
        h_flex()
          .id("top-clock")
          .flex_none()
          .gap(6)
          .px(6)
          .h(28)
          .items_center()
          .tooltip(`Local time · ${sky.word.toLowerCase()} in town${mode === "auto" ? "" : ` (pinned to ${mode})`}`)
          .child(icon(sky.icon, 15).text_color(sky.color))
          .child(div().text_color(t.foreground).font_weight(600).child(this.clock)),
      )
      .when(Boolean(w?.buttons), (el) =>
        el.child(
          h_flex()
            .gap(2)
            .pl(6)
            .child(winBtn("w-min", "minus", "window.minimize"))
            .child(winBtn("w-max", "square", "window.maximize"))
            .child(winBtn("w-close", "x", "window.close")),
        ),
      );
  }
}

// ---- bottom bar ------------------------------------------------------------

export class Bar {
  init() {
    this.w = 1280; // window px (on_size_change); compared in written px: this.w / appZoom()
    this.press = {};
  }

  me(t, compact) {
    const look = myLooks();
    const pres = myPresence();
    return h_flex()
      .flex_none()
      .h(46)
      .pl(4)
      .pr(4)
      .gap(2)
      .items_center()
      .rounded(23)
      .bg(t.raised)
      .child(
        own(
          div()
            .id("me-face")
            .relative()
            .flex_none()
            .size(38)
            .rounded(19)
            .cursor_pointer()
            .hover((s) => s.opacity(0.85))
            .tooltip("Change your look")
            .on_click((_e, cx) => {
              openWardrobe();
              cx.notify();
            })
            .child(face("bar-face", look, 38))
            .child(div().absolute().right(-1).bottom(-1).size(13).rounded(7).border(2).border_color(t.raised).bg(pres.color)),
        ),
      )
      .child(
        h_flex()
          .id("me-presence")
          .flex_none()
          .h(38)
          .pl(8)
          .pr(10)
          .gap(8)
          .items_center()
          .rounded(19)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .tooltip("Set your status")
          .on_mouse_down("left", (e, cx) => {
            this.press.me = pressRect(e);
            cx.stop_propagation();
          })
          .on_click((_e, cx) => {
            openPresence(this.press.me);
            cx.notify();
          })
          .child(
            v_flex()
              .min_w(0)
              .child(div().max_w(compact ? 84 : 120).truncate().text_size(13).font_weight(700).text_color(t.foreground).child(myName()))
              .child(div().text_size(11).font_weight(500).text_color(pres.color).whitespace_nowrap().child(pres.label)),
          )
          .child(icon("chevron-down", 14).text_color(t.dim)),
      );
  }

  render(_cx) {
    const t = theme();
    const c = counts();
    const bw = this.w / appZoom();
    const compact = bw < 1180;
    const tight = bw < 1000;
    const people = shown("people");
    const call = shown("call");
    const mini = Boolean(shared("herdr-town.minimap"));
    const mode = daylightMode();
    const dl = DAYLIGHT[mode];
    const sky = SKY[timeOfDay()];
    const press = this.press;
    const next = () => townCmd({ name: "next" });

    return h_flex()
      .id("bar")
      .size_full()
      .px(12)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .on_size_change((s, cx) => {
        if (Math.abs(s.width - this.w) > 1) {
          this.w = s.width;
          cx.notify();
        }
      })
      // you
      .child(this.me(t, compact))
      .child(div().flex_1().min_w(0))
      // the town's buttons
      .child(
        h_flex()
          .flex_none()
          .gap(8)
          .items_center()
          .child(pill(t, "b-town", "home", compact ? null : "Town", () => focusTown(), { tip: "Walk around · arrows / WASD, click to walk" }))
          .child(pill(t, "b-emote", "smile", null, (_cx, r) => openEmotes(r), { press, tip: "Reactions · keys 1–6 in town" }))
          .child(pill(t, "b-mini", "map", null, () => townCmd({ name: "minimap" }), { on: mini, tip: mini ? "Hide the minimap · M" : "Show the minimap · M" }))
          .child(rule(t))
          .child(
            pill(
              t,
              "b-agent",
              "bot",
              "New agent",
              (_cx, r) => openNewAgent(r),
              { primary: true, press, tip: "Start an agent at a new desk in this room" },
            ),
          )
          .child(pill(t, "b-room", "room", compact ? null : "New room", () => run("space.new", {}), { tip: "Open a new room (a space)" }))
          .child(rule(t))
          .child(pill(t, "b-call", "video", null, () => run("layout.toggle", { id: "call" }), { on: call, tip: call ? "Hide the desk panel" : "Show the desk panel" }))
          .child(pill(t, "b-people", "users", null, () => run("layout.toggle", { id: "people" }), { on: people, tip: people ? "Hide people" : "Show people" })),
      )
      .child(div().flex_1().min_w(0))
      // the town's state
      .child(
        h_flex()
          .flex_none()
          .gap(8)
          .items_center()
          .when(c.blocked > 0, (el) =>
            el.child(
              chip(t, "chip-need", t.blocked, tight ? `${c.blocked}` : `${c.blocked} need${c.blocked === 1 ? "s" : ""} you`, {
                strong: true,
                pulse: true,
                iconName: tight ? null : "bell",
                onClick: next,
                tip: `Walk to the next agent that needs you · N`,
              }),
            ),
          )
          .when(c.done > 0, (el) =>
            el.child(chip(t, "chip-done", t.done, compact ? `${c.done}` : `${c.done} done`, { onClick: next, tip: c.blocked ? `${c.done} finished` : "Walk to an agent that finished · N" })),
          )
          .when(c.working > 0, (el) => el.child(chip(t, "chip-work", t.working, compact ? `${c.working}` : `${c.working} working`, { tip: `${c.working} agent${c.working === 1 ? "" : "s"} working` })))
          .when(!c.blocked && !c.done && !c.working, (el) => el.child(chip(t, "chip-quiet", t.idle, c.all ? "All quiet" : "No agents yet", { tip: "Nobody's working right now" })))
          .child(rule(t))
          .child(pill(t, "b-day", sky.icon, null, () => setShared("herdr-town.daylight", dl.next), { on: mode !== "auto", fg: sky.color, tip: dl.tip }))
          .child(pill(t, "b-exit", "exit", null, () => run("layout.switch", { name: "main" }), { ghost: true, tip: "Leave the town (back to Herdr's layout)" })),
      );
  }
}

// ---- call header -----------------------------------------------------------

export class Call {
  init() {}

  render(_cx) {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs.find((x) => x.active);
    const here = tab ? byUrgency(agents().filter((a) => a.tab === tab.id)) : [];
    const who = here.map((a) => `${a.program?.name ?? "Agent"} ${a.status === "blocked" ? "needs you" : a.status === "done" ? "is done" : a.status}`);
    return h_flex()
      .id("call")
      .size_full()
      .pl(4)
      .gap(10)
      .items_center()
      .child(
        h_flex()
          .flex_none()
          .items_center()
          .children(here.slice(0, 4).map((a, i) => div().when(i > 0, (el) => el.ml(-9)).child(face(`call-${a.address}`, agentLooks(a), 32, STATUS[a.status]))))
          .when(!here.length, (el) =>
            el.child(div().size(32).rounded(16).bg(t.raised).text_color(t.dim).flex().items_center().justify_center().child(icon(tab ? "square" : "compass", 15))),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(
            h_flex()
              .min_w(0)
              .gap(6)
              .items_center()
              .child(div().flex_shrink(1).min_w(0).truncate().text_size(13.5).font_weight(700).text_color(t.foreground).child(tab ? `At ‘${tab.name}’` : "Not at a desk"))
              .when(Boolean(space), (el) => el.child(div().flex_shrink(1).min_w(0).truncate().text_size(13.5).font_weight(500).text_color(t.dim).child(`· ${space.name}`))),
          )
          .child(
            div()
              .truncate()
              .text_size(11.5)
              .text_color(here[0]?.status === "blocked" ? t.blocked : t.dim)
              .child(here.length ? who.join(" · ") : tab ? "A terminal desk, nobody's sitting here" : "Walk up to a desk in the town"),
          ),
      )
      .when(Boolean(tab), (el) =>
        el.child(pill(t, "c-talk", "message", "Talk", () => talkTo(tab, agents(), panes()), { h: 30, iconSize: 14, tip: "Put the keyboard in this desk's terminal" })),
      )
      .child(pill(t, "c-leave", "x", null, () => run("layout.hide", { id: "call" }), { h: 30, iconSize: 14, ghost: true, tip: "Leave the desk (hide this panel)" }));
  }
}
