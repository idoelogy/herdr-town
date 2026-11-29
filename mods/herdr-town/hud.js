// The HUD: what sits fixed over the map and doesn't move with the camera.
// The town calls hudParts() from render, inside a try/catch (a broken HUD
// must never take the map down with it), and hudInit() once from init.
//
//   screens  top centre: the terminals of the agents standing next to you,
//            live (the last lines of `hc read`), up to four. Click one to
//            walk up and talk.
//   toast    top left: the room you just walked into.
//   minimap  top right, while shared herdr-town.minimap is on (M, or the bar's
//            map button): streets, rooms (the border is their most urgent
//            status), everyone as a dot, what the camera shows. Click to
//            walk there.
//   arrows   chips on the edge of the view pointing at agents who need you
//            or just finished and aren't in view. Click to walk there.
//   zoom     bottom right: + and −, and above them, while you have dragged the
//            map away from you, a button that brings the camera back (C).
//   help     bottom left: the keys card (?, H or its button; Esc closes it).
//
// Its own state lives in town.hud (see fresh()). All motion is native
// (transition / loop); the only timer is the 2 s re-read of the screens that
// are showing.

import { div } from "gpui-kit";
import { agents, hc, shared, setShared, settings, layout, window as appWindow } from "herdr";
import { STATUS, face, agentLooks, statusWord, find, appZoom } from "./kit.js";
import { GROUND } from "./world.js";

const NEAR = 3; // tiles (Chebyshev): an agent this close shows its screen
const MAX_SCREENS = 4;
const CARD_W = 208;
const CARD_H = 124;
const CARD_MIN = 168; // cards narrow to this before one is dropped
const SCREEN_MS = 2000;
const LEAVE_MS = 260; // a screen's fade-out
const SCREEN_LINES = 5;
const MAP_W = 200;
const TOAST_MS = 2600;
const INK = "#231d33";
const PANEL = "#231d33eb";
const LINE = "#ffffff26";
const ACCENT = "#7c83f7";
const FLOOR = { Studio: "#dcae78", Lab: "#cfd8ea", Garden: "#9fcd8c", Loft: "#8f5e3c", "Café": "#f6efe4" };
const RANK = { blocked: 0, done: 1, working: 2, idle: 3 };
// escape sequences and control characters a terminal read can carry
const NOISE = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|[\x00-\x08\x0b-\x1f\x7f]/g;
// half of a surrogate pair on its own: the native side can't take it as text
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const LINE_MAX = 72;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const nameOf = (a) => (a?.helper ? a.name : a?.program?.name ?? a?.app ?? "Agent");
const place = (a) => `${a.space_name ?? ""} › ${a.tab_name ?? ""}`;

/** The HUD's own state. */
export function fresh() {
  return {
    screens: new Map(), // address → { lines, loaded, busy, on }
    showing: [], // addresses of the screens in the last render
    placeKey: null, // where you were at the last render: "r<space id>" | "sq" | ""
    toast: null, // { text, sub, color, on }
  };
}

/** Once, from the town's init (not during `herdr-app check`). */
export function hudInit(town, cx) {
  town.hud = fresh();
  // The minimap starts on; after that it is whatever you last chose (M, or the bar's map button).
  if (shared("herdr-town.minimap") == null) setShared("herdr-town.minimap", true);
  // The screens re-read their terminals every 2 s, only while some are showing
  // and the window is on screen.
  cx.timer.every(SCREEN_MS, (cx) => {
    const hud = town.hud;
    if (!hud || !hud.showing.length || appWindow()?.visible === false) return;
    const block = find(layout(), "town");
    if (block && block.hidden) return;
    for (const address of hud.showing) read(town, cx, address);
  });
}

/** The last readable lines of a terminal read. */
export function tail(text) {
  const out = [];
  for (const raw of String(text ?? "").split("\n")) {
    const l = raw.replace(NOISE, "").replace(LONE, "").trim();
    // drop empty lines, hc's own notes and rules drawn with box characters (a line needs a letter or digit, any script)
    if (!l || l.startsWith("[hc]") || !/[\p{L}\p{N}]/u.test(l)) continue;
    // cut on whole characters: half an emoji is not text
    const cs = Array.from(l);
    out.push(cs.length > LINE_MAX ? `${cs.slice(0, LINE_MAX).join("")}…` : l);
  }
  return out.slice(-SCREEN_LINES);
}

/** Reads one agent's terminal into its screen; redraws only when the text changed. */
function read(town, cx, address) {
  const st = town.hud?.screens.get(address);
  if (!st || st.busy) return;
  st.busy = true;
  cx.spawn(async (cx) => {
    let lines = null;
    try {
      const r = await hc(["read", address, "--lines", "30"]);
      if (r && r.code === 0) lines = tail(r.stdout);
    } catch {}
    st.busy = false;
    if (!lines) {
      if (st.loaded) return; // a read that failed keeps what the screen last showed
      lines = [];
    }
    const same = st.loaded && lines.length === st.lines.length && lines.every((l, i) => l === st.lines[i]);
    st.loaded = true;
    if (same) return;
    st.lines = lines;
    cx.notify();
  });
}

/**
 * Everything fixed over the map, back to front. `zooms` is the town's zoom
 * steps; `list` the agents (default: agents()).
 */
export function hudParts(town, _cx, zooms, list) {
  const w = town.world;
  if (!w || !town.size || !town.me) return [];
  const hud = town.hud ?? (town.hud = fresh());
  const byAddr = new Map((list ?? agents()).map((a) => [a.address, a]));
  const out = [];
  const map = shared("herdr-town.minimap") ? minimap(town, w, byAddr) : null;
  const strip = screens(town, hud, byAddr, map ? map.width + 12 : 0);
  if (strip) out.push(strip);
  const t = toast(town, hud, w, strip ? 10 + CARD_H + 10 : 12, map ? map.width + 12 : 0);
  if (t) out.push(t);
  if (map) out.push(map.el);
  for (const el of arrows(town, byAddr, (strip ? 10 + CARD_H + 16 : 12) + (t ? 42 : 0), map)) out.push(el);
  out.push(zoomButtons(town, zooms ?? []));
  out.push(helpButton(town));
  if (town.helpOn) out.push(helpCard(town));
  return out;
}

// ------------------------------------------------------------------ screens

function nearby(town, byAddr) {
  const me = town.me;
  const out = [];
  for (const npc of town.npcs.values()) {
    if (npc.gone) continue;
    const a = byAddr.get(npc.address);
    if (!a) continue;
    const d = Math.max(Math.abs(npc.x - me.x), Math.abs(npc.y - me.y));
    if (d <= NEAR) out.push({ a, npc, d });
  }
  out.sort((p, q) => p.d - q.d || (p.a.address < q.a.address ? -1 : 1));
  return out;
}

function screens(town, hud, byAddr, reserved) {
  const width = Math.max(CARD_MIN, town.size.width - 20 - reserved);
  const fit = clamp(Math.floor((width + 8) / (CARD_MIN + 8)), 1, MAX_SCREENS);
  // the nearest ones, then in a steady order so they don't swap places as you walk
  const near = nearby(town, byAddr)
    .slice(0, fit)
    .sort((p, q) => (p.a.address < q.a.address ? -1 : 1));
  const here = new Set(near.map((n) => n.a.address));
  hud.showing = [...here];
  // a screen whose agent walked out of range fades out; it keeps its text a moment for a quick return
  for (const [k, st] of [...hud.screens]) {
    if (here.has(k)) {
      if (st.leaving) {
        st.leaving = false;
        st.on = true;
      }
      continue;
    }
    if (st.leaving) continue;
    if (!st.a) {
      hud.screens.delete(k);
      continue;
    }
    st.leaving = true;
    st.on = false;
    const mine = st;
    town.later(null, LEAVE_MS, (cx) => {
      if (!mine.leaving || hud.screens.get(k) !== mine) return;
      hud.screens.delete(k);
      cx.notify();
    });
  }
  const shown = near.map((n) => ({ a: n.a, live: true }));
  for (const st of hud.screens.values()) if (st.leaving && st.a && shown.length < fit) shown.push({ a: st.a, live: false });
  if (!shown.length) return null;
  shown.sort((p, q) => (p.a.address < q.a.address ? -1 : 1));
  const cw = Math.min(CARD_W, Math.floor((width - 8 * (shown.length - 1)) / shown.length));
  const cards = shown.map(({ a, live }) => {
    let st = hud.screens.get(a.address);
    if (!st) {
      st = { lines: [], loaded: false, busy: false, on: false, leaving: false, a };
      hud.screens.set(a.address, st);
      const mine = st;
      // its text now rather than at the next 2 s tick, and a fade-in once it is drawn
      town.defer((cx) => read(town, cx, a.address));
      town.later(null, 40, (cx) => {
        if (mine.leaving) return;
        mine.on = true;
        cx.notify();
      });
    }
    if (live) st.a = a;
    try {
      return card(town, a, st, cw, live);
    } catch (e) {
      // text the native side won't take: the card without its screen, never the whole HUD
      console.log(`town hud: card ${a.address}: ${e?.message ?? e}`);
      st.lines = [];
      return card(town, a, st, cw, live);
    }
  });
  return div().id("hud-screens").absolute().top(10).left(10).w(width).flex().flex_row().justify_center().items_start().gap(8).children(cards);
}

function card(town, a, st, cw = CARD_W, live = true) {
  const color = STATUS[a.status] ?? STATUS.idle;
  const tile = a.program?.tile ?? a.program?.color ?? ACCENT;
  const name = nameOf(a);
  const lines = st.lines.length ? st.lines : [st.loaded ? "nothing on screen yet" : "…"];
  const mono = String(settings()?.font_family ?? "JetBrains Mono");
  return div()
    .id(`scr-${a.address}`)
    .flex_none()
    .w(cw)
    .h(CARD_H)
    .flex()
    .flex_col()
    .rounded(10)
    .overflow_hidden()
    .bg("#1b1730f5")
    .border(1)
    .border_color(a.status === "blocked" ? color : LINE)
    .shadow_lg()
    .cursor_pointer()
    .opacity(st.on ? 1 : 0)
    .transition("opacity", { duration: 220, easing: "ease-out" })
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .when(live, (el) =>
      el.tooltip(a.helper ? `Walk up to ${name} and peek` : `Walk up to ${name} and talk`).on_click((_e, cx) => {
        town.handle.focus();
        town.walkToAgent(cx, a.address, true);
        cx.notify();
      }),
    )
    .child(
      div()
        .flex_none()
        .h(26)
        .px(8)
        .flex()
        .flex_row()
        .items_center()
        .gap(6)
        .child(div().flex_none().size(10).rounded(3).bg(tile))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_weight(700).text_color("#ffffff").child(name))
        .child(
          div()
            .flex_none()
            .flex()
            .flex_row()
            .items_center()
            .gap(4)
            .px(6)
            .h(16)
            .rounded(8)
            .bg(`${color}33`)
            .child(div().flex_none().size(5).rounded(2.5).bg(color))
            .child(div().text_size(9.5).font_weight(700).text_color(color).whitespace_nowrap().child(statusWord(a.status))),
        ),
    )
    .child(
      div()
        .flex_1()
        .min_h(0)
        .mx(6)
        .px(6)
        .py(4)
        .rounded(6)
        .bg("#0d0b1a")
        .overflow_hidden()
        .flex()
        .flex_col()
        .justify_end()
        .font_family(mono)
        .text_size(9.5)
        .text_color("#cfd3e6")
        .children(lines.map((l) => div().flex_none().h(13).truncate().child(l))),
    )
    .child(
      div()
        .flex_none()
        .h(20)
        .px(8)
        .flex()
        .flex_row()
        .items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(10).text_color("#ffffff80").child(place(a))),
    );
}

// ------------------------------------------------------------------ toast

function toast(town, hud, w, top, reserved = 0) {
  const wh = town.where ?? {};
  const room = wh.room >= 0 ? w.rooms[wh.room] : null;
  const key = room ? `r${room.id}` : wh.square ? "sq" : "";
  if (hud.placeKey === null) hud.placeKey = key; // where you start isn't news
  else if (key !== hud.placeKey) {
    hud.placeKey = key;
    if (key) {
      const t = {
        text: room ? String(room.name ?? "Room") : "Town square",
        sub: room ? String(room.branch || room.themeName || "") : "",
        color: room ? (FLOOR[room.themeName] ?? ACCENT) : "#8fd6f5",
        on: Boolean(hud.toast?.on),
      };
      hud.toast = t;
      town.later(null, 40, (cx) => {
        if (hud.toast !== t) return;
        t.on = true;
        cx.notify();
      });
      town.later(null, TOAST_MS, (cx) => {
        if (hud.toast !== t) return;
        t.on = false;
        cx.notify();
      });
      town.later(null, TOAST_MS + 420, (cx) => {
        if (hud.toast !== t) return;
        hud.toast = null;
        cx.notify();
      });
    }
  }
  const t = hud.toast;
  if (!t) return null;
  return div()
    .id("hud-toast")
    .absolute()
    .left(12)
    .top(top)
    .max_w(Math.max(140, town.size.width - 24 - reserved))
    .overflow_hidden()
    .flex()
    .flex_row()
    .items_center()
    .gap(8)
    .px(12)
    .h(34)
    .rounded(17)
    .bg(PANEL)
    .border(1)
    .border_color(LINE)
    .shadow_md()
    .opacity(t.on ? 1 : 0)
    .transition("opacity", { duration: 280, easing: "ease-out" })
    .transition("top", { duration: 180, easing: "ease-out" })
    .child(div().flex_none().size(8).rounded(4).bg(t.color))
    .child(div().text_size(13).font_weight(700).text_color("#ffffff").whitespace_nowrap().child(t.text))
    .when(Boolean(t.sub), (el) => el.child(div().text_size(12).text_color("#ffffff99").whitespace_nowrap().child(`· ${t.sub}`)));
}

// ------------------------------------------------------------------ minimap

function minimap(town, w, byAddr) {
  const T = town.T;
  const s = Math.min(MAP_W / w.TW, (town.size.height * 0.45) / w.TH);
  const mw = Math.max(40, Math.round(w.TW * s));
  const mh = Math.max(30, Math.round(w.TH * s));
  const px = (v) => Math.round(v * s * 10) / 10;
  const box = (x, y, ww, hh, bg) =>
    div()
      .absolute()
      .left(px(x))
      .top(px(y))
      .w(Math.max(1, px(ww)))
      .h(Math.max(1, px(hh)))
      .bg(bg);
  const kids = [box(2, 2, w.TW - 4, w.TH - 4, GROUND.grass)];
  for (const st of w.streets ?? []) kids.push(box(st.x, st.y, st.w, st.h, GROUND.street));
  if (w.square) kids.push(box(w.square.x, w.square.y, w.square.w, w.square.h, GROUND.plaza));
  if (w.pond) kids.push(box(w.pond.x, w.pond.y, w.pond.w, w.pond.h, "#4fb3e8").rounded(2));
  if (w.fountain) kids.push(box(w.fountain.x, w.fountain.y, w.fountain.w, w.fountain.h, "#8fd6f5").rounded(2));
  // each room in its floor colour; its border is its most urgent agent
  const urgent = new Map();
  for (const a of byAddr.values()) {
    const cur = urgent.get(a.space);
    if (cur === undefined || (RANK[a.status] ?? 9) < (RANK[cur] ?? 9)) urgent.set(a.space, a.status);
  }
  for (const r of w.rooms ?? []) {
    const st = urgent.get(r.id);
    const hot = st === "blocked" || st === "done";
    const el = box(r.x, r.y, r.w, r.h, FLOOR[r.themeName] ?? FLOOR.Studio)
      .id(`mm-room-${r.i}`)
      .rounded(2)
      .border(hot ? 2 : 1)
      .border_color(st ? (STATUS[st] ?? INK) : "#3c3557");
    kids.push(st === "blocked" ? el.loop("opacity", { from: 0.5, to: 1, period: 900 }) : el);
  }
  // the hour's light, like the map's (the dots and you stay bright)
  if (town.tod === "night") kids.push(div().absolute().left(0).top(0).w(mw).h(mh).bg("#0b123873"));
  else if (town.tod === "dusk" || town.tod === "dawn") kids.push(div().absolute().left(0).top(0).w(mw).h(mh).bg("#3a1f4a26"));
  for (const npc of town.npcs.values()) {
    if (npc.gone) continue;
    const a = byAddr.get(npc.address);
    if (!a) continue;
    kids.push(
      div()
        .absolute()
        .left(px(npc.x + 0.5) - 3.5)
        .top(px(npc.y + 0.5) - 3.5)
        .size(7)
        .rounded(3.5)
        .bg(STATUS[a.status] ?? STATUS.idle)
        .border(1)
        .border_color(INK),
    );
  }
  // what the camera shows (when that isn't everything)
  const vx = Math.max(0, town.cam.x / T);
  const vy = Math.max(0, town.cam.y / T);
  const vw = Math.min(w.TW, (town.cam.x + town.size.width) / T) - vx;
  const vh = Math.min(w.TH, (town.cam.y + town.size.height) / T) - vy;
  if (vw > 0 && vh > 0 && (vw < w.TW - 0.5 || vh < w.TH - 0.5)) {
    kids.push(div().absolute().left(px(vx)).top(px(vy)).w(Math.max(2, px(vw))).h(Math.max(2, px(vh))).rounded(2).border(1).border_color("#ffffffcc").bg("#ffffff14"));
  }
  // you
  kids.push(
    div()
      .absolute()
      .left(px(town.me.x + 0.5) - 4)
      .top(px(town.me.y + 0.5) - 4)
      .size(8)
      .rounded(4)
      .bg("#ffffff")
      .border(2)
      .border_color(ACCENT),
  );
  const el = div()
    .id("hud-map")
    .absolute()
    .top(10)
    .right(10)
    .w(mw)
    .h(mh)
    .rounded(10)
    .overflow_hidden()
    .bg(GROUND.forest)
    .border(1)
    .border_color("#ffffff59")
    .shadow_lg()
    .cursor_pointer()
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      const lp = e.local_position ?? (e.bounds && e.position ? { x: e.position.x - e.bounds.x, y: e.position.y - e.bounds.y } : null);
      if (!lp) return;
      town.handle.focus();
      // window px → the px the minimap is drawn in → tiles
      const z = appZoom();
      town.walkTo(cx, { x: Math.floor(lp.x / z / s), y: Math.floor(lp.y / z / s) });
      cx.notify();
    })
    .children(kids);
  return { el, width: mw, height: mh };
}

// ------------------------------------------------------------------ arrows

function arrows(town, byAddr, top, map) {
  const T = town.T;
  const cam = town.cam;
  const sz = town.size;
  const half = 17;
  const x0 = 8 + half;
  const x1 = sz.width - 8 - half;
  const y0 = top + half;
  const y1 = sz.height - 84 - half; // above the prompt pill and the zoom buttons
  if (x1 <= x0 || y1 <= y0) return [];
  // the minimap's corner: right-edge chips stay under it, top-edge chips left of it
  const mapL = map ? sz.width - 10 - map.width - 6 : Infinity;
  const mapB = map ? 10 + map.height + 6 : 0;
  const lim = (c) => (c.side ? [c.x + half > mapL ? Math.max(y0, mapB + half) : y0, y1] : [x0, c.y - half < mapB ? Math.min(x1, mapL - half) : x1]);
  const items = [];
  for (const npc of town.npcs.values()) {
    if (npc.gone) continue;
    const a = byAddr.get(npc.address);
    if (!a || (a.status !== "blocked" && a.status !== "done")) continue;
    const vx = (npc.x + 0.5) * T - cam.x;
    const vy = (npc.y + 0.4) * T - cam.y;
    if (vx >= 0 && vx <= sz.width && vy >= 0 && vy <= sz.height) continue; // in view
    const c = { a, npc, x: clamp(vx, x0, x1), y: clamp(vy, y0, y1), side: vx < 0 || vx > sz.width };
    const [lo, hi] = lim(c);
    if (c.side) c.y = clamp(c.y, lo, hi);
    else c.x = clamp(c.x, lo, hi);
    items.push(c);
  }
  items.sort((p, q) => RANK[p.a.status] - RANK[q.a.status] || (p.a.address < q.a.address ? -1 : 1));
  const some = items.slice(0, 6);
  // chips that land on each other slide along their edge
  for (let i = 1; i < some.length; i++) {
    const p = some[i];
    const hits = () => some.slice(0, i).some((q) => Math.abs(p.x - q.x) < 38 && Math.abs(p.y - q.y) < 38);
    const [lo, hi] = lim(p);
    let step = 40;
    for (let n = 0; n < 8 && hits(); n++) {
      const v = p.side ? p.y : p.x;
      if (v + step > hi || v + step < lo) step = -step; // no room that way: go the other way
      if (p.side) p.y = clamp(v + step, lo, hi);
      else p.x = clamp(v + step, lo, hi);
    }
  }
  return some.map(({ a, npc, x, y }) => {
    const color = STATUS[a.status] ?? STATUS.idle;
    const blocked = a.status === "blocked";
    const chip = div()
      .id(`off-${a.address}`)
      .absolute()
      .left(x - half)
      .top(y - half)
      .size(34)
      .transition("left", { duration: town.stepMs, easing: "linear" })
      .transition("top", { duration: town.stepMs, easing: "linear" })
      .flex()
      .items_center()
      .justify_center()
      .rounded(17)
      .bg("#231d33f2")
      .border(2)
      .border_color(color)
      .shadow_md()
      .cursor_pointer()
      .tooltip(`${nameOf(a)} ${blocked ? "needs you" : "is done"} · ${place(a)}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        town.handle.focus();
        town.walkToAgent(cx, a.address, false);
        cx.notify();
      })
      .child(face(`off-face-${a.address}`, npc.info?.look ?? agentLooks(a), 24))
      .child(
        div()
          .absolute()
          .left(20)
          .top(-5)
          .size(15)
          .rounded(7.5)
          .bg(color)
          .border(2)
          .border_color(INK)
          .flex()
          .items_center()
          .justify_center()
          .text_size(9)
          .font_weight(800)
          .text_color(INK)
          .child(blocked ? "!" : "✓"),
      );
    return blocked ? chip.loop("opacity", { from: 0.6, to: 1, period: 900 }) : chip;
  });
}

// ------------------------------------------------------------------ zoom

function zoomButtons(town, zooms) {
  const i = zooms.indexOf(town.T);
  const button = (id, label, by, can) =>
    div()
      .id(id)
      .flex()
      .items_center()
      .justify_center()
      .size(28)
      .rounded(8)
      .bg(PANEL)
      .border(1)
      .border_color(LINE)
      .text_size(16)
      .font_weight(700)
      .text_color(can ? "#ffffff" : "#ffffff59")
      .when(can, (el) => el.cursor_pointer().hover((s) => s.bg("#3a3357")))
      .tooltip(by > 0 ? "Zoom in (+)" : "Zoom out (-)")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        town.handle.focus();
        town.zoom(by);
        cx.notify();
      })
      .child(label);
  return div()
    .id("hud-zoom")
    .absolute()
    .right(10)
    .bottom(12)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .flex()
    .flex_col()
    .gap(4)
    .when(Boolean(town.look), (el) => el.child(homeButton(town)))
    .child(button("hud-zoom-in", "+", 1, i >= 0 && i < zooms.length - 1))
    .child(button("hud-zoom-out", "−", -1, i > 0));
}

/** Brings the camera back to you after you dragged the map: a target ring. */
function homeButton(town) {
  return div()
    .id("hud-home")
    .flex()
    .items_center()
    .justify_center()
    .size(28)
    .rounded(8)
    .bg(ACCENT)
    .border(1)
    .border_color(ACCENT)
    .cursor_pointer()
    .hover((s) => s.bg("#959bff"))
    .tooltip("Back to you (C)")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      town.handle.focus();
      town.lookHome();
      cx.notify();
    })
    .child(
      div()
        .flex()
        .items_center()
        .justify_center()
        .size(14)
        .rounded(7)
        .border(2)
        .border_color("#ffffff")
        .child(div().size(4).rounded(2).bg("#ffffff")),
    );
}

// ------------------------------------------------------------------ help

const KEYS = [
  [["↑", "↓", "←", "→"], "Walk (or W A S D)"],
  [["Shift"], "Run while walking"],
  [["Click"], "Walk there"],
  [["Drag"], "Look around the map"],
  [["C"], "Camera back to you"],
  [["X"], "Talk / use what glows"],
  [["N"], "Go to who needs you"],
  [["M"], "Minimap on / off"],
  [["1–6"], "Reactions"],
  [["+", "−", "0"], "Zoom in, out, reset"],
  [["Esc"], "Stop walking"],
  [["?"], "This card"],
];

function cap(text) {
  return div()
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .min_w(20)
    .h(20)
    .px(5)
    .rounded(5)
    .bg("#ffffff")
    .border_b(2)
    .border_color("#b9b4cc")
    .text_color(INK)
    .text_size(10.5)
    .font_weight(800)
    .child(text);
}

function helpButton(town) {
  const on = Boolean(town.helpOn);
  return div()
    .id("hud-help-btn")
    .absolute()
    .left(12)
    .bottom(12)
    .flex()
    .items_center()
    .justify_center()
    .size(28)
    .rounded(8)
    .bg(on ? ACCENT : PANEL)
    .border(1)
    .border_color(on ? ACCENT : LINE)
    .text_size(14)
    .font_weight(800)
    .text_color("#ffffff")
    .cursor_pointer()
    .hover((s) => s.bg(on ? ACCENT : "#3a3357"))
    .tooltip(on ? "Hide the keys (?)" : "Show the keys (?)")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      town.handle.focus();
      town.toggleHelp();
      cx.notify();
    })
    .child("?");
}

function helpCard(town) {
  const rows = KEYS.map(([caps, label], i) =>
    div()
      .id(`help-row-${i}`)
      .flex()
      .flex_row()
      .items_center()
      .gap(10)
      .h(24)
      .child(div().flex_none().w(96).flex().flex_row().items_center().gap(3).children(caps.map((c) => cap(c))))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color("#ffffffd9").child(label)),
  );
  return div()
    .id("hud-help")
    .absolute()
    .left(12)
    .bottom(48)
    .w(270)
    .flex()
    .flex_col()
    .px(12)
    .pt(8)
    .pb(10)
    .rounded(12)
    .bg(PANEL)
    .border(1)
    .border_color(LINE)
    .shadow_lg()
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(
      div()
        .flex()
        .flex_row()
        .items_center()
        .h(26)
        .mb(2)
        .child(div().flex_1().text_size(13).font_weight(700).text_color("#ffffff").child("Keys"))
        .child(
          div()
            .id("hud-help-close")
            .flex()
            .items_center()
            .justify_center()
            .size(22)
            .rounded(6)
            .text_size(14)
            .text_color("#ffffff99")
            .cursor_pointer()
            .hover((s) => s.bg("#ffffff1f"))
            .tooltip("Close (Esc)")
            .on_click((_e, cx) => {
              town.handle.focus();
              town.toggleHelp();
              cx.notify();
            })
            .child("×"),
        ),
    )
    .children(rows);
}
