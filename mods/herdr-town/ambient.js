// Herdr Town's ambience: the light of the hour and the small living things.
//
// ambience(ctx, tod) adds this frame's pieces to the town's draw lists:
//   ctx.ground   ducks bobbing on the pond (over the water, under what stands)
//   ctx.things   [z, el]: the fountain's spray, just in front of the fountain
//   ctx.sky      above everything that stands, under tags and the HUD:
//                the hour's tint, cloud shadows, lamp and window glows,
//                fireflies, butterflies
// tod: "dawn" | "day" | "dusk" | "night" (world.js timeOfDay).
//
// Everything moves natively (loop / transition), never with a timer: a loop
// keeps its phase across renders, so walking around doesn't restart it. Ids
// are stable (amb-…) and periods differ per piece so nothing pulses in step.
// Culling: a piece is drawn only when the whole range it moves over touches
// the view (ctx.vis, tiles, already widened by the town's cull margin).

import { div, image } from "gpui-kit";
import { SPRITES } from "./kit.js";
import { ZONE, FOREST } from "./world.js";
import { mix } from "./rooms.js";
import { spriteFor } from "./layers.js";

/** The hour's tint. `out` covers outdoors (and everything when there's no `in`), `in` the rooms' lots. */
export const TINT = {
  dawn: { out: ["#ffb87a24", "#ff9ec01a"] },
  day: { out: [] },
  dusk: { out: ["#ff7a5230", "#7b3f9a1c"] },
  night: { out: ["#0b1238a0"], in: ["#0b123840"] },
};

const PLANS = new WeakMap();

/** What a world's ambience is made of (cached per world): firefly spots, clouds, the outdoor rects. */
export function ambientPlan(w) {
  let p = PLANS.get(w);
  if (p) return p;
  p = { fireflies: [], clouds: [], outdoors: outdoorRects(w), butterflies: [], ducks: [] };
  // fireflies over grass, parks and the square's lawns
  const n = Math.max(14, Math.min(80, Math.round((w.TW * w.TH) / 55)));
  const iw = w.TW - FOREST * 2;
  const ih = w.TH - FOREST * 2;
  for (let k = 0, tries = 0; p.fireflies.length < n && tries < n * 10; tries++, k++) {
    const h = mix(k, 4242, 17);
    const x = FOREST + (h % iw);
    const y = FOREST + ((h >>> 11) % ih);
    const z = w.zone[y * w.TW + x];
    if (z !== ZONE.grass && z !== ZONE.lot && z !== ZONE.square) continue;
    const h2 = mix(x, y, 99);
    p.fireflies.push({
      x: x + ((h2 % 100) / 100) * 0.8,
      y: y + (((h2 >>> 7) % 100) / 100) * 0.8 - 0.4,
      ax: 0.45 + ((h2 >>> 3) % 9) / 10,
      ay: 0.3 + ((h2 >>> 9) % 6) / 10,
      px: 3200 + ((h2 >>> 12) % 3400),
      py: 2300 + ((h2 >>> 17) % 2600),
      po: 900 + ((h2 >>> 21) % 1700),
    });
  }
  // two or three cloud shadows, each drifting back and forth over its own band
  const count = w.TW * w.TH > 2400 ? 3 : 2;
  for (let k = 0; k < count; k++) {
    const h = mix(k, w.TW, w.TH);
    const s = [1.15, 0.85, 1.35][k];
    const span = Math.max(22, Math.round(w.TW * 0.55));
    const x0 = Math.round(((w.TW - span) * (k + 0.5)) / count) - 6 + (h % 5);
    p.clouds.push({
      s,
      x0,
      x1: x0 + span,
      y: FOREST + ((w.TH - FOREST * 2 - 4) * (k + 0.5)) / count - 2 + ((h >>> 4) % 3),
      period: 80000 + ((h >>> 8) % 40000),
    });
  }
  // a butterfly over most flower beds
  w.flowerbeds.forEach((b, k) => {
    const h = mix(b.x, b.y, 5);
    if (h % 4 === 0) return;
    p.butterflies.push({
      k,
      s: h & 16 ? "butterfly-a" : "butterfly-b",
      x0: b.x - 0.6,
      x1: b.x + b.w + 0.2,
      y0: b.y - 1.5,
      y1: b.y - 0.15,
      px: 3600 + ((h >>> 5) % 3200),
      py: 1500 + ((h >>> 9) % 1400),
      pf: 220 + ((h >>> 13) % 120),
    });
  });
  // ducks on the pond's open water
  if (w.pond) {
    const q = w.pond;
    p.ducks.push({ x: q.x + q.w * 0.3, y: q.y + q.h * 0.34, ax: 0.45, px: 11000, pb: 1300 });
    p.ducks.push({ x: q.x + q.w * 0.56, y: q.y + q.h * 0.54, ax: 0.35, px: 15000, pb: 1700 });
  }
  PLANS.set(w, p);
  return p;
}

/** The world minus the rooms' lots, as rects (horizontal bands, gaps between rooms). */
function outdoorRects(w) {
  const rooms = w.rooms.map((r) => ({ x: r.x, y: r.y, x1: r.x + r.w, y1: r.y + r.h }));
  const ys = [...new Set([0, w.TH, ...rooms.flatMap((r) => [r.y, r.y1])])].filter((y) => y >= 0 && y <= w.TH).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const y0 = ys[i];
    const y1 = ys[i + 1];
    const cut = rooms.filter((r) => r.y < y1 && r.y1 > y0).sort((a, b) => a.x - b.x);
    let x = 0;
    for (const r of cut) {
      if (r.x > x) out.push({ x, y: y0, w: r.x - x, h: y1 - y0 });
      x = Math.max(x, r.x1);
    }
    if (x < w.TW) out.push({ x, y: y0, w: w.TW - x, h: y1 - y0 });
  }
  return out;
}

function rect(id, x, y, ww, hh, bg) {
  return div().id(id).absolute().left(x).top(y).w(ww).h(hh).bg(bg);
}

/** Adds the ambience for time of day `tod` to ctx (see the top of this file). */
export function ambience(ctx, tod) {
  const { w, T, vis } = ctx;
  if (!w) return;
  const p = ambientPlan(w);
  const sky = ctx.sky;
  const px = (v) => v * T;

  // the hour's tint: a wash over the whole town, lighter inside the rooms at night
  const tint = TINT[tod] ?? TINT.day;
  if (tint.in) {
    tint.out.forEach((c, j) => {
      p.outdoors.forEach((r, i) => {
        if (vis(r.x, r.y, r.w, r.h)) sky.push(rect(`amb-tint-${j}-${i}`, px(r.x), px(r.y), px(r.w), px(r.h), c));
      });
    });
    tint.in.forEach((c, j) => {
      w.rooms.forEach((r, i) => {
        if (vis(r.x, r.y, r.w, r.h)) sky.push(rect(`amb-tint-in-${j}-${i}`, px(r.x), px(r.y), px(r.w), px(r.h), c));
      });
    });
  } else {
    tint.out.forEach((c, j) => sky.push(rect(`amb-tint-${j}`, 0, 0, px(w.TW), px(w.TH), c)));
  }

  // cloud shadows by day (paler at dawn and dusk)
  if (tod !== "night") {
    const alpha = tod === "day" ? "17" : "0e";
    p.clouds.forEach((c, k) => {
      const cw = 8.2 * c.s;
      const ch = 3.4 * c.s;
      if (!vis(c.x0, c.y, c.x1 - c.x0 + cw, ch)) return;
      const ink = `#141c46${alpha}`;
      const part = (x, y, ww, hh) => div().absolute().left(px(x * c.s)).top(px(y * c.s)).w(px(ww * c.s)).h(px(hh * c.s)).rounded(px((hh * c.s) / 2)).bg(ink);
      sky.push(
        div()
          .id(`amb-cloud-${k}`)
          .absolute()
          .left(px(c.x0))
          .top(px(c.y))
          .w(px(cw))
          .h(px(ch))
          .loop("left", { from: px(c.x0), to: px(c.x1), period: c.period, easing: "ease-in-out" })
          .child(part(0, 1.0, 7.4, 2.4))
          .child(part(1.1, 0.15, 3.6, 2.5))
          .child(part(3.5, 0.45, 3.2, 2.3))
          .child(part(5.6, 1.35, 2.6, 1.7)),
      );
    });
  }

  // street lamps: lit at dusk, glowing at night; windows glow at night
  if (tod === "night" || tod === "dusk") {
    const night = tod === "night";
    const glow = spriteFor("glow");
    w.lamps.forEach((l, i) => {
      const h = mix(l.x, l.y, 3);
      const s = night ? 3.3 : 2.4;
      if (!vis(l.gx - 2.5, l.gy - 2, 5, 4.6)) return;
      if (glow) {
        sky.push(
          image(`${SPRITES}/${glow}.svg`)
            .id(`amb-lamp-${i}`)
            .absolute()
            .left(px(l.gx - s / 2))
            .top(px(l.gy + 0.06 - s / 2))
            .w(px(s))
            .h(px(s))
            .opacity(night ? 0.9 : 0.55)
            .loop("opacity", night ? { from: 0.72, to: 1, period: 2400 + (h % 1600) } : { from: 0.4, to: 0.62, period: 2600 + (h % 1600) }),
        );
        if (night) {
          // the pool of light on the ground around its foot
          sky.push(
            image(`${SPRITES}/${glow}.svg`)
              .id(`amb-pool-${i}`)
              .absolute()
              .left(px(l.x + 0.5 - 2.4))
              .top(px(l.y + 0.8 - 1.35))
              .w(px(4.8))
              .h(px(2.7))
              .opacity(0.7),
          );
        }
      } else {
        sky.push(rect(`amb-lamp-${i}`, px(l.gx - 0.6), px(l.gy - 0.5), px(1.2), px(1), "#ffd76a40").rounded(px(0.6)));
      }
    });
    if (night && glow) {
      w.windows.forEach((win, i) => {
        if (!vis(win.x - 1, win.y - 1, win.w + 2, win.h + 2)) return;
        const h = mix(Math.round(win.x * 16), Math.round(win.y * 16), 8);
        const gw = win.w + 1.7;
        const gh = win.h + 1.5;
        sky.push(
          image(`${SPRITES}/${glow}.svg`)
            .id(`amb-win-${i}`)
            .absolute()
            .left(px(win.x + win.w / 2 - gw / 2))
            .top(px(win.y + win.h / 2 + 0.25 - gh / 2))
            .w(px(gw))
            .h(px(gh))
            .opacity(0.6)
            .loop("opacity", { from: 0.45, to: 0.8, period: 3200 + (h % 2200) }),
        );
      });
    }
  }

  // fireflies at night
  if (tod === "night") {
    const fly = spriteFor("firefly");
    if (fly) {
      const s = px(3 / 16);
      p.fireflies.forEach((f, i) => {
        if (!vis(f.x - f.ax, f.y - f.ay, f.ax * 2 + 0.2, f.ay * 2 + 0.2)) return;
        sky.push(
          image(`${SPRITES}/${fly}.svg`)
            .id(`amb-fly-${i}`)
            .absolute()
            .left(px(f.x))
            .top(px(f.y))
            .w(s)
            .h(s)
            .loop("left", { from: px(f.x - f.ax), to: px(f.x + f.ax), period: f.px })
            .loop("top", { from: px(f.y - f.ay), to: px(f.y + f.ay), period: f.py })
            .loop("opacity", { from: 0.08, to: 1, period: f.po }),
        );
      });
    }
  }

  // butterflies over the flower beds by day
  if (tod === "day" || tod === "dawn") {
    p.butterflies.forEach((b) => {
      if (!vis(b.x0, b.y0, b.x1 - b.x0 + 0.5, b.y1 - b.y0 + 0.4)) return;
      const s = spriteFor(b.s, "butterfly-a");
      if (!s) return;
      const bw = px(7 / 16);
      const bh = px(5 / 16);
      sky.push(
        div()
          .id(`amb-bfly-${b.k}`)
          .absolute()
          .left(px(b.x0))
          .top(px(b.y0))
          .w(bw)
          .h(bh)
          .flex()
          .justify_center()
          .loop("left", { from: px(b.x0), to: px(b.x1), period: b.px })
          .loop("top", { from: px(b.y0), to: px(b.y1), period: b.py })
          .child(image(`${SPRITES}/${s}.svg`).flex_none().w(bw).h(bh).loop("width", { from: bw * 0.3, to: bw, period: b.pf })),
      );
    });
  }

  // ducks bobbing (and drifting a little) on the pond, day and night
  const duck = spriteFor("duck");
  if (duck) {
    p.ducks.forEach((d, i) => {
      if (!vis(d.x - d.ax, d.y, d.ax * 2 + 0.6, 0.6)) return;
      const bob = Math.max(1, T / 16);
      ctx.ground.push(
        image(`${SPRITES}/${duck}.svg`)
          .id(`amb-duck-${i}`)
          .absolute()
          .left(px(d.x))
          .top(px(d.y))
          .w(px(0.5))
          .h(px(7 / 16))
          .loop("left", { from: px(d.x - d.ax), to: px(d.x + d.ax), period: d.px })
          .loop("top", { from: px(d.y), to: px(d.y) + bob, period: d.pb }),
      );
    });
  }

  // the fountain's spray, just in front of the fountain
  const f = w.fountain;
  const spray = spriteFor("spray");
  if (f && spray && vis(f.x, f.y - 2, f.w, f.h + 2)) {
    const sw = 20 / 16;
    const sh = 18 / 16;
    const top = px(f.spray.y - 0.12);
    ctx.things.push([
      f.y + f.h + 0.01,
      image(`${SPRITES}/${spray}.svg`)
        .id("amb-spray")
        .absolute()
        .left(px(f.spray.x - sw / 2))
        .top(top)
        .w(px(sw))
        .h(px(sh))
        .loop("top", { from: top, to: top - Math.max(1, T / 16), period: 640 })
        .loop("opacity", { from: 0.7, to: 1, period: 1100 }),
    ]);
  }
}
