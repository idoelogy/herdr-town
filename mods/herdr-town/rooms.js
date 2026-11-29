// Herdr Town's rooms: one per space. Each room gets a theme from its id, walls
// with depth, wall decor, corner plants, a water cooler, theme props, a rug in
// the aisle and a grid of desk pods (one per tab, plus a free "New desk").
// Pure data: buildRoom() writes into the world builder from world.js; nothing
// here draws. Sizes are tiles; sprite sizes are sprite px (16 per tile).

import { hash } from "./kit.js";

/** Pod pitch: a desk is 2×1 with a chair row above and a talk row below, 4 apart. */
export const POD = 4;

/** Wall colors shared by every theme: the dark cap seen from above. */
export const CAP = { top: "#3c3557", lip: "#5a5280", edge: "#2b2540" };

/**
 * The five room themes. floor.kind: planks | tiles | carpet | checker.
 * wall.brick: draw mortar lines. bag: what fills the wall bays between windows
 * (ids understood by bayItem below), side: props along the side walls,
 * lounge: what a roomy bottom area gets.
 */
export const THEMES = [
  {
    key: "studio",
    name: "Studio",
    floor: { kind: "planks", a: "#dcae78", b: "#d3a46c", seam: "#b88752", dot: "#c4935c" },
    wall: { face: "#f1e6d0", face2: "#e6d8bc", base: "#b49870", trim: "#d8c6a2" },
    rug: "rug-a",
    corner: ["plant-big", "plant-tall"],
    bag: ["bookshelf", "paint-clock", "printer", "vending", "plant-paint"],
    side: ["boxes", "plant-tall", "trash"],
    lounge: ["sofa", "beanbags"],
  },
  {
    key: "lab",
    name: "Lab",
    floor: { kind: "tiles", a: "#cfd8ea", b: "#c6d0e4", seam: "#a6b2cb", dot: "#b4bfd6" },
    wall: { face: "#f7f8fb", face2: "#e7ebf3", base: "#8f97b0", trim: "#d5dbe8" },
    rug: "rug-b",
    corner: ["plant-tall", "cactus"],
    bag: ["servers", "printer", "paint-clock", "servers", "vending"],
    side: ["server-rack", "boxes", "server-rack"],
    lounge: ["meeting", "beanbags"],
  },
  {
    key: "garden",
    name: "Garden",
    floor: { kind: "carpet", a: "#9fcd8c", b: "#97c584", seam: "#7fae6d", dot: "#b2d99f" },
    wall: { face: "#eef5df", face2: "#dfeacb", base: "#7d9d6a", trim: "#cfe0b5" },
    rug: "rug-c",
    corner: ["plant-big", "plant-big"],
    bag: ["plant-paint", "plants", "paint-clock", "plants", "bookshelf"],
    side: ["plant-big", "plant-tall", "cactus", "plant"],
    lounge: ["beanbags", "sofa"],
  },
  {
    key: "loft",
    name: "Loft",
    floor: { kind: "planks", a: "#8f5e3c", b: "#865637", seam: "#5f3b25", dot: "#7a4c30" },
    wall: { face: "#b5654a", face2: "#a65a41", base: "#4a2e1f", trim: "#c47a5e", mortar: "#93503a", brick: true },
    rug: "rug-a",
    corner: ["plant-big", "plant-tall"],
    bag: ["bookshelf", "bookshelf", "paint-clock", "plant-paint", "bookshelf"],
    side: ["armchair", "plant-tall", "boxes"],
    lounge: ["pingpong", "sofa"],
  },
  {
    key: "cafe",
    name: "Café",
    floor: { kind: "checker", a: "#f6efe4", b: "#e9bdb5", seam: "#d9a39b", dot: "#e7d8c5" },
    wall: { face: "#f8d6de", face2: "#efc4cf", base: "#c4808f", trim: "#fbe5ea" },
    rug: "rug-c",
    corner: ["plant-tall", "plant-big"],
    bag: ["coffee", "vending", "paint-clock", "plant-paint", "coffee"],
    side: ["plant", "trash", "plant-tall"],
    lounge: ["sofa", "meeting"],
  },
];

/** A fast integer hash of up to three integers (no strings): deterministic noise for layout. */
export function mix(a, b = 0, c = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

export function themeOf(space) {
  return THEMES[hash(space.id) % THEMES.length];
}

/** How big a space's room is: pods per row (pr), pod rows (rr), interior and outer size. */
export function roomSize(space) {
  const slots = (space?.tabs?.length ?? 0) + 1; // + the free "New desk"
  const pr = slots <= 2 ? 2 : slots <= 6 ? 3 : 4;
  const rr = Math.ceil(slots / pr);
  const iw = Math.max(10, pr * POD + 4);
  const ih = Math.max(7, 1 + rr * POD + 2);
  return { slots, pr, rr, iw, ih, w: iw + 2, h: ih + 3 };
}

// ---------------------------------------------------------------- floors

function floor(b, f, ix, iy, iw, ih, seedStr) {
  const k = f.kind;
  const seed = hash(seedStr);
  b.rect(ix, iy, iw, ih, f.a);
  if (k === "planks") {
    for (let j = 0; j < ih; j++) {
      if (j % 2) b.rect(ix, iy + j, iw, 1, f.b);
      b.rect(ix, iy + j + 1 - 1 / 16, iw, 1 / 16, f.seam);
      const off = (mix(seed, j, 1) % 3) + 1;
      for (let i = off; i < iw; i += 3 + (j % 2)) b.rect(ix + i, iy + j, 1 / 16, 1, f.seam);
    }
  } else if (k === "tiles") {
    for (let i = 1; i < iw; i++) b.rect(ix + i - 1 / 32, iy, 1 / 16, ih, f.seam, { op: 0.7 });
    for (let j = 1; j < ih; j++) b.rect(ix, iy + j - 1 / 32, iw, 1 / 16, f.seam, { op: 0.7 });
    for (let j = 0; j < ih; j++) for (let i = 0; i < iw; i++) if (mix(seed, i, j) % 9 === 0) b.rect(ix + i + 1 / 16, iy + j + 1 / 16, 1 - 1 / 8, 1 - 1 / 8, f.b);
  } else if (k === "carpet") {
    b.rect(ix + 0.25, iy + 0.5, iw - 0.5, ih - 0.75, f.b, { bc: f.seam, bw: 1, rad: 0.25 });
    for (let j = 0; j < ih; j++) for (let i = 0; i < iw; i++) {
      const h = mix(seed, i, j + 4096);
      if (h % 5 === 0) b.rect(ix + i + ((h >>> 4) % 12) / 16, iy + j + ((h >>> 8) % 12) / 16, 2 / 16, 1 / 16, f.dot);
    }
  } else if (k === "checker") {
    for (let j = 0; j < ih; j++) for (let i = (j % 2); i < iw; i += 2) b.rect(ix + i, iy + j, 1, 1, f.b);
  }
}

// ---------------------------------------------------------------- wall bays

/** Fills a 2-tile wall bay at (bx) of a room's top wall. Standing items block row iy. */
function bayItem(b, id, bx, y, iy, rnd) {
  const face = y + 0.5; // wall face top
  switch (id) {
    case "window":
      b.gimg("window", bx + 0.25, face + 0.14, 24, 14, { night: "window-lit" });
      // a sill
      b.rect(bx + 0.2, face + 1.0, 1.6, 1 / 8, "#00000022");
      return;
    case "whiteboard":
      b.gimg("whiteboard", bx, face + 0.04, 32, 20);
      return;
    case "tv":
      b.gimg("tv", bx + 0.125, face + 0.12, 28, 18);
      return;
    case "paint-clock":
      b.gimg(rnd % 2 ? "painting-a" : "painting-b", bx + 0.1, face + 0.22, rnd % 2 ? 14 : 12, rnd % 2 ? 12 : 14);
      b.gimg("clock", bx + 1.2, face + 0.28, 10, 10);
      return;
    case "plant-paint":
      b.gimg(rnd % 2 ? "painting-b" : "painting-a", bx + 1.0, face + 0.2, rnd % 2 ? 12 : 14, rnd % 2 ? 14 : 12);
      b.put("plant-tall", bx + 0.06, iy, 14, 32, { fb: "plant", block: [bx, iy] });
      return;
    case "bookshelf":
      b.put("bookshelf", bx, iy, 32, 28, { block: [bx, iy, 2, 1], dy: -0.05 });
      return;
    case "servers":
      b.put("server-rack", bx, iy, 16, 32, { block: [bx, iy] });
      b.put("server-rack", bx + 1, iy, 16, 32, { block: [bx + 1, iy] });
      return;
    case "printer":
      b.gimg("painting-a", bx + 0.55, face + 0.2, 14, 12);
      b.put("printer", bx + 0.44, iy, 18, 14, { block: [bx, iy, 2, 1] });
      return;
    case "vending":
      b.put("vending", bx + 0.375, iy, 20, 32, { block: [bx, iy, 2, 1] });
      return;
    case "coffee":
      b.gimg("clock", bx + 0.7, face + 0.12, 10, 10);
      b.put("coffee", bx, iy, 32, 26, { block: [bx, iy, 2, 1] });
      return;
    case "plants":
      b.put("plant-big", bx - 0.1, iy, 20, 30, { fb: "plant", block: [bx, iy] });
      b.put("cactus", bx + 1.2, iy, 10, 14, { block: [bx + 1, iy] });
      b.gimg("painting-b", bx + 1.15, face + 0.18, 12, 14);
      return;
  }
}

/** A standing prop against a side wall at (x, y). */
function sideProp(b, id, x, y, right) {
  switch (id) {
    case "server-rack":
      b.put("server-rack", x, y, 16, 32, { block: [x, y] });
      return;
    case "boxes":
      b.put("boxes", x, y, 16, 14, { block: [x, y] });
      return;
    case "trash":
      b.put("trash", x + 0.25, y, 8, 10, { block: [x, y] });
      return;
    case "armchair":
      b.put("armchair", x - 0.06, y, 18, 18, { block: [x, y] });
      return;
    case "cactus":
      b.put("cactus", x + 0.2, y, 10, 14, { block: [x, y] });
      return;
    case "plant":
      b.put("plant", x, y, 16, 24, { block: [x, y] });
      return;
    case "plant-big":
      b.put("plant-big", x - 0.12 + (right ? 0 : 0), y, 20, 30, { fb: "plant", block: [x, y] });
      return;
    default:
      b.put(id, x + 0.06, y, 14, 32, { fb: "plant", block: [x, y] });
  }
}

// ---------------------------------------------------------------- one room

/**
 * Builds room `r` ({i, x, y, w, h}: its lot, walls included) for `space`.
 * Adds to `r`: theme, ix, iy, iw, ih (interior), door {x, y} (left tile of the
 * 2-tile doorway, in the bottom wall row), mat {x, y}, pods [pod indices].
 */
export function buildRoom(b, r, space, sz) {
  const th = themeOf(space);
  const { x, y, w, h } = r;
  const ix = x + 1;
  const iy = y + 2;
  const iw = w - 2;
  const ih = h - 3;
  const by = y + h - 1;
  const doorX = ix + Math.floor(iw / 2) - 1;
  const seed = space.id;
  const rnd = (k) => hash(`${seed}:${k}`);
  Object.assign(r, {
    id: space.id,
    name: space.name,
    branch: space.branch ?? null,
    theme: th.key,
    themeName: th.name,
    ix,
    iy,
    iw,
    ih,
    door: { x: doorX, y: by },
    mat: { x: doorX, y: by + 1 },
    pods: [],
  });

  // zones and walls
  b.zone(x, y, w, h, "wall");
  b.zone(ix, iy, iw, ih, "room");
  b.zone(doorX, by, 2, 1, "room");
  b.roomRect(ix, iy, iw, ih, r.i);
  b.roomRect(doorX, by, 2, 1, r.i);
  b.block(x, y, w, 2);
  b.block(x, y, 1, h);
  b.block(x + w - 1, y, 1, h);
  b.block(x, by, w, 1);
  b.unblock(doorX, by, 2, 1);

  // floor, with a soft shadow under the top wall
  floor(b, th.floor, ix, iy, iw, ih, seed);
  b.rect(ix, iy, iw, 0.28, "#00000020");
  b.rect(ix, iy + 0.28, iw, 0.12, "#00000010");

  // top wall: cap, face (brick for lofts), a darker band, baseboard
  const W = th.wall;
  b.rect(x, y + 0.42, w, 1.58, W.face);
  if (W.brick) {
    for (let k = 0; k < 6; k++) {
      const ry = y + 0.42 + 0.26 * (k + 1);
      if (ry > y + 1.85) break;
      b.rect(x, ry - 1 / 32, w, 1 / 16, W.mortar);
      for (let i = (k % 2 ? 0.5 : 0); i < w; i += 1) b.rect(x + i, ry - 0.26, 1 / 16, 0.26, W.mortar, { op: 0.8 });
    }
  } else {
    b.rect(x, y + 0.42, w, 1 / 8, W.trim);
  }
  b.rect(x, y + 1.5, w, 0.36, W.face2);
  b.rect(x, y + 1.82, w, 0.18, W.base);
  b.rect(x, y + 1.82, w, 1 / 16, "#00000026");
  b.rect(x, y, w, 0.42, CAP.top);
  b.rect(x, y + 0.36, w, 1 / 16, CAP.lip);
  b.rect(x, y + 0.42, w, 1 / 16, "#00000033");
  // side walls, seen from above
  b.rect(x, y, 1, h, CAP.top);
  b.rect(x + w - 1, y, 1, h, CAP.top);
  b.rect(x + 1 - 1 / 8, y + 0.42, 1 / 8, h - 0.42, CAP.lip);
  b.rect(x + w - 1, y + 0.42, 1 / 8, h - 0.42, CAP.lip);
  b.rect(x + 1, iy, 1 / 8, ih, "#0000001c");
  b.rect(x + w - 1 - 1 / 8, iy, 1 / 8, ih, "#0000001c");
  // bottom wall: a cap and a short face, broken by the doorway
  const bottom = (x0, x1) => {
    if (x1 <= x0) return;
    b.rect(x0, by, x1 - x0, 0.5, CAP.top);
    b.rect(x0, by + 0.5, x1 - x0, 0.5, W.face2);
    b.rect(x0, by + 0.5, x1 - x0, 1 / 16, "#00000030");
    b.rect(x0, by + 1 - 1 / 8, x1 - x0, 1 / 8, W.base);
  };
  bottom(x, doorX);
  bottom(doorX + 2, x + w);
  // the doorway: threshold, frame posts, a mat outside
  b.rect(doorX, by, 2, 1, th.floor.a);
  b.rect(doorX, by + 1 - 1 / 16, 2, 1 / 16, th.floor.seam);
  b.rect(doorX - 1 / 8, by - 0.1, 1 / 8, 1.1, CAP.edge);
  b.rect(doorX + 2, by - 0.1, 1 / 8, 1.1, CAP.edge);
  b.gimg("door-mat", doorX, by + 1 + 1 / 16, 32, 10, { fb: "mat" });

  // wall bays: windows alternating with the theme's things; the whiteboard
  // (branch on it) and the TV always get a bay.
  const bays = Math.floor((iw - 2) / 2);
  const items = ["whiteboard", "tv"];
  const bag = th.bag.slice();
  for (let k = 0; items.length < bays; k++) items.push(bag[(rnd("bag") + k) % bag.length]);
  // shuffle deterministically so whiteboards aren't always on the left
  for (let k = items.length - 1; k > 0; k--) {
    const j = rnd(`sh${k}`) % (k + 1);
    [items[k], items[j]] = [items[j], items[k]];
  }
  let it = 0;
  for (let k = 0; k < bays; k++) {
    const bx = ix + 1 + k * 2;
    const id = k % 2 === 0 ? "window" : items[it++] ?? "window";
    bayItem(b, id, bx, y, iy, rnd(`bay${k}`));
    if (id === "whiteboard") {
      b.label({
        x: bx + 0.125,
        y: y + 0.665,
        w: 1.75,
        h: 0.45,
        fill: "#f6f7fb",
        text: space.branch || space.name || "ideas",
        size: 0.24,
        color: "#2f4fb0",
        weight: 700,
        kind: "whiteboard",
        room: r.i,
      });
    }
  }
  if ((iw - 2) % 2) b.put("trash", ix + iw - 2 + 0.25, iy, 8, 10, { block: [ix + iw - 2, iy] });
  // corners: a plant top-left, the water cooler top-right, plants at the bottom
  const corner = th.corner;
  b.put(corner[0], ix + (corner[0] === "plant-big" ? -0.1 : 0.06), iy, corner[0] === "plant-big" ? 20 : 14, corner[0] === "plant-big" ? 30 : 32, { fb: "plant", block: [ix, iy] });
  b.put("water", ix + iw - 1 + 0.12, iy, 12, 26, { block: [ix + iw - 1, iy] });
  b.put(corner[1] === "cactus" ? "cactus" : corner[1], ix + 0.06, by - 1, corner[1] === "plant-big" ? 20 : corner[1] === "cactus" ? 10 : 14, corner[1] === "plant-big" ? 30 : corner[1] === "cactus" ? 14 : 32, { fb: "plant", block: [ix, by - 1] });
  b.put("plant", ix + iw - 1, by - 1, 16, 24, { block: [ix + iw - 1, by - 1] });

  // desk pods, left to right, top to bottom; the last one is free
  const areaW = sz.pr * POD;
  const ax0 = ix + Math.floor((iw - areaW) / 2);
  for (let k = 0; k < sz.slots; k++) {
    const c = k % sz.pr;
    const row = Math.floor(k / sz.pr);
    const area = { x: ax0 + c * POD, y: iy + 1 + row * POD, w: POD, h: 3 };
    const tab = space.tabs?.[k] ?? null;
    b.pod(r, space, tab, area);
  }

  // side walls: theme props every few rows, clear of the pods' rows' talk tiles
  const podsBottom = iy + 1 + sz.rr * POD; // first row below the last pod row's aisle
  const side = th.side;
  let s = 0;
  for (let yy = iy + 2; yy < by - 1; yy += 3) {
    sideProp(b, side[s++ % side.length], ix, yy, false);
    if (yy + 1 < by - 1) sideProp(b, side[s++ % side.length], ix + iw - 1, yy + 1, true);
  }

  // the aisle rug in front of the door, and a lounge when the room is roomy
  const free = by - podsBottom; // open rows between the pods and the bottom wall
  const midX = ix + iw / 2;
  const rug = th.rug;
  const RUG = { "rug-a": [48, 32], "rug-b": [64, 40], "rug-c": [40, 40] }[rug];
  const ry = podsBottom - 0.6 + Math.max(0, (free - RUG[1] / 16) / 2);
  b.gimg(rug, midX - RUG[0] / 32, ry, RUG[0], RUG[1], { fb: "rug" });
  if (free >= 4) lounge(b, th, r, ix, iw, podsBottom + 1, by, doorX);
  else if (iw >= 14) {
    // a couple of beanbags or a plant flanking the rug
    b.put(rnd("bb") % 2 ? "beanbag-a" : "beanbag-b", ix + 2, by - 1, 18, 14, { block: [ix + 2, by - 1] });
    b.put("plant-tall", ix + iw - 3 + 0.06, by - 1, 14, 32, { fb: "plant", block: [ix + iw - 3, by - 1] });
  }
}

/** Lounge furniture in the rows [y0, by) of a roomy room, clear of the door's columns. */
function lounge(b, th, r, ix, iw, y0, by, doorX) {
  const left = ix + 2;
  const right = ix + iw - 3; // last usable column on the right
  const kinds = th.lounge;
  const place = (kind, side) => {
    const x0 = side ? Math.max(doorX + 4, right - 3) : left;
    if (side ? x0 + 3 > right + 1 : x0 + 3 > doorX - 1) return;
    if (kind === "sofa") {
      b.put("sofa", x0, y0, 48, 20, { fb: "couch", block: [x0, y0, 3, 1] });
      b.put("coffee-table", x0 + 0.75, y0 + 1.6, 24, 12, { block: [x0 + 1, y0 + 2] });
      b.spot({ x: x0, y: y0, dir: "down", kind: "sofa", sit: true, from: { x: x0, y: y0 + 1 }, room: r.i });
      b.spot({ x: x0 + 2, y: y0, dir: "down", kind: "sofa", sit: true, from: { x: x0 + 2, y: y0 + 1 }, room: r.i });
    } else if (kind === "beanbags") {
      b.put("beanbag-a", x0, y0 + 1, 18, 14, { block: [x0, y0 + 1] });
      b.put("beanbag-b", x0 + 2, y0 + 1, 18, 14, { block: [x0 + 2, y0 + 1] });
      b.put("plant-tall", x0 + 1.06, y0, 14, 32, { fb: "plant", block: [x0 + 1, y0] });
    } else if (kind === "pingpong") {
      b.put("pingpong", x0, y0 + 1, 48, 28, { block: [x0, y0, 3, 2] });
    } else if (kind === "meeting") {
      b.put("meeting-table", x0, y0 + 1, 48, 22, { block: [x0, y0 + 1, 3, 1] });
      b.put("books", x0 + 1.2, y0 + 1.25, 8, 6, { z: y0 + 2.05 });
    }
  };
  place(kinds[0], false);
  place(kinds[1] ?? kinds[0], true);
}
