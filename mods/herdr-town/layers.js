// The town's static ground as a retained nested View: floors, walls, streets,
// cobbles, grass decals and wall text. It re-renders only when its props
// change (zoom, a coarse camera chunk, the world, night, which sprites exist),
// not on every step you take, so a walking render stays small.
//
// The town owns one: `cx.new(GroundLayer, groundProps(...))` in init, mounted
// as the first child of the moving world element, refreshed with
// `entity.set_props(...)` from handlers and tasks (never from render).

import { View, div, image } from "gpui-kit";
import { SPRITES } from "./kit.js";

/** Worlds by plan key (module scope, shared by this mod's copies; pure data). */
export const WORLDS = new Map();

/** Which sprite files exist: { set: Set<name> | null, v: version }. */
export const SPR = { set: null, v: 0 };

/** Tiles the ground layer covers beyond the view, and the chunk it snaps to. */
const MARGIN = 6;
const CHUNK = 8;

/** The sprite to draw for `name` (else its fallback), or null when neither exists yet. */
export function spriteFor(name, fb) {
  const have = SPR.set;
  if (!have) return name;
  if (have.has(name)) return name;
  if (fb && have.has(fb)) return fb;
  return null;
}

/** One static drawable (image or rect) from world.ground / world.things at tile size T. */
export function drawItem(it, T, night) {
  if (it.s) {
    const s = spriteFor(night && it.night ? it.night : it.s, it.fb ?? (night && it.night ? it.s : null));
    if (!s) return null;
    let el = image(`${SPRITES}/${s}.svg`).absolute().left(it.x * T).top(it.y * T).w(it.w * T).h(it.h * T);
    if (it.op != null && it.op < 1) el = el.opacity(it.op);
    return el;
  }
  let el = div()
    .absolute()
    .left(it.x * T)
    .top(it.y * T)
    .w(Math.max(1, it.w * T))
    .h(Math.max(1, it.h * T))
    .bg(it.bg);
  if (it.rad) el = el.rounded(it.rad * T);
  if (it.bw) el = el.border(Math.max(1, (it.bw * T) / 16)).border_color(it.bc);
  if (it.dash) el = el.border_dashed();
  if (it.op != null && it.op < 1) el = el.opacity(it.op);
  return el;
}

/** Static text (whiteboards, signs) at tile size T. */
export function drawLabel(l, T) {
  const size = l.size * T;
  if (size < 5.5) return null;
  const el = div()
    .absolute()
    .left(l.x * T)
    .top(l.y * T)
    .w(l.w * T)
    .h(l.h * T)
    .flex()
    .items_center()
    .justify_center()
    .overflow_hidden()
    .text_color(l.color)
    .text_size(size)
    .font_weight(l.weight ?? 700)
    .line_height(1.1)
    .when(Boolean(l.fill), (e) => e.bg(l.fill));
  if (l.bg) return el.child(div().px(Math.max(4, T * 0.2)).py(1).rounded(Math.max(4, T * 0.2)).bg(l.bg).whitespace_nowrap().child(l.text));
  return el.child(div().max_w(l.w * T).truncate().child(l.text));
}

/**
 * The ground layer's props for a camera: the world key, T, the covered tile
 * rect (view + margin, snapped to chunks), night and the sprite version.
 */
export function groundProps(key, T, cam, size, night) {
  const snapDown = (v) => Math.floor(v / CHUNK) * CHUNK;
  const snapUp = (v) => Math.ceil(v / CHUNK) * CHUNK;
  return {
    key,
    T,
    x0: snapDown(cam.x / T - MARGIN),
    y0: snapDown(cam.y / T - MARGIN),
    x1: snapUp((cam.x + size.width) / T + MARGIN),
    y1: snapUp((cam.y + size.height) / T + MARGIN),
    night: Boolean(night),
    v: SPR.v,
  };
}

export function sameProps(a, b) {
  if (!a || !b) return false;
  for (const k of ["key", "T", "x0", "y0", "x1", "y1", "night", "v"]) if (a[k] !== b[k]) return false;
  return true;
}

export class GroundLayer extends View {
  init(props) {
    this.p = props ?? {};
  }

  update(props) {
    this.p = props ?? {};
  }

  render(_cx) {
    const p = this.p;
    const w = WORLDS.get(p.key);
    if (!w || !p.T) return div().id("ground");
    const T = p.T;
    const vis = (x, y, ww, hh) => x < p.x1 && x + ww > p.x0 && y < p.y1 && y + hh > p.y0;
    const els = [];
    for (const it of w.ground) {
      if (!vis(it.x, it.y, it.w, it.h)) continue;
      const el = drawItem(it, T, p.night);
      if (el) els.push(el);
    }
    for (const l of w.labels) {
      if (l.kind !== "whiteboard" || !vis(l.x, l.y, l.w, l.h)) continue;
      const el = drawLabel(l, T);
      if (el) els.push(el);
    }
    return div()
      .id("ground")
      .absolute()
      .left(0)
      .top(0)
      .w(w.TW * T)
      .h(w.TH * T)
      .children(els);
  }
}
